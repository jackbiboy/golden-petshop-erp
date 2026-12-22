import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { requireRoles } from "../../middlewares/rbac.middleware";
import { adminController } from "./admin.controller";

const router = Router();

router.use(requireAuth, requireRoles("ADMIN"));

router.get("/my-ip", adminController.getMyIp);

router.get("/branches", adminController.listBranches);
router.patch("/branches/:id", adminController.updateBranch);

router.get("/users", adminController.listUsers);
router.post("/users", adminController.createUser);
router.patch("/users/:id", adminController.updateUser);
router.post("/users/:id/reset-device", adminController.resetUserDevice);

export default router;
