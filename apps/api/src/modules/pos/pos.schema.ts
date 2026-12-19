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

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type VietqrWebhookInput = z.infer<typeof vietqrWebhookSchema>;
