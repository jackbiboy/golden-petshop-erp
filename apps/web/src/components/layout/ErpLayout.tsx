import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import {
  PawPrint,
  Store,
  Package,
  Fingerprint,
  LogOut,
  Menu,
  X,
  Radio,
  Building2,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Megaphone,
  BarChart3,
  WalletCards,
  HeartHandshake,
  Scissors,
  BedDouble,
  ScrollText,
  UserCog,
  Calculator,
  KeyRound,
  RefreshCw,
  ReceiptText,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useSocket } from "@/contexts/socket-context";
import { useToast } from "@/components/ui/toast-context";
import { formatVnd } from "@/lib/format";
import type { Role } from "@/types";
import { ChangePasswordModal } from "./ChangePasswordModal";
import {
  applyPwaUpdate,
  checkPwaUpdateNow,
  usePwaUpdate,
} from "@/lib/pwaUpdate";
import { ErrorBoundary } from "../ui/ErrorBoundary";

type NavGroup = "BÁN HÀNG & DỊCH VỤ" | "KHO VẬN" | "QUẢN LÝ";

interface NavItem {
  to: string;
  label: string;
  sublabel: string;
  icon: typeof Store;
  roles: Role[];
  group: NavGroup;
}

const NAV_GROUPS: NavGroup[] = ["BÁN HÀNG & DỊCH VỤ", "KHO VẬN", "QUẢN LÝ"];

const NAV_ITEMS: NavItem[] = [
  {
    to: "/pos",
    label: "POS Bán hàng",
    sublabel: "Thu ngân & VietQR",
    icon: Store,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "BÁN HÀNG & DỊCH VỤ",
  },
  {
    to: "/customers",
    label: "Khách & Thú cưng",
    sublabel: "CRM, Nhãn & QR Cọc",
    icon: HeartHandshake,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "BÁN HÀNG & DỊCH VỤ",
  },
  {
    to: "/spa",
    label: "Spa & Grooming",
    sublabel: "Đặt lịch theo cân & QR Cọc",
    icon: Scissors,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "BÁN HÀNG & DỊCH VỤ",
  },
  {
    to: "/hotel",
    label: "Pet Hotel",
    sublabel: "Sơ đồ chuồng & Lưu trú",
    icon: BedDouble,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "BÁN HÀNG & DỊCH VỤ",
  },
  {
    to: "/shifts",
    label: "Chốt ca Thu ngân",
    sublabel: "Mở ca, Kết két & Giao ca",
    icon: Calculator,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "BÁN HÀNG & DỊCH VỤ",
  },
  {
    to: "/orders",
    label: "Tra cứu Hóa đơn",
    sublabel: "Đơn treo, In bill & CSV",
    icon: ReceiptText,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "BÁN HÀNG & DỊCH VỤ",
  },
  {
    to: "/inventory",
    label: "Kho & Sản phẩm",
    sublabel: "Tồn FEFO & Xả bao",
    icon: Package,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "KHO VẬN",
  },
  {
    to: "/dashboard",
    label: "Báo cáo & Thống kê",
    sublabel: "Doanh thu, Lợi nhuận & FEFO",
    icon: BarChart3,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "QUẢN LÝ",
  },
  {
    to: "/attendance",
    label: "Chấm công",
    sublabel: "Wi-Fi 1 chạm & Khóa thiết bị",
    icon: Fingerprint,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER", "STAFF"],
    group: "QUẢN LÝ",
  },
  {
    to: "/payroll",
    label: "Bảng công & Lương",
    sublabel: "Tổng hợp tháng & Xuất CSV",
    icon: WalletCards,
    roles: ["ADMIN", "ACCOUNTANT", "MANAGER"],
    group: "QUẢN LÝ",
  },
  {
    to: "/audit-logs",
    label: "Nhật ký Kiểm toán",
    sublabel: "Truy vết thao tác & Tồn kho",
    icon: ScrollText,
    roles: ["ADMIN", "ACCOUNTANT"],
    group: "QUẢN LÝ",
  },
  {
    to: "/admin",
    label: "Nhân sự & Chi nhánh",
    sublabel: "Tài khoản, Lương & IP Wi-Fi",
    icon: UserCog,
    roles: ["ADMIN"],
    group: "QUẢN LÝ",
  },
];

const ROLE_BADGE_MAP: Record<Role, string> = {
  ADMIN: "bg-amber-100 text-amber-700 border-amber-200",
  ACCOUNTANT: "bg-cream-100 text-espresso-700 border-cream-300",
  MANAGER: "bg-sage-50 text-sage-700 border-sage-600/20",
  STAFF: "bg-cream-100 text-espresso-700 border-cream-300",
};

const SIDEBAR_COLLAPSE_KEY = "gp_sidebar_collapsed";

export function ErpLayout() {
  const { user, logout } = useAuth();
  const { socket, isConnected, joinedBranchCode } = useSocket();
  const toast = useToast();
  const location = useLocation();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "true";
    } catch {
      return false;
    }
  });

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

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
        "VietQR đã nhận thanh toán!",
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

  const { needRefresh, isUpdating, isChecking } = usePwaUpdate();
  const hasNotifiedUpdateRef = useRef(false);

  useEffect(() => {
    if (needRefresh && !hasNotifiedUpdateRef.current) {
      hasNotifiedUpdateRef.current = true;
      toast.info(
        "Đã có phiên bản mới!",
        "Vui lòng hoàn tất phiên việc đang làm rồi bấm nút Cập nhật trên thanh tiêu đề.",
      );
    }
  }, [needRefresh, toast]);

  const handleUpdateButtonClick = async () => {
    if (needRefresh) {
      await applyPwaUpdate();
      return;
    }
    const status = await checkPwaUpdateNow();
    if (status === "UP_TO_DATE") {
      toast.success("Bạn đang dùng phiên bản mới nhất");
    } else if (status === "UPDATE_AVAILABLE") {
      toast.info(
        "Đang tải bản cập nhật mới...",
        "Hoàn tất công việc hiện tại rồi bấm Cập nhật khi nút sáng lên.",
      );
    } else {
      toast.info(
        "Chế độ kiểm tra cập nhật chỉ hoạt động trên bản Production PWA",
      );
    }
  };
  if (!user) return null;

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    item.roles.includes(user.role),
  );

  const currentNav =
    visibleNavItems.find((item) => location.pathname.startsWith(item.to)) ??
    visibleNavItems[0];

  const renderSidebar = (isCompact: boolean) => (
    <div className="h-full flex flex-col bg-cream-100 border-r border-cream-200 select-none">
      {/* Brand + Nút Collapse (Desktop) / Close (Mobile) */}
      <div
        className={`h-16 flex items-center border-b border-cream-200 ${
          isCompact ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        {!isCompact ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
              <PawPrint className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-espresso-900 leading-tight truncate">
                Golden Petshop
              </p>
              <p className="text-[11px] font-medium text-espresso-500">
                ERP & POS v1.0
              </p>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={toggleCollapse}
            title="Mở rộng menu"
            className="w-10 h-10 rounded-xl bg-amber-500 hover:bg-amber-600 text-white flex items-center justify-center shadow-xs transition cursor-pointer"
          >
            <PawPrint className="w-5 h-5" />
          </button>
        )}

        {/* Nút Collapse trên Desktop */}
        {!isCompact && (
          <button
            type="button"
            onClick={toggleCollapse}
            title="Thu gọn menu"
            className="hidden lg:flex p-1.5 rounded-lg text-espresso-500 hover:text-espresso-900 hover:bg-cream-200 transition cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}

        {/* Nút đóng Drawer trên Mobile */}
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-espresso-500 hover:bg-cream-200 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Chi nhánh hiện tại */}
      <div className={isCompact ? "px-2 pt-3" : "px-4 pt-4"}>
        {isCompact ? (
          <div
            title={`Chi nhánh: ${user.branch.name} (${user.branch.code})`}
            className="py-2 px-1 rounded-xl bg-surface border border-cream-200 flex flex-col items-center gap-0.5"
          >
            <Building2 className="w-4 h-4 text-amber-600" />
            <span className="text-[10px] font-mono font-bold text-amber-700">
              {user.branch.code}
            </span>
          </div>
        ) : (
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
        )}
      </div>

      {/* Navigation */}
      <nav
        className={`flex-1 py-4 space-y-4 overflow-y-auto ${
          isCompact ? "px-2" : "px-3"
        }`}
      >
        {NAV_GROUPS.map((groupName) => {
          const groupItems = visibleNavItems.filter(
            (item) => item.group === groupName,
          );
          if (groupItems.length === 0) return null;

          return (
            <div key={groupName} className="space-y-1">
              {!isCompact ? (
                <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-espresso-400 mb-1.5">
                  {groupName}
                </p>
              ) : (
                <div className="mx-2 my-2 border-t border-cream-200 first:hidden" />
              )}

              {groupItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={
                      isCompact ? `${item.label} — ${item.sublabel}` : undefined
                    }
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center rounded-xl transition border ${
                        isCompact
                          ? "justify-center p-2.5"
                          : "gap-3 px-3.5 py-2.5"
                      } ${
                        isActive
                          ? "bg-surface border-amber-300 shadow-xs text-espresso-900"
                          : "border-transparent text-espresso-700 hover:bg-cream-200/60"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive
                              ? "bg-amber-500 text-white"
                              : "bg-cream-200/70 text-espresso-700"
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        {!isCompact && (
                          <div className="min-w-0">
                            <p className="text-sm font-semibold leading-tight truncate">
                              {item.label}
                            </p>
                            <p className="text-[11px] text-espresso-500 truncate mt-0.5">
                              {item.sublabel}
                            </p>
                          </div>
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Nút mở rộng lại khi đang collapse */}
      {isCompact && (
        <div className="px-2 pb-2 hidden lg:block">
          <button
            type="button"
            onClick={toggleCollapse}
            title="Mở rộng menu"
            className="w-full py-2 rounded-xl bg-cream-200/60 hover:bg-cream-200 text-espresso-700 flex items-center justify-center transition cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* User & Logout */}
      <div
        className={`border-t border-cream-200 bg-cream-100 ${
          isCompact ? "p-2 space-y-2" : "p-4 space-y-3"
        }`}
      >
        {user.role === "STAFF" &&
          (isCompact ? (
            <div
              title="RBAC: Giá vốn được ẩn với tài khoản Thu ngân"
              className="py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center"
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-700">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>RBAC: Giá vốn được ẩn với tài khoản Thu ngân</span>
            </div>
          ))}

        {!isCompact ? (
          <>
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
              onClick={() => setChangePwdOpen(true)}
              className="w-full py-2 px-3 rounded-xl bg-surface hover:bg-amber-50 border border-cream-200 hover:border-amber-300 text-espresso-700 hover:text-amber-800 text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Đổi mật khẩu
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="w-full py-2 px-3 rounded-xl bg-surface hover:bg-terracotta-50 border border-cream-200 hover:border-terracotta-600/30 text-espresso-700 hover:text-terracotta-700 text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Đăng xuất
            </button>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <div
              title={`${user.fullName} (@${user.username}) • ${user.role}`}
              className="w-9 h-9 rounded-full bg-amber-100 border border-amber-200 text-amber-700 text-xs font-bold flex items-center justify-center"
            >
              {user.fullName.trim().slice(0, 1).toUpperCase()}
            </div>
            <button
              type="button"
              onClick={() => setChangePwdOpen(true)}
              title="Đổi mật khẩu"
              className="w-full py-2 rounded-xl bg-surface hover:bg-amber-50 border border-cream-200 hover:border-amber-300 text-espresso-700 hover:text-amber-800 flex items-center justify-center transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => logout()}
              title="Đăng xuất"
              className="w-full py-2 rounded-xl bg-surface hover:bg-terracotta-50 border border-cream-200 hover:border-terracotta-600/30 text-espresso-700 hover:text-terracotta-700 flex items-center justify-center transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-cream-50 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 h-screen transition-all duration-200 ${
          collapsed ? "w-20" : "w-64"
        }`}
      >
        {renderSidebar(collapsed)}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-espresso-900/30 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] h-full">
            {renderSidebar(false)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col lg:h-screen lg:min-h-0">
        {/* Topbar */}
        <header className="h-16 shrink-0 bg-surface/90 backdrop-blur-sm border-b border-cream-200 px-4 md:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          {/* Trái: Nút thu gọn menu + Tiêu đề phân hệ */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-cream-100 text-espresso-700 hover:bg-cream-200 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={toggleCollapse}
              title={collapsed ? "Mở rộng menu" : "Thu gọn menu"}
              className="hidden lg:flex p-2 rounded-xl bg-cream-100 text-espresso-700 hover:bg-cream-200 transition cursor-pointer"
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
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

          {/* Giữa: Thông báo ca trực từ Sếp / Quản lý */}
          <div className="hidden xl:flex flex-1 max-w-xl items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-espresso-700 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500 text-white font-bold text-[10px] uppercase shrink-0">
              <Megaphone className="w-3 h-3" />
              Thông báo
            </span>
            <p className="truncate font-medium">
              Nhắc ca trực: Ưu tiên xuất kho lô cận date (FEFO) • Khách mới hỏi
              SĐT tích điểm (1đ/10.000₫)
            </p>
          </div>

          {/* Phải: User đang trực & Trạng thái Socket Real-time */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleUpdateButtonClick()}
              disabled={isUpdating || isChecking}
              title={
                needRefresh
                  ? "Đã có bản cập nhật mới! Hoàn tất việc đang làm rồi bấm để cập nhật."
                  : "Kiểm tra phiên bản mới"
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition cursor-pointer disabled:opacity-70 ${
                needRefresh
                  ? "bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-sm ring-2 ring-amber-300/80 animate-pulse"
                  : "bg-cream-100 hover:bg-cream-200 text-espresso-600 border-cream-200"
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  isUpdating || isChecking ? "animate-spin" : ""
                }`}
              />
              <span className="hidden sm:inline">
                {isUpdating
                  ? "Đang cập nhật..."
                  : needRefresh
                    ? "Có bản mới • Cập nhật"
                    : isChecking
                      ? "Đang kiểm tra..."
                      : "Kiểm tra bản mới"}
              </span>
              <span className="sm:hidden">
                {isUpdating ? "..." : needRefresh ? "Cập nhật" : "Update"}
              </span>
            </button>
            <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-cream-100 border border-cream-200 text-xs">
              <span className="font-semibold text-espresso-900">
                {user.fullName}
              </span>
              <span className="font-mono text-[11px] font-bold text-amber-700">
                {user.role}
              </span>
            </div>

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
        <main className="flex-1 min-h-0 overflow-y-auto p-4 md:p-5 flex flex-col">
          <ErrorBoundary fallbackTitle="Phân hệ này vừa gặp sự cố hiển thị">
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      <ChangePasswordModal
        open={changePwdOpen}
        onClose={() => setChangePwdOpen(false)}
      />
    </div>
  );
}
