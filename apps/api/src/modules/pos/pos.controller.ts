import type { Request, Response } from "express";
import { env } from "../../config/env";
import { AppError } from "../../utils/appError";
import { asyncHandler } from "../../utils/asyncHandler";
// import { createOrderSchema, vietqrWebhookSchema } from "./pos.schema";
import { createOrderSchema } from "./pos.schema";
import { posService } from "./pos.service";

export const posController = {
  createOrder: asyncHandler(async (req: Request, res: Response) => {
    const input = createOrderSchema.parse(req.body);
    const order = await posService.createOrder(input, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.status(201).json({
      success: true,
      message:
        order.paymentMethod === "VIETQR"
          ? "Đã tạo đơn hàng VietQR, đang chờ khách quét mã thanh toán"
          : "Thanh toán tiền mặt thành công",
      data: order,
    });
  }),

  // vietqrWebhook: asyncHandler(async (req: Request, res: Response) => {
  //   const secret = req.headers["x-webhook-secret"];
  //   if (secret !== env.VIETQR_WEBHOOK_SECRET) {
  //     throw new AppError(
  //       "Webhook secret không hợp lệ",
  //       401,
  //       "INVALID_WEBHOOK_SECRET",
  //     );
  //   }

  //   const input = vietqrWebhookSchema.parse(req.body);
  //   const result = await posService.handleVietqrWebhook(input, req.ip);

  //   res.json({
  //     success: true,
  //     message: result.alreadyPaid
  //       ? "Đơn hàng đã được xác nhận thanh toán trước đó"
  //       : "Xác nhận thanh toán VietQR thành công",
  //     data: result,
  //   });
  // }),

  listOrders: asyncHandler(async (req: Request, res: Response) => {
    const branchId =
      typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const orders = await posService.listOrders(
      {
        userId: req.user!.id,
        role: req.user!.role,
        userBranchId: req.user!.branchId,
      },
      branchId,
    );

    res.json({
      success: true,
      count: orders.length,
      data: orders,
    });
  }),
};
