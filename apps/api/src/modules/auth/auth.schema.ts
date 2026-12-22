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

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string("Vui lòng nhập mật khẩu hiện tại")
      .min(1, "Vui lòng nhập mật khẩu hiện tại"),
    newPassword: z
      .string("Vui lòng nhập mật khẩu mới")
      .min(6, "Mật khẩu mới phải có ít nhất 6 ký tự")
      .max(100, "Mật khẩu mới tối đa 100 ký tự"),
    confirmPassword: z
      .string("Vui lòng xác nhận mật khẩu mới")
      .min(1, "Vui lòng xác nhận mật khẩu mới"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "Mật khẩu mới phải khác mật khẩu hiện tại",
    path: ["newPassword"],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
