import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware";
import { customerController } from "./customer.controller";
import { z } from "zod";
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
    const parsed = petSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: "Dữ liệu thú cưng không hợp lệ" });
    }
    const data = await customersCrmService.updatePet(
      String(req.params.petId),
      parsed.data,
    );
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
    const user = (req as any).user;
    if (!["ADMIN", "MANAGER"].includes(user.role)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Chỉ Quản lý mới được xóa hồ sơ thú cưng",
        });
    }
    const data = await customersCrmService.deletePet(String(req.params.petId));
    return res.json({ success: true, message: "Đã xóa hồ sơ thú cưng", data });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const data = await customersCrmService.getCustomerDetail(
      String(req.params.id),
    );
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
