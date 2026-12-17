import { z } from "zod";

export const checkInSchema = z.object({
  type: z.enum(["CHECK_IN", "CHECK_OUT"]).optional(),
  deviceId: z
    .string("Thiếu mã định danh thiết bị")
    .trim()
    .min(8, "Mã thiết bị không hợp lệ"),
  deviceName: z.string().trim().max(120).optional(),
  note: z.string().trim().max(255).optional(),
});

export type CheckInInput = z.infer<typeof checkInSchema>;
