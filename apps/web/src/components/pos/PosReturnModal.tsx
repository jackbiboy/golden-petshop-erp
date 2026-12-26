import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  History,
  Landmark,
  Loader2,
  Lock,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  Printer,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { formatDate, formatDateTime, formatVnd } from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/components/ui/toast-context";
import type {
  Order,
  OrderReturnLookupResponse,
  OrderReturnRecord,
  PaymentMethod,
} from "@/types";
import {
  ErpVoucherPrintModal,
  type ErpVoucherPrintPayload,
} from "@/components/print/ErpVoucherPrintModal";

interface PosReturnModalProps {
  open: boolean;
  onClose: () => void;
  onReturnSuccess: () => void;
  recentOrders?: Order[];
}

interface ReturnDraftLine {
  quantity: number;
  batchId: string;
}

type ReturnModalTab = "CREATE" | "HISTORY";

const REFUND_METHOD_OPTIONS: Array<{
  id: PaymentMethod;
  label: string;
  icon: typeof Banknote;
}> = [
  { id: "CASH", label: "Tiền mặt", icon: Banknote },
  { id: "BANK_TRANSFER", label: "Chuyển khoản", icon: Landmark },
  { id: "VIETQR", label: "VietQR", icon: QrCode },
  { id: "MPOS", label: "Hoàn thẻ mPOS", icon: CreditCard },
];

export function PosReturnModal({
  open,
  onClose,
  onReturnSuccess,
  recentOrders = [],
}: PosReturnModalProps) {
  const { user } = useAuth();
  const toast = useToast();

  const isManagerOrAdmin = user?.role === "ADMIN" || user?.role === "MANAGER";

  const [activeTab, setActiveTab] = useState<ReturnModalTab>("CREATE");

  // Tra cứu hóa đơn gốc
  const [orderCodeInput, setOrderCodeInput] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupData, setLookupData] =
    useState<OrderReturnLookupResponse | null>(null);
  const [draftLines, setDraftLines] = useState<Record<string, ReturnDraftLine>>(
    {},
  );

  // Thông tin hoàn tiền & Duyệt Quản lý
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>("CASH");
  const [reason, setReason] = useState("");
  const [approverUsername, setApproverUsername] = useState("");
  const [approverPassword, setApproverPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Lịch sử phiếu đổi/trả
  const [history, setHistory] = useState<OrderReturnRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const recentPaidRetailOrders = useMemo(
    () => recentOrders.filter((o) => o.paymentStatus === "PAID").slice(0, 6),
    [recentOrders],
  );

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const { data } =
        await api.get<ApiEnvelope<OrderReturnRecord[]>>("/pos/returns");
      setHistory(unwrap(data));
    } catch (err) {
      toast.error("Không tải được lịch sử đổi/trả", getErrorMessage(err));
    } finally {
      setLoadingHistory(false);
    }
  }, [toast]);

  const [printVoucher, setPrintVoucher] =
    useState<ErpVoucherPrintPayload | null>(null);

  useEffect(() => {
    if (!open || activeTab !== "HISTORY") return;
    let cancelled = false;
    (async () => {
      try {
        const { data } =
          await api.get<ApiEnvelope<OrderReturnRecord[]>>("/pos/returns");
        if (!cancelled) setHistory(unwrap(data));
      } catch (err) {
        if (!cancelled) {
          toast.error("Không tải được lịch sử đổi/trả", getErrorMessage(err));
        }
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, toast]);

  const handleLookupOrder = async (codeOverride?: string) => {
    const code = (codeOverride ?? orderCodeInput).trim();
    if (code.length < 3) {
      toast.warning("Vui lòng nhập mã hóa đơn cần tra cứu");
      return;
    }

    if (codeOverride) {
      setOrderCodeInput(codeOverride);
    }

    setLookingUp(true);
    try {
      const { data } = await api.get<ApiEnvelope<OrderReturnLookupResponse>>(
        "/pos/orders/lookup",
        { params: { orderCode: code } },
      );
      const found = unwrap(data);
      setLookupData(found);

      const initialDraft: Record<string, ReturnDraftLine> = {};
      for (const item of found.items) {
        initialDraft[item.productId] = {
          quantity: 0,
          batchId: item.suggestedBatchId ?? "",
        };
      }
      setDraftLines(initialDraft);
      setRefundMethod("CASH");
      setReason("");
      setApproverPassword("");
    } catch (err) {
      setLookupData(null);
      toast.error("Không tra cứu được hóa đơn", getErrorMessage(err));
    } finally {
      setLookingUp(false);
    }
  };

  // Tính preview số tiền hoàn & điểm Loyalty khớp với backend
  const preview = useMemo(() => {
    if (!lookupData) {
      return {
        selectedCount: 0,
        grossAmount: 0,
        discountAllocated: 0,
        refundAmount: 0,
        pointsRefunded: 0,
        pointsDeducted: 0,
      };
    }

    let selectedCount = 0;
    let grossAmount = 0;
    let totalQtyThisReturn = 0;

    for (const item of lookupData.items) {
      const qty = draftLines[item.productId]?.quantity ?? 0;
      if (qty > 0) {
        selectedCount += 1;
        grossAmount += qty * item.unitPrice;
        totalQtyThisReturn += qty;
      }
    }

    const totalPurchasedQty = lookupData.items.reduce(
      (s, i) => s + i.purchasedQty,
      0,
    );
    const totalPreviouslyReturned = lookupData.items.reduce(
      (s, i) => s + i.returnedQty,
      0,
    );
    const isFinalFullReturn =
      totalQtyThisReturn > 0 &&
      totalPreviouslyReturned + totalQtyThisReturn === totalPurchasedQty;

    const remainingDiscount = Math.max(
      0,
      lookupData.discountAmount - lookupData.alreadyDiscountAllocated,
    );

    const discountAllocated =
      totalQtyThisReturn === 0 ||
      lookupData.discountAmount <= 0 ||
      lookupData.subtotal <= 0
        ? 0
        : isFinalFullReturn
          ? remainingDiscount
          : Math.min(
              remainingDiscount,
              Math.round(
                lookupData.discountAmount * (grossAmount / lookupData.subtotal),
              ),
            );

    const refundAmount = Math.max(0, grossAmount - discountAllocated);

    let pointsRefunded = 0;
    let pointsDeducted = 0;

    if (lookupData.customer && totalQtyThisReturn > 0) {
      const remainingUsed = Math.max(
        0,
        lookupData.pointsUsed - lookupData.alreadyPointsRefunded,
      );
      const remainingEarned = Math.max(
        0,
        lookupData.pointsEarned - lookupData.alreadyPointsDeducted,
      );

      if (remainingUsed > 0 && lookupData.subtotal > 0) {
        pointsRefunded = isFinalFullReturn
          ? remainingUsed
          : Math.min(
              remainingUsed,
              Math.round(
                lookupData.pointsUsed * (grossAmount / lookupData.subtotal),
              ),
            );
      }

      if (remainingEarned > 0) {
        const netGoodsPaid = Math.max(
          1,
          lookupData.totalAmount - lookupData.shippingFee,
        );
        pointsDeducted = isFinalFullReturn
          ? remainingEarned
          : Math.min(
              remainingEarned,
              Math.round(
                lookupData.pointsEarned * (refundAmount / netGoodsPaid),
              ),
            );
      }
    }

    return {
      selectedCount,
      grossAmount,
      discountAllocated,
      refundAmount,
      pointsRefunded,
      pointsDeducted,
    };
  }, [lookupData, draftLines]);

  const handleSubmitReturn = async (e: FormEvent) => {
    e.preventDefault();
    if (!lookupData) return;

    const selectedItems = lookupData.items
      .map((item) => {
        const line = draftLines[item.productId];
        return {
          productId: item.productId,
          quantity: line?.quantity ?? 0,
          batchId: line?.batchId || undefined,
        };
      })
      .filter((x) => x.quantity > 0);

    if (selectedItems.length === 0) {
      toast.warning("Vui lòng chọn ít nhất 1 sản phẩm và số lượng cần trả");
      return;
    }

    if (reason.trim().length < 3) {
      toast.warning("Vui lòng nhập lý do đổi/trả hàng (tối thiểu 3 ký tự)");
      return;
    }

    if (!isManagerOrAdmin && (!approverUsername.trim() || !approverPassword)) {
      toast.warning(
        "Cần Quản lý duyệt",
        "Vui lòng nhập tài khoản & mật khẩu Quản lý (MANAGER / ADMIN)",
      );
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.post<ApiEnvelope<OrderReturnRecord>>(
        "/pos/returns",
        {
          orderCode: lookupData.orderCode,
          reason: reason.trim(),
          refundMethod,
          items: selectedItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            ...(i.batchId ? { batchId: i.batchId } : {}),
          })),
          ...(!isManagerOrAdmin
            ? {
                approverUsername: approverUsername.trim(),
                approverPassword,
              }
            : {}),
        },
      );

      const created = unwrap(data);
      toast.success(
        `Đã lập phiếu hoàn trả ${created.code}`,
        `Hoàn ${formatVnd(created.refundAmount)} • Đã cộng lại tồn kho FEFO`,
      );

      setPrintVoucher({ type: "ORDER_RETURN", data: created });
      setApproverPassword("");
      setReason("");
      setLookupData(null);
      setOrderCodeInput("");
      onReturnSuccess();
      setActiveTab("HISTORY");
      void fetchHistory();
    } catch (err) {
      toast.error("Xác nhận hoàn trả thất bại", getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/45 backdrop-blur-[2px]">
      <div className="w-full max-w-4xl max-h-[90vh] bg-surface border border-cream-200 rounded-3xl shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-cream-200 flex items-center justify-between gap-3 bg-cream-50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-espresso-900">
                Đổi / Trả hàng POS (F8)
              </h3>
              <p className="text-xs text-espresso-500">
                Tra cứu hóa đơn gốc • Hoàn kho lô FEFO • Điều chỉnh điểm Loyalty
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-cream-100 p-1 border border-cream-200">
              <button
                type="button"
                onClick={() => setActiveTab("CREATE")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeTab === "CREATE"
                    ? "bg-amber-500 text-white"
                    : "text-espresso-700 hover:bg-cream-200/70"
                }`}
              >
                Lập phiếu trả
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("HISTORY")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                  activeTab === "HISTORY"
                    ? "bg-amber-500 text-white"
                    : "text-espresso-700 hover:bg-cream-200/70"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Lịch sử
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {activeTab === "CREATE" ? (
            <>
              {/* Bước 1: Tra cứu mã hóa đơn */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={orderCodeInput}
                      onChange={(e) => setOrderCodeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleLookupOrder();
                        }
                      }}
                      placeholder="Nhập mã hóa đơn gốc (VD: POS-Q1-20261221-XXXX)..."
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm font-mono text-espresso-900 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLookupOrder()}
                    disabled={lookingUp}
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0"
                  >
                    {lookingUp ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    Tra cứu hóa đơn
                  </button>
                </div>

                {recentPaidRetailOrders.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-espresso-500 font-medium">
                      Đơn PAID gần đây:
                    </span>
                    {recentPaidRetailOrders.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => void handleLookupOrder(o.orderCode)}
                        className="px-2.5 py-1 rounded-lg bg-cream-100 hover:bg-amber-100 border border-cream-200 hover:border-amber-300 font-mono font-semibold text-espresso-700 cursor-pointer transition"
                      >
                        {o.orderCode} ({formatVnd(o.totalAmount)})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Bước 2: Chi tiết hóa đơn & chọn sản phẩm trả */}
              {lookupData && (
                <form onSubmit={handleSubmitReturn} className="space-y-4">
                  {/* Tóm tắt hóa đơn gốc */}
                  <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <p className="text-espresso-500">Hóa đơn gốc</p>
                      <p className="font-mono font-bold text-espresso-900">
                        {lookupData.orderCode} ({lookupData.branch.code})
                      </p>
                      <p className="text-[11px] text-espresso-500">
                        {formatDateTime(lookupData.createdAt)} • Thu ngân:{" "}
                        {lookupData.staff.fullName}
                      </p>
                    </div>

                    <div>
                      <p className="text-espresso-500">Khách hàng & Điểm</p>
                      {lookupData.customer ? (
                        <>
                          <p className="font-bold text-espresso-900">
                            {lookupData.customer.name} •{" "}
                            <span className="font-mono">
                              {lookupData.customer.phone}
                            </span>
                          </p>
                          <p className="text-[11px] text-amber-700 font-semibold">
                            Hiện có: {lookupData.customer.points}đ • Đã dùng:{" "}
                            {lookupData.pointsUsed}đ • Đã tích:{" "}
                            {lookupData.pointsEarned}đ
                          </p>
                        </>
                      ) : (
                        <p className="font-semibold text-espresso-700">
                          Khách vãng lai (Không tích điểm)
                        </p>
                      )}
                    </div>

                    <div className="sm:text-right">
                      <p className="text-espresso-500">Giá trị hóa đơn</p>
                      <p className="text-sm font-bold text-amber-700 tabular-nums">
                        Thực thu: {formatVnd(lookupData.totalAmount)}
                      </p>
                      <p className="text-[11px] text-espresso-500 tabular-nums">
                        Tiền hàng: {formatVnd(lookupData.subtotal)}
                        {lookupData.discountAmount > 0
                          ? ` • Giảm Loyalty: -${formatVnd(lookupData.discountAmount)}`
                          : ""}
                      </p>
                    </div>
                  </div>

                  {/* Bảng chọn sản phẩm & lô hoàn kho */}
                  <div className="overflow-x-auto rounded-2xl border border-cream-200">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-cream-100/80 border-b border-cream-200 text-[11px] uppercase text-espresso-500">
                          <th className="py-2.5 px-3 font-semibold">
                            Sản phẩm
                          </th>
                          <th className="py-2.5 px-3 font-semibold text-right">
                            Đơn giá
                          </th>
                          <th className="py-2.5 px-3 font-semibold text-center">
                            Mua / Đã trả / Còn
                          </th>
                          <th className="py-2.5 px-3 font-semibold text-center w-28">
                            SL Trả
                          </th>
                          <th className="py-2.5 px-3 font-semibold">
                            Hoàn về Lô (FEFO)
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-cream-100">
                        {lookupData.items.map((item) => {
                          const line = draftLines[item.productId] ?? {
                            quantity: 0,
                            batchId: item.suggestedBatchId ?? "",
                          };
                          return (
                            <tr key={item.orderItemId}>
                              <td className="py-3 px-3">
                                <p className="font-bold text-espresso-900">
                                  {item.name}
                                </p>
                                <p className="font-mono text-[11px] text-espresso-500">
                                  {item.sku} • ĐVT: {item.unit}
                                </p>
                              </td>
                              <td className="py-3 px-3 text-right font-semibold tabular-nums">
                                {formatVnd(item.unitPrice)}
                              </td>
                              <td className="py-3 px-3 text-center font-mono tabular-nums">
                                <span className="text-espresso-700">
                                  {item.purchasedQty}
                                </span>
                                {" / "}
                                <span className="text-terracotta-600">
                                  {item.returnedQty}
                                </span>
                                {" / "}
                                <span className="font-bold text-sage-700">
                                  {item.returnableQty}
                                </span>
                              </td>
                              <td className="py-3 px-3">
                                <input
                                  type="number"
                                  min={0}
                                  max={item.returnableQty}
                                  disabled={item.returnableQty <= 0}
                                  value={line.quantity}
                                  onChange={(e) => {
                                    const raw = Math.floor(
                                      Number(e.target.value) || 0,
                                    );
                                    const clamped = Math.max(
                                      0,
                                      Math.min(item.returnableQty, raw),
                                    );
                                    setDraftLines((prev) => ({
                                      ...prev,
                                      [item.productId]: {
                                        ...line,
                                        quantity: clamped,
                                      },
                                    }));
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-cream-50 border border-cream-300 text-center font-bold tabular-nums focus:outline-none focus:border-amber-500 disabled:opacity-40"
                                />
                              </td>
                              <td className="py-3 px-3">
                                {item.availableBatches.length > 0 ? (
                                  <select
                                    value={line.batchId}
                                    disabled={item.returnableQty <= 0}
                                    onChange={(e) =>
                                      setDraftLines((prev) => ({
                                        ...prev,
                                        [item.productId]: {
                                          ...line,
                                          batchId: e.target.value,
                                        },
                                      }))
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg bg-cream-50 border border-cream-200 text-xs font-mono focus:outline-none focus:border-amber-500"
                                  >
                                    {item.availableBatches.map((b) => (
                                      <option key={b.batchId} value={b.batchId}>
                                        {b.batchCode}
                                        {b.wasDeductedInOrder
                                          ? " ★(Lô đã xuất)"
                                          : ""}
                                        {b.expiryDate
                                          ? ` • HSD ${formatDate(b.expiryDate)}`
                                          : ""}
                                        {` • Tồn: ${b.currentBranchQty}`}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="text-[11px] text-espresso-500">
                                    Tự tạo lô hoàn trả <code>RET-...</code>
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Phương thức hoàn tiền, Lý do & Duyệt Quản lý */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
                          Phương thức hoàn tiền
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          {REFUND_METHOD_OPTIONS.map((opt) => {
                            const Icon = opt.icon;
                            const active = refundMethod === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setRefundMethod(opt.id)}
                                className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer transition ${
                                  active
                                    ? "bg-amber-50 border-amber-500 text-amber-800"
                                    : "bg-cream-50 border-cream-200 text-espresso-700 hover:bg-cream-100"
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-espresso-700 mb-1">
                          Lý do đổi / trả hàng (*)
                        </label>
                        <input
                          type="text"
                          required
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="VD: Khách đổi sang size nhỏ hơn / Bao bì bị móp..."
                          className="w-full px-3.5 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      {/* Kiểm soát quyền duyệt Quản lý */}
                      {isManagerOrAdmin ? (
                        <div className="p-3 rounded-xl bg-sage-50 border border-sage-600/20 flex items-center gap-2 text-xs text-sage-700">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>
                            Tài khoản <strong>{user?.role}</strong> tự động
                            duyệt phiếu hoàn tiền này.
                          </span>
                        </div>
                      ) : (
                        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5">
                          <div className="flex items-center gap-2 text-xs font-bold text-amber-800">
                            <Lock className="w-4 h-4" />
                            Quản lý (MANAGER / ADMIN) duyệt hoàn tiền (*)
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              required
                              value={approverUsername}
                              onChange={(e) =>
                                setApproverUsername(e.target.value)
                              }
                              placeholder="Username Quản lý"
                              className="px-3 py-2 rounded-xl bg-surface border border-amber-200 text-xs focus:outline-none focus:border-amber-500"
                            />
                            <input
                              type="password"
                              required
                              value={approverPassword}
                              onChange={(e) =>
                                setApproverPassword(e.target.value)
                              }
                              placeholder="Mật khẩu Quản lý"
                              className="px-3 py-2 rounded-xl bg-surface border border-amber-200 text-xs focus:outline-none focus:border-amber-500"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Preview tính tiền hoàn & Loyalty */}
                    <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 flex flex-col justify-between space-y-3">
                      <div className="space-y-2 text-xs">
                        <p className="font-bold text-espresso-900 uppercase tracking-wide text-[11px]">
                          Dự tính đối soát hoàn tiền & Loyalty
                        </p>
                        <div className="flex justify-between">
                          <span className="text-espresso-600">
                            Giá trị hàng trả (niêm yết):
                          </span>
                          <span className="font-semibold tabular-nums">
                            {formatVnd(preview.grossAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-espresso-600">
                            Phân bổ giảm giá Loyalty đơn gốc:
                          </span>
                          <span className="font-semibold text-terracotta-700 tabular-nums">
                            -{formatVnd(preview.discountAllocated)}
                          </span>
                        </div>
                        <div className="flex justify-between pt-2 border-t border-cream-200 text-sm">
                          <span className="font-bold text-espresso-900">
                            Thực hoàn cho khách:
                          </span>
                          <span className="font-bold text-amber-700 tabular-nums">
                            {formatVnd(preview.refundAmount)}
                          </span>
                        </div>

                        {lookupData.customer && (
                          <div className="pt-2 border-t border-cream-200 space-y-1 text-[11px]">
                            <div className="flex justify-between">
                              <span className="text-espresso-600">
                                Hoàn lại điểm đã tiêu:
                              </span>
                              <span className="font-bold text-sage-700">
                                +{preview.pointsRefunded} điểm
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-espresso-600">
                                Thu hồi điểm đã tích:
                              </span>
                              <span className="font-bold text-terracotta-700">
                                -{preview.pointsDeducted} điểm
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2 pt-2">
                        <button
                          type="button"
                          onClick={onClose}
                          className="flex-1 py-2.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold text-xs cursor-pointer"
                        >
                          Đóng (Esc)
                        </button>
                        <button
                          type="submit"
                          disabled={submitting || preview.selectedCount === 0}
                          className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {submitting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          Xác nhận Hoàn trả
                        </button>
                      </div>
                    </div>
                  </div>
                </form>
              )}

              {!lookupData && !lookingUp && (
                <div className="p-8 rounded-2xl bg-cream-50 border border-cream-200 text-center space-y-2 text-xs text-espresso-500">
                  <AlertTriangle className="w-7 h-7 text-amber-500 mx-auto" />
                  <p>
                    Nhập mã hóa đơn bán lẻ (<strong>RETAIL • PAID</strong>) hoặc
                    chọn nhanh từ danh sách đơn gần đây ở trên để tiến hành
                    đổi/trả hàng.
                  </p>
                </div>
              )}
            </>
          ) : (
            /* Tab Lịch sử Đổi / Trả */
            <div className="space-y-3">
              {loadingHistory ? (
                <div className="py-12 flex justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
                </div>
              ) : history.length === 0 ? (
                <div className="py-12 text-center text-xs text-espresso-500">
                  Chưa có phiếu đổi/trả hàng nào được ghi nhận.
                </div>
              ) : (
                history.map((ret) => (
                  <div
                    key={ret.id}
                    className="p-4 rounded-2xl bg-cream-50 border border-cream-200 space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-800">
                          {ret.code}
                        </span>
                        <span className="font-mono text-espresso-700">
                          Đơn gốc: <strong>{ret.order.orderCode}</strong>
                        </span>
                        <span className="text-espresso-500">
                          • {ret.branch.code} • {formatDateTime(ret.createdAt)}
                        </span>
                      </div>
                      <span className="text-sm font-bold text-terracotta-700 tabular-nums">
                        Hoàn {formatVnd(ret.refundAmount)} ({ret.refundMethod})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPrintVoucher({ type: "ORDER_RETURN", data: ret })
                        }
                        className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px] font-semibold text-amber-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        In phiếu
                      </button>
                    </div>

                    <p className="text-espresso-700">
                      <strong>Lý do:</strong> {ret.reason} •{" "}
                      <span className="text-espresso-500">
                        Lập: {ret.staff.fullName} • Duyệt:{" "}
                        <strong>{ret.approvedBy.fullName}</strong>
                      </span>
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {ret.items.map((it) => (
                        <span
                          key={it.id}
                          className="px-2.5 py-1 rounded-lg bg-surface border border-cream-200 text-[11px]"
                        >
                          <strong>{it.product.name}</strong> ×{it.quantity}{" "}
                          <span className="font-mono text-espresso-500">
                            (Lô {it.batch.batchCode})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
      <ErpVoucherPrintModal
        voucher={printVoucher}
        onClose={() => setPrintVoucher(null)}
      />
    </div>
  );
}
