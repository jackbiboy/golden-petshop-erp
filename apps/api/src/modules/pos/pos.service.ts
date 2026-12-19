import type { Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  calculateEarnedPoints,
  redeemCustomerPointsAtomic,
} from "../../utils/loyalty";
import type { CreateOrderInput } from "./pos.schema";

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
   * Tạo đơn hàng POS: Tính giá server-side + Trừ kho FEFO + Đổi điểm Loyalty atomic + AuditLog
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

      // Quy đổi điểm Loyalty (atomic chống âm điểm) — chỉ trừ trên tiền hàng (subtotal)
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
      discountAmount: Number(o.discountAmount),
      shippingFee: Number(o.shippingFee),
      items: o.items.map((i) => ({ ...i, unitPrice: Number(i.unitPrice) })),
    }));
  },
};
