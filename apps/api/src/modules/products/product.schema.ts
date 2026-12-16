import { z } from "zod";

export const searchProductsQuerySchema = z.object({
  q: z.string().trim().optional().default(""),
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  category: z.string().trim().optional(),
});

export const breakBulkSchema = z.object({
  productId: z
    .string("productId là bắt buộc")
    .uuid("productId phải là UUID hợp lệ"),
  bulkQuantity: z.coerce
    .number("Số lượng bao cần xả phải là số")
    .int("Số lượng bao phải là số nguyên")
    .min(1, "Số lượng xả tối thiểu là 1 bao")
    .max(100, "Chỉ được xả tối đa 100 bao một lần"),
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
});

export type SearchProductsQuery = z.infer<typeof searchProductsQuerySchema>;
export type BreakBulkInput = z.infer<typeof breakBulkSchema>;
