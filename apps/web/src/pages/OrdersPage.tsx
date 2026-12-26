import { useCallback, useEffect, useState } from "react";
import {
  Banknote,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Loader2,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { exportToCsv, notifyCsvExportResult } from "@/lib/csv";
import { formatDateTime, formatVnd } from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { useSocket } from "@/contexts/socket-context";
import { useToast } from "@/components/ui/toast-context";
import { ReceiptModal } from "@/components/pos/ReceiptModal";
import {
  PendingOrderActionModal,
  type PendingOrderActionMode,
} from "@/components/pos/PendingOrderActionModal";
import type { Order, OrderStatus, OrderType, PaymentMethod } from "@/types";

interface VietQrPaymentSuccessEvent {
  orderId: string;
  orderCode: string;
  branchCode: string;
  totalAmount: number;
  paymentStatus: "PAID";
  transactionId: string;
  paidAt: string;
}

interface BranchOption {
  id: string;
  code: string;
  name: string;
}

interface OrdersMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

interface OrdersEnvelope extends ApiEnvelope<Order[]> {
  meta?: OrdersMeta;
}

const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  RETAIL: "Bán lẻ",
  SPA: "Spa",
  HOTEL: "Hotel",
};

const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Tiền mặt",
  VIETQR: "VietQR",
  BANK_TRANSFER: "Chuyển khoản",
  MPOS: "MPOS",
};

export function OrdersPage() {
  const { user } = useAuth();
  const { socket } = useSocket();
  const toast = useToast();

  const canSelectBranch = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";
  const canMutateOrder =
    user?.role === "ADMIN" ||
    user?.role === "MANAGER" ||
    user?.role === "STAFF";

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [branchId, setBranchId] = useState<string>("");
  const [searchInput, setSearchInput] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [orderType, setOrderType] = useState<string>("");
  const [paymentStatus, setPaymentStatus] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [page, setPage] = useState<number>(1);

  const [orders, setOrders] = useState<Order[]>([]);
  const [meta, setMeta] = useState<OrdersMeta>({
    total: 0,
    page: 1,
    limit: 25,
    totalPages: 1,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);

  const [reprintOrder, setReprintOrder] = useState<Order | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    order: Order;
    mode: PendingOrderActionMode;
  } | null>(null);

  useEffect(() => {
    if (!canSelectBranch) return;
    let active = true;
    api
      .get<ApiEnvelope<{ branches: BranchOption[] }>>("/admin/branches")
      .then((res) => {
        if (!active) return;
        const list = unwrap(res.data).branches ?? [];
        setBranches(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canSelectBranch]);

  const buildFilterParams = useCallback(
    (targetPage: number, targetLimit: number) => ({
      branchId: branchId || undefined,
      search: searchQuery.trim() || undefined,
      orderType: orderType || undefined,
      paymentStatus: paymentStatus || undefined,
      paymentMethod: paymentMethod || undefined,
      from: fromDate || undefined,
      to: toDate || undefined,
      page: targetPage,
      limit: targetLimit,
    }),
    [
      branchId,
      searchQuery,
      orderType,
      paymentStatus,
      paymentMethod,
      fromDate,
      toDate,
    ],
  );

  const loadOrders = useCallback(
    async (targetPage = page) => {
      try {
        const res = await api.get<OrdersEnvelope>("/pos/orders", {
          params: buildFilterParams(targetPage, 25),
        });
        setOrders(unwrap(res.data));
        if (res.data.meta) {
          setMeta(res.data.meta);
        }
      } catch (err) {
        toast.error("Không tải được danh sách hóa đơn", getErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [buildFilterParams, page, toast],
  );

  useEffect(() => {
    let active = true;
    api
      .get<OrdersEnvelope>("/pos/orders", {
        params: buildFilterParams(page, 25),
      })
      .then((res) => {
        if (!active) return;
        setOrders(unwrap(res.data));
        if (res.data.meta) {
          setMeta(res.data.meta);
        }
      })
      .catch((err) => {
        if (!active) return;
        toast.error("Không tải được danh sách hóa đơn", getErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [buildFilterParams, page, toast]);

  useEffect(() => {
    if (!socket) return;
    const onPaymentSuccess = (payload: VietQrPaymentSuccessEvent) => {
      setOrders((prev) =>
        prev.map((o) =>
          o.orderCode === payload.orderCode
            ? {
                ...o,
                paymentStatus: "PAID",
                paidAt: payload.paidAt,
                vietQrUrl: null,
              }
            : o,
        ),
      );
    };
    socket.on("pos:payment_success", onPaymentSuccess);
    return () => {
      socket.off("pos:payment_success", onPaymentSuccess);
    };
  }, [socket]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setPage(1);
    setSearchQuery(searchInput);
  };

  const handleFilterChange = (setter: (val: string) => void, val: string) => {
    setLoading(true);
    setPage(1);
    setter(val);
  };

  const handleResetFilters = () => {
    setLoading(true);
    setBranchId("");
    setSearchInput("");
    setSearchQuery("");
    setOrderType("");
    setPaymentStatus("");
    setPaymentMethod("");
    setFromDate("");
    setToDate("");
    setPage(1);
  };

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const res = await api.get<OrdersEnvelope>("/pos/orders", {
        params: buildFilterParams(1, 200),
      });
      const rowsData = unwrap(res.data);
      if (rowsData.length === 0) {
        toast.warning("Không có hóa đơn phù hợp bộ lọc để xuất CSV");
        return;
      }

      const headers = [
        "Mã hóa đơn",
        "Chi nhánh",
        "Loại đơn",
        "Trạng thái",
        "Phương thức TT",
        "Ngày tạo",
        "Ngày thu tiền",
        "Khách hàng",
        "SĐT khách",
        "Thu ngân",
        "Giảm giá Loyalty",
        "Phí ship",
        "Tổng thanh toán",
        "Điểm dùng",
        "Điểm tích",
        "Lý do hủy",
      ];

      const csvRows = rowsData.map((o) => [
        o.orderCode,
        o.branch?.code ?? "",
        ORDER_TYPE_LABEL[o.orderType ?? "RETAIL"],
        o.paymentStatus,
        PAYMENT_METHOD_LABEL[o.paymentMethod],
        formatDateTime(o.createdAt),
        o.paidAt ? formatDateTime(o.paidAt) : "",
        o.customer?.name ?? "Khách lẻ",
        o.customer?.phone ?? "",
        o.staff?.fullName ?? "",
        o.discountAmount ?? 0,
        o.shippingFee ?? 0,
        o.totalAmount,
        o.pointsUsed ?? 0,
        o.pointsEarned ?? 0,
        o.cancelReason ?? "",
      ]);

      const todayStr = new Date().toISOString().slice(0, 10);
      const result = await exportToCsv(
        `golden-petshop-orders-${todayStr}.csv`,
        headers,
        csvRows,
      );
      notifyCsvExportResult(
        toast,
        result,
        `Hóa đơn (${rowsData.length} hóa đơn)`,
      );
    } catch (err) {
      toast.error("Xuất CSV thất bại", getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const paidRevenueOnPage = orders
    .filter((o) => o.paymentStatus === "PAID")
    .reduce((sum, o) => sum + o.totalAmount, 0);
  const pendingCountOnPage = orders.filter(
    (o) => o.paymentStatus === "PENDING",
  ).length;

  const renderStatusBadge = (status: OrderStatus) => {
    if (status === "PAID") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-50 border border-sage-600/20 text-sage-700 text-[11px] font-bold">
          <CheckCircle2 className="w-3 h-3" /> Đã thu
        </span>
      );
    }
    if (status === "CANCELLED") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-terracotta-50 border border-terracotta-600/20 text-terracotta-700 text-[11px] font-bold">
          <XCircle className="w-3 h-3" /> Đã hủy
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[11px] font-bold">
        <Clock className="w-3 h-3" /> Chờ TT
      </span>
    );
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface border border-cream-200 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <ReceiptText className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-espresso-900">
              Tra cứu Hóa đơn & Xuất CSV Kế toán
            </h2>
            <p className="text-xs text-espresso-500">
              Quản lý đơn POS, Spa, Pet Hotel • Xử lý đơn PENDING & In lại bill
              80mm
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadOrders(page);
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-xs font-semibold text-espresso-700 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Làm mới
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exporting || meta.total === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            {exporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            Xuất CSV Kế toán
          </button>
        </div>
      </div>

      {/* Bộ lọc đa chiều */}
      <div className="bg-surface border border-cream-200 rounded-2xl p-4 space-y-3">
        <form
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
        >
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-espresso-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm mã đơn, SĐT hoặc tên khách..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 focus:outline-none focus:border-amber-500"
            />
          </div>

          {canSelectBranch && (
            <select
              value={branchId}
              onChange={(e) => handleFilterChange(setBranchId, e.target.value)}
              className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-medium text-espresso-800 focus:outline-none focus:border-amber-500"
            >
              <option value="">Tất cả chi nhánh</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          )}

          <select
            value={paymentStatus}
            onChange={(e) =>
              handleFilterChange(setPaymentStatus, e.target.value)
            }
            className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-medium text-espresso-800 focus:outline-none focus:border-amber-500"
          >
            <option value="">Mọi trạng thái</option>
            <option value="PENDING">Chờ thanh toán (PENDING)</option>
            <option value="PAID">Đã thanh toán (PAID)</option>
            <option value="CANCELLED">Đã hủy (CANCELLED)</option>
          </select>

          <select
            value={paymentMethod}
            onChange={(e) =>
              handleFilterChange(setPaymentMethod, e.target.value)
            }
            className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-medium text-espresso-800 focus:outline-none focus:border-amber-500"
          >
            <option value="">Mọi phương thức</option>
            <option value="CASH">Tiền mặt</option>
            <option value="VIETQR">VietQR</option>
            <option value="BANK_TRANSFER">Chuyển khoản</option>
            <option value="MPOS">MPOS</option>
          </select>

          <select
            value={orderType}
            onChange={(e) => handleFilterChange(setOrderType, e.target.value)}
            className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-medium text-espresso-800 focus:outline-none focus:border-amber-500"
          >
            <option value="">Mọi loại đơn</option>
            <option value="RETAIL">POS Bán lẻ</option>
            <option value="SPA">Spa & Grooming</option>
            <option value="HOTEL">Pet Hotel</option>
          </select>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-espresso-500 font-medium">Từ ngày:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => handleFilterChange(setFromDate, e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900"
            />
            <span className="text-espresso-500 font-medium">Đến ngày:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => handleFilterChange(setToDate, e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900"
            />
            <button
              type="button"
              onClick={() =>
                handleFilterChange(
                  setPaymentStatus,
                  paymentStatus === "PENDING" ? "" : "PENDING",
                )
              }
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                paymentStatus === "PENDING"
                  ? "bg-amber-500 text-white border-amber-500"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              Lọc đơn PENDING
            </button>
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3 py-1.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-600 text-xs font-semibold cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-espresso-600">
            <span>
              Tìm thấy{" "}
              <strong className="text-espresso-900">{meta.total}</strong> đơn
            </span>
            <span>•</span>
            <span>
              Đã thu trang này:{" "}
              <strong className="text-sage-700 tabular-nums">
                {formatVnd(paidRevenueOnPage)}
              </strong>
            </span>
            {pendingCountOnPage > 0 && (
              <>
                <span>•</span>
                <span className="text-amber-700 font-semibold">
                  {pendingCountOnPage} đơn chờ TT
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bảng danh sách đơn */}
      <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-cream-50 border-b border-cream-200 text-[11px] font-bold uppercase text-espresso-500">
                <th className="py-3 px-4">Mã đơn / Loại</th>
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">Chi nhánh / Thu ngân</th>
                <th className="py-3 px-4">Khách hàng</th>
                <th className="py-3 px-4">Thanh toán</th>
                <th className="py-3 px-4 text-right">Tổng tiền</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-200">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <Loader2 className="w-6 h-6 animate-spin text-amber-600 mx-auto" />
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 text-center text-espresso-500"
                  >
                    Không có hóa đơn nào khớp điều kiện tìm kiếm
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id} className="hover:bg-cream-50/70">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-espresso-900">
                        {o.orderCode}
                      </div>
                      <span className="inline-block mt-0.5 px-2 py-0.5 rounded bg-cream-100 text-espresso-700 text-[10px] font-semibold">
                        {ORDER_TYPE_LABEL[o.orderType ?? "RETAIL"]}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-espresso-600">
                      <div>Tạo: {formatDateTime(o.createdAt)}</div>
                      {o.paidAt && (
                        <div className="text-[11px] text-sage-700">
                          Thu: {formatDateTime(o.paidAt)}
                        </div>
                      )}
                      {o.cancelledAt && (
                        <div className="text-[11px] text-terracotta-700">
                          Hủy: {formatDateTime(o.cancelledAt)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 font-semibold text-espresso-800">
                        <Building2 className="w-3 h-3 text-amber-600" />
                        {o.branch?.code ?? "-"}
                      </div>
                      <div className="text-[11px] text-espresso-500">
                        {o.staff?.fullName ?? "-"}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {o.customer ? (
                        <div>
                          <div className="font-semibold text-espresso-900">
                            {o.customer.name}
                          </div>
                          <div className="text-[11px] text-espresso-500 font-mono">
                            {o.customer.phone}
                          </div>
                        </div>
                      ) : (
                        <span className="text-espresso-400">Khách lẻ</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="mb-1">
                        {renderStatusBadge(o.paymentStatus)}
                      </div>
                      <div className="text-[11px] font-semibold text-espresso-600">
                        {PAYMENT_METHOD_LABEL[o.paymentMethod]}
                      </div>
                      {o.cancelReason && (
                        <div
                          className="text-[10px] text-terracotta-700 max-w-[180px] truncate"
                          title={o.cancelReason}
                        >
                          Lý do: {o.cancelReason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                      <div className="font-bold text-espresso-900">
                        {formatVnd(o.totalAmount)}
                      </div>
                      {(o.discountAmount ?? 0) > 0 && (
                        <div className="text-[10px] text-sage-700">
                          Giảm {formatVnd(o.discountAmount)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                      {o.paymentStatus === "PENDING" && canMutateOrder && (
                        <>
                          {o.vietQrUrl && (
                            <a
                              href={o.vietQrUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 font-semibold"
                            >
                              <QrCode className="w-3 h-3" /> QR
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setPendingAction({
                                order: o,
                                mode: "SWITCH_PAYMENT",
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sage-50 hover:bg-sage-100 text-sage-700 font-semibold cursor-pointer"
                          >
                            <Banknote className="w-3 h-3" /> Thu khác
                          </button>
                          {(o.orderType ?? "RETAIL") === "RETAIL" && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingAction({
                                  order: o,
                                  mode: "CANCEL",
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-terracotta-50 hover:bg-terracotta-100 text-terracotta-700 font-semibold cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" /> Hủy
                            </button>
                          )}
                        </>
                      )}

                      {o.paymentStatus === "PAID" && (
                        <button
                          type="button"
                          onClick={() => setReprintOrder(o)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold cursor-pointer"
                        >
                          <Printer className="w-3 h-3" /> In Bill
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Phân trang */}
        {meta.totalPages > 1 && (
          <div className="px-4 py-3 border-t border-cream-200 flex items-center justify-between text-xs">
            <span className="text-espresso-500">
              Trang <strong>{meta.page}</strong> / {meta.totalPages} (Tổng{" "}
              {meta.total} hóa đơn)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => {
                  setLoading(true);
                  setPage((p) => Math.max(1, p - 1));
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-cream-100 hover:bg-cream-200 disabled:opacity-50 text-espresso-700 font-semibold cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Trước
              </button>
              <button
                type="button"
                disabled={page >= meta.totalPages || loading}
                onClick={() => {
                  setLoading(true);
                  setPage((p) => Math.min(meta.totalPages, p + 1));
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-cream-100 hover:bg-cream-200 disabled:opacity-50 text-espresso-700 font-semibold cursor-pointer"
              >
                Sau <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <ReceiptModal
        order={reprintOrder}
        branchName={
          reprintOrder?.branch?.name || user?.branch?.name || "Golden Petshop"
        }
        isReprint
        onClose={() => setReprintOrder(null)}
      />

      <PendingOrderActionModal
        order={pendingAction?.order ?? null}
        mode={pendingAction?.mode ?? null}
        onClose={() => setPendingAction(null)}
        onSuccess={async (updated, mode) => {
          setPendingAction(null);
          setLoading(true);
          await loadOrders(page);
          if (mode === "SWITCH_PAYMENT") {
            setReprintOrder(updated);
          }
        }}
      />
    </div>
  );
}
