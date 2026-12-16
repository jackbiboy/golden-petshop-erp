import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { requireRoles } from "../../middlewares/rbac.middleware";
import { attendanceController } from "./attendance.controller";

const router = Router();

router.use(requireAuth);

// Lấy mã QR động 30 giây cho màn hình quầy
router.get(
  "/qr",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  attendanceController.getQr,
);

// Nhân viên quét QR để check-in
router.post("/check-in", attendanceController.checkIn);

// Xem lịch sử chấm công
router.get("/logs", attendanceController.listLogs);

export default router;
