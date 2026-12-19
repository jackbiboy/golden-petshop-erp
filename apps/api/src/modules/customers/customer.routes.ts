import { Router } from "express";
import { HotelBookingStatus, SpaStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/prisma";
import { requireAuth } from "../../middlewares/auth.middleware";
import { customerController } from "./customer.controller";
import { customersCrmService } from "./customers.crm.service";

const router = Router();

router.use(requireAuth);

router.get("/lookup", customerController.lookup);
router.post("/", customerController.create);

// --- CÁC ROUTE CRM MỞ RỘNG (Đặt sau /lookup) ---
const updateCustomerSchema = z.object({
  name: z.string().min(1).optional(),
  gender: z.enum(["ANH", "CHI"]).optional(),
  tags: z.array(z.string()).optional(),
  note: z.string().nullable().optional(),
});

const petSchema = z.object({
  name: z.string().min(1, "Vui lòng nhập tên thú cưng"),
  species: z.string().min(1).default("DOG"),
  breed: z.string().optional(),
  weight: z.coerce.number().nonnegative().optional(),
  birthDate: z.string().optional(),
  note: z.string().optional(),
});

const depositQrSchema = z.object({
  amount: z.coerce.number().positive("Số tiền cọc phải > 0"),
  note: z.string().max(120).optional(),
});

const ACTIVE_SPA_STATUSES: SpaStatus[] = [
  SpaStatus.BOOKED,
  SpaStatus.CHECKED_IN,
  SpaStatus.IN_PROGRESS,
  SpaStatus.COMPLETED,
];

const ACTIVE_HOTEL_STATUSES: HotelBookingStatus[] = [
  HotelBookingStatus.RESERVED,
  HotelBookingStatus.CHECKED_IN,
];

async function getPetServiceGuard(petId: string) {
  const [activeSpa, activeHotel, spaCount, hotelCount] = await Promise.all([
    prisma.spaAppointment.findFirst({
      where: { petId, status: { in: ACTIVE_SPA_STATUSES } },
      select: { id: true, code: true, status: true },
    }),
    prisma.hotelBooking.findFirst({
      where: { petId, status: { in: ACTIVE_HOTEL_STATUSES } },
      select: { id: true, code: true, status: true },
    }),
    prisma.spaAppointment.count({ where: { petId } }),
    prisma.hotelBooking.count({ where: { petId } }),
  ]);

  const isInService = Boolean(activeSpa || activeHotel);
  const hasServiceHistory = spaCount > 0 || hotelCount > 0;
  const inServiceLabel = activeHotel
    ? `Đang gửi Pet Hotel (${activeHotel.code})`
    : activeSpa
      ? `Đang có lịch Spa (${activeSpa.code})`
      : null;

  return { isInService, hasServiceHistory, inServiceLabel };
}

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const search =
      typeof req.query.search === "string" ? req.query.search : undefined;
    const tag = typeof req.query.tag === "string" ? req.query.tag : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));

    const data = await customersCrmService.listCustomers({
      search,
      tag,
      page,
      limit,
    });
    return res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch("/pets/:petId", requireAuth, async (req, res, next) => {
  try {
    const petId = String(req.params.petId);
    const parsed = petSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: "Dữ liệu thú cưng không hợp lệ" });
    }

    const existingPet = await prisma.pet.findUnique({ where: { id: petId } });
    if (!existingPet) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy hồ sơ thú cưng" });
    }

    const guard = await getPetServiceGuard(petId);
    const nextName = parsed.data.name?.trim();
    const isRenaming = Boolean(nextName && nextName !== existingPet.name);

    // Chặn đổi tên khi bé đang gửi Spa hoặc Pet Hotel
    if (guard.isInService && isRenaming) {
      return res.status(409).json({
        success: false,
        message: `${guard.inServiceLabel}. Chỉ được đổi tên sau khi đã trả khách; hiện tại chỉ được sửa cân nặng, giống và lưu ý.`,
      });
    }

    const data = await customersCrmService.updatePet(petId, parsed.data);

    // Ghi vết AuditLog nếu đổi tên bé sau khi trả khách
    if (isRenaming) {
      const user = (req as any).user;
      const actorId = user?.id ?? user?.userId;
      if (actorId) {
        await prisma.auditLog.create({
          data: {
            userId: actorId,
            action: "PET_RENAMED",
            entity: "Pet",
            details: {
              petId,
              oldName: existingPet.name,
              newName: nextName,
            },
          },
        });
      }
    }

    return res.json({
      success: true,
      message: "Đã cập nhật hồ sơ thú cưng",
      data,
    });
  } catch (err) {
    next(err);
  }
});

router.delete("/pets/:petId", requireAuth, async (req, res, next) => {
  try {
    const petId = String(req.params.petId);
    const user = (req as any).user;
    if (!["ADMIN", "MANAGER"].includes(user.role)) {
      return res.status(403).json({
        success: false,
        message: "Chỉ Quản lý mới được xóa hồ sơ thú cưng",
      });
    }

    const guard = await getPetServiceGuard(petId);
    if (guard.isInService) {
      return res.status(409).json({
        success: false,
        message: `Không thể xóa! Bé ${guard.inServiceLabel?.toLowerCase()} chưa trả khách.`,
      });
    }
    if (guard.hasServiceHistory) {
      return res.status(409).json({
        success: false,
        message:
          "Bé đã có lịch sử hóa đơn Spa/Hotel nên không thể xóa để bảo toàn dữ liệu đối soát.",
      });
    }

    const data = await customersCrmService.deletePet(petId);
    return res.json({ success: true, message: "Đã xóa hồ sơ thú cưng", data });
  } catch (err) {
    next(err);
  }
});

router.get("/spa-reminders", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const requestedBranchId =
      typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const branchId =
      user.role === "ADMIN" || user.role === "ACCOUNTANT"
        ? requestedBranchId
        : (user.branchId ?? undefined);

    const daysSince = Math.max(1, Number(req.query.daysSince ?? 30));
    const upcomingDays = Math.max(1, Number(req.query.upcomingDays ?? 7));

    const data = await customersCrmService.getSpaReminders({
      branchId,
      daysSince,
      upcomingDays,
    });
    return res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const data = await customersCrmService.getCustomerDetail(
      String(req.params.id),
    );

    if (data && Array.isArray((data as any).pets)) {
      const petsWithGuard = await Promise.all(
        (data as any).pets.map(async (pet: any) => {
          const guard = await getPetServiceGuard(pet.id);
          return { ...pet, ...guard };
        }),
      );
      (data as any).pets = petsWithGuard;
    }

    return res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", requireAuth, async (req, res, next) => {
  try {
    const parsed = updateCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: "Dữ liệu cập nhật không hợp lệ" });
    }
    const data = await customersCrmService.updateCustomer(
      String(req.params.id),
      parsed.data,
    );
    return res.json({
      success: true,
      message: "Đã cập nhật hồ sơ khách hàng",
      data,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/pets", requireAuth, async (req, res, next) => {
  try {
    const parsed = petSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: "Vui lòng nhập đầy đủ tên thú cưng" });
    }
    const data = await customersCrmService.addPet(
      String(req.params.id),
      parsed.data,
    );
    return res
      .status(201)
      .json({ success: true, message: "Đã thêm thú cưng mới", data });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/deposit-qr", requireAuth, async (req, res, next) => {
  try {
    const parsed = depositQrSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: "Số tiền cọc không hợp lệ" });
    }
    const user = (req as any).user;
    const data = await customersCrmService.createDepositQr({
      customerId: String(req.params.id),
      amount: parsed.data.amount,
      note: parsed.data.note,
      staffUserId: user.id,
    });
    return res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
