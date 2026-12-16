import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { authController } from "./auth.controller";

const router = Router();

router.post("/login", authController.login);
router.post("/logout", authController.logout);
router.get("/me", requireAuth, authController.me);

export default router;
