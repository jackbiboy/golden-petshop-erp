import type { Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { getIO } from "../../socket";
import { AppError } from "../../utils/appError";
import type { CreateOrderInput, VietqrWebhookInput } from "./pos.schema";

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

const buildVietQrUrl = (orderCode: string, amount: number): string => {
  // Cấu hình tài khoản demo chuẩn VietQR (có thể đưa vào .env sau)
  const bankId = "MB";
  const accountNo = "0901234567";
  const accountName = encodeURIComponent("GOLDEN PETSHOP");
  const addInfo = encodeURIComponent(orderCode);
  return `https://img.vietqr.io/image/${bankId}-${accountNo}-compact2.png?amount=${Math.round(
    amount,
  )}&addInfo=${addInfo}&accountName=${accountName}`;
};

export const posService = {
  /**
   * Tạo đơn hàng POS: Tính giá server-side + Trừ kho FEFO chống âm + Ghi AuditLog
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

    // Gộp các dòng trùng productId trong giỏ hàng để trừ kho chính xác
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

      // Lấy thông tin sản phẩm từ DB (chỉ lấy sellPrice server-side)
      const productIds = Array.from(mergedItemsMap.keys());
      const products = await tx.product.findMany({
        where: { id: { in: productIds } },
        select: {
          id: true,
          sku: true,
          name: true,
          unit: true,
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
      }> = [];
      const batchDeductions: Array<{
        productId: string;
        sku: string;
        batchCode: string;
        expiryDate: Date | null;
        deductedQty: number;
      }> = [];

      // Trừ tồn kho từng sản phẩm theo FEFO (cận date trừ trước)
      for (const [productId, qtyNeeded] of mergedItemsMap.entries()) {
        const product = productMap.get(productId)!;
        const unitPrice = Number(product.sellPrice);
        subtotal += unitPrice * qtyNeeded;

        orderItemsData.push({
          productId,
          quantity: qtyNeeded,
          unitPrice,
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

          // Atomic guard chống âm kho khi nhiều quầy bán đồng thời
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
            batchCode: inv.batch.batchCode,
            expiryDate: inv.batch.expiryDate,
            deductedQty: deductQty,
          });

          remaining -= deductQty;
        }
      }

      const totalAmount = subtotal + input.shippingFee;
      const initialPaymentStatus =
        input.paymentMethod === "VIETQR" ? "PENDING" : "PAID";
      const orderCode = generateOrderCode(branch.code);

      const order = await tx.order.create({
        data: {
          orderCode,
          branchId: branch.id,
          staffId: auth.userId,
          customerId: input.customerId ?? null,
          totalAmount,
          shippingFee: input.shippingFee,
          shippingProvider: input.shippingProvider ?? null,
          paymentMethod: input.paymentMethod,
          paymentStatus: initialPaymentStatus,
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

      // Nếu thanh toán tiền mặt -> cộng điểm tích lũy ngay (1 điểm / 10.000đ)
      if (initialPaymentStatus === "PAID" && input.customerId) {
        const earnedPoints = Math.floor(totalAmount / 10000);
        if (earnedPoints > 0) {
          await tx.customer.update({
            where: { id: input.customerId },
            data: { points: { increment: earnedPoints } },
          });
        }
      }

      // Ghi AuditLog truy vết lô FEFO đã trừ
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
      shippingFee: Number(result.shippingFee),
      items: result.items.map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
      })),
      vietQrUrl:
        result.paymentMethod === "VIETQR"
          ? buildVietQrUrl(result.orderCode, Number(result.totalAmount))
          : null,
    };
  },

  /**
   * Giả lập Webhook VietQR: Cập nhật PAID (Idempotent) & Bắn Socket về đúng chi nhánh
   */
  async handleVietqrWebhook(input: VietqrWebhookInput, ipAddress?: string) {
    const webhookResult = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { orderCode: input.orderCode },
        include: {
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      if (!order) {
        throw new AppError(
          `Không tìm thấy đơn hàng ${input.orderCode}`,
          404,
          "ORDER_NOT_FOUND",
        );
      }

      if (order.paymentMethod !== "VIETQR") {
        throw new AppError(
          `Đơn hàng ${order.orderCode} không dùng phương thức VIETQR`,
          400,
          "INVALID_PAYMENT_METHOD",
        );
      }

      if (order.paymentStatus === "CANCELLED") {
        throw new AppError(
          `Đơn hàng ${order.orderCode} đã bị hủy`,
          400,
          "ORDER_CANCELLED",
        );
      }

      // Idempotency: Nếu đã PAID rồi thì trả về luôn, không cộng điểm lần 2
      if (order.paymentStatus === "PAID") {
        return {
          alreadyPaid: true,
          order,
        };
      }

      const orderTotal = Number(order.totalAmount);
      if (input.amount !== undefined && input.amount < orderTotal) {
        throw new AppError(
          `Số tiền chuyển khoản (${input.amount}) nhỏ hơn giá trị đơn hàng (${orderTotal})`,
          400,
          "INSUFFICIENT_PAYMENT_AMOUNT",
        );
      }

      // Atomic status transition: PENDING -> PAID
      const updated = await tx.order.updateMany({
        where: {
          id: order.id,
          paymentStatus: "PENDING",
        },
        data: {
          paymentStatus: "PAID",
        },
      });

      if (updated.count === 0) {
        return {
          alreadyPaid: true,
          order,
        };
      }

      // Cộng điểm khách hàng nếu có
      if (order.customerId) {
        const earnedPoints = Math.floor(orderTotal / 10000);
        if (earnedPoints > 0) {
          await tx.customer.update({
            where: { id: order.customerId },
            data: { points: { increment: earnedPoints } },
          });
        }
      }

      const transactionId = input.transactionId ?? `VQR-${Date.now()}`;

      await tx.auditLog.create({
        data: {
          userId: order.staffId,
          action: "VIETQR_PAYMENT_CONFIRMED",
          entity: "Order",
          details: {
            orderId: order.id,
            orderCode: order.orderCode,
            branchCode: order.branch.code,
            amount: input.amount ?? orderTotal,
            transactionId,
          },
          ipAddress: ipAddress ?? null,
        },
      });

      return {
        alreadyPaid: false,
        transactionId,
        order: { ...order, paymentStatus: "PAID" as const },
      };
    });

    // Chỉ bắn Socket.io SAU KHI Transaction DB đã commit thành công
    if (!webhookResult.alreadyPaid) {
      const payload = {
        orderId: webhookResult.order.id,
        orderCode: webhookResult.order.orderCode,
        branchCode: webhookResult.order.branch.code,
        totalAmount: Number(webhookResult.order.totalAmount),
        paymentStatus: "PAID",
        transactionId: webhookResult.transactionId,
        paidAt: new Date().toISOString(),
      };

      getIO()
        .to(`branch:${webhookResult.order.branch.code}`)
        .emit("pos:payment_success", payload);
      console.log(
        `💸 [Socket] Emitted pos:payment_success -> branch:${webhookResult.order.branch.code}`,
        payload.orderCode,
      );
    }

    return {
      orderCode: webhookResult.order.orderCode,
      paymentStatus: webhookResult.order.paymentStatus,
      alreadyPaid: webhookResult.alreadyPaid,
      totalAmount: Number(webhookResult.order.totalAmount),
      branchCode: webhookResult.order.branch.code,
    };
  },

  /**
   * Lấy danh sách đơn hàng gần đây (theo chi nhánh)
   */
  async listOrders(auth: PosAuthContext, branchId?: string) {
    const targetBranchId =
      auth.role === "ADMIN" || auth.role === "ACCOUNTANT"
        ? (branchId ?? undefined)
        : (auth.userBranchId ?? undefined);

    const orders = await prisma.order.findMany({
      where: targetBranchId ? { branchId: targetBranchId } : undefined,
      include: {
        branch: { select: { code: true, name: true } },
        staff: { select: { id: true, fullName: true } },
        items: {
          include: {
            product: { select: { sku: true, name: true, unit: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    return orders.map((o) => ({
      ...o,
      totalAmount: Number(o.totalAmount),
      shippingFee: Number(o.shippingFee),
      items: o.items.map((i) => ({ ...i, unitPrice: Number(i.unitPrice) })),
    }));
  },
};
