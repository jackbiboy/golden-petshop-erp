import { z } from "zod";

export const searchProductsQuerySchema = z.object({
  q: z.string().trim().optional().default(""),
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  category: z.string().trim().optional(),
});

export const createProductSchema = z.object({
  sku: z
    .string("SKU là bắt buộc")
    .trim()
    .min(2, "SKU tối thiểu 2 ký tự")
    .max(50, "SKU tối đa 50 ký tự"),
  barcode: z
    .string()
    .trim()
    .max(64, "Barcode tối đa 64 ký tự")
    .optional()
    .nullable(),
  name: z
    .string("Tên sản phẩm là bắt buộc")
    .trim()
    .min(2, "Tên sản phẩm tối thiểu 2 ký tự")
    .max(200, "Tên sản phẩm tối đa 200 ký tự"),
  category: z
    .string("Danh mục là bắt buộc")
    .trim()
    .min(2, "Danh mục tối thiểu 2 ký tự")
    .max(80, "Danh mục tối đa 80 ký tự"),
  unit: z
    .string("Đơn vị tính là bắt buộc")
    .trim()
    .min(1, "Đơn vị tính không được trống")
    .max(30, "Đơn vị tính tối đa 30 ký tự"),
  costPrice: z.coerce
    .number("Giá vốn phải là số")
    .min(0, "Giá vốn không được âm"),
  sellPrice: z.coerce
    .number("Giá bán phải là số")
    .min(0, "Giá bán không được âm"),
  minStock: z.coerce
    .number("Định mức tồn tối thiểu phải là số")
    .int("Định mức tồn phải là số nguyên")
    .min(0, "Định mức tồn không được âm")
    .default(5),
  parentId: z.string().uuid("parentId không hợp lệ").optional().nullable(),
  conversionRate: z.coerce
    .number("Tỷ lệ quy đổi phải là số")
    .int("Tỷ lệ quy đổi phải là số nguyên")
    .min(1, "Tỷ lệ quy đổi tối thiểu là 1")
    .default(1),
});

export const updateProductSchema = createProductSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Cần ít nhất 1 trường để cập nhật sản phẩm",
  });

export const createStockReceiptSchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  supplierName: z.string().trim().max(150).optional().nullable(),
  note: z.string().trim().max(300).optional().nullable(),
  updateProductCostPrice: z.boolean().optional().default(true),
  items: z
    .array(
      z.object({
        productId: z
          .string("productId là bắt buộc")
          .uuid("productId phải là UUID hợp lệ"),
        batchCode: z
          .string("Mã lô là bắt buộc")
          .trim()
          .min(2, "Mã lô tối thiểu 2 ký tự")
          .max(60, "Mã lô tối đa 60 ký tự"),
        expiryDate: z.string().trim().optional().nullable(),
        quantity: z.coerce
          .number("Số lượng nhập phải là số")
          .int("Số lượng nhập phải là số nguyên")
          .min(1, "Số lượng nhập tối thiểu là 1"),
        unitCost: z.coerce
          .number("Giá nhập phải là số")
          .min(0, "Giá nhập không được âm"),
      }),
    )
    .min(1, "Phiếu nhập kho phải có ít nhất 1 dòng hàng"),
});

export const listStockReceiptsQuerySchema = z.object({
  branchId: z.string().uuid("branchId không hợp lệ").optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(30),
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
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateStockReceiptInput = z.infer<typeof createStockReceiptSchema>;
export type ListStockReceiptsQuery = z.infer<
  typeof listStockReceiptsQuerySchema
>;
export type BreakBulkInput = z.infer<typeof breakBulkSchema>;
export type InventoryAlertsQuery = z.infer<typeof inventoryAlertsQuerySchema>;
export type StocktakeBatchesQuery = z.infer<typeof stocktakeBatchesQuerySchema>;
export type CreateStocktakeInput = z.infer<typeof createStocktakeSchema>;
export type ListStocktakesQuery = z.infer<typeof listStocktakesQuerySchema>;
