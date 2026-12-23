import type { Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { asyncHandler } from "../../utils/asyncHandler";
import { emitBranchSocket } from "../../utils/service-helpers";
import {
  cancelPendingOrderSchema,
  createOrderReturnSchema,
  createOrderSchema,
  listOrderReturnsQuerySchema,
  listOrdersQuerySchema,
  lookupOrderQuerySchema,
  switchOrderPaymentSchema,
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
    const query = listOrdersQuerySchema.parse(req.query);
    const result = await posService.listOrders(query, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
    });

    res.json({
      success: true,
      count: result.items.length,
      data: result.items,
      meta: result.meta,
    });
  }),

  cancelPendingOrder: asyncHandler(async (req: Request, res: Response) => {
    const orderId = String(req.params.id || "").trim();
    if (!orderId) {
      throw new AppError("Thiếu mã đơn hàng", 400, "ORDER_ID_REQUIRED");
    }

    const input = cancelPendingOrderSchema.parse(req.body);
    const order = await posService.cancelPendingOrder(orderId, input, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      message: `Đã hủy đơn ${order.orderCode} và hoàn tồn kho FEFO thành công`,
      data: order,
    });
  }),

  switchOrderPayment: asyncHandler(async (req: Request, res: Response) => {
    const orderId = String(req.params.id || "").trim();
    if (!orderId) {
      throw new AppError("Thiếu mã đơn hàng", 400, "ORDER_ID_REQUIRED");
    }

    const input = switchOrderPaymentSchema.parse(req.body);
    const result = await posService.switchOrderPayment(orderId, input, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    emitBranchSocket(req, result.branchCode, "pos:payment_success", {
      orderId: result.order.id,
      orderCode: result.order.orderCode,
      branchCode: result.branchCode,
      totalAmount: result.order.totalAmount,
      paymentStatus: "PAID",
      paymentMethod: result.order.paymentMethod,
      orderType: result.order.orderType,
      transactionId: `MANUAL-${result.order.paymentMethod}-${result.order.orderCode}`,
      paidAt: result.paidAtIso,
    });

    if (result.order.orderType === "SPA" && result.updatedSpaId) {
      emitBranchSocket(req, result.branchCode, "spa:updated", {
        appointmentId: result.updatedSpaId,
        orderId: result.order.id,
        status: "PAID",
      });
    } else if (result.order.orderType === "HOTEL" && result.updatedHotelId) {
      emitBranchSocket(req, result.branchCode, "hotel:updated", {
        bookingId: result.updatedHotelId,
        orderId: result.order.id,
        paymentStatus: "PAID",
      });
    }

    res.json({
      success: true,
      message: `Đã thu tiền đơn ${result.order.orderCode} (${result.order.paymentMethod}) thành công`,
      data: result.order,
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
