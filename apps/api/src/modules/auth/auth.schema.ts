import { z } from "zod";

export const loginSchema = z.object({
  username: z
    .string("Vui lòng nhập tên đăng nhập")
    .trim()
    .min(1, "Tên đăng nhập không được để trống"),
  password: z
    .string("Vui lòng nhập mật khẩu")
    .min(1, "Mật khẩu không được để trống"),
});

export type LoginInput = z.infer<typeof loginSchema>;
