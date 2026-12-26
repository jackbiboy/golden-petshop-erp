import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/components/ui/toast-context";
import type { AuditLogListResponse, AuditLogRecord } from "@/types";

const ACTION_BADGE_MAP: Record<string, { label: string; className: string }> = {
  // Nhóm Bán hàng & Thanh toán POS
  CREATE_ORDER: {
    label: "Bán hàng POS",
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
  },
  SPA_CHECKOUT_POS: {
    label: "Thanh toán Spa (POS)",
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
  },
  SPA_PAYMENT_CONFIRMED: {
    label: "Xác nhận thu tiền Spa",
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
  },
  HOTEL_CHECK_OUT_POS: {
    label: "Thanh toán Hotel (POS)",
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
  },
  HOTEL_PAYMENT_CONFIRMED: {
    label: "Xác nhận thu tiền Hotel",
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
  },

  // Nhóm Dịch vụ Spa, Pet Hotel & CRM
  SPA_BOOKING_CREATED: {
    label: "Đặt lịch Spa",
    className: "bg-cream-100 text-espresso-700 border-cream-200",
  },
  SPA_DEPOSIT_QR_CREATED: {
    label: "Tạo QR cọc Spa",
    className: "bg-cream-100 text-espresso-700 border-cream-200",
  },
  SPA_DEPOSIT_CONFIRMED: {
    label: "Xác nhận cọc Spa",
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
  },
  HOTEL_CHECK_IN_CREATED: {
    label: "Check-in Pet Hotel",
    className: "bg-cream-100 text-espresso-700 border-cream-200",
  },
  HOTEL_DEPOSIT_QR_CREATED: {
    label: "Tạo QR cọc Hotel",
    className: "bg-cream-100 text-espresso-700 border-cream-200",
  },
  HOTEL_DEPOSIT_CONFIRMED: {
    label: "Xác nhận cọc Hotel",
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
  },
  CREATE_DEPOSIT_QR: {
    label: "Tạo QR cọc dịch vụ",
    className: "bg-cream-100 text-espresso-700 border-cream-200",
  },
  PET_RENAMED: {
    label: "Đổi tên thú cưng",
    className: "bg-cream-100 text-espresso-700 border-cream-200",
  },

  // Nhóm Kho & Sản phẩm
  STOCK_IN: {
    label: "Nhập kho theo Lô",
    className: "bg-amber-100 text-amber-800 border-amber-300",
  },
  CREATE_PRODUCT: {
    label: "Tạo SKU mới",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },
  UPDATE_PRODUCT: {
    label: "Cập nhật SKU",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },
  BREAK_BULK: {
    label: "Xả bao chiết lẻ",
    className: "bg-cream-200 text-espresso-800 border-cream-300",
  },

  // Nhóm Kiểm soát, Hoàn trả & Bảo mật
  ORDER_RETURN: {
    label: "Đổi / Trả hàng POS",
    className: "bg-terracotta-50 text-terracotta-700 border-terracotta-600/25",
  },
  STOCKTAKE_ADJUSTMENT: {
    label: "Kiểm kho điều chỉnh",
    className: "bg-terracotta-50 text-terracotta-700 border-terracotta-600/25",
  },
  RESET_ATTENDANCE_DEVICE: {
    label: "Reset thiết bị chấm công",
    className: "bg-terracotta-50 text-terracotta-700 border-terracotta-600/25",
  },
  ADMIN_USER_CREATE: {
    label: "Tạo tài khoản nhân sự",
    className: "bg-amber-100 text-amber-800 border-amber-300",
  },
  ADMIN_USER_UPDATE: {
    label: "Cập nhật nhân sự",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },
  ADMIN_BRANCH_UPDATE: {
    label: "Cập nhật chi nhánh / IP",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },

  CHANGE_OWN_PASSWORD: {
    label: "Tự đổi mật khẩu",
    className: "bg-cream-100 text-espresso-700 border-cream-300",
  },
  SHIFT_OPEN: {
    label: "Mở ca Thu ngân",
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
  },
  SHIFT_CLOSE: {
    label: "Chốt ca Thu ngân",
    className: "bg-amber-100 text-amber-800 border-amber-300",
  },
};

function summarizeDetails(details: Record<string, unknown> | null): string {
  if (!details) return "—";
  const parts: string[] = [];

  if (typeof details.code === "string") parts.push(`Mã: ${details.code}`);
  if (typeof details.orderCode === "string")
    parts.push(`Đơn: ${details.orderCode}`);
  if (typeof details.bookingCode === "string")
    parts.push(`Booking: ${details.bookingCode}`);
  if (typeof details.appointmentCode === "string")
    parts.push(`Lịch Spa: ${details.appointmentCode}`);
  if (typeof details.sku === "string") parts.push(`SKU: ${details.sku}`);
  if (typeof details.branchCode === "string")
    parts.push(`CN: ${details.branchCode}`);
  if (typeof details.totalAmount === "number")
    parts.push(`Tổng: ${formatVnd(details.totalAmount)}`);
  if (typeof details.amount === "number")
    parts.push(`Số tiền: ${formatVnd(details.amount)}`);
  if (typeof details.depositAmount === "number" && details.depositAmount > 0)
    parts.push(`Cọc: ${formatVnd(details.depositAmount)}`);
  if (typeof details.totalCost === "number")
    parts.push(`Tiền nhập: ${formatVnd(details.totalCost)}`);
  if (typeof details.refundAmount === "number")
    parts.push(`Hoàn: ${formatVnd(details.refundAmount)}`);
  if (typeof details.approvedByName === "string")
    parts.push(`Duyệt: ${details.approvedByName}`);
  if (typeof details.reason === "string")
    parts.push(`Lý do: ${details.reason}`);
  if (typeof details.note === "string") parts.push(`Ghi chú: ${details.note}`);
  if (typeof details.username === "string")
    parts.push(`Tài khoản: @${details.username}`);
  if (typeof details.openingCash === "number")
    parts.push(`Đầu ca: ${formatVnd(details.openingCash)}`);
  if (typeof details.actualCash === "number")
    parts.push(`Thực kiểm: ${formatVnd(details.actualCash)}`);

  if (parts.length === 0) {
    return JSON.stringify(details).slice(0, 110);
  }
  return parts.join(" • ");
}

export function AuditLogsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const canAccess = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [entityFilter, setEntityFilter] = useState("");
  const [userFilter, setUserFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AuditLogListResponse | null>(null);
  const [selectedLog, setSelectedLog] = useState<AuditLogRecord | null>(null);

  const fetchLogs = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    try {
      const res = await api.get<ApiEnvelope<AuditLogListResponse>>(
        "/audit-logs",
        {
          params: {
            page,
            limit: 25,
            ...(search.trim() ? { search: search.trim() } : {}),
            ...(actionFilter ? { action: actionFilter } : {}),
            ...(entityFilter ? { entity: entityFilter } : {}),
            ...(userFilter ? { userId: userFilter } : {}),
            ...(from ? { from } : {}),
            ...(to ? { to } : {}),
          },
        },
      );
      setData(unwrap(res.data));
    } catch (err) {
      toastRef.current.error(
        "Không tải được Nhật ký Kiểm toán",
        getErrorMessage(err),
      );
    } finally {
      setLoading(false);
    }
  }, [
    canAccess,
    page,
    search,
    actionFilter,
    entityFilter,
    userFilter,
    from,
    to,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchLogs();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [fetchLogs]);

  const handleResetFilters = () => {
    setSearch("");
    setActionFilter("");
    setEntityFilter("");
    setUserFilter("");
    setFrom("");
    setTo("");
    setPage(1);
  };

  if (!canAccess) {
    return (
      <div className="bg-surface border border-cream-200 rounded-2xl p-10 text-center space-y-3 max-w-lg mx-auto mt-8">
        <ShieldAlert className="w-10 h-10 text-terracotta-600 mx-auto" />
        <h2 className="text-base font-bold text-espresso-900">
          Không có quyền truy cập Nhật ký Kiểm toán
        </h2>
        <p className="text-xs text-espresso-500">
          Phân hệ AuditLog chỉ dành cho tài khoản <strong>ADMIN</strong> hoặc{" "}
          <strong>ACCOUNTANT</strong>.
        </p>
      </div>
    );
  }

  const actionOptions = Array.from(
    new Set([
      ...Object.keys(ACTION_BADGE_MAP),
      ...(data?.filters.actions ?? []),
    ]),
  ).sort();

  return (
    <div className="space-y-4">
      {/* Header & Bộ lọc */}
      <div className="bg-surface border border-cream-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <ScrollText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-espresso-900">
                Nhật ký Kiểm toán Hệ thống (AuditLog)
              </h2>
              <p className="text-xs text-espresso-500">
                Truy vết mọi giao dịch bán hàng, nhập kho, kiểm kho, xả bao &
                hoàn trả
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-2 rounded-xl bg-cream-50 hover:bg-cream-100 border border-cream-200 text-xs font-semibold text-espresso-700 flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Xóa lọc
            </button>
            <button
              type="button"
              onClick={() => void fetchLogs()}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Làm mới
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-espresso-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm mã đơn/phiếu, SKU, tên nhân viên, IP..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
            />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
          >
            <option value="">Tất cả hành động</option>
            {actionOptions.map((act) => (
              <option key={act} value={act}>
                {ACTION_BADGE_MAP[act]?.label
                  ? `${ACTION_BADGE_MAP[act].label} (${act})`
                  : act}
              </option>
            ))}
          </select>

          <select
            value={entityFilter}
            onChange={(e) => {
              setEntityFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
          >
            <option value="">Tất cả đối tượng</option>
            {(data?.filters.entities ?? []).map((ent) => (
              <option key={ent} value={ent}>
                {ent}
              </option>
            ))}
          </select>

          <select
            value={userFilter}
            onChange={(e) => {
              setUserFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
          >
            <option value="">Tất cả nhân sự</option>
            {(data?.filters.users ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} (@{u.username})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              className="w-full px-2 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
            />
            <span className="text-espresso-400">–</span>
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
              className="w-full px-2 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>
      </div>

      {/* Bảng AuditLog */}
      <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden">
        {loading && !data ? (
          <div className="p-12 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-12 text-center text-xs text-espresso-500">
            Không có bản ghi kiểm toán nào khớp bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-cream-100/80 border-b border-cream-200 text-[11px] uppercase text-espresso-500">
                  <th className="py-3 px-4 font-semibold">Thời gian</th>
                  <th className="py-3 px-3 font-semibold">Người thực hiện</th>
                  <th className="py-3 px-3 font-semibold">Hành động</th>
                  <th className="py-3 px-3 font-semibold">Đối tượng</th>
                  <th className="py-3 px-3 font-semibold">Tóm tắt chi tiết</th>
                  <th className="py-3 px-3 font-semibold">IP</th>
                  <th className="py-3 px-4 font-semibold text-right">JSON</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-100">
                {data.items.map((log) => {
                  const mapped = ACTION_BADGE_MAP[log.action];
                  const meta = mapped ?? {
                    label: log.action,
                    className:
                      "bg-cream-100 text-espresso-700 border-cream-200",
                  };
                  return (
                    <tr key={log.id} className="hover:bg-cream-50/70">
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-espresso-600">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="font-bold text-espresso-900">
                          {log.user.fullName}
                        </p>
                        <p className="font-mono text-[11px] text-espresso-500">
                          @{log.user.username} • {log.user.role}
                          {log.user.branch ? ` • ${log.user.branch.code}` : ""}
                        </p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${meta.className}`}
                        >
                          {meta.label}
                        </span>
                        {mapped && (
                          <p className="font-mono text-[10px] text-espresso-400 mt-0.5">
                            {log.action}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-espresso-700 whitespace-nowrap">
                        {log.entity}
                      </td>
                      <td className="py-3 px-3 text-espresso-700 max-w-md truncate">
                        {summarizeDetails(log.details)}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-espresso-500 whitespace-nowrap">
                        {log.ipAddress || "—"}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-cream-100 hover:bg-amber-100 text-espresso-700 hover:text-amber-800 font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Chi tiết
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Phân trang */}
        {data && data.pagination.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-cream-200 bg-cream-50 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-espresso-600">
              Trang <strong>{data.pagination.page}</strong> /{" "}
              {data.pagination.totalPages} • Tổng{" "}
              <strong>{data.pagination.total}</strong> bản ghi
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-xl bg-surface border border-cream-200 disabled:opacity-40 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Trước
              </button>
              <button
                type="button"
                disabled={page >= data.pagination.totalPages}
                onClick={() =>
                  setPage((p) => Math.min(data.pagination.totalPages, p + 1))
                }
                className="px-3 py-1.5 rounded-xl bg-surface border border-cream-200 disabled:opacity-40 font-semibold flex items-center gap-1 cursor-pointer"
              >
                Sau
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal xem JSON chi tiết */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/45 backdrop-blur-[2px]">
          <div className="w-full max-w-2xl max-h-[85vh] bg-surface border border-cream-200 rounded-3xl shadow-xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-cream-200 flex items-center justify-between bg-cream-50">
              <div>
                <h3 className="text-sm font-bold text-espresso-900">
                  Chi tiết AuditLog •{" "}
                  {ACTION_BADGE_MAP[selectedLog.action]?.label ??
                    selectedLog.action}
                </h3>
                <p className="text-xs text-espresso-500">
                  {selectedLog.user.fullName} (@{selectedLog.user.username}) •{" "}
                  {formatDateTime(selectedLog.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto">
              <pre className="p-4 rounded-2xl bg-espresso-900 text-cream-50 font-mono text-xs overflow-x-auto leading-relaxed">
                {JSON.stringify(selectedLog.details, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
