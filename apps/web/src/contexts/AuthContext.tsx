import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import type { User } from "@/types";

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<User | null>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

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
    } catch {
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
      } catch {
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
        const { data } = await api.post<ApiEnvelope<{ user?: User }>>(
          "/auth/login",
          {
            username: username.trim(),
            password,
          },
        );
        const unwrapped = unwrap(data);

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
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, isLoading, login, logout, refreshMe }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth phải được dùng bên trong AuthProvider");
  }
  return ctx;
}
