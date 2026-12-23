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
} from "lucide-react";
import {
  type DashboardResponse,
  exportToCsv,
  formatVnd,
  reportsApi,
} from "../services/reports.api";
import { useAuth } from "../contexts/AuthContext";
import { useSocket } from "../contexts/SocketContext";
import { useToast } from "@/components/ui/Toast";
import { notifyCsvExportResult } from "@/lib/csv";

const PAYMENT_LABELS: Record<string, { label: string; color: string }> = {
  CASH: { label: "Tiền mặt", color: "bg-emerald-500" },
  VIETQR: { label: "VietQR", color: "bg-[#D98218]" },
  BANK_TRANSFER: { label: "Chuyển khoản", color: "bg-sky-500" },
  MPOS: { label: "Quẹt thẻ mPOS", color: "bg-violet-500" },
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
    fetchDashboard();
  }, [fetchDashboard]);

  // Tự động làm mới khi quầy POS vừa chốt thanh toán thành công
  useEffect(() => {
    if (!socket) return;
    const onPaymentSuccess = () => {
      fetchDashboard();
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

  const maxDailyRevenue = Math.max(
    ...(data?.dailySeries.map((d) => d.revenue) ?? [0]),
    1,
  );

  return (
    <div className="space-y-6 text-[#2C241B]">
      {/* Header & Bộ lọc */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 bg-[#FFFDF9] p-4 rounded-2xl border border-[#EADBC8] shadow-xs">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight text-[#2C241B]">
            Tổng quan Kinh doanh & Tồn kho FEFO
          </h1>
          <p className="text-sm text-[#7A6A58]">
            Dữ liệu thực thu (đã thanh toán) • Cập nhật theo thời gian thực
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Chọn nhanh khoảng thời gian */}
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
              <option value="GP-Q1">Chi nhánh Quận 1</option>
              <option value="GP-Q7">Chi nhánh Quận 7</option>
            </select>
          )}

          {/* Nút Tìm / Làm mới chủ động */}
          <button
            type="button"
            onClick={fetchDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </button>

          <button
            type="button"
            onClick={handleExportRevenue}
            disabled={!data}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D98218] hover:bg-[#C07112] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Xuất CSV
          </button>
        </div>
      </div>

      {/* Hiển thị lỗi rõ ràng nếu API thất bại */}
      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between gap-3">
          <span>Lỗi API Dashboard: {errorMsg}</span>
          <button
            type="button"
            onClick={fetchDashboard}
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
          <p className="mt-3 text-2xl font-bold text-[#2C241B]">
            {loading ? "..." : formatVnd(data?.summary.totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-emerald-700 font-medium">
            Đơn PAID từ {from} đến {to}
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
          <p className="mt-3 text-2xl font-bold text-[#2C241B]">
            {loading ? "..." : (data?.summary.totalOrders ?? 0)} đơn
          </p>
          <p className="mt-1 text-xs text-[#7A6A58]">
            TB/đơn:{" "}
            <span className="font-semibold">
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
              <p className="mt-3 text-2xl font-bold text-emerald-700">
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
            <span>Cảnh báo lô cận Date</span>
            <span className="p-2 rounded-xl bg-rose-50 text-rose-600">
              <AlertTriangle className="w-5 h-5" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-bold text-rose-600">
            {loading ? "..." : (data?.fefoAlerts.length ?? 0)} lô hàng
          </p>
          <p className="mt-1 text-xs text-[#7A6A58]">
            Hết hạn trong ≤ 45 ngày tới
          </p>
        </div>
      </div>

      {/* Biểu đồ Doanh thu theo ngày + Phương thức thanh toán */}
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

        {/* Cơ cấu Phương thức thanh toán */}
        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <CreditCard className="w-5 h-5 text-[#D98218]" />
              <h2 className="text-base font-bold text-[#2C241B]">
                Phương thức thanh toán
              </h2>
            </div>

            <div className="space-y-4">
              {data?.paymentBreakdown.length === 0 && (
                <p className="text-sm text-[#7A6A58]">
                  Chưa có giao dịch trong khoảng thời gian này.
                </p>
              )}
              {data?.paymentBreakdown.map((pm) => {
                const total = data.summary.totalRevenue || 1;
                const pct = Math.round((pm.amount / total) * 100);
                const meta = PAYMENT_LABELS[pm.method] ?? {
                  label: pm.method,
                  color: "bg-gray-500",
                };
                return (
                  <div key={pm.method} className="space-y-1.5">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium text-[#2C241B]">
                        {meta.label}{" "}
                        <span className="text-xs text-[#7A6A58]">
                          ({pm.count} đơn)
                        </span>
                      </span>
                      <span className="font-semibold">
                        {formatVnd(pm.amount)} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#F3EAD8] rounded-full overflow-hidden">
                      <div
                        className={`h-full ${meta.color} rounded-full`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {data && data.branchBreakdown.length > 0 && (
            <div className="mt-6 pt-4 border-t border-[#EADBC8]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#7A6A58] mb-2">
                Theo Chi nhánh
              </h3>
              <div className="space-y-2">
                {data.branchBreakdown.map((b) => (
                  <div
                    key={b.branchCode}
                    className="flex justify-between text-sm"
                  >
                    <span className="font-medium">
                      {b.branchCode} - {b.branchName}
                    </span>
                    <span className="font-bold text-[#D98218]">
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
                <tr className="border-b border-[#EADBC8] text-[#7A6A58] text-left">
                  <th className="py-2 font-medium">Sản phẩm</th>
                  <th className="py-2 font-medium text-right">SL bán</th>
                  <th className="py-2 font-medium text-right">Doanh thu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EAD8]">
                {data?.topProducts.map((p) => (
                  <tr key={p.productId}>
                    <td className="py-2.5">
                      <div className="font-medium text-[#2C241B]">{p.name}</div>
                      <div className="text-xs text-[#7A6A58]">{p.sku}</div>
                    </td>
                    <td className="py-2.5 text-right font-semibold">
                      {p.quantity}
                    </td>
                    <td className="py-2.5 text-right font-bold text-[#D98218]">
                      {formatVnd(p.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-[#FFFDF9] p-5 rounded-2xl border border-[#EADBC8] shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <AlertTriangle className="w-5 h-5 text-rose-600" />
            <h2 className="text-base font-bold">
              Cảnh báo Tồn kho Cận Date (FEFO)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#EADBC8] text-[#7A6A58] text-left">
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
                    <td className="py-2.5 text-right font-semibold">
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
    </div>
  );
};
