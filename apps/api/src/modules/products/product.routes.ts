import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { requireRoles } from "../../middlewares/rbac.middleware";
import { productController } from "./product.controller";

const router = Router();

router.use(requireAuth);

router.get("/", productController.search);
router.post(
  "/",
  requireRoles("ADMIN", "MANAGER"),
  productController.createProduct,
);

router.get("/alerts", productController.alerts);

router.get(
  "/stock-ins",
  requireRoles("ADMIN", "MANAGER", "ACCOUNTANT"),
  productController.listStockReceipts,
);
router.post(
  "/stock-ins",
  requireRoles("ADMIN", "MANAGER"),
  productController.createStockReceipt,
);

router.get(
  "/stocktakes",
  requireRoles("ADMIN", "MANAGER", "ACCOUNTANT"),
  productController.listStocktakes,
);
router.get(
  "/stocktakes/batches",
  requireRoles("ADMIN", "MANAGER"),
  productController.stocktakeBatches,
);
router.post(
  "/stocktakes",
  requireRoles("ADMIN", "MANAGER"),
  productController.createStocktake,
);

router.post(
  "/break-bulk",
  requireRoles("ADMIN", "MANAGER", "STAFF"),
  productController.breakBulk,
);

router.patch(
  "/:id",
  requireRoles("ADMIN", "MANAGER"),
  productController.updateProduct,
);

export default router;
