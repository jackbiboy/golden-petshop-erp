import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../utils/service-helpers";
import { z } from "zod";
import { prisma } from "../../config/prisma";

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

const updateHotelRoomSchema = z
  .object({
    name: z.string().trim().min(1, "Tên/Mã phòng không được để trống"),
    roomType: z
      .enum(["STANDARD_DOG", "VIP_DOG", "STANDARD_CAT", "VIP_CAT"])
      .optional(),
    type: z
      .enum(["STANDARD_DOG", "VIP_DOG", "STANDARD_CAT", "VIP_CAT"])
      .optional(),
    pricePerNight: z.coerce.number().positive("Giá phòng phải > 0"),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Boolean(d.roomType || d.type), {
    message: "Vui lòng chọn loại phòng",
    path: ["roomType"],
  });

router.use(requireAuth);
router.patch(
  "/rooms/:id",
  requireAuth,
  allowRoles(["ADMIN", "MANAGER"]),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const parsed = updateHotelRoomSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Dữ liệu phòng Hotel không hợp lệ",
          errors: parsed.error.issues,
        });
      }

      const existing = await prisma.hotelRoom.findUnique({ where: { id } });
      if (!existing) {
        return res
          .status(404)
          .json({ success: false, message: "Không tìm thấy phòng" });
      }

      const updated = await prisma.hotelRoom.update({
        where: { id },
        data: {
          name: parsed.data.name,
          roomType: (parsed.data.roomType ?? parsed.data.type)!,
          pricePerNight: parsed.data.pricePerNight,
          ...(typeof parsed.data.isActive === "boolean"
            ? { isActive: parsed.data.isActive }
            : {}),
        },
      });

      return res.json({
        success: true,
        message: "Cập nhật phòng Hotel thành công",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  },
);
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
