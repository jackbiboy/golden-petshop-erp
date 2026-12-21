import { z } from "zod";

export const listAuditLogsQuerySchema = z.object({
  action: z.string().trim().optional(),
  entity: z.string().trim().optional(),
  userId: z.string().uuid("userId không hợp lệ").optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày bắt đầu phải có dạng YYYY-MM-DD")
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày kết thúc phải có dạng YYYY-MM-DD")
    .optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(25),
});

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
