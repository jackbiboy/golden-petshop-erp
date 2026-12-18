import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../utils/service-helpers";

import {
  addHotelCareLog,
  checkHotelAvailability,
  checkInHotelBooking,
  checkOutHotelBooking,
  confirmHotelDeposit,
  confirmHotelPayment,
  createHotelBooking,
  createHotelDepositQr,
  createHotelRoom,
  getHotelBookings,
  getHotelRoomsOverview,
} from "./hotel.controller";

const router = Router();

router.use(requireAuth);

router.get("/rooms", getHotelRoomsOverview);
router.post("/rooms", allowRoles(["ADMIN", "MANAGER"]), createHotelRoom);

router.get("/availability", checkHotelAvailability);
router.get("/bookings", getHotelBookings);
router.post("/bookings", createHotelBooking);
router.post("/bookings/:id/check-in", checkInHotelBooking);
router.post("/bookings/:id/care-logs", addHotelCareLog);
router.post("/bookings/:id/deposit-qr", createHotelDepositQr);
router.post("/bookings/:id/confirm-deposit", confirmHotelDeposit);
router.post("/bookings/:id/check-out", checkOutHotelBooking);
router.post("/bookings/:id/confirm-payment", confirmHotelPayment);

export default router;
