import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { allowRoles } from "../../utils/service-helpers";
import { z } from "zod";
import { prisma } from "../../config/prisma";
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
const spaTierInputSchema = z.object({
  species: z.enum(["DOG", "CAT", "ALL", "OTHER"]).default("DOG"),
  minWeight: z.coerce.number().min(0),
  maxWeight: z.coerce.number().positive(),
  price: z.coerce.number().nonnegative(),
});

const updateSpaServiceSchema = z.object({
  name: z.string().trim().min(2, "Tên dịch vụ tối thiểu 2 ký tự"),
  description: z.string().trim().optional().nullable(),
  durationMinutes: z.coerce.number().int().min(15).max(480).optional(),
  durationMins: z.coerce.number().int().min(15).max(480).optional(),
  isActive: z.boolean().optional(),
  tiers: z
    .array(spaTierInputSchema)
    .min(1, "Cần ít nhất 1 bậc giá theo cân nặng"),
});

router.patch(
  "/services/:id",
  requireAuth,
  allowRoles(["ADMIN", "MANAGER"]),
  async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const parsed = updateSpaServiceSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Dữ liệu dịch vụ Spa không hợp lệ",
          errors: parsed.error.issues,
        });
      }

      const {
        name,
        description,
        durationMinutes,
        durationMins,
        isActive,
        tiers,
      } = parsed.data;
      const finalDuration = durationMinutes ?? durationMins ?? 60;

      // Validate minWeight < maxWeight cho từng tier
      const invalidTier = tiers.find((t) => t.minWeight >= t.maxWeight);
      if (invalidTier) {
        return res.status(400).json({
          success: false,
          message:
            "Cân nặng tối thiểu phải nhỏ hơn cân nặng tối đa ở mỗi bậc giá",
        });
      }

      const existing = await prisma.spaService.findUnique({ where: { id } });
      if (!existing) {
        return res
          .status(404)
          .json({ success: false, message: "Không tìm thấy dịch vụ Spa" });
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.spaServiceTier.deleteMany({ where: { serviceId: id } });

        return tx.spaService.update({
          where: { id },
          data: {
            name,
            description: description ?? null,
            durationMinutes: finalDuration,
            ...(typeof isActive === "boolean" ? { isActive } : {}),
            tiers: {
              create: tiers.map((t) => ({
                species: t.species === "OTHER" ? "ALL" : t.species,
                minWeight: t.minWeight,
                maxWeight: t.maxWeight,
                price: t.price,
              })),
            },
          },
          include: {
            tiers: { orderBy: [{ species: "asc" }, { minWeight: "asc" }] },
          },
        });
      });

      return res.json({
        success: true,
        message: "Cập nhật dịch vụ Spa thành công",
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  },
);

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
