import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { checkInSchema } from "./attendance.schema";
import { attendanceService } from "./attendance.service";

export const attendanceController = {
  checkIn: asyncHandler(async (req: Request, res: Response) => {
    const input = checkInSchema.parse(req.body);
    const rawIp =
      (typeof req.headers["x-forwarded-for"] === "string"
        ? req.headers["x-forwarded-for"]
        : undefined) ??
      req.ip ??
      req.socket.remoteAddress ??
      "";

    const log = await attendanceService.checkIn(
      input,
      {
        userId: req.user!.id,
        fullName: req.user!.fullName,
        role: req.user!.role,
        userBranchId: req.user!.branchId,
      },
      rawIp,
    );

    const actionText =
      log.type === "CHECK_OUT" ? "Tan ca (lượt mới nhất)" : "Vào ca";

    res.status(201).json({
      success: true,
      message: `Đã ghi nhận chấm công ${actionText} lúc ${new Date(
        log.checkInTime,
      ).toLocaleTimeString("vi-VN")}`,
      data: log,
    });
  }),

  listLogs: asyncHandler(async (req: Request, res: Response) => {
    const branchId =
      typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const logs = await attendanceService.listLogs(
      {
        userId: req.user!.id,
        fullName: req.user!.fullName,
        role: req.user!.role,
        userBranchId: req.user!.branchId,
      },
      branchId,
    );

    res.json({
      success: true,
      count: logs.length,
      data: logs,
    });
  }),

  resetDevice: asyncHandler(async (req: Request, res: Response) => {
    const userId = String(req.params.userId || "");
    const result = await attendanceService.resetTrustedDevice(userId, {
      userId: req.user!.id,
      fullName: req.user!.fullName,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
    });

    res.json({
      success: true,
      message: result.message,
      data: result,
    });
  }),
};
