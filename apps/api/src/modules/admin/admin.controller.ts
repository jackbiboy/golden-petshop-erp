import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import {
  createUserSchema,
  listUsersQuerySchema,
  updateBranchSchema,
  updateUserSchema,
} from "./admin.schema";
import { adminService } from "./admin.service";

function extractClientIp(req: Request): string | null {
  const raw = req.ip || req.socket.remoteAddress || "";
  const cleaned = raw
    .split(",")[0]
    .trim()
    .replace(/^::ffff:/, "");
  return cleaned || null;
}

export const adminController = {
  getMyIp: asyncHandler(async (req: Request, res: Response) => {
    res.json({
      success: true,
      data: { ip: extractClientIp(req) },
    });
  }),

  listBranches: asyncHandler(async (_req: Request, res: Response) => {
    const branches = await adminService.listBranches();
    res.json({
      success: true,
      data: branches,
    });
  }),

  updateBranch: asyncHandler(async (req: Request, res: Response) => {
    const branchId = String(req.params.id);
    const input = updateBranchSchema.parse(req.body);
    const branch = await adminService.updateBranch(
      branchId,
      input,
      req.user!.id,
      extractClientIp(req),
    );
    res.json({
      success: true,
      message: "Cập nhật thông tin chi nhánh thành công",
      data: branch,
    });
  }),

  listUsers: asyncHandler(async (req: Request, res: Response) => {
    const query = listUsersQuerySchema.parse(req.query);
    const users = await adminService.listUsers(query);
    res.json({
      success: true,
      data: users,
    });
  }),

  createUser: asyncHandler(async (req: Request, res: Response) => {
    const input = createUserSchema.parse(req.body);
    const user = await adminService.createUser(
      input,
      req.user!.id,
      extractClientIp(req),
    );
    res.status(201).json({
      success: true,
      message: `Đã tạo tài khoản @${user.username}`,
      data: user,
    });
  }),

  updateUser: asyncHandler(async (req: Request, res: Response) => {
    const targetUserId = String(req.params.id);
    const input = updateUserSchema.parse(req.body);
    const user = await adminService.updateUser(
      targetUserId,
      input,
      req.user!.id,
      extractClientIp(req),
    );
    res.json({
      success: true,
      message: `Đã cập nhật nhân viên ${user.fullName}`,
      data: user,
    });
  }),

  resetUserDevice: asyncHandler(async (req: Request, res: Response) => {
    const targetUserId = String(req.params.id);
    const user = await adminService.resetUserDevice(
      targetUserId,
      req.user!.id,
      extractClientIp(req),
    );
    res.json({
      success: true,
      message: `Đã gỡ khóa thiết bị chấm công của ${user.fullName}`,
      data: user,
    });
  }),
};
