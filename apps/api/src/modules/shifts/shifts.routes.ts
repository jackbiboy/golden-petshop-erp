import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { Role } from "@prisma/client";
import { requireAuth } from "../../middlewares/auth.middleware";
import { AppError } from "../../utils/appError";
import { shiftsController } from "./shifts.controller";

const router = Router();

const requireShiftCashierRole = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const allowed: Role[] = ["ADMIN", "MANAGER", "STAFF"];
  if (!req.user || !allowed.includes(req.user.role)) {
    return next(
      new AppError(
        "Chỉ Thu ngân, Quản lý hoặc Quản trị viên mới được mở/chốt ca",
        403,
        "FORBIDDEN",
      ),
    );
  }
  return next();
};

router.use(requireAuth);

router.get("/current", shiftsController.getCurrent);
router.get("/", shiftsController.list);
router.post("/open", requireShiftCashierRole, shiftsController.open);
router.post("/:id/close", requireShiftCashierRole, shiftsController.close);
router.post(
  "/:id/transactions",
  requireShiftCashierRole,
  shiftsController.addTransaction,
);

export default router;
