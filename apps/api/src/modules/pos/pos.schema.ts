import { z } from "zod";

export const createOrderSchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  customerId: z.string().trim().min(1, "customerId không hợp lệ").optional(),
  paymentMethod: z.enum(["CASH", "VIETQR", "BANK_TRANSFER", "MPOS"]),
  shippingFee: z.coerce.number().min(0, "Phí ship không được âm").default(0),
  shippingProvider: z.string().trim().max(100).optional(),
  pointsToUse: z.coerce
    .number()
    .int("Số điểm quy đổi phải là số nguyên")
    .min(0, "Số điểm quy đổi không được âm")
    .default(0),
  items: z
    .array(
      z.object({
        productId: z
          .string("productId là bắt buộc")
          .uuid("productId phải là UUID hợp lệ"),
        quantity: z.coerce
          .number("Số lượng phải là số")
          .int("Số lượng phải là số nguyên")
          .min(1, "Số lượng tối thiểu là 1"),
      }),
    )
    .min(1, "Đơn hàng phải có ít nhất 1 sản phẩm"),
});

export const vietqrWebhookSchema = z.object({
  orderCode: z
    .string("orderCode là bắt buộc")
    .trim()
    .min(1, "orderCode không được trống"),
  amount: z.coerce
    .number()
    .positive("Số tiền thanh toán phải lớn hơn 0")
    .optional(),
  transactionId: z.string().trim().optional(),
  transactionRef: z.string().trim().optional(),
});

export const lookupOrderQuerySchema = z.object({
  orderCode: z
    .string("Vui lòng nhập mã hóa đơn gốc")
    .trim()
    .min(3, "Mã hóa đơn tối thiểu 3 ký tự"),
});

export const createOrderReturnSchema = z.object({
  orderCode: z
    .string("Mã hóa đơn là bắt buộc")
    .trim()
    .min(3, "Mã hóa đơn không hợp lệ"),
  reason: z
    .string("Vui lòng nhập lý do đổi/trả hàng")
    .trim()
    .min(3, "Lý do tối thiểu 3 ký tự")
    .max(300, "Lý do tối đa 300 ký tự"),
  refundMethod: z
    .enum(["CASH", "VIETQR", "BANK_TRANSFER", "MPOS"])
    .default("CASH"),
  approverUsername: z.string().trim().optional(),
  approverPassword: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z
          .string("productId là bắt buộc")
          .uuid("productId phải là UUID hợp lệ"),
        quantity: z.coerce
          .number("Số lượng trả phải là số")
          .int("Số lượng trả phải là số nguyên")
          .min(1, "Số lượng trả tối thiểu là 1"),
        batchId: z.string().uuid("batchId không hợp lệ").optional(),
      }),
    )
    .min(1, "Phiếu đổi/trả phải có ít nhất 1 sản phẩm"),
});

export const listOrderReturnsQuerySchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(30),
});

export const listOrdersQuerySchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  search: z
    .string()
    .trim()
    .max(100, "Từ khóa tìm kiếm tối đa 100 ký tự")
    .optional(),
  orderType: z.enum(["RETAIL", "SPA", "HOTEL"]).optional(),
  paymentStatus: z.enum(["PENDING", "PAID", "CANCELLED"]).optional(),
  paymentMethod: z.enum(["CASH", "VIETQR", "BANK_TRANSFER", "MPOS"]).optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày bắt đầu phải có dạng YYYY-MM-DD")
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày kết thúc phải có dạng YYYY-MM-DD")
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const cancelPendingOrderSchema = z.object({
  reason: z
    .string("Vui lòng nhập lý do hủy đơn")
    .trim()
    .min(3, "Lý do hủy đơn tối thiểu 3 ký tự")
    .max(300, "Lý do hủy đơn tối đa 300 ký tự"),
});

export const switchOrderPaymentSchema = z.object({
  paymentMethod: z.enum(["CASH", "MPOS", "BANK_TRANSFER"]),
  note: z.string().trim().max(300, "Ghi chú tối đa 300 ký tự").optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type VietqrWebhookInput = z.infer<typeof vietqrWebhookSchema>;
export type LookupOrderQuery = z.infer<typeof lookupOrderQuerySchema>;
export type CreateOrderReturnInput = z.infer<typeof createOrderReturnSchema>;
export type ListOrderReturnsQuery = z.infer<typeof listOrderReturnsQuerySchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;
export type CancelPendingOrderInput = z.infer<typeof cancelPendingOrderSchema>;
export type SwitchOrderPaymentInput = z.infer<typeof switchOrderPaymentSchema>;
