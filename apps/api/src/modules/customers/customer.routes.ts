import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { customerController } from "./customer.controller";

const router = Router();

router.use(requireAuth);

router.get("/lookup", customerController.lookup);
router.post("/", customerController.create);

export default router;
