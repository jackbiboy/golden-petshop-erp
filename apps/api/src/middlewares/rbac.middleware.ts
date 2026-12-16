import type { NextFunction, Request, Response } from "express";
import type { Role } from "@prisma/client";
import { AppError } from "../utils/appError";

export const requireRoles = (...allowedRoles: Role[]) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new AppError("Yêu cầu xác thực danh tính", 401, "UNAUTHORIZED");
    }

    if (!allowedRoles.includes(req.user.role)) {
      throw new AppError(
        `Quyền ${req.user.role} không được phép thực hiện thao tác này`,
        403,
        "FORBIDDEN",
      );
    }

    next();
  };
};
