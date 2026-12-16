import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { breakBulkSchema, searchProductsQuerySchema } from "./product.schema";
import { productService } from "./product.service";

export const productController = {
  search: asyncHandler(async (req: Request, res: Response) => {
    const query = searchProductsQuerySchema.parse(req.query);
    const data = await productService.searchProducts(query, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      count: data.length,
      data,
    });
  }),

  breakBulk: asyncHandler(async (req: Request, res: Response) => {
    const input = breakBulkSchema.parse(req.body);
    const result = await productService.breakBulk(input, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      message: result.message,
      data: result,
    });
  }),
};
