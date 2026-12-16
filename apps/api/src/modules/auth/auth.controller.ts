import type { CookieOptions, Request, Response } from "express";
import { env } from "../../config/env";
import { AUTH_COOKIE_NAME } from "../../middlewares/auth.middleware";
import { asyncHandler } from "../../utils/asyncHandler";
import { loginSchema } from "./auth.schema";
import { authService } from "./auth.service";

const getCookieOptions = (): CookieOptions => {
  const isProd = env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 ngày
  };
};

export const authController = {
  login: asyncHandler(async (req: Request, res: Response) => {
    const validatedData = loginSchema.parse(req.body);
    const { token, user } = await authService.login(validatedData);

    res.cookie(AUTH_COOKIE_NAME, token, getCookieOptions());

    res.json({
      success: true,
      message: "Đăng nhập thành công",
      data: { user },
    });
  }),

  logout: asyncHandler(async (_req: Request, res: Response) => {
    const { maxAge: _maxAge, ...clearOptions } = getCookieOptions();
    res.clearCookie(AUTH_COOKIE_NAME, clearOptions);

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
};
