import { z } from "zod";

export const lookupCustomerQuerySchema = z.object({
  phone: z
    .string("Vui lòng nhập số điện thoại")
    .trim()
    .min(3, "Nhập ít nhất 3 số để tìm khách hàng"),
});

export const createCustomerSchema = z.object({
  phone: z
    .string("Vui lòng nhập số điện thoại")
    .trim()
    .regex(/^(0|\+84)[0-9]{8,10}$/, "Số điện thoại Việt Nam không hợp lệ"),
  name: z
    .string("Vui lòng nhập họ tên khách hàng")
    .trim()
    .min(2, "Họ tên phải có ít nhất 2 ký tự"),
  gender: z.enum(["ANH", "CHI"]).default("ANH"),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
