import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().default(4000),
  CLIENT_URL: z.string().url().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL là bắt buộc"),
  JWT_SECRET: z.string().min(16, "JWT_SECRET phải có ít nhất 16 ký tự"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  ATTENDANCE_QR_SECRET: z
    .string()
    .min(16, "ATTENDANCE_QR_SECRET phải có ít nhất 16 ký tự"),
  ALLOWED_BRANCH_IPS: z.string().default("127.0.0.1,::1,::ffff:127.0.0.1"),
  VIETQR_WEBHOOK_SECRET: z
    .string()
    .default("golden-petshop-vietqr-secret-2026"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Lỗi cấu hình biến môi trường (.env):");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  allowedIpsList: parsed.data.ALLOWED_BRANCH_IPS.split(",")
    .map((ip) => ip.trim())
    .filter(Boolean),
};
