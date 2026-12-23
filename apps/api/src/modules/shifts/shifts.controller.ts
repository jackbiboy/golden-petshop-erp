import type { Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { asyncHandler } from "../../utils/asyncHandler";
import {
  closeShiftSchema,
  listShiftsQuerySchema,
  openShiftSchema,
  shiftBranchQuerySchema,
  createCashTransactionSchema,
} from "./shifts.schema";
import { shiftsService } from "./shifts.service";

function getShiftAuth(req: Request) {
  if (!req.user) {
    throw new AppError("Chưa xác thực người dùng", 401, "UNAUTHORIZED");
  }
  return {
    userId: req.user.id,
    role: req.user.role,
    userBranchId: req.user.branchId,
    ipAddress: req.ip,
  };
}

export const shiftsController = {
  getCurrent: asyncHandler(async (req: Request, res: Response) => {
    const auth = getShiftAuth(req);
    const { branchId } = shiftBranchQuerySchema.parse(req.query);
    const data = await shiftsService.getCurrentShift(auth, branchId);

    res.json({
      success: true,
      data,
    });
  }),

  open: asyncHandler(async (req: Request, res: Response) => {
    const auth = getShiftAuth(req);
    const input = openShiftSchema.parse(req.body);
    const shift = await shiftsService.openShift(input, auth);

    res.status(201).json({
      success: true,
      message: `Đã mở ca ${shift.code} thành công`,
      data: { shift },
    });
  }),

  close: asyncHandler(async (req: Request, res: Response) => {
    const auth = getShiftAuth(req);
    const shiftId = String(req.params.id || "").trim();
    if (!shiftId) {
      throw new AppError("Thiếu mã ca làm việc", 400, "SHIFT_ID_REQUIRED");
    }

    const input = closeShiftSchema.parse(req.body);
    const shift = await shiftsService.closeShift(shiftId, input, auth);

    res.json({
      success: true,
      message: `Đã chốt ca ${shift.code} thành công`,
      data: { shift },
    });
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const auth = getShiftAuth(req);
    const query = listShiftsQuerySchema.parse(req.query);
    const shifts = await shiftsService.listShifts(query, auth);

    res.json({
      success: true,
      data: { shifts },
    });
  }),

  addTransaction: asyncHandler(async (req: Request, res: Response) => {
    const auth = getShiftAuth(req);
    const shiftId = String(req.params.id || "").trim();
    if (!shiftId) {
      throw new AppError("Thiếu mã ca làm việc", 400, "SHIFT_ID_REQUIRED");
    }

    const input = createCashTransactionSchema.parse(req.body);
    const transaction = await shiftsService.addCashTransaction(
      shiftId,
      input,
      auth,
    );

    res.status(201).json({
      success: true,
      message:
        transaction.type === "CASH_IN"
          ? `Đã lập phiếu thu két ${transaction.code}`
          : `Đã lập phiếu chi két ${transaction.code}`,
      data: { transaction },
    });
  }),
};
