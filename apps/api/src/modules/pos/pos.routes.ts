import crypto from "node:crypto";
import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { getWebhookSecret, isProd } from "../../config/security";
import { requireAuth } from "../../middlewares/auth.middleware";
import { requireRoles } from "../../middlewares/rbac.middleware";
import { calculateEarnedPoints } from "../../utils/loyalty";
import { emitBranchSocket } from "../../utils/service-helpers";
import { posController } from "./pos.controller";

const router = Router();

const vietQrWebhookSchema = z.object({
  orderId: z.string().min(1).optional(),
  orderCode: z.string().min(1).optional(),
  amount: z.coerce.number().positive(),
  transactionId: z.string().optional(),
  transactionRef: z.string().optional(),
});

function isValidWebhookSecret(req: Request): boolean {
  const expected = getWebhookSecret();

  if (!expected) {
    if (isProd) return false;
    console.warn(
      "[WARN] VIETQR_WEBHOOK_SECRET chưa cấu hình — đang cho phép bypass ở môi trường dev.",
    );
    return true;
  }

  const headerSecret =
    req.header("x-webhook-secret") ||
    req.header("authorization")?.replace(/^Bearer\s+/i, "") ||
    "";

  const a = Buffer.from(headerSecret);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

router.post("/vietqr-webhook", async (req, res, next) => {
  try {
    if (!isValidWebhookSecret(req)) {
      return res.status(401).json({
        success: false,
        message: "Webhook signature không hợp lệ",
      });
    }

    const parsed = vietQrWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Payload webhook không hợp lệ",
        errors: parsed.error.issues,
      });
    }

    const { orderId, orderCode, amount, transactionId, transactionRef } =
      parsed.data;
    if (!orderId && !orderCode) {
      return res.status(400).json({
        success: false,
        message: "Thiếu orderId hoặc orderCode để đối soát đơn hàng",
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: orderId ? { id: orderId } : { orderCode },
        include: {
          branch: { select: { code: true } },
        },
      });

      if (!order) {
        return { kind: "NOT_FOUND" as const };
      }

      if (order.paymentStatus === "PAID") {
        return {
          kind: "ALREADY_PAID" as const,
          order,
        };
      }

      if (order.paymentStatus === "CANCELLED") {
        return { kind: "CANCELLED" as const };
      }

      const orderTotal = Number(order.totalAmount ?? 0);
      if (amount < orderTotal) {
        return { kind: "UNDERPAID" as const, orderTotal };
      }

      const pointsEarned =
        order.customerId && orderTotal > 0
          ? calculateEarnedPoints(orderTotal)
          : 0;

      // Atomic transition PENDING -> PAID chống race condition webhook retry đồng thời
      const transitioned = await tx.order.updateMany({
        where: {
          id: order.id,
          paymentStatus: "PENDING",
        },
        data: {
          paymentStatus: "PAID",
          paymentMethod: "VIETQR",
          pointsEarned,
          paidAt: new Date(),
        },
      });

      if (transitioned.count === 0) {
        return {
          kind: "ALREADY_PAID" as const,
          order,
        };
      }

      const updatedOrder = {
        ...order,
        paymentStatus: "PAID" as const,
        paymentMethod: "VIETQR" as const,
        pointsEarned,
      };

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

      return {
        kind: "SUCCESS" as const,
        order: updatedOrder,
        branchCode: order.branch.code,
        pointsEarned,
        updatedSpaId,
        updatedHotelId,
      };
    });

    if (result.kind === "NOT_FOUND") {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy đơn hàng" });
    }
    if (result.kind === "CANCELLED") {
      return res
        .status(409)
        .json({ success: false, message: "Đơn hàng đã bị hủy" });
    }
    if (result.kind === "UNDERPAID") {
      return res.status(400).json({
        success: false,
        message: `Số tiền thanh toán chưa đủ (cần tối thiểu ${result.orderTotal.toLocaleString("vi-VN")}đ)`,
      });
    }
    if (result.kind === "ALREADY_PAID") {
      return res.json({
        success: true,
        message: "Đơn hàng đã được ghi nhận thanh toán trước đó (idempotent)",
        data: { orderId: result.order.id, alreadyPaid: true },
      });
    }

    emitBranchSocket(req, result.branchCode, "pos:payment_success", {
      orderId: result.order.id,
      orderCode: result.order.orderCode,
      branchCode: result.branchCode,
      totalAmount: Number(result.order.totalAmount),
      paymentStatus: "PAID",
      orderType: result.order.orderType,
      transactionId:
        transactionId || transactionRef || `VIETQR-${result.order.orderCode}`,
      paidAt: new Date().toISOString(),
    });

    if (result.order.orderType === "SPA") {
      emitBranchSocket(req, result.branchCode, "spa:updated", {
        appointmentId: result.updatedSpaId,
        orderId: result.order.id,
        status: "PAID",
      });
    } else if (result.order.orderType === "HOTEL") {
      emitBranchSocket(req, result.branchCode, "hotel:updated", {
        bookingId: result.updatedHotelId,
        orderId: result.order.id,
        paymentStatus: "PAID",
      });
    }

    return res.json({
      success: true,
      message: "Xác nhận thanh toán VietQR thành công",
      data: {
        orderId: result.order.id,
        orderType: result.order.orderType,
        pointsEarned: result.pointsEarned,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.use(requireAuth);

router.get("/orders", posController.listOrders);
router.get(
  "/orders/lookup",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  posController.lookupOrder,
);
router.post(
  "/orders",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  posController.createOrder,
);
router.post(
  "/orders/:id/cancel",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  posController.cancelPendingOrder,
);
router.post(
  "/orders/:id/switch-payment",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  posController.switchOrderPayment,
);

router.get(
  "/returns",
  requireRoles("ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"),
  posController.listOrderReturns,
);
router.post(
  "/returns",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  posController.createOrderReturn,
);

export default router;
