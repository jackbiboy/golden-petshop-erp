import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../utils/service-helpers";

import {
  checkSpaAvailability,
  checkoutSpaAppointment,
  confirmSpaDeposit,
  confirmSpaPayment,
  createSpaAppointment,
  createSpaDepositQr,
  createSpaService,
  getSpaAppointments,
  getSpaMeta,
  updateSpaAppointmentStatus,
} from "./spa.controller";

const router = Router();

router.use(requireAuth);

router.get("/meta", getSpaMeta);
router.get("/availability", checkSpaAvailability);
router.get("/appointments", getSpaAppointments);
router.post("/appointments", createSpaAppointment);
router.patch("/appointments/:id/status", updateSpaAppointmentStatus);
router.post("/appointments/:id/deposit-qr", createSpaDepositQr);
router.post("/appointments/:id/confirm-deposit", confirmSpaDeposit);
router.post("/appointments/:id/checkout", checkoutSpaAppointment);
router.post("/appointments/:id/confirm-payment", confirmSpaPayment);

router.post("/services", allowRoles(["ADMIN", "MANAGER"]), createSpaService);

export default router;
