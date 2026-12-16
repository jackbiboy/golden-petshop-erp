import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { requireRoles } from "../../middlewares/rbac.middleware";
import { productController } from "./product.controller";

const router = Router();

// Tất cả API sản phẩm đều bắt buộc đăng nhập
router.use(requireAuth);

// Tìm kiếm sản phẩm (không dấu / barcode / SKU)
router.get("/", productController.search);

// Xả bao 10kg -> túi 1kg (Chặn ACCOUNTANT chỉ xem số liệu, cho phép ADMIN, MANAGER, STAFF)
router.post(
  "/break-bulk",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  productController.breakBulk,
);

export default router;
