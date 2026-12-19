import type { Prisma } from "@prisma/client";
import { AppError } from "./appError";

export const LOYALTY_POINT_VALUE_VND = 1000;
export const LOYALTY_EARN_DIVISOR_VND = 10000;

export function calculateEarnedPoints(paidAmountVnd: number): number {
  if (paidAmountVnd <= 0) return 0;
  return Math.floor(paidAmountVnd / LOYALTY_EARN_DIVISOR_VND);
}

export async function redeemCustomerPointsAtomic(
  tx: Prisma.TransactionClient,
  params: {
    customerId: string | null | undefined;
    pointsToUse: number;
    maxRedeemableAmountVnd: number;
  },
): Promise<{ pointsUsed: number; discountAmount: number }> {
  const requested = Math.floor(params.pointsToUse || 0);
  if (requested <= 0) {
    return { pointsUsed: 0, discountAmount: 0 };
  }

  if (!params.customerId) {
    throw new AppError(
      "Vui lòng chọn khách hàng trước khi sử dụng điểm tích lũy",
      400,
      "CUSTOMER_REQUIRED_FOR_POINTS",
    );
  }

  const maxPointsByAmount = Math.floor(
    Math.max(0, params.maxRedeemableAmountVnd) / LOYALTY_POINT_VALUE_VND,
  );
  if (requested > maxPointsByAmount) {
    throw new AppError(
      `Số điểm quy đổi tối đa cho đơn này là ${maxPointsByAmount} điểm (${(
        maxPointsByAmount * LOYALTY_POINT_VALUE_VND
      ).toLocaleString("vi-VN")}đ)`,
      400,
      "POINTS_EXCEED_ORDER_TOTAL",
    );
  }

  const updated = await tx.customer.updateMany({
    where: {
      id: params.customerId,
      points: { gte: requested },
    },
    data: {
      points: { decrement: requested },
    },
  });

  if (updated.count === 0) {
    throw new AppError(
      "Khách hàng không đủ điểm tích lũy để quy đổi",
      400,
      "INSUFFICIENT_POINTS",
    );
  }

  return {
    pointsUsed: requested,
    discountAmount: requested * LOYALTY_POINT_VALUE_VND,
  };
}
