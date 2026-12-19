import type { Request, Response } from "express";
import {
  HotelBookingStatus,
  HotelCareLogType,
  HotelRoomType,
  OrderType,
  PaymentMethod,
  PaymentStatus,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import {
  buildVietQrUrl,
  calculateHotelNights,
  emitBranchSocket,
  getAuthBranchId,
  getAuthUserId,
  getQueryString,
  getVnDayRange,
} from "../../utils/service-helpers";
import {
  addCareLogSchema,
  checkoutHotelSchema,
  createHotelBookingSchema,
  createHotelRoomSchema,
  hotelDepositQrSchema,
} from "./hotel.schema";
import {
  calculateEarnedPoints,
  redeemCustomerPointsAtomic,
} from "../../utils/loyalty";

/**
 * GET /api/hotel/rooms?branchId=
 * Sơ đồ phòng trực quan kèm booking đang ở / sắp nhận & nhật ký gần nhất
 */
export async function getHotelRoomsOverview(req: Request, res: Response) {
  try {
    const branchId = getQueryString(req.query.branchId) ?? getAuthBranchId(req);
    const { end: todayEnd } = getVnDayRange();

    const [rooms, branches] = await Promise.all([
      prisma.hotelRoom.findMany({
        where: {
          isActive: true,
          ...(branchId && branchId !== "ALL" ? { branchId } : {}),
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          bookings: {
            where: {
              status: {
                in: [
                  HotelBookingStatus.CHECKED_IN,
                  HotelBookingStatus.RESERVED,
                ],
              },
            },
            include: {
              customer: {
                select: { id: true, name: true, phone: true, gender: true, points: true },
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
              staff: { select: { id: true, fullName: true } },
              careLogs: {
                include: { staff: { select: { id: true, fullName: true } } },
                orderBy: { loggedAt: "desc" },
                take: 10,
              },
            },
            orderBy: { checkInDate: "asc" },
          },
        },
        orderBy: [{ branchId: "asc" }, { code: "asc" }],
      }),
      prisma.branch.findMany({
        select: { id: true, code: true, name: true },
        orderBy: { code: "asc" },
      }),
    ]);

    const mapped = rooms.map((room) => {
      const checkedIn =
        room.bookings.find((b) => b.status === HotelBookingStatus.CHECKED_IN) ??
        null;
      const nextReserved =
        room.bookings.find((b) => b.status === HotelBookingStatus.RESERVED) ??
        null;

      let occupancyState:
        | "AVAILABLE"
        | "OCCUPIED"
        | "DUE_CHECKOUT"
        | "RESERVED" = "AVAILABLE";
      if (checkedIn) {
        occupancyState =
          checkedIn.expectedCheckOutDate <= todayEnd
            ? "DUE_CHECKOUT"
            : "OCCUPIED";
      } else if (nextReserved) {
        occupancyState = "RESERVED";
      }

      return {
        ...room,
        occupancyState,
        activeBooking: checkedIn ?? nextReserved,
        upcomingBookingsCount: room.bookings.filter(
          (b) => b.status === HotelBookingStatus.RESERVED,
        ).length,
      };
    });

    return res.json({ success: true, data: { rooms: mapped, branches } });
  } catch (error) {
    console.error("getHotelRoomsOverview error:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tải sơ đồ phòng Pet Hotel.",
    });
  }
}

/**
 * GET /api/hotel/availability?branchId=&checkInDate=&expectedCheckOutDate=&petWeight=&species=
 * Kiểm tra phòng còn trống theo khoảng ngày
 */
export async function checkHotelAvailability(req: Request, res: Response) {
  try {
    const branchId = getQueryString(req.query.branchId) ?? getAuthBranchId(req);
    const checkInStr = getQueryString(req.query.checkInDate);
    const checkOutStr = getQueryString(req.query.expectedCheckOutDate);
    const petWeight = Number(req.query.petWeight || 0);
    const species = getQueryString(req.query.species);

    if (!branchId || !checkInStr || !checkOutStr) {
      return res.status(400).json({
        success: false,
        message: "Thiếu branchId, checkInDate hoặc expectedCheckOutDate.",
      });
    }

    const checkInDate = new Date(checkInStr);
    const expectedCheckOutDate = new Date(checkOutStr);
    if (
      Number.isNaN(checkInDate.getTime()) ||
      Number.isNaN(expectedCheckOutDate.getTime()) ||
      expectedCheckOutDate <= checkInDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Ngày trả phòng phải sau ngày nhận phòng.",
      });
    }

    const nights = calculateHotelNights(checkInDate, expectedCheckOutDate);

    const rooms = await prisma.hotelRoom.findMany({
      where: {
        branchId,
        isActive: true,
        ...(species ? { species: { in: [species, "ALL"] } } : {}),
        ...(petWeight > 0 ? { maxWeight: { gte: petWeight } } : {}),
      },
      include: {
        bookings: {
          where: {
            status: {
              in: [HotelBookingStatus.RESERVED, HotelBookingStatus.CHECKED_IN],
            },
            checkInDate: { lt: expectedCheckOutDate },
            expectedCheckOutDate: { gt: checkInDate },
          },
          select: {
            id: true,
            code: true,
            checkInDate: true,
            expectedCheckOutDate: true,
          },
        },
      },
      orderBy: { pricePerNight: "asc" },
    });

    const result = rooms.map((room) => ({
      id: room.id,
      code: room.code,
      name: room.name,
      roomType: room.roomType,
      species: room.species,
      maxWeight: room.maxWeight,
      pricePerNight: room.pricePerNight,
      isAvailable: room.bookings.length === 0,
      conflictBookings: room.bookings,
      estimatedNights: nights,
      estimatedTotal: nights * room.pricePerNight,
    }));

    return res.json({ success: true, data: result });
  } catch (error) {
    console.error("checkHotelAvailability error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi kiểm tra phòng trống." });
  }
}

/**
 * POST /api/hotel/rooms (ADMIN / MANAGER)
 */
export async function createHotelRoom(req: Request, res: Response) {
  try {
    const parsed = createHotelRoomSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: parsed.error.issues[0]?.message });
    }

    const input = parsed.data;
    const branchId = input.branchId ?? getAuthBranchId(req);
    if (!branchId)
      return res
        .status(400)
        .json({ success: false, message: "Thiếu chi nhánh." });

    const roomType = (input.roomType ?? input.type) as HotelRoomType;
    const roomCode = (
      input.code?.trim() || `PH-${Date.now().toString().slice(-4)}`
    ).toUpperCase();

    const room = await prisma.hotelRoom.create({
      data: {
        branchId,
        code: roomCode,
        name: input.name,
        roomType,
        species: input.species,
        maxWeight: input.maxWeight,
        pricePerNight: input.pricePerNight,
      },
    });

    return res
      .status(201)
      .json({ success: true, message: "Đã tạo phòng mới.", data: room });
  } catch (error) {
    console.error("createHotelRoom error:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tạo phòng (có thể trùng mã phòng).",
    });
  }
}

/**
 * GET /api/hotel/bookings?branchId=&status=&search=
 */
export async function getHotelBookings(req: Request, res: Response) {
  try {
    const branchId = getQueryString(req.query.branchId) ?? getAuthBranchId(req);
    const status = getQueryString(req.query.status) as
      | HotelBookingStatus
      | undefined;
    const search = getQueryString(req.query.search);

    const where: Record<string, unknown> = {};
    if (branchId && branchId !== "ALL") where.branchId = branchId;
    if (status) where.status = status;

    if (search) {
      where.OR = [
        { code: { contains: search, mode: "insensitive" } },
        { customer: { name: { contains: search, mode: "insensitive" } } },
        { customer: { phone: { contains: search } } },
        { pet: { name: { contains: search, mode: "insensitive" } } },
      ];
    }

    const bookings = await prisma.hotelBooking.findMany({
      where,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        room: true,
        customer: {
          select: { id: true, name: true, phone: true, gender: true, points: true },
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
        staff: { select: { id: true, fullName: true } },
        order: {
          select: {
            id: true,
            orderCode: true,
            paymentStatus: true,
            paymentMethod: true,
          },
        },
        careLogs: {
          include: { staff: { select: { id: true, fullName: true } } },
          orderBy: { loggedAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return res.json({ success: true, data: bookings });
  } catch (error) {
    console.error("getHotelBookings error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể tải danh sách lưu trú." });
  }
}

/**
 * POST /api/hotel/bookings
 * Đặt phòng hoặc Check-in ngay (có khóa kiểm tra trùng lịch trong transaction)
 */
export async function createHotelBooking(req: Request, res: Response) {
  try {
    const parsed = createHotelBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: parsed.error.issues[0]?.message });
    }

    const input = parsed.data;
    const actorId = getAuthUserId(req);
    const checkInDate = new Date(input.checkInDate);
    const expectedCheckOutDate = new Date(input.expectedCheckOutDate);

    if (
      Number.isNaN(checkInDate.getTime()) ||
      Number.isNaN(expectedCheckOutDate.getTime()) ||
      expectedCheckOutDate <= checkInDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Ngày trả dự kiến phải sau ngày nhận phòng.",
      });
    }

    const [room, pet] = await Promise.all([
      prisma.hotelRoom.findUnique({
        where: { id: input.roomId },
        include: { branch: true },
      }),
      prisma.pet.findFirst({
        where: { id: input.petId, customerId: input.customerId },
      }),
    ]);

    if (!room || !room.isActive) {
      return res.status(404).json({
        success: false,
        message: "Phòng không tồn tại hoặc đang bảo trì.",
      });
    }
    if (!pet) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy thú cưng thuộc khách hàng này.",
      });
    }
    if (pet.weight && pet.weight > room.maxWeight) {
      return res.status(400).json({
        success: false,
        message: `Bé nặng ${pet.weight}kg vượt giới hạn tối đa ${room.maxWeight}kg của phòng ${room.code}.`,
      });
    }

    const nights = calculateHotelNights(checkInDate, expectedCheckOutDate);
    const totalAmount = nights * room.pricePerNight + input.extraFee;
    const { yyyymmdd } = getVnDayRange();

    const booking = await prisma.$transaction(async (tx) => {
      const conflict = await tx.hotelBooking.findFirst({
        where: {
          roomId: room.id,
          status: {
            in: [HotelBookingStatus.RESERVED, HotelBookingStatus.CHECKED_IN],
          },
          checkInDate: { lt: expectedCheckOutDate },
          expectedCheckOutDate: { gt: checkInDate },
        },
      });

      if (conflict) {
        throw new Error(`ROOM_CONFLICT:${conflict.code}`);
      }

      const code = `HTL-${yyyymmdd}-${Math.floor(100 + Math.random() * 899)}`;
      const created = await tx.hotelBooking.create({
        data: {
          code,
          branchId: room.branchId,
          roomId: room.id,
          customerId: input.customerId,
          petId: pet.id,
          staffId: actorId,
          checkInDate,
          expectedCheckOutDate,
          pricePerNightSnapshot: room.pricePerNight,
          depositAmount: input.depositAmount,
          depositPaid: false,
          extraFee: input.extraFee,
          totalAmount,
          status: input.checkInImmediately
            ? HotelBookingStatus.CHECKED_IN
            : HotelBookingStatus.RESERVED,
          feedingInstruction: input.feedingInstruction ?? null,
          belongings: input.belongings ?? null,
          note: input.note ?? null,
        },
        include: {
          room: true,
          customer: {
            select: { id: true, name: true, phone: true, gender: true, points: true },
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
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: input.checkInImmediately
            ? "HOTEL_CHECK_IN_CREATED"
            : "HOTEL_BOOKING_CREATED",
          entity: "HotelBooking",
          details: {
            bookingId: created.id,
            code: created.code,
            roomCode: room.code,
            totalAmount,
          },
        },
      });

      return created;
    });

    emitBranchSocket(req, room.branch.code, "hotel:updated", {
      action: "CREATED",
      booking,
    });

    return res.status(201).json({
      success: true,
      message: input.checkInImmediately
        ? "Đã nhận phòng Pet Hotel thành công!"
        : "Đã đặt trước phòng thành công!",
      data: booking,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("ROOM_CONFLICT:")) {
      const conflictCode = error.message.split(":")[1];
      return res.status(409).json({
        success: false,
        message: `Phòng này đã bị trùng lịch với đơn ${conflictCode}. Vui lòng chọn phòng khác!`,
      });
    }
    console.error("createHotelBooking error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể tạo đơn đặt phòng." });
  }
}

/**
 * POST /api/hotel/bookings/:id/check-in
 */
export async function checkInHotelBooking(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const actorId = getAuthUserId(req);

    const existing = await prisma.hotelBooking.findUnique({
      where: { id },
      include: { branch: true, room: true },
    });
    if (!existing)
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy đơn đặt phòng." });
    if (existing.status !== HotelBookingStatus.RESERVED) {
      return res.status(400).json({
        success: false,
        message: "Chỉ đơn đang ĐẶT TRƯỚC mới có thể Check-in.",
      });
    }

    const occupied = await prisma.hotelBooking.findFirst({
      where: {
        roomId: existing.roomId,
        status: HotelBookingStatus.CHECKED_IN,
        id: { not: existing.id },
      },
    });
    if (occupied) {
      return res.status(409).json({
        success: false,
        message: `Phòng ${existing.room.code} hiện vẫn còn đơn ${occupied.code} chưa Check-out!`,
      });
    }

    const updated = await prisma.hotelBooking.update({
      where: { id },
      data: {
        status: HotelBookingStatus.CHECKED_IN,
        staffId: actorId,
      },
    });

    emitBranchSocket(req, existing.branch.code, "hotel:updated", {
      action: "CHECKED_IN",
      booking: updated,
    });
    return res.json({
      success: true,
      message: "Check-in nhận bé thành công!",
      data: updated,
    });
  } catch (error) {
    console.error("checkInHotelBooking error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể Check-in." });
  }
}

/**
 * POST /api/hotel/bookings/:id/care-logs
 */
export async function addHotelCareLog(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const parsed = addCareLogSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: parsed.error.issues[0]?.message });
    }

    const actorId = getAuthUserId(req);
    const booking = await prisma.hotelBooking.findUnique({
      where: { id },
      include: { branch: true },
    });
    if (!booking)
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy đơn lưu trú." });

    const log = await prisma.hotelCareLog.create({
      data: {
        bookingId: id,
        staffId: actorId,
        logType: parsed.data.logType as HotelCareLogType,
        content: parsed.data.content,
      },
      include: { staff: { select: { id: true, fullName: true } } },
    });

    emitBranchSocket(req, booking.branch.code, "hotel:care_log_added", {
      bookingId: id,
      log,
    });

    return res
      .status(201)
      .json({ success: true, message: "Đã ghi nhật ký chăm sóc.", data: log });
  } catch (error) {
    console.error("addHotelCareLog error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể lưu nhật ký chăm sóc." });
  }
}

/**
 * POST /api/hotel/bookings/:id/deposit-qr
 */
export async function createHotelDepositQr(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const parsed = hotelDepositQrSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: parsed.error.issues[0]?.message });
    }

    const actorId = getAuthUserId(req);
    const booking = await prisma.hotelBooking.findUnique({ where: { id } });
    if (!booking)
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy đơn lưu trú." });

    const depositAmount =
      parsed.data.amount ??
      (booking.depositAmount > 0
        ? booking.depositAmount
        : Math.round(booking.totalAmount * 0.5));

    await prisma.hotelBooking.update({
      where: { id },
      data: { depositAmount },
    });

    await prisma.auditLog.create({
      data: {
        userId: actorId,
        action: "HOTEL_DEPOSIT_QR_CREATED",
        entity: "HotelBooking",
        details: { bookingId: id, code: booking.code, depositAmount },
      },
    });

    const content = `COC ${booking.code}`;
    const qrUrl = buildVietQrUrl(depositAmount, content);

    return res.json({
      success: true,
      data: {
        bookingId: id,
        code: booking.code,
        amount: depositAmount,
        content,
        qrUrl,
      },
    });
  } catch (error) {
    console.error("createHotelDepositQr error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi tạo QR cọc Pet Hotel." });
  }
}

/**
 * POST /api/hotel/bookings/:id/confirm-deposit
 */
export async function confirmHotelDeposit(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const actorId = getAuthUserId(req);

    const existing = await prisma.hotelBooking.findUnique({
      where: { id },
      include: { branch: true },
    });
    if (!existing)
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy đơn lưu trú." });

    const updated = await prisma.hotelBooking.update({
      where: { id },
      data: { depositPaid: true },
    });

    await prisma.auditLog.create({
      data: {
        userId: actorId,
        action: "HOTEL_DEPOSIT_CONFIRMED",
        entity: "HotelBooking",
        details: { bookingId: id, depositAmount: updated.depositAmount },
      },
    });

    emitBranchSocket(req, existing.branch.code, "hotel:updated", {
      action: "DEPOSIT_PAID",
      booking: updated,
    });
    return res.json({
      success: true,
      message: "Đã xác nhận tiền cọc lưu trú!",
      data: updated,
    });
  } catch (error) {
    console.error("confirmHotelDeposit error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể xác nhận tiền cọc." });
  }
}

/**
 * POST /api/hotel/bookings/:id/check-out
 * Check-out, tự động tính số đêm thực tế - tiền cọc & đẩy sang POS
 */
export async function checkOutHotelBooking(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const parsed = checkoutHotelSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ success: false, message: parsed.error.issues[0]?.message });
    }

    const actorId = getAuthUserId(req);
    const { paymentMethod, extraFee, actualCheckOutDate, pointsToUse, note } =
      parsed.data;

    const existing = await prisma.hotelBooking.findUnique({
      where: { id },
      include: { branch: true, room: true, customer: true },
    });
    if (!existing)
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy đơn lưu trú." });
    if (
      existing.status === HotelBookingStatus.CHECKED_OUT ||
      existing.orderId
    ) {
      return res.status(400).json({
        success: false,
        message: "Đơn này đã được Check-out và tạo hóa đơn.",
      });
    }

    const outDate = actualCheckOutDate
      ? new Date(actualCheckOutDate)
      : new Date();
    const actualNights = calculateHotelNights(existing.checkInDate, outDate);
    const finalExtraFee = extraFee ?? existing.extraFee;
    const totalBeforePoints =
      actualNights * existing.pricePerNightSnapshot + finalExtraFee;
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
          discountAmount: loyaltyDiscount,
          pointsUsed,
          pointsEarned,
          paymentMethod: paymentMethod as PaymentMethod,
          paymentStatus,
          orderType: OrderType.HOTEL,
        },
      });

      const booking = await tx.hotelBooking.update({
        where: { id: existing.id },
        data: {
          actualCheckOutDate: outDate,
          extraFee: finalExtraFee,
          totalAmount: finalTotalAmount,
          note: note !== undefined ? note : existing.note,
          status: HotelBookingStatus.CHECKED_OUT,
          orderId: order.id,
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
          action: "HOTEL_CHECK_OUT_POS",
          entity: "HotelBooking",
          details: {
            bookingId: existing.id,
            orderId: order.id,
            actualNights,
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

      return { booking, order, amountToPay, paymentStatus };
    });

    const qrUrl =
      result.paymentStatus === PaymentStatus.PENDING
        ? buildVietQrUrl(result.amountToPay, result.order.orderCode)
        : null;

    emitBranchSocket(req, existing.branch.code, "hotel:updated", {
      action: "CHECKED_OUT",
      booking: result.booking,
    });
    emitBranchSocket(req, existing.branch.code, "pos:order_created", {
      orderId: result.order.id,
      orderCode: result.order.orderCode,
      orderType: "HOTEL",
    });

    return res.json({
      success: true,
      message:
        result.paymentStatus === PaymentStatus.PAID
          ? `Check-out thành công (${actualNights} đêm) và đã thu tiền!`
          : `Đã Check-out (${actualNights} đêm). Quét VietQR phần còn lại để hoàn tất.`,
      data: {
        booking: result.booking,
        order: result.order,
        actualNights,
        paidDeposit,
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
    console.error("checkOutHotelBooking error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Không thể Check-out." });
  }
}

/**
 * POST /api/hotel/bookings/:id/confirm-payment
 */
export async function confirmHotelPayment(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const actorId = getAuthUserId(req);

    const existing = await prisma.hotelBooking.findUnique({
      where: { id },
      include: { branch: true, order: true },
    });
    if (!existing || !existing.order) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy hóa đơn lưu trú." });
    }

    if (existing.order.paymentStatus === PaymentStatus.PAID) {
      return res.json({
        success: true,
        message: "Hóa đơn Pet Hotel đã được thanh toán trước đó.",
      });
    }

    await prisma.$transaction(async (tx) => {
      const paidAmount = Number(existing.order!.totalAmount ?? 0);
      const earnedPoints = calculateEarnedPoints(paidAmount);

      const transitioned = await tx.order.updateMany({
        where: { id: existing.order!.id, paymentStatus: PaymentStatus.PENDING },
        data: {
          paymentStatus: PaymentStatus.PAID,
          pointsEarned: earnedPoints,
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
          action: "HOTEL_PAYMENT_CONFIRMED",
          entity: "HotelBooking",
          details: {
            bookingId: id,
            orderId: existing.order!.id,
            earnedPoints,
          },
        },
      });
    });

    emitBranchSocket(req, existing.branch.code, "hotel:updated", {
      action: "PAID",
      bookingId: id,
    });
    emitBranchSocket(req, existing.branch.code, "pos:payment_success", {
      orderId: existing.order.id,
    });

    return res.json({
      success: true,
      message: "Đã xác nhận thanh toán hóa đơn Pet Hotel!",
    });
  } catch (error) {
    console.error("confirmHotelPayment error:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi xác nhận thanh toán." });
  }
}
