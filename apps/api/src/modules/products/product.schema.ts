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

export const inventoryAlertsQuerySchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  days: z.coerce.number().int().min(1).max(365).optional().default(60),
});

export const stocktakeBatchesQuerySchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
});

export const createStocktakeSchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  note: z
    .string("Vui lòng nhập ghi chú phiếu kiểm kho")
    .trim()
    .min(3, "Ghi chú phiếu kiểm kho tối thiểu 3 ký tự")
    .max(300, "Ghi chú tối đa 300 ký tự"),
  items: z
    .array(
      z.object({
        batchId: z
          .string("batchId là bắt buộc")
          .uuid("batchId phải là UUID hợp lệ"),
        actualQty: z.coerce
          .number("Số lượng thực tế phải là số")
          .int("Số lượng thực tế phải là số nguyên")
          .min(0, "Số lượng thực tế không được âm"),
        reason: z
          .string("Bắt buộc nhập lý do điều chỉnh")
          .trim()
          .min(3, "Lý do điều chỉnh tối thiểu 3 ký tự")
          .max(250, "Lý do tối đa 250 ký tự"),
      }),
    )
    .min(1, "Phiếu kiểm kho phải có ít nhất 1 lô hàng"),
});

export const listStocktakesQuerySchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(30),
});

export type SearchProductsQuery = z.infer<typeof searchProductsQuerySchema>;
export type BreakBulkInput = z.infer<typeof breakBulkSchema>;
export type InventoryAlertsQuery = z.infer<typeof inventoryAlertsQuerySchema>;
export type StocktakeBatchesQuery = z.infer<typeof stocktakeBatchesQuerySchema>;
export type CreateStocktakeInput = z.infer<typeof createStocktakeSchema>;
export type ListStocktakesQuery = z.infer<typeof listStocktakesQuerySchema>;
