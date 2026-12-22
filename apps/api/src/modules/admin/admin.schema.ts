import { z } from "zod";

const ROLE_VALUES = ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"] as const;

export const listUsersQuerySchema = z.object({
  q: z.string().trim().optional(),
  branchId: z.string().trim().optional(),
  role: z.enum(ROLE_VALUES).optional(),
});

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Tên đăng nhập phải có ít nhất 3 ký tự")
    .max(40, "Tên đăng nhập tối đa 40 ký tự")
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      "Tên đăng nhập chỉ gồm chữ, số, dấu chấm, gạch dưới hoặc gạch ngang",
    ),
  password: z
    .string()
    .min(6, "Mật khẩu phải có ít nhất 6 ký tự")
    .max(100, "Mật khẩu tối đa 100 ký tự"),
  fullName: z
    .string()
    .trim()
    .min(2, "Họ tên phải có ít nhất 2 ký tự")
    .max(100, "Họ tên tối đa 100 ký tự"),
  phone: z
    .string()
    .trim()
    .max(20, "Số điện thoại tối đa 20 ký tự")
    .optional()
    .nullable(),
  role: z.enum(ROLE_VALUES),
  baseSalary: z.coerce
    .number()
    .finite("Lương cơ bản không hợp lệ")
    .min(0, "Lương cơ bản không được âm"),
  branchId: z.string().trim().min(1, "Vui lòng chọn chi nhánh làm việc"),
});

export const updateUserSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Họ tên phải có ít nhất 2 ký tự")
    .max(100, "Họ tên tối đa 100 ký tự")
    .optional(),
  phone: z
    .string()
    .trim()
    .max(20, "Số điện thoại tối đa 20 ký tự")
    .optional()
    .nullable(),
  role: z.enum(ROLE_VALUES).optional(),
  baseSalary: z.coerce
    .number()
    .finite("Lương cơ bản không hợp lệ")
    .min(0, "Lương cơ bản không được âm")
    .optional(),
  branchId: z.string().trim().min(1, "Chi nhánh không hợp lệ").optional(),
  newPassword: z
    .string()
    .min(6, "Mật khẩu mới phải có ít nhất 6 ký tự")
    .max(100, "Mật khẩu mới tối đa 100 ký tự")
    .optional(),
});

export const updateBranchSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên chi nhánh phải có ít nhất 2 ký tự")
    .max(120, "Tên chi nhánh tối đa 120 ký tự")
    .optional(),
  address: z
    .string()
    .trim()
    .min(2, "Địa chỉ phải có ít nhất 2 ký tự")
    .max(255, "Địa chỉ tối đa 255 ký tự")
    .optional(),
  allowedPublicIp: z
    .string()
    .trim()
    .max(300, "Danh sách IP quá dài")
    .optional()
    .nullable(),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
