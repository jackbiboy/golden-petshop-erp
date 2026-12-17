import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { attendanceController } from "./attendance.controller";

const router = Router();

router.use(requireAuth);

router.post("/check-in", attendanceController.checkIn);
router.get("/logs", attendanceController.listLogs);
router.post("/reset-device/:userId", attendanceController.resetDevice);

export default router;
