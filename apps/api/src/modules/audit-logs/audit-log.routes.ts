import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { requireRoles } from "../../middlewares/rbac.middleware";
import { auditLogController } from "./audit-log.controller";

const router = Router();

router.use(requireAuth);
router.use(requireRoles("ADMIN", "ACCOUNTANT"));

router.get("/", auditLogController.list);

export default router;
