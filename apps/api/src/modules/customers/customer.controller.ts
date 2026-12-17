import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import {
  createCustomerSchema,
  lookupCustomerQuerySchema,
} from "./customer.schema";
import { customerService } from "./customer.service";

export const customerController = {
  lookup: asyncHandler(async (req: Request, res: Response) => {
    const query = lookupCustomerQuerySchema.parse(req.query);
    const customers = await customerService.lookupByPhone(query.phone);

    res.json({
      success: true,
      count: customers.length,
      data: customers,
    });
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const input = createCustomerSchema.parse(req.body);
    const customer = await customerService.createCustomer(input);

    res.status(201).json({
      success: true,
      message: "Đã thêm mới khách hàng thành công",
      data: customer,
    });
  }),
};
