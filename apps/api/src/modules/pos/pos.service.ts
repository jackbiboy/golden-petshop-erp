import type { Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  calculateEarnedPoints,
  redeemCustomerPointsAtomic,
} from "../../utils/loyalty";
import type {
  CancelPendingOrderInput,
  CreateOrderInput,
  CreateOrderReturnInput,
  ListOrderReturnsQuery,
  ListOrdersQuery,
  SwitchOrderPaymentInput,
} from "./pos.schema";

interface PosAuthContext {
  userId: string;
  role: Role;
  userBranchId: string | null;
  ipAddress?: string;
}

const generateOrderCode = (branchCode: string): string => {
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `POS-${branchCode}-${ymd}-${random}`;
};

const generateReturnCode = (branchCode: string): string => {
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `TH-${branchCode}-${ymd}-${random}`;
};

const buildVietQrUrl = (orderCode: string, amount: number): string => {
  const bankId = process.env.VIETQR_BANK_ID || "MB";
  const accountNo = process.env.VIETQR_ACCOUNT_NO || "0901234567";
  const accountName = encodeURIComponent(
    process.env.VIETQR_ACCOUNT_NAME || "GOLDEN PETSHOP",
  );
  const addInfo = encodeURIComponent(orderCode);
  return `https://img.vietqr.io/image/${bankId}-${accountNo}-compact2.png?amount=${Math.round(
    amount,
  )}&addInfo=${addInfo}&accountName=${accountName}`;
};

export const posService = {
  /**
   * Tạo đơn hàng POS: Tính giá server-side + Snapshot costPrice + Trừ kho FEFO + Đổi điểm Loyalty atomic + AuditLog
   */
  async createOrder(input: CreateOrderInput, auth: PosAuthContext) {
    const targetBranchId =
      auth.role === "ADMIN"
        ? (input.branchId ?? auth.userBranchId)
        : auth.userBranchId;

    if (!targetBranchId) {
      throw new AppError(
        "Không xác định được chi nhánh tạo đơn",
        400,
        "BRANCH_REQUIRED",
      );
    }

    const mergedItemsMap = new Map<string, number>();
    for (const item of input.items) {
      mergedItemsMap.set(
        item.productId,
        (mergedItemsMap.get(item.productId) ?? 0) + item.quantity,
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findUnique({
        where: { id: targetBranchId },
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new AppError("Chi nhánh không tồn tại", 404, "BRANCH_NOT_FOUND");
      }

      if (input.customerId) {
        const customerExists = await tx.customer.findUnique({
          where: { id: input.customerId },
          select: { id: true },
        });
        if (!customerExists) {
          throw new AppError(
            "Khách hàng không tồn tại",
            404,
            "CUSTOMER_NOT_FOUND",
          );
        }
      }

      const productIds = Array.from(mergedItemsMap.keys());
      const products = await tx.product.findMany({
        where: { id: { in: productIds } },
        select: {
          id: true,
          sku: true,
          name: true,
          unit: true,
          costPrice: true,
          sellPrice: true,
        },
      });

      const productMap = new Map(products.map((p) => [p.id, p]));
      if (productMap.size !== productIds.length) {
        throw new AppError(
          "Có sản phẩm trong giỏ hàng không tồn tại",
          404,
          "PRODUCT_NOT_FOUND",
        );
      }

      let subtotal = 0;
      const orderItemsData: Array<{
        productId: string;
        quantity: number;
        unitPrice: number;
        costPrice: number;
      }> = [];
      const batchDeductions: Array<{
        productId: string;
        sku: string;
        batchId: string;
        branchInventoryId: string;
        batchCode: string;
        expiryDate: Date | null;
        deductedQty: number;
      }> = [];

      for (const [productId, qtyNeeded] of mergedItemsMap.entries()) {
        const product = productMap.get(productId)!;
        const unitPrice = Number(product.sellPrice);
        const unitCost = Number(product.costPrice ?? 0);
        subtotal += unitPrice * qtyNeeded;

        orderItemsData.push({
          productId,
          quantity: qtyNeeded,
          unitPrice,
          costPrice: unitCost,
        });

        const inventories = await tx.branchInventory.findMany({
          where: {
            branchId: branch.id,
            quantity: { gt: 0 },
            batch: { productId },
          },
          include: { batch: true },
          orderBy: [
            { batch: { expiryDate: "asc" } },
            { batch: { createdAt: "asc" } },
          ],
        });

        const totalAvailable = inventories.reduce(
          (sum, inv) => sum + inv.quantity,
          0,
        );
        if (totalAvailable < qtyNeeded) {
          throw new AppError(
            `Sản phẩm "${product.name}" tại ${branch.code} chỉ còn ${totalAvailable} ${product.unit}, không đủ bán ${qtyNeeded}`,
            400,
            "INSUFFICIENT_STOCK",
          );
        }

        let remaining = qtyNeeded;
        for (const inv of inventories) {
          if (remaining <= 0) break;

          const deductQty = Math.min(inv.quantity, remaining);
          const updated = await tx.branchInventory.updateMany({
            where: {
              id: inv.id,
              quantity: { gte: deductQty },
            },
            data: {
              quantity: { decrement: deductQty },
            },
          });

          if (updated.count === 0) {
            throw new AppError(
              `Tồn kho "${product.name}" vừa thay đổi từ giao dịch khác, vui lòng thử lại`,
              409,
              "CONCURRENCY_CONFLICT",
            );
          }

          batchDeductions.push({
            productId: product.id,
            sku: product.sku,
            batchId: inv.batchId,
            branchInventoryId: inv.id,
            batchCode: inv.batch.batchCode,
            expiryDate: inv.batch.expiryDate,
            deductedQty: deductQty,
          });

          remaining -= deductQty;
        }
      }

      const { pointsUsed, discountAmount } = await redeemCustomerPointsAtomic(
        tx,
        {
          customerId: input.customerId,
          pointsToUse: input.pointsToUse,
          maxRedeemableAmountVnd: subtotal,
        },
      );

      const totalAmount =
        Math.max(0, subtotal - discountAmount) + input.shippingFee;
      const initialPaymentStatus =
        input.paymentMethod === "VIETQR" && totalAmount > 0
          ? "PENDING"
          : "PAID";
      const orderCode = generateOrderCode(branch.code);

      const pointsEarned =
        initialPaymentStatus === "PAID" && input.customerId
          ? calculateEarnedPoints(totalAmount)
          : 0;

      const order = await tx.order.create({
        data: {
          orderCode,
          branchId: branch.id,
          staffId: auth.userId,
          customerId: input.customerId ?? null,
          totalAmount,
          discountAmount,
          pointsUsed,
          pointsEarned,
          shippingFee: input.shippingFee,
          shippingProvider: input.shippingProvider ?? null,
          paymentMethod: input.paymentMethod,
          paymentStatus: initialPaymentStatus,
          paidAt: initialPaymentStatus === "PAID" ? new Date() : null,
          items: {
            create: orderItemsData,
          },
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unit: true },
              },
            },
          },
        },
      });

      if (pointsEarned > 0 && input.customerId) {
        await tx.customer.update({
          where: { id: input.customerId },
          data: { points: { increment: pointsEarned } },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "CREATE_ORDER",
          entity: "Order",
          details: {
            orderId: order.id,
            orderCode: order.orderCode,
            branchId: branch.id,
            branchCode: branch.code,
            paymentMethod: order.paymentMethod,
            paymentStatus: order.paymentStatus,
            subtotal,
            discountAmount,
            pointsUsed,
            pointsEarned,
            totalAmount,
            batchDeductions,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return order;
    });

    return {
      ...result,
      totalAmount: Number(result.totalAmount),
      discountAmount: Number(result.discountAmount),
      shippingFee: Number(result.shippingFee),
      items: result.items.map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
      })),
      vietQrUrl:
        result.paymentMethod === "VIETQR" && result.paymentStatus === "PENDING"
          ? buildVietQrUrl(result.orderCode, Number(result.totalAmount))
          : null,
    };
  },

  async listOrders(query: ListOrdersQuery, auth: PosAuthContext) {
    const targetBranchId =
      auth.role === "ADMIN" || auth.role === "ACCOUNTANT"
        ? (query.branchId ?? undefined)
        : (auth.userBranchId ?? undefined);

    const where: Prisma.OrderWhereInput = {};
    if (targetBranchId) where.branchId = targetBranchId;
    if (query.orderType) where.orderType = query.orderType;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
    if (query.paymentMethod) where.paymentMethod = query.paymentMethod;

    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from
          ? { gte: new Date(`${query.from}T00:00:00.000+07:00`) }
          : {}),
        ...(query.to
          ? { lte: new Date(`${query.to}T23:59:59.999+07:00`) }
          : {}),
      };
    }

    if (query.search) {
      const kw = query.search.trim();
      if (kw.length > 0) {
        where.OR = [
          { orderCode: { contains: kw, mode: "insensitive" } },
          { customer: { name: { contains: kw, mode: "insensitive" } } },
          { customer: { phone: { contains: kw, mode: "insensitive" } } },
        ];
      }
    }

    const skip = (query.page - 1) * query.limit;

    const [total, orders] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        include: {
          branch: { select: { id: true, code: true, name: true } },
          staff: { select: { id: true, fullName: true } },
          cancelledBy: { select: { id: true, fullName: true } },
          customer: { select: { id: true, name: true, phone: true } },
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unit: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: query.limit,
      }),
    ]);

    const items = orders.map((o) => ({
      ...o,
      totalAmount: Number(o.totalAmount),
      discountAmount: Number(o.discountAmount),
      shippingFee: Number(o.shippingFee),
      items: o.items.map((i) => ({
        ...i,
        unitPrice: Number(i.unitPrice),
        costPrice: i.costPrice !== null ? Number(i.costPrice) : null,
      })),
      vietQrUrl:
        o.paymentMethod === "VIETQR" && o.paymentStatus === "PENDING"
          ? buildVietQrUrl(o.orderCode, Number(o.totalAmount))
          : null,
    }));

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  /**
   * Hủy đơn POS đang PENDING (RETAIL): Hoàn tồn kho vào đúng lô FEFO + hoàn điểm Loyalty + AuditLog
   */
  async cancelPendingOrder(
    orderId: string,
    input: CancelPendingOrderInput,
    auth: PosAuthContext,
  ) {
    const cleanReason = input.reason.trim();

    return prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          items: true,
        },
      });

      if (!order) {
        throw new AppError("Không tìm thấy đơn hàng", 404, "ORDER_NOT_FOUND");
      }

      if (auth.role !== "ADMIN" && order.branchId !== auth.userBranchId) {
        throw new AppError(
          `Đơn ${order.orderCode} thuộc chi nhánh ${order.branch.code}, bạn không có quyền hủy`,
          403,
          "CROSS_BRANCH_FORBIDDEN",
        );
      }

      if (order.orderType !== "RETAIL") {
        throw new AppError(
          `Đơn ${order.orderCode} thuộc dịch vụ ${order.orderType}, vui lòng hủy tại phân hệ Spa hoặc Pet Hotel`,
          400,
          "NON_RETAIL_CANCEL_UNSUPPORTED",
        );
      }

      if (order.paymentStatus !== "PENDING") {
        throw new AppError(
          `Đơn ${order.orderCode} đang ở trạng thái ${order.paymentStatus}, chỉ có thể hủy đơn PENDING`,
          409,
          "ORDER_NOT_PENDING",
        );
      }

      const now = new Date();
      const transitioned = await tx.order.updateMany({
        where: { id: order.id, paymentStatus: "PENDING" },
        data: {
          paymentStatus: "CANCELLED",
          cancelledAt: now,
          cancelledById: auth.userId,
          cancelReason: cleanReason,
        },
      });

      if (transitioned.count === 0) {
        throw new AppError(
          `Đơn ${order.orderCode} vừa được cập nhật từ thao tác khác (ví dụ Webhook VietQR)`,
          409,
          "CONCURRENCY_CONFLICT",
        );
      }

      // Đọc AuditLog CREATE_ORDER để hoàn tồn vào đúng lô FEFO đã trừ
      const createAudit = await tx.auditLog.findFirst({
        where: {
          action: "CREATE_ORDER",
          entity: "Order",
          details: {
            path: ["orderCode"],
            equals: order.orderCode,
          },
        },
        orderBy: { createdAt: "desc" },
      });

      const rawDeductions =
        createAudit?.details &&
        typeof createAudit.details === "object" &&
        !Array.isArray(createAudit.details) &&
        Array.isArray(
          (createAudit.details as Record<string, unknown>).batchDeductions,
        )
          ? ((createAudit.details as Record<string, unknown>)
              .batchDeductions as Array<{
              productId?: string;
              batchId?: string;
              branchInventoryId?: string;
              batchCode?: string;
              deductedQty?: number;
            }>)
          : [];

      const restoredByProduct = new Map<string, number>();
      const restoredBatches: Array<{
        productId: string;
        batchCode: string;
        restoredQty: number;
      }> = [];

      for (const ded of rawDeductions) {
        const qty = Number(ded.deductedQty ?? 0);
        if (!ded.productId || qty <= 0) continue;

        let targetInv = ded.branchInventoryId
          ? await tx.branchInventory.findUnique({
              where: { id: ded.branchInventoryId },
              include: { batch: true },
            })
          : null;

        if (!targetInv && ded.batchId) {
          targetInv = await tx.branchInventory.findFirst({
            where: { branchId: order.branchId, batchId: ded.batchId },
            include: { batch: true },
          });
        }

        if (!targetInv && ded.batchCode) {
          targetInv = await tx.branchInventory.findFirst({
            where: {
              branchId: order.branchId,
              batch: {
                productId: ded.productId,
                batchCode: ded.batchCode,
              },
            },
            include: { batch: true },
          });
        }

        if (targetInv) {
          await tx.branchInventory.update({
            where: { id: targetInv.id },
            data: { quantity: { increment: qty } },
          });
          restoredByProduct.set(
            ded.productId,
            (restoredByProduct.get(ded.productId) ?? 0) + qty,
          );
          restoredBatches.push({
            productId: ded.productId,
            batchCode: targetInv.batch.batchCode,
            restoredQty: qty,
          });
        }
      }

      // Fallback an toàn cho đơn cũ không có AuditLog CREATE_ORDER đầy đủ
      for (const item of order.items) {
        const restoredSoFar = restoredByProduct.get(item.productId) ?? 0;
        const missingQty = item.quantity - restoredSoFar;
        if (missingQty <= 0) continue;

        const fallbackInv = await tx.branchInventory.findFirst({
          where: {
            branchId: order.branchId,
            batch: { productId: item.productId },
          },
          include: { batch: true },
          orderBy: [
            { batch: { expiryDate: "asc" } },
            { batch: { createdAt: "desc" } },
          ],
        });

        if (fallbackInv) {
          await tx.branchInventory.update({
            where: { id: fallbackInv.id },
            data: { quantity: { increment: missingQty } },
          });
          restoredBatches.push({
            productId: item.productId,
            batchCode: fallbackInv.batch.batchCode,
            restoredQty: missingQty,
          });
        }
      }

      // Hoàn điểm Loyalty đã khấu trừ lúc tạo đơn
      let pointsRefunded = 0;
      if (order.customerId && order.pointsUsed > 0) {
        await tx.customer.update({
          where: { id: order.customerId },
          data: { points: { increment: order.pointsUsed } },
        });
        pointsRefunded = order.pointsUsed;
      }

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "CANCEL_PENDING_ORDER",
          entity: "Order",
          details: {
            orderId: order.id,
            orderCode: order.orderCode,
            branchId: order.branchId,
            branchCode: order.branch.code,
            reason: cleanReason,
            pointsRefunded,
            restoredBatches,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      const updated = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          staff: { select: { id: true, fullName: true } },
          cancelledBy: { select: { id: true, fullName: true } },
          customer: { select: { id: true, name: true, phone: true } },
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unit: true },
              },
            },
          },
        },
      });

      return {
        ...updated,
        totalAmount: Number(updated.totalAmount),
        discountAmount: Number(updated.discountAmount),
        shippingFee: Number(updated.shippingFee),
        items: updated.items.map((i) => ({
          ...i,
          unitPrice: Number(i.unitPrice),
          costPrice: i.costPrice !== null ? Number(i.costPrice) : null,
        })),
      };
    });
  },

  /**
   * Chuyển phương thức thanh toán đơn PENDING (VD: VIETQR PENDING -> CASH / MPOS / BANK_TRANSFER)
   */
  async switchOrderPayment(
    orderId: string,
    input: SwitchOrderPaymentInput,
    auth: PosAuthContext,
  ) {
    return prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      if (!order) {
        throw new AppError("Không tìm thấy đơn hàng", 404, "ORDER_NOT_FOUND");
      }

      if (auth.role !== "ADMIN" && order.branchId !== auth.userBranchId) {
        throw new AppError(
          `Đơn ${order.orderCode} thuộc chi nhánh ${order.branch.code}, bạn không có quyền thu tiền`,
          403,
          "CROSS_BRANCH_FORBIDDEN",
        );
      }

      if (order.paymentStatus !== "PENDING") {
        throw new AppError(
          `Đơn ${order.orderCode} đang ở trạng thái ${order.paymentStatus}, không thể đổi phương thức thanh toán`,
          409,
          "ORDER_NOT_PENDING",
        );
      }

      const orderTotal = Number(order.totalAmount ?? 0);
      const pointsEarned =
        order.customerId && orderTotal > 0
          ? calculateEarnedPoints(orderTotal)
          : 0;
      const now = new Date();

      const transitioned = await tx.order.updateMany({
        where: { id: order.id, paymentStatus: "PENDING" },
        data: {
          paymentStatus: "PAID",
          paymentMethod: input.paymentMethod,
          paidAt: now,
          pointsEarned,
        },
      });

      if (transitioned.count === 0) {
        throw new AppError(
          `Đơn ${order.orderCode} vừa được thanh toán hoặc hủy từ thao tác khác`,
          409,
          "CONCURRENCY_CONFLICT",
        );
      }

      if (order.customerId && pointsEarned > 0) {
        await tx.customer.update({
          where: { id: order.customerId },
          data: { points: { increment: pointsEarned } },
        });
      }

      let updatedSpaId: string | null = null;
      let updatedHotelId: string | null = null;

      if (order.orderType === "SPA") {
        const spa = await tx.spaAppointment.findFirst({
          where: { orderId: order.id },
          select: { id: true, status: true },
        });
        if (spa && spa.status !== "CANCELLED" && spa.status !== "PAID") {
          await tx.spaAppointment.update({
            where: { id: spa.id },
            data: { status: "PAID" },
          });
          updatedSpaId = spa.id;
        }
      } else if (order.orderType === "HOTEL") {
        const booking = await tx.hotelBooking.findFirst({
          where: { orderId: order.id },
          select: { id: true },
        });
        if (booking) {
          updatedHotelId = booking.id;
        }
      }

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "SWITCH_ORDER_PAYMENT",
          entity: "Order",
          details: {
            orderId: order.id,
            orderCode: order.orderCode,
            branchId: order.branchId,
            branchCode: order.branch.code,
            fromMethod: order.paymentMethod,
            toMethod: input.paymentMethod,
            totalAmount: orderTotal,
            pointsEarned,
            note: input.note?.trim() || null,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      const updated = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          staff: { select: { id: true, fullName: true } },
          customer: { select: { id: true, name: true, phone: true } },
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unit: true },
              },
            },
          },
        },
      });

      return {
        order: {
          ...updated,
          totalAmount: Number(updated.totalAmount),
          discountAmount: Number(updated.discountAmount),
          shippingFee: Number(updated.shippingFee),
          items: updated.items.map((i) => ({
            ...i,
            unitPrice: Number(i.unitPrice),
            costPrice: i.costPrice !== null ? Number(i.costPrice) : null,
          })),
        },
        branchCode: order.branch.code,
        updatedSpaId,
        updatedHotelId,
        paidAtIso: now.toISOString(),
      };
    });
  },

  /**
   * Tra cứu hóa đơn gốc để Đổi / Trả hàng (F8)
   */
  async lookupOrderForReturn(orderCodeRaw: string, auth: PosAuthContext) {
    const orderCode = orderCodeRaw.trim();
    const order = await prisma.order.findFirst({
      where: {
        orderCode: { equals: orderCode, mode: "insensitive" },
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        staff: { select: { id: true, fullName: true } },
        customer: {
          select: { id: true, name: true, phone: true, points: true },
        },
        items: {
          include: {
            product: {
              select: { id: true, sku: true, name: true, unit: true },
            },
          },
        },
        returns: {
          include: {
            items: true,
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!order) {
      throw new AppError(
        `Không tìm thấy hóa đơn "${orderCode}"`,
        404,
        "ORDER_NOT_FOUND",
      );
    }

    if (
      auth.role !== "ADMIN" &&
      auth.role !== "ACCOUNTANT" &&
      auth.userBranchId &&
      order.branchId !== auth.userBranchId
    ) {
      throw new AppError(
        `Hóa đơn ${order.orderCode} thuộc chi nhánh ${order.branch.code}, bạn không có quyền đổi/trả khác chi nhánh`,
        403,
        "CROSS_BRANCH_FORBIDDEN",
      );
    }

    if (order.orderType !== "RETAIL") {
      throw new AppError(
        `Đơn ${order.orderCode} là hóa đơn dịch vụ (${order.orderType}), không áp dụng hoàn trả hàng hóa`,
        400,
        "INVALID_ORDER_TYPE_FOR_RETURN",
      );
    }

    if (order.paymentStatus !== "PAID") {
      throw new AppError(
        `Đơn ${order.orderCode} đang ở trạng thái ${order.paymentStatus}, chỉ được đổi/trả đơn đã thanh toán (PAID)`,
        400,
        "ORDER_NOT_PAID",
      );
    }

    const returnedQtyByProduct = new Map<string, number>();
    let alreadyDiscountAllocated = 0;
    let alreadyRefundedAmount = 0;
    let alreadyPointsRefunded = 0;
    let alreadyPointsDeducted = 0;

    for (const ret of order.returns) {
      alreadyDiscountAllocated += Number(ret.discountAllocated);
      alreadyRefundedAmount += Number(ret.refundAmount);
      alreadyPointsRefunded += ret.pointsRefunded;
      alreadyPointsDeducted += ret.pointsDeducted;

      for (const retItem of ret.items) {
        returnedQtyByProduct.set(
          retItem.productId,
          (returnedQtyByProduct.get(retItem.productId) ?? 0) + retItem.quantity,
        );
      }
    }

    // Đọc AuditLog lúc tạo đơn để gợi ý đúng lô đã xuất FEFO
    const createAudit = await prisma.auditLog.findFirst({
      where: {
        action: "CREATE_ORDER",
        entity: "Order",
        details: {
          path: ["orderCode"],
          equals: order.orderCode,
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const batchDeductions = Array.isArray(
      (createAudit?.details as { batchDeductions?: unknown[] } | null)
        ?.batchDeductions,
    )
      ? ((
          createAudit!.details as {
            batchDeductions: Array<{
              productId: string;
              batchCode: string;
            }>;
          }
        ).batchDeductions ?? [])
      : [];

    const productIds = order.items.map((i) => i.productId);
    const batches = await prisma.productBatch.findMany({
      where: { productId: { in: productIds } },
      include: {
        inventories: {
          where: { branchId: order.branchId },
          select: { quantity: true },
        },
      },
      orderBy: [{ expiryDate: "asc" }, { createdAt: "asc" }],
    });

    const batchesByProduct = new Map<
      string,
      Array<{
        batchId: string;
        batchCode: string;
        expiryDate: Date | null;
        currentBranchQty: number;
        wasDeductedInOrder: boolean;
      }>
    >();

    for (const b of batches) {
      const wasDeducted = batchDeductions.some(
        (d) => d.productId === b.productId && d.batchCode === b.batchCode,
      );
      const list = batchesByProduct.get(b.productId) ?? [];
      list.push({
        batchId: b.id,
        batchCode: b.batchCode,
        expiryDate: b.expiryDate,
        currentBranchQty: b.inventories[0]?.quantity ?? 0,
        wasDeductedInOrder: wasDeducted,
      });
      batchesByProduct.set(b.productId, list);
    }

    const subtotal = order.items.reduce(
      (sum, item) => sum + Number(item.unitPrice) * item.quantity,
      0,
    );

    const items = order.items.map((item) => {
      const returnedQty = returnedQtyByProduct.get(item.productId) ?? 0;
      const returnableQty = Math.max(0, item.quantity - returnedQty);
      const availableBatches = (
        batchesByProduct.get(item.productId) ?? []
      ).sort(
        (a, b) => Number(b.wasDeductedInOrder) - Number(a.wasDeductedInOrder),
      );

      return {
        orderItemId: item.id,
        productId: item.productId,
        sku: item.product.sku,
        name: item.product.name,
        unit: item.product.unit,
        purchasedQty: item.quantity,
        returnedQty,
        returnableQty,
        unitPrice: Number(item.unitPrice),
        suggestedBatchId: availableBatches[0]?.batchId ?? null,
        availableBatches,
      };
    });

    return {
      orderId: order.id,
      orderCode: order.orderCode,
      createdAt: order.createdAt,
      branch: order.branch,
      staff: order.staff,
      customer: order.customer,
      paymentMethod: order.paymentMethod,
      subtotal,
      discountAmount: Number(order.discountAmount),
      shippingFee: Number(order.shippingFee),
      totalAmount: Number(order.totalAmount),
      pointsUsed: order.pointsUsed,
      pointsEarned: order.pointsEarned,
      alreadyDiscountAllocated,
      alreadyRefundedAmount,
      alreadyPointsRefunded,
      alreadyPointsDeducted,
      items,
      previousReturnsCount: order.returns.length,
    };
  },

  /**
   * Tạo phiếu Đổi / Trả hàng POS (F8)
   * - Yêu cầu ADMIN | MANAGER duyệt (hoặc STAFF gửi credentials của ADMIN | MANAGER)
   * - Hoàn tồn kho vào lô FEFO
   * - Tính tiền hoàn sau phân bổ giảm giá + cập nhật điểm Loyalty an toàn
   */
  async createOrderReturn(input: CreateOrderReturnInput, auth: PosAuthContext) {
    // 1. Xác thực người duyệt (ADMIN | MANAGER)
    let approvedById = auth.userId;
    let approvedByName: string | null = null;

    if (auth.role !== "ADMIN" && auth.role !== "MANAGER") {
      if (!input.approverUsername?.trim() || !input.approverPassword) {
        throw new AppError(
          "Thao tác Đổi/Trả hàng cần Quản lý (MANAGER / ADMIN) nhập tài khoản & mật khẩu duyệt",
          403,
          "MANAGER_APPROVAL_REQUIRED",
        );
      }

      const approver = await prisma.user.findUnique({
        where: { username: input.approverUsername.trim() },
        select: {
          id: true,
          fullName: true,
          role: true,
          passwordHash: true,
          branchId: true,
        },
      });

      if (
        !approver ||
        (approver.role !== "ADMIN" && approver.role !== "MANAGER")
      ) {
        throw new AppError(
          "Tài khoản duyệt không hợp lệ hoặc không có quyền Quản lý",
          403,
          "INVALID_APPROVER",
        );
      }

      const validPassword = await bcrypt.compare(
        input.approverPassword,
        approver.passwordHash,
      );
      if (!validPassword) {
        throw new AppError(
          "Mật khẩu Quản lý duyệt không chính xác",
          401,
          "INVALID_APPROVER_PASSWORD",
        );
      }

      if (
        approver.role === "MANAGER" &&
        auth.userBranchId &&
        approver.branchId &&
        approver.branchId !== auth.userBranchId
      ) {
        throw new AppError(
          "Quản lý duyệt không thuộc chi nhánh hiện tại",
          403,
          "APPROVER_BRANCH_MISMATCH",
        );
      }

      approvedById = approver.id;
      approvedByName = approver.fullName;
    }

    const uniqueProductIds = new Set(input.items.map((i) => i.productId));
    if (uniqueProductIds.size !== input.items.length) {
      throw new AppError(
        "Không được chọn trùng cùng một sản phẩm trong một phiếu trả hàng",
        400,
        "DUPLICATE_RETURN_PRODUCT",
      );
    }

    return prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          orderCode: { equals: input.orderCode.trim(), mode: "insensitive" },
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          customer: {
            select: { id: true, name: true, phone: true, points: true },
          },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  sku: true,
                  name: true,
                  unit: true,
                  costPrice: true,
                },
              },
            },
          },
          returns: {
            include: { items: true },
          },
        },
      });

      if (!order) {
        throw new AppError(
          `Không tìm thấy hóa đơn "${input.orderCode}"`,
          404,
          "ORDER_NOT_FOUND",
        );
      }

      if (
        auth.role !== "ADMIN" &&
        auth.userBranchId &&
        order.branchId !== auth.userBranchId
      ) {
        throw new AppError(
          `Hóa đơn ${order.orderCode} thuộc chi nhánh ${order.branch.code}, bạn không có quyền hoàn trả`,
          403,
          "CROSS_BRANCH_FORBIDDEN",
        );
      }

      if (order.orderType !== "RETAIL") {
        throw new AppError(
          `Hóa đơn dịch vụ (${order.orderType}) không hỗ trợ trả hàng hóa`,
          400,
          "INVALID_ORDER_TYPE_FOR_RETURN",
        );
      }

      if (order.paymentStatus !== "PAID") {
        throw new AppError(
          `Chỉ được hoàn trả hóa đơn đã thanh toán (PAID)`,
          400,
          "ORDER_NOT_PAID",
        );
      }

      const orderItemMap = new Map(order.items.map((i) => [i.productId, i]));
      const previouslyReturnedMap = new Map<string, number>();

      let prevDiscountAllocated = 0;
      let prevPointsRefunded = 0;
      let prevPointsDeducted = 0;

      for (const prev of order.returns) {
        prevDiscountAllocated += Number(prev.discountAllocated);
        prevPointsRefunded += prev.pointsRefunded;
        prevPointsDeducted += prev.pointsDeducted;
        for (const it of prev.items) {
          previouslyReturnedMap.set(
            it.productId,
            (previouslyReturnedMap.get(it.productId) ?? 0) + it.quantity,
          );
        }
      }

      let grossAmount = 0;
      let totalQtyThisReturn = 0;

      for (const item of input.items) {
        const orderItem = orderItemMap.get(item.productId);
        if (!orderItem) {
          throw new AppError(
            "Sản phẩm trả không nằm trong hóa đơn gốc",
            400,
            "PRODUCT_NOT_IN_ORDER",
          );
        }

        const alreadyReturned = previouslyReturnedMap.get(item.productId) ?? 0;
        const returnableQty = orderItem.quantity - alreadyReturned;

        if (item.quantity > returnableQty) {
          throw new AppError(
            `Sản phẩm "${orderItem.product.name}" chỉ còn tối đa ${returnableQty} ${orderItem.product.unit} có thể trả`,
            400,
            "RETURN_QTY_EXCEEDED",
          );
        }

        grossAmount += Number(orderItem.unitPrice) * item.quantity;
        totalQtyThisReturn += item.quantity;
      }

      const totalPurchasedQty = order.items.reduce(
        (sum, i) => sum + i.quantity,
        0,
      );
      const totalPreviouslyReturnedQty = Array.from(
        previouslyReturnedMap.values(),
      ).reduce((sum, q) => sum + q, 0);
      const isFinalFullReturn =
        totalPreviouslyReturnedQty + totalQtyThisReturn === totalPurchasedQty;

      const orderSubtotal = order.items.reduce(
        (sum, i) => sum + Number(i.unitPrice) * i.quantity,
        0,
      );
      const orderDiscount = Number(order.discountAmount ?? 0);
      const remainingDiscount = Math.max(
        0,
        orderDiscount - prevDiscountAllocated,
      );

      const discountAllocated =
        orderDiscount <= 0 || orderSubtotal <= 0
          ? 0
          : isFinalFullReturn
            ? remainingDiscount
            : Math.min(
                remainingDiscount,
                Math.round(orderDiscount * (grossAmount / orderSubtotal)),
              );

      const refundAmount = Math.max(0, grossAmount - discountAllocated);

      // Tính toán hoàn/thu hồi điểm Loyalty
      let pointsRefunded = 0;
      let pointsDeducted = 0;

      if (order.customerId && order.customer) {
        const remainingPointsUsed = Math.max(
          0,
          order.pointsUsed - prevPointsRefunded,
        );
        const remainingPointsEarned = Math.max(
          0,
          order.pointsEarned - prevPointsDeducted,
        );

        if (remainingPointsUsed > 0 && orderSubtotal > 0) {
          pointsRefunded = isFinalFullReturn
            ? remainingPointsUsed
            : Math.min(
                remainingPointsUsed,
                Math.round(order.pointsUsed * (grossAmount / orderSubtotal)),
              );
        }

        if (remainingPointsEarned > 0) {
          const orderNetGoodsPaid = Math.max(
            1,
            Number(order.totalAmount) - Number(order.shippingFee),
          );
          pointsDeducted = isFinalFullReturn
            ? remainingPointsEarned
            : Math.min(
                remainingPointsEarned,
                Math.round(
                  order.pointsEarned * (refundAmount / orderNetGoodsPaid),
                ),
              );
        }

        const nextCustomerPoints = Math.max(
          0,
          order.customer.points + pointsRefunded - pointsDeducted,
        );

        if (nextCustomerPoints !== order.customer.points) {
          await tx.customer.update({
            where: { id: order.customer.id },
            data: { points: nextCustomerPoints },
          });
        }
      }

      // Hoàn tồn kho vào lô FEFO
      const returnItemsData: Array<{
        productId: string;
        batchId: string;
        quantity: number;
        unitPrice: number;
        unitCost: number;
      }> = [];
      const auditItems: Array<{
        productId: string;
        sku: string;
        productName: string;
        batchId: string;
        batchCode: string;
        quantity: number;
        unitPrice: number;
        unitCost: number;
      }> = [];

      for (const item of input.items) {
        const orderItem = orderItemMap.get(item.productId)!;

        let targetBatch = null;
        if (item.batchId) {
          targetBatch = await tx.productBatch.findUnique({
            where: { id: item.batchId },
          });
          if (!targetBatch || targetBatch.productId !== item.productId) {
            throw new AppError(
              `Lô hàng hoàn kho không hợp lệ cho "${orderItem.product.name}"`,
              400,
              "INVALID_RETURN_BATCH",
            );
          }
        } else {
          targetBatch = await tx.productBatch.findFirst({
            where: { productId: item.productId },
            orderBy: [{ expiryDate: "asc" }, { createdAt: "asc" }],
          });

          if (!targetBatch) {
            const fallbackCode = `RET-${order.orderCode}-${orderItem.product.sku}`;
            targetBatch = await tx.productBatch.upsert({
              where: { batchCode: fallbackCode },
              update: {},
              create: {
                productId: item.productId,
                batchCode: fallbackCode,
                costPrice: orderItem.costPrice ?? orderItem.product.costPrice,
              },
            });
          }
        }

        await tx.branchInventory.upsert({
          where: {
            branchId_batchId: {
              branchId: order.branchId,
              batchId: targetBatch.id,
            },
          },
          update: {
            quantity: { increment: item.quantity },
          },
          create: {
            branchId: order.branchId,
            batchId: targetBatch.id,
            quantity: item.quantity,
          },
        });

        const unitCost = Number(
          orderItem.costPrice ??
            targetBatch.costPrice ??
            orderItem.product.costPrice ??
            0,
        );

        returnItemsData.push({
          productId: item.productId,
          batchId: targetBatch.id,
          quantity: item.quantity,
          unitPrice: Number(orderItem.unitPrice),
          unitCost,
        });

        auditItems.push({
          productId: item.productId,
          sku: orderItem.product.sku,
          productName: orderItem.product.name,
          batchId: targetBatch.id,
          batchCode: targetBatch.batchCode,
          quantity: item.quantity,
          unitPrice: Number(orderItem.unitPrice),
          unitCost,
        });
      }

      const code = generateReturnCode(order.branch.code);

      const orderReturn = await tx.orderReturn.create({
        data: {
          code,
          orderId: order.id,
          branchId: order.branchId,
          staffId: auth.userId,
          approvedById,
          reason: input.reason.trim(),
          refundMethod: input.refundMethod,
          grossAmount,
          discountAllocated,
          refundAmount,
          pointsRefunded,
          pointsDeducted,
          items: {
            create: returnItemsData,
          },
        },
        include: {
          order: { select: { id: true, orderCode: true } },
          branch: { select: { id: true, code: true, name: true } },
          staff: { select: { id: true, fullName: true, role: true } },
          approvedBy: { select: { id: true, fullName: true, role: true } },
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unit: true },
              },
              batch: {
                select: { id: true, batchCode: true, expiryDate: true },
              },
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "ORDER_RETURN",
          entity: "OrderReturn",
          details: {
            returnId: orderReturn.id,
            code: orderReturn.code,
            orderId: order.id,
            orderCode: order.orderCode,
            branchId: order.branchId,
            branchCode: order.branch.code,
            approvedById,
            approvedByName: approvedByName ?? orderReturn.approvedBy.fullName,
            reason: orderReturn.reason,
            refundMethod: orderReturn.refundMethod,
            grossAmount,
            discountAllocated,
            refundAmount,
            pointsRefunded,
            pointsDeducted,
            items: auditItems,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return {
        ...orderReturn,
        grossAmount: Number(orderReturn.grossAmount),
        discountAllocated: Number(orderReturn.discountAllocated),
        refundAmount: Number(orderReturn.refundAmount),
        items: orderReturn.items.map((it) => ({
          ...it,
          unitPrice: Number(it.unitPrice),
          unitCost: Number(it.unitCost),
        })),
      };
    });
  },

  /**
   * Lịch sử phiếu Đổi / Trả hàng
   */
  async listOrderReturns(query: ListOrderReturnsQuery, auth: PosAuthContext) {
    const targetBranchId =
      auth.role === "ADMIN" || auth.role === "ACCOUNTANT"
        ? (query.branchId ?? undefined)
        : (auth.userBranchId ?? undefined);

    const rows = await prisma.orderReturn.findMany({
      where: targetBranchId ? { branchId: targetBranchId } : undefined,
      include: {
        order: { select: { id: true, orderCode: true } },
        branch: { select: { id: true, code: true, name: true } },
        staff: { select: { id: true, fullName: true, role: true } },
        approvedBy: { select: { id: true, fullName: true, role: true } },
        items: {
          include: {
            product: {
              select: { id: true, sku: true, name: true, unit: true },
            },
            batch: {
              select: { id: true, batchCode: true, expiryDate: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
    });

    return rows.map((r) => ({
      ...r,
      grossAmount: Number(r.grossAmount),
      discountAllocated: Number(r.discountAllocated),
      refundAmount: Number(r.refundAmount),
      items: r.items.map((it) => ({
        ...it,
        unitPrice: Number(it.unitPrice),
        unitCost: Number(it.unitCost),
      })),
    }));
  },
};
