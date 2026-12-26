import axios from "axios";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  api,
  getErrorMessage,
  setStoredAccessToken,
  unwrap,
  type ApiEnvelope,
} from "@/lib/api";
import type { User } from "@/types";
import { AuthContext } from "./auth-context";

function isAuthRejectedError(err: unknown): boolean {
  return (
    axios.isAxiosError(err) &&
    (err.response?.status === 401 || err.response?.status === 403)
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshMe = useCallback(async (): Promise<User | null> => {
    try {
      const { data } = await api.get<ApiEnvelope<{ user: User }>>("/auth/me", {
        headers: { "Cache-Control": "no-cache" },
      });
      const unwrapped = unwrap(data);
      setUser(unwrapped.user);
      return unwrapped.user;
    } catch (err) {
      if (isAuthRejectedError(err)) {
        setStoredAccessToken(null);
      }
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data } = await api.get<ApiEnvelope<{ user: User }>>(
          "/auth/me",
          {
            headers: { "Cache-Control": "no-cache" },
          },
        );
        const unwrapped = unwrap(data);
        if (mounted) setUser(unwrapped.user);
      } catch (err) {
        if (isAuthRejectedError(err)) {
          setStoredAccessToken(null);
        }
        if (mounted) setUser(null);
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const login = useCallback(
    async (username: string, password: string): Promise<User> => {
      try {
        const { data } = await api.post<
          ApiEnvelope<{ user?: User; token?: string }>
        >(
          "/auth/login",
          {
            username: username.trim(),
            password,
          },
          { retryOnColdStart: true } as Record<string, unknown>,
        );
        const unwrapped = unwrap(data);

        if (unwrapped?.token) {
          setStoredAccessToken(unwrapped.token);
        }

        if (unwrapped?.user?.branch) {
          setUser(unwrapped.user);
          return unwrapped.user;
        }

        const me = await refreshMe();
        if (!me) {
          throw new Error(
            "Không thể tải thông tin tài khoản sau khi đăng nhập",
          );
        }
        return me;
      } catch (err) {
        if (isAuthRejectedError(err)) {
          setStoredAccessToken(null);
        }
        throw new Error(
          getErrorMessage(err, "Tên đăng nhập hoặc mật khẩu không đúng"),
        );
      }
    },
    [refreshMe],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Bỏ qua lỗi mạng khi đăng xuất
    } finally {
      setStoredAccessToken(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, isLoading, login, logout, refreshMe }}>
      {children}
    </AuthContext.Provider>
  );
}
