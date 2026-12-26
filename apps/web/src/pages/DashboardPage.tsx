// apps/web/src/pages/DashboardPage.tsx
import React, { useCallback, useEffect, useState } from "react";
import {
  TrendingUp,
  ShoppingBag,
  Wallet,
  AlertTriangle,
  Calendar,
  CreditCard,
  Award,
  Download,
  Lock,
  RefreshCw,
  ArrowDownUp,
  PackageX,
  Store,
} from "lucide-react";
import {
  type DashboardResponse,
  exportToCsv,
  formatVnd,
  reportsApi,
} from "../services/reports.api";
import { useAuth } from "../contexts/auth-context";
import { useSocket } from "../contexts/socket-context";
import { useToast } from "@/components/ui/toast-context";
import { notifyCsvExportResult } from "@/lib/csv";

const PAYMENT_LABELS: Record<string, { label: string; color: string }> = {
  CASH: { label: "Tiền mặt", color: "bg-emerald-500" },
  VIETQR: { label: "VietQR", color: "bg-[#D98218]" },
  BANK_TRANSFER: { label: "Chuyển khoản", color: "bg-sky-500" },
  MPOS: { label: "Quẹt thẻ mPOS", color: "bg-violet-500" },
};

const ORDER_TYPE_LABELS: Record<string, { label: string; color: string }> = {
  RETAIL: { label: "Bán lẻ POS", color: "bg-[#D98218]" },
  SPA: { label: "Dịch vụ Spa", color: "bg-emerald-600" },
  HOTEL: { label: "Pet Hotel", color: "bg-sky-600" },
};

function getVnDateStr(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export const DashboardPage: React.FC = () => {
  const toast = useToast();
  const { user } = useAuth();
  const { socket } = useSocket();
  const canSeeProfit = user?.role !== "STAFF";
  const canFilterBranch = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  const todayStr = getVnDateStr(0);
  const sevenDaysAgoStr = getVnDateStr(-6);

  const [from, setFrom] = useState(sevenDaysAgoStr);
  const [to, setTo] = useState(todayStr);
  const [branchId, setBranchId] = useState("");
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await reportsApi.getDashboard({
        from,
        to,
        branchId: branchId || undefined,
      });
      setData(res);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        "Không thể tải dữ liệu báo cáo (kiểm tra Console/Network)";
      setErrorMsg(msg);
      console.error("Lỗi tải Dashboard:", err);
    } finally {
      setLoading(false);
    }
  }, [from, to, branchId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await reportsApi.getDashboard({
          from,
          to,
          branchId: branchId || undefined,
        });
        if (!cancelled) {
          setData(res);
          setErrorMsg(null);
        }
      } catch (err: any) {
        if (!cancelled) {
          const msg =
            err?.response?.data?.message ||
            err?.message ||
            "Không thể tải dữ liệu báo cáo (kiểm tra Console/Network)";
          setErrorMsg(msg);
          console.error("Lỗi tải Dashboard:", err);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [from, to, branchId]);

  useEffect(() => {
    if (!socket) return;
    const onPaymentSuccess = () => {
      void fetchDashboard();
    };
    socket.on("pos:payment_success", onPaymentSuccess);
    return () => {
      socket.off("pos:payment_success", onPaymentSuccess);
    };
  }, [socket, fetchDashboard]);

  const setQuickRange = (preset: "TODAY" | "7D" | "MONTH") => {
    const nowVn = getVnDateStr(0);
    if (preset === "TODAY") {
      setFrom(nowVn);
      setTo(nowVn);
    } else if (preset === "7D") {
      setFrom(getVnDateStr(-6));
      setTo(nowVn);
    } else {
      setFrom(`${nowVn.slice(0, 7)}-01`);
      setTo(nowVn);
    }
  };

  const handleExportRevenue = async () => {
    if (!data) return;
    const headers = canSeeProfit
      ? ["Ngày", "Số đơn hàng", "Doanh thu (VNĐ)", "Lợi nhuận gộp (VNĐ)"]
      : ["Ngày", "Số đơn hàng", "Doanh thu (VNĐ)"];

    const rows = data.dailySeries.map((d) =>
      canSeeProfit
        ? [d.date, d.orders, d.revenue, d.profit ?? 0]
        : [d.date, d.orders, d.revenue],
    );
    const result = await exportToCsv(
      `GoldenPetshop_BaoCaoDoanhThu_${from}_${to}.csv`,
      headers,
      rows,
    );
    notifyCsvExportResult(
      toast,
      result,
      `Báo cáo doanh thu (${rows.length} ngày)`,
    );
  };

  const handleExportSlowMoving = async () => {
    if (!data?.slowMovingProducts) return;
    const headers = canSeeProfit
      ? [
          "SKU",
          "Tên sản phẩm",
          "Nhóm",
          "Chi nhánh",
          "Tồn kho",
          "ĐVT",
          "Đã bán 30 ngày",
          "Vốn đọng (VNĐ)",
          "Giá trị bán lẻ (VNĐ)",
        ]
      : [
          "SKU",
          "Tên sản phẩm",
          "Nhóm",
          "Chi nhánh",
          "Tồn kho",
          "ĐVT",
          "Đã bán 30 ngày",
          "Giá trị bán lẻ (VNĐ)",
        ];

    const rows = data.slowMovingProducts.map((item) =>
      canSeeProfit
        ? [
            item.sku,
            item.name,
            item.category,
            item.branches.join("/"),
            item.stockQty,
            item.unit,
            item.soldLast30Days,
            item.stockCostValue ?? 0,
            item.stockRetailValue,
          ]
        : [
            item.sku,
            item.name,
            item.category,
            item.branches.join("/"),
            item.stockQty,
            item.unit,
            item.soldLast30Days,
            item.stockRetailValue,
          ],
    );

    const result = await exportToCsv(
      `GoldenPetshop_TonKhoChamLuanChuyen_${to}.csv`,
      headers,
      rows,
    );
    notifyCsvExportResult(
      toast,
      result,
      `Tồn kho chậm luân chuyển (${rows.length} SKU)`,
    );
  };

  const maxDailyRevenue = Math.max(
    ...(data?.dailySeries.map((d) => d.revenue) ?? [0]),
    1,
  );

  const cashFlow = data?.cashFlowSummary;
  const availableBranches = data?.availableBranches ?? [];

  return (
    <div className="space-y-6 text-[#2C241B]">
      {/* Header & Bộ lọc */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 bg-[#FFFDF9] p-4 rounded-2xl border border-[#EADBC8] shadow-xs">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight text-[#2C241B]">
            Tổng quan Kinh doanh, Kế toán & Tồn kho
          </h1>
          <p className="text-sm text-[#7A6A58]">
            Dữ liệu thực thu theo ngày thanh toán • Đối soát Thu/Chi két & Đọng
            vốn
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-[#FBF7EE] p-1 border border-[#EADBC8]">
            <button
              type="button"
              onClick={() => setQuickRange("TODAY")}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold hover:bg-[#FFFDF9] cursor-pointer"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => setQuickRange("7D")}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold hover:bg-[#FFFDF9] cursor-pointer"
            >
              7 ngày
            </button>
            <button
              type="button"
              onClick={() => setQuickRange("MONTH")}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold hover:bg-[#FFFDF9] cursor-pointer"
            >
              Tháng này
            </button>
          </div>

          <div className="flex items-center gap-2 bg-[#FBF7EE] px-3 py-1.5 rounded-xl border border-[#EADBC8]">
            <Calendar className="w-4 h-4 text-[#D98218]" />
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="bg-transparent text-sm font-medium focus:outline-none"
            />
            <span className="text-[#9C8B7A]">→</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="bg-transparent text-sm font-medium focus:outline-none"
            />
          </div>

          {canFilterBranch && (
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="bg-[#FBF7EE] px-3 py-2 rounded-xl border border-[#EADBC8] text-sm font-medium focus:outline-none"
            >
              <option value="">Tất cả chi nhánh</option>
              {availableBranches.map((b) => (
                <option key={b.id} value={b.code}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => void fetchDashboard()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </button>

          <button
            type="button"
            onClick={() => void handleExportRevenue()}
            disabled={!data}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D98218] hover:bg-[#C07112] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Xuất CSV
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between gap-3">
          <span>Lỗi API Dashboard: {errorMsg}</span>
          <button
            type="button"
            onClick={() => void fetchDashboard()}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
          <div className="flex items-center justify-between text-[#7A6A58] text-sm font-medium">
            <span>Doanh thu thuần</span>
            <span className="p-2 rounded-xl bg-[#FFF3DF] text-[#D98218]">
              <Wallet className="w-5 h-5" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-[#2C241B] tabular-nums">
            {loading ? "..." : formatVnd(data?.summary.totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-emerald-700 font-medium">
            Thực thu từ {from} đến {to}
          </p>
          {((data?.summary.totalDiscount ?? 0) > 0 ||
            (data?.summary.totalRefunds ?? 0) > 0) && (
            <div className="mt-1.5 pt-1.5 border-t border-[#F3EAD8] text-[11px] text-[#7A6A58] space-y-0.5">
              {(data?.summary.totalDiscount ?? 0) > 0 && (
                <div>
                  Giảm giá Loyalty:{" "}
                  <span className="font-semibold text-[#D98218]">
                    -{formatVnd(data?.summary.totalDiscount)}
                  </span>
                </div>
              )}
              {(data?.summary.totalRefunds ?? 0) > 0 && (
                <div>
                  Hoàn trả ({data?.summary.totalReturnsCount ?? 0} phiếu):{" "}
                  <span className="font-semibold text-rose-600">
                    -{formatVnd(data?.summary.totalRefunds)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
          <div className="flex items-center justify-between text-[#7A6A58] text-sm font-medium">
            <span>Số đơn hàng thành công</span>
            <span className="p-2 rounded-xl bg-sky-50 text-sky-600">
              <ShoppingBag className="w-5 h-5" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-[#2C241B] tabular-nums">
            {loading ? "..." : (data?.summary.totalOrders ?? 0)} đơn
          </p>
          <p className="mt-1 text-xs text-[#7A6A58]">
            TB/đơn:{" "}
            <span className="font-semibold tabular-nums">
              {formatVnd(data?.summary.averageOrderValue)}
            </span>
          </p>
        </div>

        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
          <div className="flex items-center justify-between text-[#7A6A58] text-sm font-medium">
            <span>Lợi nhuận gộp</span>
            <span className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              {canSeeProfit ? (
                <TrendingUp className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5 text-amber-600" />
              )}
            </span>
          </div>
          {canSeeProfit ? (
            <>
              <p className="mt-3 text-2xl font-bold text-emerald-700 tabular-nums">
                {loading ? "..." : formatVnd(data?.summary.grossProfit)}
              </p>
              <p className="mt-1 text-xs text-[#7A6A58]">
                Biên LN:{" "}
                <span className="font-semibold text-emerald-700">
                  {data?.summary.profitMargin ?? 0}%
                </span>{" "}
                • Vốn: {formatVnd(data?.summary.totalCost)}
              </p>
            </>
          ) : (
            <div className="mt-3">
              <p className="text-sm font-semibold text-amber-700 bg-amber-50 px-3 py-1.5 rounded-lg inline-block">
                Ẩn theo phân quyền STAFF
              </p>
            </div>
          )}
        </div>

        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
          <div className="flex items-center justify-between text-[#7A6A58] text-sm font-medium">
            <span>Thu/Chi Két & Chốt ca</span>
            <span className="p-2 rounded-xl bg-amber-50 text-[#D98218]">
              <ArrowDownUp className="w-5 h-5" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-[#2C241B] tabular-nums">
            {loading ? "..." : formatVnd(cashFlow?.netCashFlow ?? 0)}
          </p>
          <div className="mt-1 text-[11px] text-[#7A6A58] space-y-0.5">
            <div>
              Thu ({cashFlow?.cashInCount ?? 0} PT):{" "}
              <span className="font-semibold text-emerald-700">
                +{formatVnd(cashFlow?.cashInAmount ?? 0)}
              </span>{" "}
              • Chi ({cashFlow?.cashOutCount ?? 0} PC):{" "}
              <span className="font-semibold text-rose-600">
                -{formatVnd(cashFlow?.cashOutAmount ?? 0)}
              </span>
            </div>
            <div>
              {cashFlow?.closedShiftsCount ?? 0} ca đã chốt • Lệch két:{" "}
              <span
                className={`font-semibold ${
                  (cashFlow?.totalShiftDiscrepancy ?? 0) === 0
                    ? "text-emerald-700"
                    : "text-rose-600"
                }`}
              >
                {formatVnd(cashFlow?.totalShiftDiscrepancy ?? 0)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Biểu đồ Doanh thu theo ngày + PTTT & Kênh bán */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#2C241B]">
              Biểu đồ Doanh thu theo ngày
            </h2>
            <span className="text-xs text-[#7A6A58]">
              Di chuột vào cột để xem chi tiết
            </span>
          </div>

          <div className="h-64 flex items-end gap-2 pt-6 pb-2 border-b border-[#EADBC8] overflow-x-auto">
            {data?.dailySeries.map((day) => {
              const heightPct = Math.max(
                4,
                Math.round((day.revenue / maxDailyRevenue) * 100),
              );
              return (
                <div
                  key={day.date}
                  className="flex-1 min-w-[42px] flex flex-col items-center group h-full justify-end"
                >
                  <div className="relative w-full flex justify-center items-end h-full">
                    <div className="opacity-0 group-hover:opacity-100 transition pointer-events-none absolute -top-12 z-10 bg-[#2C241B] text-[#FFFDF9] text-[11px] rounded-lg px-2.5 py-1.5 whitespace-nowrap shadow-md">
                      <div className="font-semibold">{day.date}</div>
                      <div>DT: {formatVnd(day.revenue)}</div>
                      {canSeeProfit && <div>LN: {formatVnd(day.profit)}</div>}
                    </div>

                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full max-w-[36px] rounded-t-lg bg-gradient-to-t from-[#D98218] to-[#F3AE4E] group-hover:from-[#B8690D] group-hover:to-[#D98218] transition-all"
                    />
                  </div>
                  <span className="mt-2 text-[11px] font-medium text-[#7A6A58]">
                    {day.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Phương thức thanh toán + Kênh doanh thu + Chi nhánh */}
        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs space-y-5">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <CreditCard className="w-5 h-5 text-[#D98218]" />
              <h2 className="text-base font-bold text-[#2C241B]">
                Phương thức thanh toán
              </h2>
            </div>

            <div className="space-y-3">
              {data?.paymentBreakdown.length === 0 && (
                <p className="text-sm text-[#7A6A58]">
                  Chưa có giao dịch trong khoảng thời gian này.
                </p>
              )}
              {data?.paymentBreakdown.map((pm) => {
                const total = data.summary.totalRevenue || 1;
                const pct = Math.max(0, Math.round((pm.amount / total) * 100));
                const meta = PAYMENT_LABELS[pm.method] ?? {
                  label: pm.method,
                  color: "bg-gray-500",
                };
                return (
                  <div key={pm.method} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[#2C241B]">
                        {meta.label}{" "}
                        <span className="text-[#7A6A58]">({pm.count})</span>
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatVnd(pm.amount)} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#F3EAD8] rounded-full overflow-hidden">
                      <div
                        className={`h-full ${meta.color} rounded-full`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {data?.orderTypeBreakdown && data.orderTypeBreakdown.length > 0 && (
            <div className="pt-4 border-t border-[#EADBC8]">
              <div className="flex items-center gap-2 mb-3">
                <Store className="w-4 h-4 text-[#D98218]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A6A58]">
                  Cơ cấu theo Mảng Kinh doanh
                </h3>
              </div>
              <div className="space-y-2.5">
                {data.orderTypeBreakdown.map((ot) => {
                  const total = data.summary.totalRevenue || 1;
                  const pct = Math.max(
                    0,
                    Math.round((ot.amount / total) * 100),
                  );
                  const meta = ORDER_TYPE_LABELS[ot.orderType] ?? {
                    label: ot.orderType,
                    color: "bg-gray-500",
                  };
                  return (
                    <div key={ot.orderType} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium">
                          {meta.label} ({ot.count})
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatVnd(ot.amount)} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[#F3EAD8] rounded-full overflow-hidden">
                        <div
                          className={`h-full ${meta.color} rounded-full`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {data && data.branchBreakdown.length > 0 && (
            <div className="pt-4 border-t border-[#EADBC8]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A6A58] mb-2">
                Theo Chi nhánh
              </h3>
              <div className="space-y-1.5">
                {data.branchBreakdown.map((b) => (
                  <div
                    key={b.branchCode}
                    className="flex justify-between text-xs"
                  >
                    <span className="font-medium">
                      {b.branchCode} - {b.branchName}
                    </span>
                    <span className="font-bold text-[#D98218] tabular-nums">
                      {formatVnd(b.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Top sản phẩm & Cảnh báo FEFO */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <Award className="w-5 h-5 text-[#D98218]" />
            <h2 className="text-base font-bold">Top Sản phẩm bán chạy</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#EADBC8] text-[#7A6A58] text-left text-xs">
                  <th className="py-2 font-medium">Sản phẩm</th>
                  <th className="py-2 font-medium text-right">SL</th>
                  <th className="py-2 font-medium text-right">Doanh thu</th>
                  {canSeeProfit && (
                    <th className="py-2 font-medium text-right">LN gộp</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EAD8]">
                {data?.topProducts.map((p) => (
                  <tr key={p.productId}>
                    <td className="py-2.5">
                      <div className="font-medium text-[#2C241B]">{p.name}</div>
                      <div className="text-xs text-[#7A6A58] font-mono">
                        {p.sku}
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">
                      {p.quantity}
                    </td>
                    <td className="py-2.5 text-right font-bold text-[#D98218] tabular-nums">
                      {formatVnd(p.revenue)}
                    </td>
                    {canSeeProfit && (
                      <td className="py-2.5 text-right font-semibold text-emerald-700 tabular-nums">
                        {formatVnd(p.grossProfit ?? 0)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
              <h2 className="text-base font-bold">
                Cảnh báo Tồn kho Cận Date (FEFO)
              </h2>
            </div>
            <span className="text-xs font-semibold text-rose-600">
              {data?.fefoAlerts.length ?? 0} lô ≤ 45 ngày
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#EADBC8] text-[#7A6A58] text-left text-xs">
                  <th className="py-2 font-medium">Lô / Sản phẩm</th>
                  <th className="py-2 font-medium text-right">Tồn</th>
                  <th className="py-2 font-medium text-right">Hạn dùng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EAD8]">
                {data?.fefoAlerts.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-[#7A6A58]">
                      Không có lô hàng nào cận date trong 45 ngày tới.
                    </td>
                  </tr>
                )}
                {data?.fefoAlerts.map((b) => (
                  <tr key={b.batchId}>
                    <td className="py-2.5">
                      <div className="font-medium text-[#2C241B]">
                        {b.productName}
                      </div>
                      <div className="text-xs text-[#7A6A58]">
                        Lô: {b.batchCode}{" "}
                        {b.branchCode ? `• ${b.branchCode}` : ""}
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">
                      {b.quantity}
                    </td>
                    <td className="py-2.5 text-right">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
                          b.severity === "EXPIRED"
                            ? "bg-rose-100 text-rose-700"
                            : b.severity === "CRITICAL"
                              ? "bg-orange-100 text-orange-700"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {b.daysRemaining <= 0
                          ? "Đã hết hạn"
                          : `Còn ${b.daysRemaining} ngày`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Phân tích Tồn kho chậm luân chuyển / Đọng vốn (30 ngày qua) */}
      <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <PackageX className="w-5 h-5 text-[#D98218]" />
            <div>
              <h2 className="text-base font-bold text-[#2C241B]">
                Hàng Tồn kho Chậm luân chuyển / Đọng vốn (30 ngày gần nhất)
              </h2>
              <p className="text-xs text-[#7A6A58]">
                {data?.slowMovingSummary?.skuCount ?? 0} SKU tồn kho bán ≤ 2 đơn
                vị trong 30 ngày •{" "}
                {canSeeProfit ? (
                  <>
                    Tổng vốn đọng:{" "}
                    <strong className="text-rose-700">
                      {formatVnd(data?.slowMovingSummary?.totalCostValue ?? 0)}
                    </strong>
                  </>
                ) : (
                  <>
                    Tổng giá trị bán lẻ:{" "}
                    <strong className="text-[#D98218]">
                      {formatVnd(
                        data?.slowMovingSummary?.totalRetailValue ?? 0,
                      )}
                    </strong>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleExportSlowMoving()}
            disabled={!data?.slowMovingProducts?.length}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FBF7EE] hover:bg-[#F3EAD8] border border-[#EADBC8] text-xs font-semibold text-[#2C241B] cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#D98218]" />
            Xuất CSV Hàng đọng vốn
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#EADBC8] text-[#7A6A58] text-left text-xs">
                <th className="py-2 font-medium">Sản phẩm / SKU</th>
                <th className="py-2 font-medium">Chi nhánh</th>
                <th className="py-2 font-medium text-right">Tồn kho</th>
                <th className="py-2 font-medium text-right">Bán 30 ngày</th>
                {canSeeProfit && (
                  <th className="py-2 font-medium text-right">Vốn đọng</th>
                )}
                <th className="py-2 font-medium text-right">Giá trị bán lẻ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3EAD8]">
              {!data?.slowMovingProducts ||
              data.slowMovingProducts.length === 0 ? (
                <tr>
                  <td
                    colSpan={canSeeProfit ? 6 : 5}
                    className="py-6 text-center text-[#7A6A58]"
                  >
                    Không có mặt hàng tồn đọng chậm luân chuyển.
                  </td>
                </tr>
              ) : (
                data.slowMovingProducts.map((item) => (
                  <tr key={item.productId}>
                    <td className="py-2.5">
                      <div className="font-medium text-[#2C241B]">
                        {item.name}
                      </div>
                      <div className="text-xs text-[#7A6A58] font-mono">
                        {item.sku} • {item.category}
                      </div>
                    </td>
                    <td className="py-2.5 text-xs font-mono text-[#7A6A58]">
                      {item.branches.join(", ")}
                    </td>
                    <td className="py-2.5 text-right font-bold tabular-nums">
                      {item.stockQty} {item.unit}
                    </td>
                    <td className="py-2.5 text-right">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                          item.soldLast30Days === 0
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {item.soldLast30Days} {item.unit}
                      </span>
                    </td>
                    {canSeeProfit && (
                      <td className="py-2.5 text-right font-bold text-rose-700 tabular-nums">
                        {formatVnd(item.stockCostValue ?? 0)}
                      </td>
                    )}
                    <td className="py-2.5 text-right font-semibold text-[#D98218] tabular-nums">
                      {formatVnd(item.stockRetailValue)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
