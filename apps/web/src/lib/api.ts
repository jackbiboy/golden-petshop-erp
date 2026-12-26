import axios, { type InternalAxiosRequestConfig } from "axios";
import {
  ensureServerAwake,
  isServerColdStartError,
  markServerHealthy,
} from "./serverWakeup";

// Origin thật của Backend (dùng cho Socket.io và REST mặc định)
export const API_ORIGIN = (
  import.meta.env.VITE_API_URL || "http://localhost:4000"
)
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api$/, "");

export const API_BASE_URL = API_ORIGIN;

const TOKEN_STORAGE_KEY = "gp_access_token";

export function getStoredAccessToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAccessToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn storage ở chế độ ẩn danh đặc biệt
  }
}

const useSameOriginProxy =
  import.meta.env.PROD && import.meta.env.VITE_API_PROXY === "true";

export const API_REST_BASE = useSameOriginProxy ? "/api" : `${API_ORIGIN}/api`;

export const api = axios.create({
  baseURL: API_REST_BASE,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 20000,
});

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _coldStartRetried?: boolean;
  retryOnColdStart?: boolean;
}

// Tự động đính kèm Bearer token (fallback cho Safari iOS PWA chặn cross-site cookie)
api.interceptors.request.use((config) => {
  const token = getStoredAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Tự đánh thức server Render khi gặp Cold Start (chỉ tự retry với GET/HEAD hoặc request an toàn)
api.interceptors.response.use(
  (response) => {
    markServerHealthy();
    return response;
  },
  async (error: unknown) => {
    if (!axios.isAxiosError(error) || !error.config) {
      return Promise.reject(error);
    }

    const config = error.config as RetryableRequestConfig;
    const method = (config.method ?? "get").toUpperCase();
    const canRetryMethod =
      method === "GET" || method === "HEAD" || Boolean(config.retryOnColdStart);

    if (
      canRetryMethod &&
      !config._coldStartRetried &&
      isServerColdStartError(error)
    ) {
      config._coldStartRetried = true;
      const awake = await ensureServerAwake(API_REST_BASE);
      if (awake) {
        return api.request(config);
      }
    }

    return Promise.reject(error);
  },
);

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
