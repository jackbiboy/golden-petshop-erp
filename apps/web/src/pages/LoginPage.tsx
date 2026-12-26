import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";
import {
  PawPrint,
  Lock,
  User as UserIcon,
  ShieldCheck,
  QrCode,
  PackageCheck,
  AlertCircle,
  Loader2,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import type { Role } from "@/types";

interface DemoAccount {
  username: string;
  role: Role;
  label: string;
  description: string;
  badgeClass: string;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    username: "admin",
    role: "ADMIN",
    label: "Chủ hệ thống (Admin)",
    description: "Toàn quyền ERP, xem Giá vốn, xả bao, duyệt chấm công",
    badgeClass: "bg-amber-100 text-amber-700 border-amber-200",
  },
  {
    username: "manager_q1",
    role: "MANAGER",
    label: "Quản lý CN Quận 1",
    description: "Quản lý kho GP-Q1, xem Giá vốn, mở QR chấm công",
    badgeClass: "bg-sage-50 text-sage-700 border-sage-600/20",
  },
  {
    username: "staff_q1",
    role: "STAFF",
    label: "Thu ngân CN Quận 1",
    description: "Bán POS, check-in QR. Bị ẩn cột Giá vốn (RBAC)",
    badgeClass: "bg-cream-100 text-espresso-700 border-cream-300",
  },
];

export function LoginPage() {
  const { user, isLoading, login } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-cream-50 flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-amber-600" />
      </div>
    );
  }

  if (user) {
    return <Navigate to="/pos" replace />;
  }

  const handleLogin = async (u: string, p: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await login(u, p);
      navigate("/pos", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại");
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu");
      return;
    }
    await handleLogin(username, password);
  };

  const handleQuickDemo = async (demoUsername: string) => {
    setUsername(demoUsername);
    setPassword("123456");
    await handleLogin(demoUsername, "123456");
  };

  return (
    <div className="min-h-screen bg-cream-50 flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-surface border border-cream-200 rounded-3xl overflow-hidden shadow-sm">
        {/* Cột trái: Brand & Highlights */}
        <div className="lg:col-span-5 bg-cream-100 border-b lg:border-b-0 lg:border-r border-cream-200 p-8 flex flex-col justify-between gap-8">
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
                <PawPrint className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-espresso-900 leading-tight">
                  Golden Petshop
                </h1>
                <p className="text-xs font-medium text-espresso-500">
                  ERP & POS System
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-espresso-900 leading-snug">
                Quản trị chuỗi Petshop chuẩn doanh nghiệp
              </h2>
              <p className="text-sm text-espresso-500 leading-relaxed">
                Giao diện vàng kem dịu mắt tối ưu cho ca làm việc 8 tiếng tại
                quầy thu ngân và kho hàng.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              <div className="flex items-start gap-3 p-3 rounded-2xl bg-surface/80 border border-cream-200">
                <PackageCheck className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-espresso-900">
                    Kho FEFO & Xả bao 10kg → 1kg
                  </p>
                  <p className="text-xs text-espresso-500">
                    Trừ lô cận date tự động, chống âm kho trong transaction.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-surface/80 border border-cream-200">
                <QrCode className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-espresso-900">
                    VietQR & Chấm công QR động 30s
                  </p>
                  <p className="text-xs text-espresso-500">
                    Đồng bộ tức thì qua Socket.io theo từng room chi nhánh.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-2xl bg-surface/80 border border-cream-200">
                <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-espresso-900">
                    Bảo mật HttpOnly Cookie & RBAC
                  </p>
                  <p className="text-xs text-espresso-500">
                    Kiểm soát phân quyền chặt chẽ từ tầng API đến giao diện.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <p className="text-xs text-espresso-400">
            Chi nhánh hoạt động:{" "}
            <span className="font-mono font-medium text-espresso-700">
              GP-Q1
            </span>{" "}
            •{" "}
            <span className="font-mono font-medium text-espresso-700">
              GP-Q7
            </span>
          </p>
        </div>

        {/* Cột phải: Form Login + Quick Demo */}
        <div className="lg:col-span-7 p-8 md:p-10 flex flex-col justify-center">
          <div className="max-w-md w-full mx-auto space-y-6">
            <div>
              <h3 className="text-xl font-bold text-espresso-900">
                Đăng nhập hệ thống
              </h3>
              <p className="text-sm text-espresso-500 mt-1">
                Nhập tài khoản nhân viên hoặc chọn nhanh tài khoản demo bên
                dưới.
              </p>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-terracotta-50 border border-terracotta-600/20 text-terracotta-700 text-sm">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={onSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
                  Tên đăng nhập
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="VD: admin, manager_q1, staff_q1"
                    autoComplete="username"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
                  Mật khẩu
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    autoComplete="current-password"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white font-semibold text-sm transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? "Đang xác thực..." : "Đăng nhập"}
              </button>
            </form>

            {/* Khu vực Quick Demo Login */}
            <div className="pt-4 border-t border-cream-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-espresso-700">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  Đăng nhập nhanh để test RBAC (Mật khẩu: 123456)
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.username}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleQuickDemo(acc.username)}
                    className="w-full text-left p-3 rounded-xl bg-cream-50 hover:bg-amber-50 border border-cream-200 hover:border-amber-300 transition flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60 group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-espresso-900 group-hover:text-amber-700">
                          {acc.label}
                        </span>
                        <span className="text-[11px] font-mono text-espresso-500">
                          @{acc.username}
                        </span>
                      </div>
                      <p className="text-xs text-espresso-500 truncate mt-0.5">
                        {acc.description}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${acc.badgeClass}`}
                    >
                      {acc.role}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
