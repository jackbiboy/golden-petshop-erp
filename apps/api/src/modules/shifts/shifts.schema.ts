import { z } from "zod";

export const openShiftSchema = z.object({
  branchId: z.string().uuid("Mã chi nhánh không hợp lệ").optional(),
  openingCash: z.coerce
    .number("Tiền mặt đầu ca phải là số")
    .min(0, "Tiền mặt đầu ca không được âm")
    .max(1_000_000_000, "Số tiền vượt giới hạn cho phép"),
  note: z.string().trim().max(500, "Ghi chú tối đa 500 ký tự").optional(),
});

export const closeShiftSchema = z.object({
  actualCash: z.coerce
    .number("Tiền mặt thực kiểm phải là số")
    .min(0, "Tiền mặt thực kiểm không được âm")
    .max(1_000_000_000, "Số tiền vượt giới hạn cho phép"),
  closingNote: z
    .string()
    .trim()
    .max(500, "Ghi chú chốt ca tối đa 500 ký tự")
    .optional(),
});

export const shiftBranchQuerySchema = z.object({
  branchId: z.string().uuid("Mã chi nhánh không hợp lệ").optional(),
});

export const listShiftsQuerySchema = z.object({
  branchId: z.string().uuid("Mã chi nhánh không hợp lệ").optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const createCashTransactionSchema = z.object({
  type: z.enum(["CASH_IN", "CASH_OUT"]),
  amount: z.coerce
    .number("Số tiền thu/chi phải là số")
    .positive("Số tiền thu/chi phải lớn hơn 0")
    .max(1_000_000_000, "Số tiền vượt giới hạn cho phép"),
  reason: z
    .string("Vui lòng nhập lý do thu/chi két")
    .trim()
    .min(3, "Lý do tối thiểu 3 ký tự")
    .max(200, "Lý do tối đa 200 ký tự"),
  note: z.string().trim().max(500, "Ghi chú tối đa 500 ký tự").optional(),
});

export type OpenShiftInput = z.infer<typeof openShiftSchema>;
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;
export type ListShiftsQuery = z.infer<typeof listShiftsQuerySchema>;
export type CreateCashTransactionInput = z.infer<
  typeof createCashTransactionSchema
>;
