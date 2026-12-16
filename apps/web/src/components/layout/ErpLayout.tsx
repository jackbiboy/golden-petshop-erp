import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import {
  PawPrint,
  Store,
  Package,
  QrCode,
  LogOut,
  Menu,
  X,
  Radio,
  Building2,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useSocket } from "@/contexts/SocketContext";
import { useToast } from "@/components/ui/Toast";
import { formatVnd } from "@/lib/format";
import type { Role } from "@/types";

interface NavItem {
  to: string;
  label: string;
  sublabel: string;
  icon: typeof Store;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  {
    to: "/pos",
    label: "POS Bán hàng",
    sublabel: "Thu ngân & VietQR",
    icon: Store,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
  },
  {
    to: "/inventory",
    label: "Kho & Sản phẩm",
    sublabel: "Tồn FEFO & Xả bao",
    icon: Package,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
  },
  {
    to: "/attendance",
    label: "Chấm công QR",
    sublabel: "QR 30s chống fake IP",
    icon: QrCode,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
  },
];

const ROLE_BADGE_MAP: Record<Role, string> = {
  ADMIN: "bg-amber-100 text-amber-700 border-amber-200",
  ACCOUNTANT: "bg-cream-100 text-espresso-700 border-cream-300",
  MANAGER: "bg-sage-50 text-sage-700 border-sage-600/20",
  STAFF: "bg-cream-100 text-espresso-700 border-cream-300",
};

export function ErpLayout() {
  const { user, logout } = useAuth();
  const { socket, isConnected, joinedBranchCode } = useSocket();
  const toast = useToast();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Lắng nghe thông báo real-time toàn cục cho chi nhánh đang trực
  useEffect(() => {
    if (!socket) return;

    const onPaymentSuccess = (payload: {
      orderCode?: string;
      totalAmount?: number;
      amount?: number;
    }) => {
      const amount = payload?.totalAmount ?? payload?.amount;
      toast.success(
        `VietQR đã nhận thanh toán!`,
        `Đơn ${payload?.orderCode || ""} ${amount ? `• ${formatVnd(amount)}` : ""}`,
      );
    };

    const onCheckedIn = (payload: {
      fullName?: string;
      user?: { fullName?: string };
      isValidIp?: boolean;
    }) => {
      const name = payload?.fullName || payload?.user?.fullName || "Nhân viên";
      if (payload?.isValidIp === false) {
        toast.warning(
          `${name} check-in ngoài IP cửa hàng`,
          "Đã ghi nhận cảnh báo",
        );
      } else {
        toast.info(`${name} vừa chấm công thành công`);
      }
    };

    socket.on("pos:payment_success", onPaymentSuccess);
    socket.on("attendance:checked_in", onCheckedIn);

    return () => {
      socket.off("pos:payment_success", onPaymentSuccess);
      socket.off("attendance:checked_in", onCheckedIn);
    };
  }, [socket, toast]);

  if (!user) return null;

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    item.roles.includes(user.role),
  );

  const currentNav =
    visibleNavItems.find((item) => location.pathname.startsWith(item.to)) ??
    visibleNavItems[0];

  const SidebarContent = (
    <div className="h-full flex flex-col bg-cream-100 border-r border-cream-200">
      {/* Brand */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-cream-200">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
            <PawPrint className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-espresso-900 leading-tight">
              Golden Petshop
            </p>
            <p className="text-[11px] font-medium text-espresso-500">
              ERP & POS v1.0
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-espresso-500 hover:bg-cream-200 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Chi nhánh hiện tại */}
      <div className="px-4 pt-4">
        <div className="p-3 rounded-xl bg-surface border border-cream-200 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-espresso-500">
              Chi nhánh đang trực
            </p>
            <p className="text-xs font-bold text-espresso-900 truncate">
              {user.branch.name}{" "}
              <span className="font-mono text-amber-700">
                ({user.branch.code})
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
        <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-espresso-400 mb-2">
          Phân hệ nghiệp vụ
        </p>
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition border ${
                  isActive
                    ? "bg-surface border-amber-300 shadow-xs text-espresso-900"
                    : "border-transparent text-espresso-700 hover:bg-cream-200/60"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isActive
                        ? "bg-amber-500 text-white"
                        : "bg-cream-200/70 text-espresso-700"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-tight truncate">
                      {item.label}
                    </p>
                    <p className="text-[11px] text-espresso-500 truncate mt-0.5">
                      {item.sublabel}
                    </p>
                  </div>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* User & Logout */}
      <div className="p-4 border-t border-cream-200 space-y-3 bg-cream-100">
        {user.role === "STAFF" && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-700">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>RBAC: Giá vốn được ẩn với tài khoản Thu ngân</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-bold text-espresso-900 truncate">
              {user.fullName}
            </p>
            <p className="text-xs font-mono text-espresso-500 truncate">
              @{user.username}
            </p>
          </div>
          <span
            className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${ROLE_BADGE_MAP[user.role]}`}
          >
            {user.role}
          </span>
        </div>

        <button
          type="button"
          onClick={() => logout()}
          className="w-full py-2 px-3 rounded-xl bg-surface hover:bg-terracotta-50 border border-cream-200 hover:border-terracotta-600/30 text-espresso-700 hover:text-terracotta-700 text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Đăng xuất
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-cream-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-68 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-espresso-900/30 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] h-full">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar */}
        <header className="h-16 bg-surface/90 backdrop-blur-sm border-b border-cream-200 px-4 md:px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-cream-100 text-espresso-700 hover:bg-cream-200 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base md:text-lg font-bold text-espresso-900 truncate">
                {currentNav?.label}
              </h1>
              <p className="text-xs text-espresso-500 hidden sm:block">
                {currentNav?.sublabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                isConnected
                  ? "bg-sage-50 text-sage-700 border-sage-600/20"
                  : "bg-terracotta-50 text-terracotta-700 border-terracotta-600/20"
              }`}
            >
              <Radio
                className={`w-3.5 h-3.5 ${isConnected ? "animate-pulse" : ""}`}
              />
              <span className="hidden sm:inline">
                {isConnected
                  ? `Real-time • ${joinedBranchCode}`
                  : "Mất kết nối Socket"}
              </span>
              <span className="sm:hidden">
                {isConnected ? "Live" : "Offline"}
              </span>
            </span>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
