import type { Request, Response } from "express";
import {
  OrderType,
  PaymentMethod,
  PaymentStatus,
  SpaStatus,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import {
  buildVietQrUrl,
  emitBranchSocket,
  getAuthBranchId,
  getAuthUserId,
  getQueryString,
  getVnDayRange,
} from "../../utils/service-helpers";
import {
  checkoutSpaSchema,
  createSpaAppointmentSchema,
  createSpaServiceSchema,
  spaDepositQrSchema,
  updateSpaStatusSchema,
} from "./spa.schema";
import {
  calculateEarnedPoints,
  redeemCustomerPointsAtomic,
} from "../../utils/loyalty";
const MAX_CONCURRENT_SPA_SLOTS_PER_BRANCH = 3;

function resolvePriceByWeight(
  tiers: {
    species: string;
    minWeight: number;
    maxWeight: number;
    price: number;
  }[],
  species: string,
  weight: number,
): number {
  const speciesTiers = tiers.filter(
    (t) => t.species === species || t.species === "ALL",
  );
  const pool = speciesTiers.length > 0 ? speciesTiers : tiers;
  const sorted = [...pool].sort((a, b) => a.minWeight - b.minWeight);
  const matched = sorted.find(
    (t) => weight >= t.minWeight && weight <= t.maxWeight,
  );
  return matched ? matched.price : (sorted[sorted.length - 1]?.price ?? 0);
}

/**
 * GET /api/spa/meta
 * Lấy danh mục dịch vụ + bảng giá, danh sách chi nhánh, danh sách Groomer
 */
export async function getSpaMeta(req: Request, res: Response) {
  try {
    const branchId = getQueryString(req.query.branchId) ?? getAuthBranchId(req);

    const [services, branches, groomers] = await Promise.all([
      prisma.spaService.findMany({
        where: { isActive: true },
        include: { tiers: { orderBy: { minWeight: "asc" } } },
        orderBy: { code: "asc" },
      }),
      prisma.branch.findMany({
        select: { id: true, code: true, name: true },
        orderBy: { code: "asc" },
      }),
      prisma.user.findMany({
        where: branchId
          ? { OR: [{ branchId }, { branchId: null }] }
          : undefined,
        select: {
          id: true,
          fullName: true,
          username: true,
          role: true,
          branchId: true,
        },
        orderBy: { fullName: "asc" },
      }),
    ]);

    return res.json({
      success: true,
      data: { services, branches, groomers },
    });
  } catch (error) {
    console.error("getSpaMeta error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể tải cấu hình Spa." });
  }
}

/**
 * GET /api/spa/availability?branchId=&scheduledAt=&serviceId=&petWeight=&species=
 * Kiểm tra còn chỗ khung giờ & ước tính giá theo cân nặng
 */
export async function checkSpaAvailability(req: Request, res: Response) {
  try {
    const branchId = getQueryString(req.query.branchId) ?? getAuthBranchId(req);
    const scheduledAtStr = getQueryString(req.query.scheduledAt);
    const serviceId = getQueryString(req.query.serviceId);
    const petWeight = Number(req.query.petWeight || 0);
    const species = getQueryString(req.query.species) ?? "ALL";

    if (!branchId || !scheduledAtStr) {
      return res
        .status(400)
        .json({ success: false, message: "Thiếu branchId hoặc scheduledAt." });
    }

    const scheduledAt = new Date(scheduledAtStr);
    if (Number.isNaN(scheduledAt.getTime())) {
      return res
        .status(400)
        .json({ success: false, message: "Thời gian hẹn không hợp lệ." });
    }

    let durationMinutes = 60;
    let estimatedPrice: number | null = null;

    if (serviceId) {
      const service = await prisma.spaService.findUnique({
        where: { id: serviceId },
        include: { tiers: true },
      });
      if (service) {
        durationMinutes = service.durationMinutes;
        if (petWeight > 0) {
          estimatedPrice = resolvePriceByWeight(
            service.tiers,
            species,
            petWeight,
          );
        }
      }
    }

    const windowStart = new Date(
      scheduledAt.getTime() - durationMinutes * 60 * 1000,
    );
    const windowEnd = new Date(
      scheduledAt.getTime() + durationMinutes * 60 * 1000,
    );

    const overlapping = await prisma.spaAppointment.findMany({
      where: {
        branchId,
        status: {
          in: [SpaStatus.BOOKED, SpaStatus.CHECKED_IN, SpaStatus.IN_PROGRESS],
        },
        scheduledAt: { gt: windowStart, lt: windowEnd },
      },
      select: { id: true, code: true, groomerId: true, scheduledAt: true },
    });

    const busyGroomerIds = overlapping
      .map((o) => o.groomerId)
      .filter((id): id is string => Boolean(id));
    const available = overlapping.length < MAX_CONCURRENT_SPA_SLOTS_PER_BRANCH;

    return res.json({
      success: true,
      data: {
        available,
        overlappingCount: overlapping.length,
        maxSlots: MAX_CONCURRENT_SPA_SLOTS_PER_BRANCH,
        busyGroomerIds,
        estimatedPrice,
      },
    });
  } catch (error) {
    console.error("checkSpaAvailability error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi kiểm tra khung giờ Spa." });
  }
}

/**
 * GET /api/spa/appointments?branchId=&date=&status=&search=
 */
export async function getSpaAppointments(req: Request, res: Response) {
  try {
    const branchId = getQueryString(req.query.branchId) ?? getAuthBranchId(req);
    const date = getQueryString(req.query.date);
    const status = getQueryString(req.query.status) as SpaStatus | undefined;
    const search = getQueryString(req.query.search);

    const where: Record<string, unknown> = {};
    if (branchId && branchId !== "ALL") where.branchId = branchId;
    if (status) where.status = status;

    if (date) {
      const { start, end } = getVnDayRange(date);
      where.scheduledAt = { gte: start, lte: end };
    }

    if (search) {
      where.OR = [
        { code: { contains: search, mode: "insensitive" } },
        { customer: { name: { contains: search, mode: "insensitive" } } },
        { customer: { phone: { contains: search } } },
        { pet: { name: { contains: search, mode: "insensitive" } } },
      ];
    }

    const appointments = await prisma.spaAppointment.findMany({
      where,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            gender: true,
            points: true,
          },
        },
        pet: {
          select: {
            id: true,
            name: true,
            species: true,
            breed: true,
            weight: true,
            note: true,
          },
        },
        service: {
          select: { id: true, code: true, name: true, durationMinutes: true },
        },
        groomer: { select: { id: true, fullName: true } },
        order: {
          select: {
            id: true,
            orderCode: true,
            paymentStatus: true,
            paymentMethod: true,
          },
        },
      },
      orderBy: { scheduledAt: "asc" },
    });

    return res.json({ success: true, data: appointments });
  } catch (error) {
    console.error("getSpaAppointments error:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tải danh sách lịch hẹn Spa.",
    });
  }
}

/**
 * POST /api/spa/appointments
 */
export async function createSpaAppointment(req: Request, res: Response) {
  try {
    const parsed = createSpaAppointmentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ.",
      });
    }

    const input = parsed.data;
    const actorId = getAuthUserId(req);
    const branchId = input.branchId ?? getAuthBranchId(req);
    if (!branchId) {
      return res
        .status(400)
        .json({ success: false, message: "Vui lòng chọn chi nhánh." });
    }

    const scheduledAt = new Date(input.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) {
      return res
        .status(400)
        .json({ success: false, message: "Thời gian hẹn không hợp lệ." });
    }

    const [branch, pet, service] = await Promise.all([
      prisma.branch.findUnique({ where: { id: branchId } }),
      prisma.pet.findFirst({
        where: { id: input.petId, customerId: input.customerId },
      }),
      prisma.spaService.findUnique({
        where: { id: input.serviceId },
        include: { tiers: true },
      }),
    ]);

    if (!branch)
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy chi nhánh." });
    if (!pet)
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy thú cưng thuộc khách hàng này.",
      });
    if (!service || !service.isActive) {
      return res.status(404).json({
        success: false,
        message: "Dịch vụ Spa không tồn tại hoặc đã ngừng.",
      });
    }

    const weight = input.petWeight ?? pet.weight ?? 5;
    const servicePrice = resolvePriceByWeight(
      service.tiers,
      pet.species,
      weight,
    );
    const totalAmount = Math.max(
      0,
      servicePrice + input.extraFee - input.discountAmount,
    );

    const { start, end, yyyymmdd } = getVnDayRange(
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
        scheduledAt,
      ),
    );

    const appointment = await prisma.$transaction(async (tx) => {
      // Nếu nhân viên cập nhật cân nặng mới thì lưu luôn vào hồ sơ thú cưng
      if (input.petWeight && input.petWeight !== pet.weight) {
        await tx.pet.update({
          where: { id: pet.id },
          data: { weight: input.petWeight },
        });
      }

      const todayCount = await tx.spaAppointment.count({
        where: { createdAt: { gte: start, lte: end } },
      });
      const code = `SPA-${yyyymmdd}-${String(todayCount + 1).padStart(3, "0")}-${Math.floor(10 + Math.random() * 89)}`;

      const created = await tx.spaAppointment.create({
        data: {
          code,
          branchId: branch.id,
          customerId: input.customerId,
          petId: pet.id,
          serviceId: service.id,
          groomerId: input.groomerId ?? null,
          scheduledAt,
          petWeightSnapshot: weight,
          servicePrice,
          extraFee: input.extraFee,
          discountAmount: input.discountAmount,
          depositAmount: input.depositAmount,
          depositPaid: false,
          totalAmount,
          status: SpaStatus.BOOKED,
          note: input.note ?? null,
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              gender: true,
              points: true,
            },
          },
          pet: {
            select: {
              id: true,
              name: true,
              species: true,
              breed: true,
              weight: true,
            },
          },
          service: {
            select: { id: true, code: true, name: true, durationMinutes: true },
          },
          groomer: { select: { id: true, fullName: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "SPA_BOOKING_CREATED",
          entity: "SpaAppointment",
          details: {
            appointmentId: created.id,
            code: created.code,
            totalAmount,
          },
        },
      });

      return created;
    });

    emitBranchSocket(req, branch.code, "spa:updated", {
      action: "CREATED",
      appointment,
    });

    return res.status(201).json({
      success: true,
      message: "Đặt lịch Spa thành công!",
      data: appointment,
    });
  } catch (error) {
    console.error("createSpaAppointment error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể tạo lịch hẹn Spa." });
  }
}

/**
 * PATCH /api/spa/appointments/:id/status
 * Chuyển bước tiến trình real-time (BOOKED -> CHECKED_IN -> IN_PROGRESS -> COMPLETED / CANCELLED)
 */
export async function updateSpaAppointmentStatus(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const parsed = updateSpaStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ.",
      });
    }

    const existing = await prisma.spaAppointment.findUnique({
      where: { id },
      include: { branch: { select: { code: true } } },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy lịch hẹn Spa." });
    }

    const { status, groomerId, extraFee, discountAmount, note } = parsed.data;
    const now = new Date();
    const nextExtraFee = extraFee ?? existing.extraFee;
    const nextDiscount = discountAmount ?? existing.discountAmount;
    const totalAmount = Math.max(
      0,
      existing.servicePrice + nextExtraFee - nextDiscount,
    );

    const updated = await prisma.spaAppointment.update({
      where: { id },
      data: {
        status: status as SpaStatus,
        groomerId: groomerId !== undefined ? groomerId : existing.groomerId,
        extraFee: nextExtraFee,
        discountAmount: nextDiscount,
        totalAmount,
        note: note !== undefined ? note : existing.note,
        checkedInAt:
          status === "CHECKED_IN" && !existing.checkedInAt
            ? now
            : existing.checkedInAt,
        startedAt:
          status === "IN_PROGRESS" && !existing.startedAt
            ? now
            : existing.startedAt,
        completedAt:
          status === "COMPLETED" && !existing.completedAt
            ? now
            : existing.completedAt,
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            gender: true,
            points: true,
          },
        },
        pet: {
          select: {
            id: true,
            name: true,
            species: true,
            breed: true,
            weight: true,
          },
        },
        service: {
          select: { id: true, code: true, name: true, durationMinutes: true },
        },
        groomer: { select: { id: true, fullName: true } },
        order: {
          select: {
            id: true,
            orderCode: true,
            paymentStatus: true,
            paymentMethod: true,
          },
        },
      },
    });

    emitBranchSocket(req, existing.branch.code, "spa:updated", {
      action: "STATUS_CHANGED",
      appointment: updated,
    });

    return res.json({
      success: true,
      message: `Đã cập nhật trạng thái sang ${status}.`,
      data: updated,
    });
  } catch (error) {
    console.error("updateSpaAppointmentStatus error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể cập nhật trạng thái Spa." });
  }
}

/**
 * POST /api/spa/appointments/:id/deposit-qr
 * Tạo VietQR thu tiền cọc cho lịch Spa
 */
export async function createSpaDepositQr(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const parsed = spaDepositQrSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: parsed.error.issues[0]?.message });
    }

    const actorId = getAuthUserId(req);
    const appointment = await prisma.spaAppointment.findUnique({
      where: { id },
      include: { customer: true, pet: true },
    });
    if (!appointment) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy lịch hẹn." });
    }

    const depositAmount =
      parsed.data.amount ??
      (appointment.depositAmount > 0
        ? appointment.depositAmount
        : Math.round(appointment.totalAmount * 0.3));

    const updated = await prisma.spaAppointment.update({
      where: { id },
      data: { depositAmount },
    });

    await prisma.auditLog.create({
      data: {
        userId: actorId,
        action: "SPA_DEPOSIT_QR_CREATED",
        entity: "SpaAppointment",
        details: { appointmentId: id, code: appointment.code, depositAmount },
      },
    });

    const content = `COC ${appointment.code}`;
    const qrUrl = buildVietQrUrl(depositAmount, content);

    return res.json({
      success: true,
      data: {
        appointmentId: updated.id,
        code: updated.code,
        amount: depositAmount,
        content,
        qrUrl,
      },
    });
  } catch (error) {
    console.error("createSpaDepositQr error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi tạo QR cọc Spa." });
  }
}

/**
 * POST /api/spa/appointments/:id/confirm-deposit
 * Xác nhận đã nhận tiền cọc (tiền mặt hoặc đã thấy ting ting VietQR)
 */
export async function confirmSpaDeposit(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const actorId = getAuthUserId(req);

    const existing = await prisma.spaAppointment.findUnique({
      where: { id },
      include: { branch: { select: { code: true } } },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy lịch hẹn." });
    }

    const updated = await prisma.spaAppointment.update({
      where: { id },
      data: { depositPaid: true },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            gender: true,
            points: true,
          },
        },
        pet: {
          select: {
            id: true,
            name: true,
            species: true,
            breed: true,
            weight: true,
          },
        },
        service: {
          select: { id: true, code: true, name: true, durationMinutes: true },
        },
        groomer: { select: { id: true, fullName: true } },
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: actorId,
        action: "SPA_DEPOSIT_CONFIRMED",
        entity: "SpaAppointment",
        details: { appointmentId: id, depositAmount: updated.depositAmount },
      },
    });

    emitBranchSocket(req, existing.branch.code, "spa:updated", {
      action: "DEPOSIT_PAID",
      appointment: updated,
    });

    return res.json({
      success: true,
      message: "Đã xác nhận thu cọc!",
      data: updated,
    });
  } catch (error) {
    console.error("confirmSpaDeposit error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể xác nhận tiền cọc." });
  }
}

/**
 * POST /api/spa/appointments/:id/checkout
 * Đẩy hóa đơn Spa sang POS (tạo Order orderType = SPA), trừ tiền cọc & tích điểm
 */
export async function checkoutSpaAppointment(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const parsed = checkoutSpaSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: parsed.error.issues[0]?.message });
    }

    const actorId = getAuthUserId(req);
    const { paymentMethod, extraFee, discountAmount, pointsToUse, note } =
      parsed.data;

    const existing = await prisma.spaAppointment.findUnique({
      where: { id },
      include: { branch: true, customer: true, service: true },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy lịch hẹn." });
    }
    if (existing.status === SpaStatus.PAID || existing.orderId) {
      return res.status(400).json({
        success: false,
        message: "Lịch hẹn này đã được tạo hóa đơn thanh toán.",
      });
    }

    const finalExtraFee = extraFee ?? existing.extraFee;
    const manualDiscount = discountAmount ?? existing.discountAmount;
    const totalBeforePoints = Math.max(
      0,
      existing.servicePrice + finalExtraFee - manualDiscount,
    );
    const paidDeposit = existing.depositPaid ? existing.depositAmount : 0;
    const remainingBeforePoints = Math.max(0, totalBeforePoints - paidDeposit);

    const result = await prisma.$transaction(async (tx) => {
      const { pointsUsed, discountAmount: loyaltyDiscount } =
        await redeemCustomerPointsAtomic(tx, {
          customerId: existing.customerId,
          pointsToUse,
          maxRedeemableAmountVnd: remainingBeforePoints,
        });

      const finalTotalAmount = Math.max(0, totalBeforePoints - loyaltyDiscount);
      const amountToPay = Math.max(0, remainingBeforePoints - loyaltyDiscount);
      const paymentStatus =
        paymentMethod === "VIETQR" && amountToPay > 0
          ? PaymentStatus.PENDING
          : PaymentStatus.PAID;

      const pointsEarned =
        paymentStatus === PaymentStatus.PAID
          ? calculateEarnedPoints(amountToPay)
          : 0;

      const orderCode = `POS-${existing.code}`;
      const order = await tx.order.create({
        data: {
          orderCode,
          branchId: existing.branchId,
          staffId: actorId,
          customerId: existing.customerId,
          totalAmount: amountToPay,
          discountAmount: manualDiscount + loyaltyDiscount,
          pointsUsed,
          pointsEarned,
          paymentMethod: paymentMethod as PaymentMethod,
          paymentStatus,
          orderType: OrderType.SPA,
        },
      });

      const updatedAppointment = await tx.spaAppointment.update({
        where: { id: existing.id },
        data: {
          extraFee: finalExtraFee,
          discountAmount: manualDiscount + loyaltyDiscount,
          totalAmount: finalTotalAmount,
          note: note !== undefined ? note : existing.note,
          completedAt: existing.completedAt ?? new Date(),
          status:
            paymentStatus === PaymentStatus.PAID
              ? SpaStatus.PAID
              : SpaStatus.COMPLETED,
          orderId: order.id,
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              gender: true,
              points: true,
            },
          },
          pet: {
            select: {
              id: true,
              name: true,
              species: true,
              breed: true,
              weight: true,
            },
          },
          service: {
            select: { id: true, code: true, name: true, durationMinutes: true },
          },
          groomer: { select: { id: true, fullName: true } },
          order: {
            select: {
              id: true,
              orderCode: true,
              paymentStatus: true,
              paymentMethod: true,
            },
          },
        },
      });

      if (pointsEarned > 0) {
        await tx.customer.update({
          where: { id: existing.customerId },
          data: { points: { increment: pointsEarned } },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "SPA_CHECKOUT_POS",
          entity: "SpaAppointment",
          details: {
            orderId: order.id,
            orderCode,
            totalAmount: finalTotalAmount,
            paidDeposit,
            pointsUsed,
            loyaltyDiscount,
            pointsEarned,
            amountToPay,
            paymentMethod,
          },
        },
      });

      return {
        order,
        appointment: updatedAppointment,
        amountToPay,
        paymentStatus,
      };
    });

    const qrUrl =
      result.paymentStatus === PaymentStatus.PENDING
        ? buildVietQrUrl(result.amountToPay, result.order.orderCode)
        : null;

    emitBranchSocket(req, existing.branch.code, "spa:updated", {
      action: "CHECKED_OUT",
      appointment: result.appointment,
    });
    emitBranchSocket(req, existing.branch.code, "pos:order_created", {
      orderId: result.order.id,
      orderCode: result.order.orderCode,
      orderType: "SPA",
    });

    return res.json({
      success: true,
      message:
        result.paymentStatus === PaymentStatus.PAID
          ? "Đã thanh toán dịch vụ Spa và xuất hóa đơn POS!"
          : "Đã đẩy sang POS, vui lòng quét VietQR phần còn lại.",
      data: {
        order: result.order,
        appointment: result.appointment,
        amountToPay: result.amountToPay,
        qrUrl,
      },
    });
  } catch (error: unknown) {
    if (error instanceof Error && "statusCode" in error) {
      const err = error as Error & { statusCode: number };
      return res
        .status(err.statusCode)
        .json({ success: false, message: err.message });
    }
    console.error("checkoutSpaAppointment error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể thanh toán lịch hẹn Spa." });
  }
}

/**
 * POST /api/spa/appointments/:id/confirm-payment
 * Xác nhận thanh toán hoàn tất cho đơn VietQR PENDING
 */
export async function confirmSpaPayment(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const actorId = getAuthUserId(req);

    const existing = await prisma.spaAppointment.findUnique({
      where: { id },
      include: { branch: true, order: true },
    });
    if (!existing || !existing.order) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy hóa đơn Spa." });
    }

    if (existing.order.paymentStatus === PaymentStatus.PAID) {
      return res.json({
        success: true,
        message: "Hóa đơn Spa đã được thanh toán trước đó.",
        data: existing,
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const paidAmount = Number(existing.order!.totalAmount ?? 0);
      const earnedPoints = calculateEarnedPoints(paidAmount);

      const transitioned = await tx.order.updateMany({
        where: { id: existing.order!.id, paymentStatus: PaymentStatus.PENDING },
        data: {
          paymentStatus: PaymentStatus.PAID,
          pointsEarned: earnedPoints,
        },
      });

      const appt = await tx.spaAppointment.update({
        where: { id },
        data: { status: SpaStatus.PAID },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              gender: true,
              points: true,
            },
          },
          pet: {
            select: {
              id: true,
              name: true,
              species: true,
              breed: true,
              weight: true,
            },
          },
          service: {
            select: { id: true, code: true, name: true, durationMinutes: true },
          },
          groomer: { select: { id: true, fullName: true } },
          order: {
            select: {
              id: true,
              orderCode: true,
              paymentStatus: true,
              paymentMethod: true,
            },
          },
        },
      });

      if (transitioned.count > 0 && earnedPoints > 0) {
        await tx.customer.update({
          where: { id: existing.customerId },
          data: { points: { increment: earnedPoints } },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "SPA_PAYMENT_CONFIRMED",
          entity: "SpaAppointment",
          details: {
            appointmentId: id,
            orderId: existing.order!.id,
            earnedPoints,
          },
        },
      });

      return appt;
    });

    emitBranchSocket(req, existing.branch.code, "spa:updated", {
      action: "PAID",
      appointment: updated,
    });
    emitBranchSocket(req, existing.branch.code, "pos:payment_success", {
      orderId: existing.order.id,
    });

    return res.json({
      success: true,
      message: "Đã xác nhận thanh toán Spa!",
      data: updated,
    });
  } catch (error) {
    console.error("confirmSpaPayment error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi xác nhận thanh toán." });
  }
}

/**
 * POST /api/spa/services (ADMIN / MANAGER)
 */
export async function createSpaService(req: Request, res: Response) {
  try {
    const parsed = createSpaServiceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: parsed.error.issues[0]?.message });
    }

    const { code, name, description, durationMinutes, durationMins, tiers } =
      parsed.data;
    const serviceCode = (
      code?.trim() || `SVC-${Date.now().toString().slice(-5)}`
    ).toUpperCase();
    const finalDuration = durationMinutes ?? durationMins ?? 60;

    const service = await prisma.spaService.create({
      data: {
        code: serviceCode,
        name,
        description: description ?? null,
        durationMinutes: finalDuration,
        tiers: {
          create: tiers.map((t) => ({
            ...t,
            species: t.species === "OTHER" ? "ALL" : t.species,
          })),
        },
      },
      include: { tiers: true },
    });

    return res.status(201).json({
      success: true,
      message: "Đã thêm dịch vụ Spa mới.",
      data: service,
    });
  } catch (error) {
    console.error("createSpaService error:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tạo dịch vụ Spa (có thể trùng mã).",
    });
  }
}
