import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Banknote,
  Building2,
  Calculator,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Unlock,
  ArrowDownCircle,
  ArrowUpCircle,
  Download,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/components/ui/toast-context";
import { ShiftReceiptPrintModal } from "@/components/shifts/ShiftReceiptPrintModal";
import type {
  CashShiftBranchRef,
  CashShiftRecord,
  CurrentShiftResponse,
  LastClosedShiftSummary,
  CashTransactionType,
} from "@/types/shift";
import { exportToCsv, notifyCsvExportResult } from "@/lib/csv";

export function ShiftsPage() {
  const { user } = useAuth();
  const toast = useToast();

  const userRole = user?.role;
  const userBranchId = user?.branchId ?? "";
  const isAdmin = userRole === "ADMIN";
  const canMutateShift =
    userRole === "ADMIN" || userRole === "MANAGER" || userRole === "STAFF";

  const [branches, setBranches] = useState<CashShiftBranchRef[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");
  const effectiveBranchId = selectedBranchId || userBranchId;

  const [loading, setLoading] = useState(true);
  const [currentShift, setCurrentShift] = useState<CashShiftRecord | null>(
    null,
  );
  const [lastClosedShift, setLastClosedShift] =
    useState<LastClosedShiftSummary | null>(null);
  const [history, setHistory] = useState<CashShiftRecord[]>([]);

  // Form Mở ca
  const [openingCashInput, setOpeningCashInput] = useState<string>("0");
  const [openNote, setOpenNote] = useState<string>("");
  const [openingSubmit, setOpeningSubmit] = useState(false);

  // Form Chốt ca
  const [actualCashInput, setActualCashInput] = useState<string>("");
  const [closingNote, setClosingNote] = useState<string>("");
  const [closingSubmit, setClosingSubmit] = useState(false);

  // Form Thu / Chi két tiền mặt
  const [txType, setTxType] = useState<CashTransactionType>("CASH_OUT");
  const [txAmountInput, setTxAmountInput] = useState<string>("");
  const [txReason, setTxReason] = useState<string>("");
  const [txNote, setTxNote] = useState<string>("");
  const [txSubmit, setTxSubmit] = useState(false);

  // Modal in phiếu 80mm
  const [printingShift, setPrintingShift] = useState<CashShiftRecord | null>(
    null,
  );

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    api
      .get<ApiEnvelope<{ branches: CashShiftBranchRef[] }>>("/admin/branches")
      .then((res) => {
        if (!active) return;
        const data = unwrap(res.data);
        setBranches(data.branches ?? []);
      })
      .catch(() => {
        // Bỏ qua nếu không tải được danh sách chi nhánh
      });
    return () => {
      active = false;
    };
  }, [isAdmin]);

  const fetchShiftData = useCallback(async () => {
    try {
      setLoading(true);
      const params =
        effectiveBranchId && (isAdmin || userRole === "ACCOUNTANT")
          ? { branchId: effectiveBranchId }
          : undefined;

      const [currRes, listRes] = await Promise.all([
        api.get<ApiEnvelope<CurrentShiftResponse>>("/shifts/current", {
          params,
        }),
        api.get<ApiEnvelope<{ shifts: CashShiftRecord[] }>>("/shifts", {
          params: { ...params, limit: 30 },
        }),
      ]);

      const currData = unwrap(currRes.data);
      const listData = unwrap(listRes.data);

      setCurrentShift(currData.currentShift);
      setLastClosedShift(currData.lastClosedShift);
      setHistory(listData.shifts ?? []);

      if (
        !currData.currentShift &&
        currData.lastClosedShift?.actualCash !== null &&
        currData.lastClosedShift?.actualCash !== undefined
      ) {
        setOpeningCashInput(String(currData.lastClosedShift.actualCash));
      }
    } catch (err) {
      toast.error("Không tải được dữ liệu ca làm việc", getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [effectiveBranchId, isAdmin, userRole, toast]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params =
          effectiveBranchId && (isAdmin || userRole === "ACCOUNTANT")
            ? { branchId: effectiveBranchId }
            : undefined;

        const [currRes, listRes] = await Promise.all([
          api.get<ApiEnvelope<CurrentShiftResponse>>("/shifts/current", {
            params,
          }),
          api.get<ApiEnvelope<{ shifts: CashShiftRecord[] }>>("/shifts", {
            params: { ...params, limit: 30 },
          }),
        ]);

        if (cancelled) return;
        const currData = unwrap(currRes.data);
        const listData = unwrap(listRes.data);

        setCurrentShift(currData.currentShift);
        setLastClosedShift(currData.lastClosedShift);
        setHistory(listData.shifts ?? []);

        if (
          !currData.currentShift &&
          currData.lastClosedShift?.actualCash !== null &&
          currData.lastClosedShift?.actualCash !== undefined
        ) {
          setOpeningCashInput(String(currData.lastClosedShift.actualCash));
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(
            "Không tải được dữ liệu ca làm việc",
            getErrorMessage(err),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [effectiveBranchId, isAdmin, userRole, toast]);

  const handleOpenShift = async (e: FormEvent) => {
    e.preventDefault();
    const openingCash = Number(openingCashInput);
    if (Number.isNaN(openingCash) || openingCash < 0) {
      toast.error("Tiền mặt đầu ca không hợp lệ");
      return;
    }

    try {
      setOpeningSubmit(true);
      const payload: {
        branchId?: string;
        openingCash: number;
        note?: string;
      } = {
        openingCash,
        note: openNote.trim() || undefined,
      };
      if (isAdmin && effectiveBranchId) {
        payload.branchId = effectiveBranchId;
      }

      const res = await api.post<ApiEnvelope<{ shift: CashShiftRecord }>>(
        "/shifts/open",
        payload,
      );
      const created = unwrap(res.data).shift;
      toast.success(
        `Đã mở ca ${created.code}`,
        `Tiền đầu ca: ${formatVnd(created.openingCash)}`,
      );
      setOpenNote("");
      setActualCashInput("");
      await fetchShiftData();
    } catch (err) {
      toast.error("Mở ca thất bại", getErrorMessage(err));
    } finally {
      setOpeningSubmit(false);
    }
  };

  const handleCloseShift = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentShift) return;

    const actualCash = Number(actualCashInput);
    if (
      actualCashInput.trim() === "" ||
      Number.isNaN(actualCash) ||
      actualCash < 0
    ) {
      toast.error("Vui lòng nhập số tiền mặt thực kiểm tại két (>= 0)");
      return;
    }

    try {
      setClosingSubmit(true);
      const res = await api.post<ApiEnvelope<{ shift: CashShiftRecord }>>(
        `/shifts/${currentShift.id}/close`,
        {
          actualCash,
          closingNote: closingNote.trim() || undefined,
        },
      );
      const closed = unwrap(res.data).shift;
      toast.success(
        `Đã chốt ca ${closed.code}`,
        `Thực kiểm: ${formatVnd(closed.actualCash ?? 0)}`,
      );
      setActualCashInput("");
      setClosingNote("");
      setPrintingShift(closed);
      await fetchShiftData();
    } catch (err) {
      toast.error("Chốt ca thất bại", getErrorMessage(err));
    } finally {
      setClosingSubmit(false);
    }
  };
  const handleAddCashTransaction = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentShift) return;

    const amount = Number(txAmountInput);
    if (Number.isNaN(amount) || amount <= 0) {
      toast.error("Số tiền thu/chi phải lớn hơn 0");
      return;
    }
    if (txReason.trim().length < 3) {
      toast.error("Vui lòng nhập lý do thu/chi tối thiểu 3 ký tự");
      return;
    }

    try {
      setTxSubmit(true);
      const res = await api.post<
        ApiEnvelope<{
          transaction: { code: string; type: CashTransactionType };
        }>
      >(`/shifts/${currentShift.id}/transactions`, {
        type: txType,
        amount,
        reason: txReason.trim(),
        note: txNote.trim() || undefined,
      });
      const created = unwrap(res.data).transaction;
      toast.success(
        created.type === "CASH_IN"
          ? `Đã lập phiếu thu ${created.code}`
          : `Đã lập phiếu chi ${created.code}`,
        `${formatVnd(amount)} — ${txReason.trim()}`,
      );
      setTxAmountInput("");
      setTxReason("");
      setTxNote("");
      await fetchShiftData();
    } catch (err) {
      toast.error("Lập phiếu thu/chi thất bại", getErrorMessage(err));
    } finally {
      setTxSubmit(false);
    }
  };

  const handleExportShiftsCsv = async () => {
    if (history.length === 0) {
      toast.warning("Chưa có dữ liệu lịch sử ca để xuất CSV");
      return;
    }
    const headers = [
      "Mã ca",
      "Chi nhánh",
      "Trạng thái",
      "Thời gian mở",
      "Thời gian chốt",
      "Người mở ca",
      "Người chốt ca",
      "Tiền đầu ca",
      "Doanh thu TM",
      "Doanh thu VietQR",
      "Doanh thu CK",
      "Doanh thu MPOS",
      "Hoàn trả TM",
      "Hoàn trả CK/Khác",
      "Thu thêm két",
      "Chi tại két",
      "Doanh thu thuần",
      "Két dự kiến",
      "Thực kiểm",
      "Chênh lệch",
      "Số đơn",
      "Số phiếu trả",
      "Ghi chú chốt ca",
    ];
    const rows = history.map((s) => [
      s.code,
      s.branch?.code ?? "",
      s.status,
      formatDateTime(s.openedAt),
      s.closedAt ? formatDateTime(s.closedAt) : "",
      s.openedBy?.fullName ?? "",
      s.closedBy?.fullName ?? "",
      s.openingCash,
      s.cashSales,
      s.vietqrSales,
      s.bankTransferSales,
      s.mposSales,
      s.cashRefunds,
      s.nonCashRefunds,
      s.cashIn ?? 0,
      s.cashOut ?? 0,
      s.netRevenue,
      s.expectedCash,
      s.actualCash ?? "",
      s.discrepancy ?? "",
      s.ordersCount,
      s.returnsCount,
      s.closingNote ?? "",
    ]);
    const todayStr = new Date().toISOString().slice(0, 10);
    const result = await exportToCsv(
      `golden-petshop-shifts-${todayStr}.csv`,
      headers,
      rows,
    );
    notifyCsvExportResult(toast, result, `Ca làm việc (${history.length} ca)`);
  };

  const parsedActualCash =
    actualCashInput.trim() !== "" && !Number.isNaN(Number(actualCashInput))
      ? Number(actualCashInput)
      : null;

  const liveDiscrepancy =
    currentShift && parsedActualCash !== null
      ? parsedActualCash - currentShift.expectedCash
      : null;

  return (
    <div className="space-y-5 max-w-7xl mx-auto w-full">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface border border-cream-200 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-espresso-900">
              Chốt ca & Bàn giao ca Thu ngân
            </h2>
            <p className="text-xs text-espresso-500">
              Tổng hợp POS, Spa, Pet Hotel & Hoàn trả theo phương thức thanh
              toán
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {isAdmin && branches.length > 0 ? (
            <div className="flex items-center gap-2 bg-cream-50 border border-cream-200 rounded-xl px-3 py-2">
              <Building2 className="w-4 h-4 text-amber-600" />
              <select
                value={effectiveBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="bg-transparent text-xs font-semibold text-espresso-900 focus:outline-none cursor-pointer"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cream-100 border border-cream-200 text-xs font-semibold text-espresso-700">
              <Building2 className="w-3.5 h-3.5 text-amber-600" />
              <span>
                {user?.branch?.name} ({user?.branch?.code})
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => fetchShiftData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-xs font-semibold text-espresso-700 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Làm mới số liệu
          </button>
        </div>
      </div>

      {/* Trạng thái Ca hiện tại */}
      {loading && !currentShift && history.length === 0 ? (
        <div className="bg-surface border border-cream-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-2">
          <Loader2 className="w-7 h-7 animate-spin text-amber-600" />
          <p className="text-xs text-espresso-500">Đang tải thông tin ca...</p>
        </div>
      ) : currentShift ? (
        <div className="space-y-4">
          {/* Banner thông tin Ca đang mở */}
          <div className="bg-surface border border-cream-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-cream-200">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sage-50 border border-sage-600/20 text-sage-700 text-xs font-bold">
                  <Unlock className="w-3.5 h-3.5" />
                  ĐANG MỞ CA
                </span>
                <div>
                  <p className="text-sm font-bold font-mono text-espresso-900">
                    {currentShift.code}
                  </p>
                  <p className="text-xs text-espresso-500">
                    Mở bởi{" "}
                    <span className="font-semibold text-espresso-700">
                      {currentShift.openedBy?.fullName}
                    </span>{" "}
                    lúc {formatDateTime(currentShift.openedAt)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPrintingShift(currentShift)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-xs font-semibold text-espresso-700 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Xem tạm tính 80mm
                </button>
              </div>
            </div>

            {(currentShift.pendingVietQrCount ?? 0) > 0 && (
              <div className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>
                  Hiện có{" "}
                  <strong>{currentShift.pendingVietQrCount} đơn VietQR</strong>{" "}
                  đang ở trạng thái chờ thanh toán (PENDING) trong ca này. Vui
                  lòng kiểm tra trước khi chốt ca.
                </span>
              </div>
            )}

            {/* 4 Thẻ Doanh thu theo Hình thức Thanh toán */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-2xl bg-cream-50 border border-cream-200">
                <div className="flex items-center justify-between text-xs text-espresso-500 mb-1">
                  <span>Tiền mặt (CASH)</span>
                  <Banknote className="w-4 h-4 text-sage-600" />
                </div>
                <p className="text-lg font-bold tabular-nums text-espresso-900">
                  {formatVnd(currentShift.cashSales)}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-cream-50 border border-cream-200">
                <div className="flex items-center justify-between text-xs text-espresso-500 mb-1">
                  <span>VietQR Ngân hàng</span>
                  <QrCode className="w-4 h-4 text-amber-600" />
                </div>
                <p className="text-lg font-bold tabular-nums text-espresso-900">
                  {formatVnd(currentShift.vietqrSales)}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-cream-50 border border-cream-200">
                <div className="flex items-center justify-between text-xs text-espresso-500 mb-1">
                  <span>Chuyển khoản NH</span>
                  <Building2 className="w-4 h-4 text-espresso-600" />
                </div>
                <p className="text-lg font-bold tabular-nums text-espresso-900">
                  {formatVnd(currentShift.bankTransferSales)}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-cream-50 border border-cream-200">
                <div className="flex items-center justify-between text-xs text-espresso-500 mb-1">
                  <span>Thẻ / MPOS</span>
                  <CreditCard className="w-4 h-4 text-espresso-600" />
                </div>
                <p className="text-lg font-bold tabular-nums text-espresso-900">
                  {formatVnd(currentShift.mposSales)}
                </p>
              </div>
            </div>

            {/* Phân rã 3 mảng POS / Spa / Hotel */}
            <div className="flex flex-wrap items-center gap-3 text-xs bg-cream-50 border border-cream-200 rounded-xl px-4 py-2.5">
              <span className="font-semibold text-espresso-500">
                Nguồn thu ({currentShift.ordersCount} đơn đã thu):
              </span>
              <span className="font-semibold text-espresso-900 tabular-nums">
                POS Bán lẻ: {formatVnd(currentShift.retailSales ?? 0)}
              </span>
              <span className="text-cream-300">•</span>
              <span className="font-semibold text-espresso-900 tabular-nums">
                Spa & Grooming: {formatVnd(currentShift.spaSales ?? 0)}
              </span>
              <span className="text-cream-300">•</span>
              <span className="font-semibold text-espresso-900 tabular-nums">
                Pet Hotel: {formatVnd(currentShift.hotelSales ?? 0)}
              </span>
            </div>

            {/* 2 Cột: Bảng tính két & Form Chốt ca */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-1">
              {/* Cột trái: Bảng đối soát két tiền mặt */}
              <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 space-y-2.5 text-sm">
                <h3 className="text-xs font-bold uppercase tracking-wider text-espresso-500">
                  Bảng tính két tiền mặt & Hoàn trả
                </h3>

                <div className="flex justify-between text-xs">
                  <span className="text-espresso-600">Tiền mặt đầu ca:</span>
                  <span className="font-semibold tabular-nums">
                    {formatVnd(currentShift.openingCash)}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-espresso-600">
                    (+) Thu tiền mặt trong ca:
                  </span>
                  <span className="font-semibold tabular-nums text-sage-700">
                    +{formatVnd(currentShift.cashSales)}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-espresso-600">
                    (-) Hoàn trả tiền mặt ({currentShift.returnsCount} phiếu):
                  </span>
                  <span className="font-semibold tabular-nums text-terracotta-700">
                    -{formatVnd(currentShift.cashRefunds)}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-espresso-600">
                    (+) Thu thêm vào két:
                  </span>
                  <span className="font-semibold tabular-nums text-sage-700">
                    +{formatVnd(currentShift.cashIn ?? 0)}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-espresso-600">
                    (-) Chi tiền tại két:
                  </span>
                  <span className="font-semibold tabular-nums text-terracotta-700">
                    -{formatVnd(currentShift.cashOut ?? 0)}
                  </span>
                </div>
                <div className="pt-2 border-t border-cream-200 flex justify-between items-center">
                  <span className="text-sm font-bold text-espresso-900">
                    Tiền mặt dự kiến trong két:
                  </span>
                  <span className="text-lg font-extrabold tabular-nums text-amber-700">
                    {formatVnd(currentShift.expectedCash)}
                  </span>
                </div>

                <div className="pt-2 border-t border-dashed border-cream-300 space-y-1 text-xs text-espresso-500">
                  <div className="flex justify-between">
                    <span>Hoàn trả CK / Khác:</span>
                    <span className="tabular-nums">
                      -{formatVnd(currentShift.nonCashRefunds)}
                    </span>
                  </div>
                  <div className="flex justify-between font-semibold text-espresso-800">
                    <span>Doanh thu thuần trong ca:</span>
                    <span className="tabular-nums">
                      {formatVnd(currentShift.netRevenue)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Cột phải: Form Chốt ca */}
              {canMutateShift ? (
                <form
                  onSubmit={handleCloseShift}
                  className="p-4 rounded-2xl bg-surface border border-amber-200 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-amber-700">
                      Kiểm két & Chốt ca bàn giao
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        setActualCashInput(String(currentShift.expectedCash))
                      }
                      className="text-[11px] font-semibold text-amber-700 hover:underline cursor-pointer"
                    >
                      Điền bằng dự kiến
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-espresso-700 mb-1">
                      Tiền mặt thực kiểm tại két (₫)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={actualCashInput}
                      onChange={(e) => setActualCashInput(e.target.value)}
                      placeholder="Nhập tổng tiền mặt đếm được..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm font-bold tabular-nums text-espresso-900 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  {liveDiscrepancy !== null && (
                    <div
                      className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
                        liveDiscrepancy === 0
                          ? "bg-sage-50 border-sage-600/20 text-sage-700"
                          : liveDiscrepancy > 0
                            ? "bg-amber-50 border-amber-200 text-amber-800"
                            : "bg-terracotta-50 border-terracotta-600/20 text-terracotta-700"
                      }`}
                    >
                      <span>Chênh lệch thực kiểm:</span>
                      <span className="font-bold tabular-nums">
                        {liveDiscrepancy === 0
                          ? "0₫ (Khớp két)"
                          : liveDiscrepancy > 0
                            ? `+${formatVnd(liveDiscrepancy)} (Thừa két)`
                            : `${formatVnd(liveDiscrepancy)} (Thiếu két)`}
                      </span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-espresso-700 mb-1">
                      Ghi chú bàn giao ca (tùy chọn)
                    </label>
                    <textarea
                      rows={2}
                      value={closingNote}
                      onChange={(e) => setClosingNote(e.target.value)}
                      placeholder="VD: Đã bàn giao đủ tiền lẻ, giải trình chênh lệch (nếu có)..."
                      className="w-full px-3.5 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={closingSubmit}
                    className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {closingSubmit ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Lock className="w-4 h-4" />
                    )}
                    Xác nhận Chốt ca & In phiếu 80mm
                  </button>
                </form>
              ) : (
                <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 flex items-center justify-center text-xs text-espresso-500 text-center">
                  Tài khoản Kế toán có quyền xem đối soát số liệu ca, không thao
                  tác chốt két thu ngân.
                </div>
              )}
            </div>
            {/* Khu vực Thu / Chi két tiền mặt trong ca */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-cream-200">
              {canMutateShift && (
                <form
                  onSubmit={handleAddCashTransaction}
                  className="p-4 rounded-2xl bg-cream-50 border border-cream-200 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-espresso-700">
                      Phiếu Thu / Chi két tiền mặt
                    </h3>
                    <div className="flex rounded-xl bg-surface border border-cream-200 p-0.5 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setTxType("CASH_OUT")}
                        className={`px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer ${
                          txType === "CASH_OUT"
                            ? "bg-terracotta-600 text-white"
                            : "text-espresso-600"
                        }`}
                      >
                        <ArrowUpCircle className="w-3.5 h-3.5" />
                        Chi két (PC)
                      </button>
                      <button
                        type="button"
                        onClick={() => setTxType("CASH_IN")}
                        className={`px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer ${
                          txType === "CASH_IN"
                            ? "bg-sage-600 text-white"
                            : "text-espresso-600"
                        }`}
                      >
                        <ArrowDownCircle className="w-3.5 h-3.5" />
                        Thu két (PT)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-espresso-600 mb-1">
                        Số tiền (₫) *
                      </label>
                      <input
                        type="number"
                        min={1000}
                        step={1000}
                        value={txAmountInput}
                        onChange={(e) => setTxAmountInput(e.target.value)}
                        placeholder="VD: 50000"
                        className="w-full px-3 py-2 rounded-xl bg-surface border border-cream-200 text-xs font-bold tabular-nums text-espresso-900 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-espresso-600 mb-1">
                        Lý do {txType === "CASH_IN" ? "thu" : "chi"} *
                      </label>
                      <input
                        type="text"
                        value={txReason}
                        onChange={(e) => setTxReason(e.target.value)}
                        placeholder={
                          txType === "CASH_OUT"
                            ? "VD: Ship Grab, mua túi bóng..."
                            : "VD: Bỏ thêm tiền lẻ đầu ca..."
                        }
                        className="w-full px-3 py-2 rounded-xl bg-surface border border-cream-200 text-xs text-espresso-900 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={txNote}
                      onChange={(e) => setTxNote(e.target.value)}
                      placeholder="Ghi chú thêm (tùy chọn)..."
                      className="flex-1 px-3 py-2 rounded-xl bg-surface border border-cream-200 text-xs text-espresso-900 focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="submit"
                      disabled={txSubmit}
                      className="shrink-0 px-4 py-2 rounded-xl bg-espresso-900 hover:bg-espresso-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {txSubmit && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      )}
                      {txType === "CASH_IN" ? "Lập phiếu Thu" : "Lập phiếu Chi"}
                    </button>
                  </div>
                </form>
              )}

              <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 flex flex-col">
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-espresso-700">
                    Nhật ký Thu / Chi két trong ca (
                    {currentShift.transactions?.length ?? 0})
                  </h3>
                </div>
                {(currentShift.transactions?.length ?? 0) === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-6 text-xs text-espresso-400">
                    Chưa có phiếu thu / chi phát sinh trong ca này
                  </div>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {currentShift.transactions!.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface border border-cream-200 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                tx.type === "CASH_IN"
                                  ? "bg-sage-50 text-sage-700"
                                  : "bg-terracotta-50 text-terracotta-700"
                              }`}
                            >
                              {tx.type === "CASH_IN" ? "THU" : "CHI"}
                            </span>
                            <span className="font-mono font-bold text-espresso-800">
                              {tx.code}
                            </span>
                          </div>
                          <p className="font-medium text-espresso-900 truncate mt-0.5">
                            {tx.reason}
                          </p>
                          <p className="text-[10px] text-espresso-500">
                            {tx.createdBy?.fullName ?? "-"} •{" "}
                            {formatDateTime(tx.createdAt)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 font-bold tabular-nums ${
                            tx.type === "CASH_IN"
                              ? "text-sage-700"
                              : "text-terracotta-700"
                          }`}
                        >
                          {tx.type === "CASH_IN" ? "+" : "-"}
                          {formatVnd(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Form Mở ca mới */
        <div className="bg-surface border border-cream-200 rounded-2xl p-6 max-w-xl">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-cream-100 text-espresso-700 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-espresso-900">
                Chi nhánh hiện chưa mở ca thu ngân
              </h3>
              <p className="text-xs text-espresso-500">
                Nhập tiền mặt đầu ca để bắt đầu phiên làm việc mới
              </p>
            </div>
          </div>

          {canMutateShift ? (
            <form onSubmit={handleOpenShift} className="space-y-4">
              {lastClosedShift && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs">
                  <span className="text-espresso-700">
                    Ca trước (<strong>{lastClosedShift.code}</strong>) thực kiểm
                    cuối ca:{" "}
                    <strong className="tabular-nums">
                      {formatVnd(lastClosedShift.actualCash ?? 0)}
                    </strong>
                  </span>
                  {lastClosedShift.actualCash !== null && (
                    <button
                      type="button"
                      onClick={() =>
                        setOpeningCashInput(
                          String(lastClosedShift.actualCash ?? 0),
                        )
                      }
                      className="shrink-0 inline-flex items-center gap-1 font-bold text-amber-700 hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Lấy số này
                    </button>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
                  Tiền mặt đầu ca trong két (₫)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={openingCashInput}
                  onChange={(e) => setOpeningCashInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm font-bold tabular-nums text-espresso-900 focus:outline-none focus:border-amber-500"
                />
                <p className="text-[11px] text-espresso-500 mt-1 tabular-nums">
                  Hiển thị:{" "}
                  <strong className="text-espresso-800">
                    {formatVnd(Number(openingCashInput) || 0)}
                  </strong>
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
                  Ghi chú nhận ca (tùy chọn)
                </label>
                <input
                  type="text"
                  value={openNote}
                  onChange={(e) => setOpenNote(e.target.value)}
                  placeholder="VD: Ca sáng 07:00 - 16:00, nhận đủ tiền lẻ..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 focus:outline-none focus:border-amber-500"
                />
              </div>

              <button
                type="submit"
                disabled={openingSubmit}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {openingSubmit ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                Mở ca Thu ngân
              </button>
            </form>
          ) : (
            <p className="text-xs text-espresso-500">
              Vui lòng đợi Thu ngân hoặc Quản lý chi nhánh mở ca làm việc.
            </p>
          )}
        </div>
      )}

      {/* Lịch sử giao ca */}
      <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-cream-200 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-espresso-900">
              Lịch sử Mở / Chốt ca gần đây
            </h3>
            <span className="text-xs text-espresso-500">
              {history.length} bản ghi
            </span>
          </div>
          <button
            type="button"
            onClick={handleExportShiftsCsv}
            disabled={history.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cream-100 hover:bg-cream-200 disabled:opacity-50 text-espresso-800 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-amber-700" />
            Xuất CSV Kế toán
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-cream-50 border-b border-cream-200 text-[11px] font-bold uppercase text-espresso-500">
                <th className="py-3 px-4">Mã ca</th>
                <th className="py-3 px-4">Chi nhánh</th>
                <th className="py-3 px-4">Nhân sự</th>
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4 text-right">Đầu ca</th>
                <th className="py-3 px-4 text-right">DT Thuần</th>
                <th className="py-3 px-4 text-right">Dự kiến / Thực kiểm</th>
                <th className="py-3 px-4 text-right">Chênh lệch</th>
                <th className="py-3 px-4 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-200 text-xs">
              {history.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="py-8 text-center text-espresso-500"
                  >
                    Chưa có lịch sử ca làm việc nào
                  </td>
                </tr>
              ) : (
                history.map((s) => {
                  const diff = s.discrepancy;
                  return (
                    <tr key={s.id} className="hover:bg-cream-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-espresso-900 whitespace-nowrap">
                        <div>{s.code}</div>
                        <span
                          className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-sans font-semibold border ${
                            s.status === "OPEN"
                              ? "bg-sage-50 text-sage-700 border-sage-600/20"
                              : "bg-cream-100 text-espresso-600 border-cream-200"
                          }`}
                        >
                          {s.status === "OPEN" ? "Đang mở" : "Đã chốt"}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-semibold text-espresso-700">
                        {s.branch?.code ?? "-"}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-espresso-900 font-medium">
                          Mở: {s.openedBy?.fullName ?? "-"}
                        </div>
                        {s.closedBy && (
                          <div className="text-espresso-500">
                            Chốt: {s.closedBy.fullName}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-espresso-600">
                        <div>{formatDateTime(s.openedAt)}</div>
                        {s.closedAt && (
                          <div className="text-espresso-400">
                            → {formatDateTime(s.closedAt)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                        {formatVnd(s.openingCash)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-semibold whitespace-nowrap">
                        {formatVnd(s.netRevenue)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap">
                        <div className="text-espresso-600">
                          {formatVnd(s.expectedCash)}
                        </div>
                        {s.actualCash !== null && (
                          <div className="font-bold text-espresso-900">
                            {formatVnd(s.actualCash)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums whitespace-nowrap font-bold">
                        {diff === null ? (
                          <span className="text-espresso-400">-</span>
                        ) : diff === 0 ? (
                          <span className="text-sage-700">0₫</span>
                        ) : diff > 0 ? (
                          <span className="text-amber-700">
                            +{formatVnd(diff)}
                          </span>
                        ) : (
                          <span className="text-terracotta-700">
                            {formatVnd(diff)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setPrintingShift(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          In 80mm
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ShiftReceiptPrintModal
        shift={printingShift}
        onClose={() => setPrintingShift(null)}
      />
    </div>
  );
}
