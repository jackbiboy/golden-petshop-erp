import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { AppError } from "../utils/appError";
import { asyncHandler } from "../utils/asyncHandler";

export const AUTH_COOKIE_NAME = "gp_access_token";

interface JwtPayload {
  sub: string;
  role: string;
}

export const requireAuth = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;

    if (!token) {
      throw new AppError(
        "Bạn chưa đăng nhập hoặc phiên đã hết hạn",
        401,
        "UNAUTHORIZED",
      );
    }

    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    } catch {
      throw new AppError(
        "Token không hợp lệ hoặc đã hết hạn",
        401,
        "INVALID_TOKEN",
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        username: true,
        fullName: true,
        role: true,
        branchId: true,
        branch: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError(
        "Tài khoản không tồn tại trong hệ thống",
        401,
        "UNAUTHORIZED",
      );
    }

    req.user = {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      branchId: user.branchId,
      branch: user.branch,
    };

    next();
  },
);
