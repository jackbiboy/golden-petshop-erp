import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import {
  breakBulkSchema,
  createStocktakeSchema,
  inventoryAlertsQuerySchema,
  listStocktakesQuerySchema,
  searchProductsQuerySchema,
  stocktakeBatchesQuerySchema,
} from "./product.schema";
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

  alerts: asyncHandler(async (req: Request, res: Response) => {
    const query = inventoryAlertsQuerySchema.parse(req.query);
    const data = await productService.getInventoryAlerts(query, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      data,
    });
  }),

  stocktakeBatches: asyncHandler(async (req: Request, res: Response) => {
    const query = stocktakeBatchesQuerySchema.parse(req.query);
    const data = await productService.getStocktakeBatches(query, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      data,
    });
  }),

  createStocktake: asyncHandler(async (req: Request, res: Response) => {
    const input = createStocktakeSchema.parse(req.body);
    const result = await productService.createStocktake(input, {
      userId: req.user!.id,
      role: req.user!.role,
      userBranchId: req.user!.branchId,
      ipAddress: req.ip,
    });

    res.status(201).json({
      success: true,
      message: `Đã lập phiếu kiểm kho ${result.code} thành công`,
      data: result,
    });
  }),

  listStocktakes: asyncHandler(async (req: Request, res: Response) => {
    const query = listStocktakesQuerySchema.parse(req.query);
    const data = await productService.listStocktakes(query, {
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
