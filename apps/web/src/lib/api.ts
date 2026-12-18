import axios from "axios";

// Lấy origin sạch (bỏ dấu / dư và bỏ /api nếu lỡ điền vào VITE_API_URL)
export const API_ORIGIN = (
  import.meta.env.VITE_API_URL || "http://localhost:4000"
)
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api$/, "");

export const API_BASE_URL = API_ORIGIN;

export const api = axios.create({
  baseURL: `${API_ORIGIN}/api`,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 15000,
});

export interface ApiEnvelope<T> {
  success: boolean;
  message?: string;
  data: T;
}

export function unwrap<T>(payload: ApiEnvelope<T> | T): T {
  if (
    payload &&
    typeof payload === "object" &&
    "success" in payload &&
    "data" in payload
  ) {
    return (payload as ApiEnvelope<T>).data;
  }
  return payload as T;
}

export function getErrorMessage(
  error: unknown,
  fallback = "Đã có lỗi xảy ra",
): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { message?: string; error?: string }
      | undefined;
    return data?.message || data?.error || error.message || fallback;
  }
  if (error instanceof Error) return error.message;
  return fallback;
}
