import { z } from "zod";

export const createSpaAppointmentSchema = z.object({
  branchId: z.string().min(1).optional(),
  customerId: z.string().min(1, "Vui lòng chọn khách hàng"),
  petId: z.string().min(1, "Vui lòng chọn thú cưng"),
  serviceId: z.string().min(1, "Vui lòng chọn dịch vụ Spa"),
  groomerId: z.string().min(1).optional().nullable(),
  scheduledAt: z.string().min(1, "Vui lòng chọn giờ hẹn"),
  petWeight: z.coerce.number().positive("Cân nặng phải lớn hơn 0").optional(),
  extraFee: z.coerce.number().min(0).default(0),
  discountAmount: z.coerce.number().min(0).default(0),
  depositAmount: z.coerce.number().min(0).default(0),
  note: z.string().max(500).optional().nullable(),
});

export const updateSpaStatusSchema = z.object({
  status: z.enum([
    "BOOKED",
    "CHECKED_IN",
    "IN_PROGRESS",
    "COMPLETED",
    "PAID",
    "CANCELLED",
  ]),
  groomerId: z.string().min(1).optional().nullable(),
  extraFee: z.coerce.number().min(0).optional(),
  discountAmount: z.coerce.number().min(0).optional(),
  note: z.string().max(500).optional().nullable(),
});

export const spaDepositQrSchema = z.object({
  amount: z.coerce.number().positive("Số tiền cọc phải lớn hơn 0").optional(),
});

export const checkoutSpaSchema = z.object({
  paymentMethod: z.enum(["CASH", "VIETQR", "BANK_TRANSFER", "MPOS"]),
  extraFee: z.coerce.number().min(0).optional(),
  discountAmount: z.coerce.number().min(0).optional(),
  pointsToUse: z.coerce.number().int().min(0).default(0),
  note: z.string().max(500).optional().nullable(),
});

export const createSpaServiceSchema = z.object({
  code: z.string().trim().min(2, "Mã dịch vụ tối thiểu 2 ký tự").optional(),
  name: z.string().trim().min(2, "Tên dịch vụ tối thiểu 2 ký tự"),
  description: z.string().optional().nullable(),
  durationMinutes: z.coerce.number().int().min(15).optional(),
  durationMins: z.coerce.number().int().min(15).optional(),
  tiers: z
    .array(
      z.object({
        species: z.enum(["ALL", "DOG", "CAT", "OTHER"]).default("ALL"),
        minWeight: z.coerce.number().min(0),
        maxWeight: z.coerce.number().positive(),
        price: z.coerce.number().int().min(0),
      }),
    )
    .min(1, "Cần ít nhất 1 mức giá theo cân nặng"),
});
