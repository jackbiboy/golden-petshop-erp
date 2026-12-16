import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { AppError } from "../utils/appError";
import { env } from "../config/env";

export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  // 1. Lỗi nghiệp vụ chủ động throw (AppError)
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.message,
    });
    return;
  }

  // 2. Lỗi Validate dữ liệu đầu vào (Zod v4 dùng .issues)
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: "Dữ liệu đầu vào không hợp lệ",
      errors: err.issues.map((e) => ({
        field: e.path.join("."),
        message: e.message,
      })),
    });
    return;
  }

  // 3. Lỗi Database Prisma phổ biến
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      res.status(409).json({
        success: false,
        code: "DUPLICATE_ENTRY",
        message: "Dữ liệu đã tồn tại trong hệ thống (trùng khóa duy nhất)",
      });
      return;
    }

    if (err.code === "P2025") {
      res.status(404).json({
        success: false,
        code: "RECORD_NOT_FOUND",
        message: "Không tìm thấy bản ghi yêu cầu",
      });
      return;
    }
  }

  // 3.5. Lỗi Client gửi JSON sai cú pháp
  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({
      success: false,
      code: "INVALID_JSON",
      message: "Định dạng JSON trong request body không hợp lệ",
    });
    return;
  }

  // 4. Lỗi hệ thống không mong muốn
  console.error("🔥 Unhandled Error:", err);
  res.status(500).json({
    success: false,
    code: "INTERNAL_SERVER_ERROR",
    message:
      env.NODE_ENV === "development" && err instanceof Error
        ? err.message
        : "Đã xảy ra lỗi hệ thống, vui lòng thử lại sau",
  });
};
