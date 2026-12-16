import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { requireRoles } from "../../middlewares/rbac.middleware";
import { posController } from "./pos.controller";

const router = Router();

// Webhook từ ngân hàng / giả lập VietQR (xác thực qua x-webhook-secret, không dùng Cookie)
router.post("/vietqr-webhook", posController.vietqrWebhook);

// Các API POS của nhân viên phải đăng nhập
router.use(requireAuth);

router.get("/orders", posController.listOrders);
router.post(
  "/orders",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  posController.createOrder,
);

export default router;
