import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import {
  createOrderReturnSchema,
  createOrderSchema,
  listOrderReturnsQuerySchema,
  lookupOrderQuerySchema,
} from "./pos.schema";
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
          : "Thanh toán thành công",
      data: order,
    });
  }),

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

  lookupOrder: asyncHandler(async (req: Request, res: Response) => {
    const query = lookupOrderQuerySchema.parse(req.query);
    const data = await posService.lookupOrderForReturn(query.orderCode, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      data,
    });
  }),

  createOrderReturn: asyncHandler(async (req: Request, res: Response) => {
    const input = createOrderReturnSchema.parse(req.body);
    const data = await posService.createOrderReturn(input, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.status(201).json({
      success: true,
      message: `Đã lập phiếu hoàn trả ${data.code} (${data.refundAmount.toLocaleString("vi-VN")}đ)`,
      data,
    });
  }),

  listOrderReturns: asyncHandler(async (req: Request, res: Response) => {
    const query = listOrderReturnsQuerySchema.parse(req.query);
    const data = await posService.listOrderReturns(query, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
    });

    res.json({
      success: true,
      count: data.length,
      data,
    });
  }),
};
