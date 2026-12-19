import { z } from "zod";

const hotelRoomTypeEnum = z.enum([
  "STANDARD_DOG",
  "VIP_DOG",
  "STANDARD_CAT",
  "VIP_CAT",
]);

export const createHotelRoomSchema = z
  .object({
    branchId: z.string().min(1).optional(),
    code: z.string().trim().min(2, "Mã phòng tối thiểu 2 ký tự").optional(),
    name: z.string().trim().min(2, "Tên phòng tối thiểu 2 ký tự"),
    roomType: hotelRoomTypeEnum.optional(),
    type: hotelRoomTypeEnum.optional(),
    species: z.enum(["DOG", "CAT", "ALL"]).default("ALL"),
    maxWeight: z.coerce.number().positive().default(15),
    pricePerNight: z.coerce
      .number()
      .int()
      .positive("Đơn giá/đêm phải lớn hơn 0"),
  })
  .refine((d) => Boolean(d.roomType || d.type), {
    message: "Vui lòng chọn loại phòng",
    path: ["roomType"],
  });

export const createHotelBookingSchema = z.object({
  branchId: z.string().min(1).optional(),
  roomId: z.string().min(1, "Vui lòng chọn phòng/chuồng"),
  customerId: z.string().min(1, "Vui lòng chọn khách hàng"),
  petId: z.string().min(1, "Vui lòng chọn thú cưng"),
  checkInDate: z.string().min(1, "Vui lòng chọn ngày nhận bé"),
  expectedCheckOutDate: z.string().min(1, "Vui lòng chọn ngày trả dự kiến"),
  depositAmount: z.coerce.number().min(0).default(0),
  extraFee: z.coerce.number().min(0).default(0),
  feedingInstruction: z.string().max(500).optional().nullable(),
  belongings: z.string().max(500).optional().nullable(),
  note: z.string().max(500).optional().nullable(),
  checkInImmediately: z.boolean().default(false),
});

export const addCareLogSchema = z.object({
  logType: z.enum(["FEEDING", "POTTY", "PLAY", "HEALTH_CHECK", "MEDICATION"]),
  content: z
    .string()
    .min(2, "Vui lòng nhập nội dung nhật ký chăm sóc")
    .max(500),
});

export const hotelDepositQrSchema = z.object({
  amount: z.coerce.number().positive().optional(),
});

export const checkoutHotelSchema = z.object({
  paymentMethod: z.enum(["CASH", "VIETQR", "BANK_TRANSFER", "MPOS"]),
  extraFee: z.coerce.number().min(0).optional(),
  actualCheckOutDate: z.string().optional(),
  pointsToUse: z.coerce.number().int().min(0).default(0),
  note: z.string().max(500).optional().nullable(),
});
