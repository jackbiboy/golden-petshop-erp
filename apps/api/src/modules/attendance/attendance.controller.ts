import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { checkInSchema, getQrQuerySchema } from "./attendance.schema";
import { attendanceService } from "./attendance.service";

export const attendanceController = {
  getQr: asyncHandler(async (req: Request, res: Response) => {
    const query = getQrQuerySchema.parse(req.query);
    const data = await attendanceService.getDynamicQr(
      {
        userId: req.user!.id,
        fullName: req.user!.fullName,
        role: req.user!.role,
        userBranchId: req.user!.branchId,
      },
      query.branchId,
    );

    res.json({
      success: true,
      data,
    });
  }),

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

    res.status(201).json({
      success: true,
      message: `Chấm công thành công tại ${log.branch.name}`,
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
};
