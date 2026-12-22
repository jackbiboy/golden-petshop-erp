import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import type { ChangePasswordInput, LoginInput } from "./auth.schema";

export const authService = {
  async login(input: LoginInput) {
    const user = await prisma.user.findUnique({
      where: { username: input.username },
      include: {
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
        "Tên đăng nhập hoặc mật khẩu không chính xác",
        401,
        "INVALID_CREDENTIALS",
      );
    }

    const isPasswordValid = await bcrypt.compare(
      input.password,
      user.passwordHash,
    );
    if (!isPasswordValid) {
      throw new AppError(
        "Tên đăng nhập hoặc mật khẩu không chính xác",
        401,
        "INVALID_CREDENTIALS",
      );
    }

    const token = jwt.sign(
      {
        sub: user.id,
        role: user.role,
      },
      env.JWT_SECRET,
      {
        expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
      },
    );

    return {
      token,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        branchId: user.branchId,
        branch: user.branch,
      },
    };
  },

  async changePassword(
    userId: string,
    input: ChangePasswordInput,
    ipAddress?: string,
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        fullName: true,
        passwordHash: true,
      },
    });

    if (!user) {
      throw new AppError("Không tìm thấy tài khoản", 404, "USER_NOT_FOUND");
    }

    const isCurrentValid = await bcrypt.compare(
      input.currentPassword,
      user.passwordHash,
    );
    if (!isCurrentValid) {
      throw new AppError(
        "Mật khẩu hiện tại không chính xác",
        400,
        "INVALID_CURRENT_PASSWORD",
      );
    }

    const newPasswordHash = await bcrypt.hash(input.newPassword, 10);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: newPasswordHash },
      });

      await tx.auditLog.create({
        data: {
          userId: user.id,
          action: "CHANGE_OWN_PASSWORD",
          entity: "User",
          details: {
            userId: user.id,
            username: user.username,
            fullName: user.fullName,
          },
          ipAddress: ipAddress ?? null,
        },
      });
    });

    return { changed: true };
  },
};
