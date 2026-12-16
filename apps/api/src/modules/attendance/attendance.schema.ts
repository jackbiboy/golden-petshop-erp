import { z } from "zod";

export const getQrQuerySchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
});

export const checkInSchema = z.object({
  qrToken: z
    .string("Vui lòng cung cấp mã QR chấm công")
    .trim()
    .min(1, "Mã QR không được để trống"),
  note: z.string().trim().max(255, "Ghi chú tối đa 255 ký tự").optional(),
});

export type GetQrQuery = z.infer<typeof getQrQuerySchema>;
export type CheckInInput = z.infer<typeof checkInSchema>;
