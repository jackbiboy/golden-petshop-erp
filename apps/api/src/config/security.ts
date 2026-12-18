import type { CookieOptions } from "express";

export const isProd = process.env.NODE_ENV === "production";

export function assertProdEnv(): void {
  if (!isProd) return;
  const jwtSecret = process.env.JWT_SECRET ?? "";
  if (jwtSecret.length < 16) {
    throw new Error(
      "[FATAL] Production yêu cầu JWT_SECRET dài tối thiểu 16 ký tự.",
    );
  }
  if (!process.env.CORS_ORIGIN && !process.env.CLIENT_URL) {
    console.warn(
      "[WARN] Chưa cấu hình CORS_ORIGIN/CLIENT_URL trong Production, đang fallback localhost.",
    );
  }
}

export function getAllowedOrigins(): string[] {
  const raw =
    process.env.CORS_ORIGIN ||
    process.env.CLIENT_URL ||
    "http://localhost:5173";

  return raw
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

/**
 * - Local dev (http://localhost): sameSite='lax', secure=false
 * - Tách domain (Vercel <-> Render): COOKIE_SAME_SITE='none', secure=true
 * - Chung domain (Docker + Nginx): COOKIE_SAME_SITE='lax', COOKIE_SECURE='true' (nếu HTTPS)
 */
export function getAuthCookieOptions(): CookieOptions {
  const envSameSite = process.env.COOKIE_SAME_SITE?.toLowerCase();
  const sameSite: "lax" | "strict" | "none" =
    envSameSite === "none" || envSameSite === "strict" || envSameSite === "lax"
      ? envSameSite
      : isProd
        ? "none"
        : "lax";

  const secure =
    sameSite === "none"
      ? true
      : process.env.COOKIE_SECURE !== undefined
        ? process.env.COOKIE_SECURE === "true"
        : isProd;

  return {
    httpOnly: true,
    sameSite,
    secure,
    path: "/",
  };
}

export function getWebhookSecret(): string {
  return (process.env.VIETQR_WEBHOOK_SECRET ?? "").trim();
}
