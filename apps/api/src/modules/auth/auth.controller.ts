import type { Request, Response } from "express";
import { getAuthCookieOptions } from "../../config/security";
import { AUTH_COOKIE_NAME } from "../../middlewares/auth.middleware";
import { AppError } from "../../utils/appError";
import { asyncHandler } from "../../utils/asyncHandler";
import { changePasswordSchema, loginSchema } from "./auth.schema";
import { authService } from "./auth.service";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const authController = {
  login: asyncHandler(async (req: Request, res: Response) => {
    const validatedData = loginSchema.parse(req.body);
    const { token, user } = await authService.login(validatedData);

    res.cookie(AUTH_COOKIE_NAME, token, {
      ...getAuthCookieOptions(),
      maxAge: SEVEN_DAYS_MS,
    });

    res.json({
      success: true,
      message: "Đăng nhập thành công",
      data: { user, token },
    });
  }),

  logout: asyncHandler(async (_req: Request, res: Response) => {
    res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());

    res.json({
      success: true,
      message: "Đăng xuất thành công",
    });
  }),

  me: asyncHandler(async (req: Request, res: Response) => {
    res.json({
      success: true,
      data: { user: req.user },
    });
  }),

  changePassword: asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) {
      throw new AppError("Chưa xác thực người dùng", 401, "UNAUTHORIZED");
    }

    const validatedData = changePasswordSchema.parse(req.body);
    await authService.changePassword(req.user.id, validatedData, req.ip);

    res.json({
      success: true,
      message: "Đổi mật khẩu thành công",
    });
  }),
};
