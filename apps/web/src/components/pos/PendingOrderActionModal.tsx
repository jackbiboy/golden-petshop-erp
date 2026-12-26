import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Banknote,
  Building2,
  CreditCard,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { formatVnd } from "@/lib/format";
import { useToast } from "@/components/ui/toast-context";
import type { Order } from "@/types";

export type PendingOrderActionMode = "SWITCH_PAYMENT" | "CANCEL";

interface PendingOrderActionModalProps {
  order: Order | null;
  mode: PendingOrderActionMode | null;
  onClose: () => void;
  onSuccess: (updatedOrder: Order, mode: PendingOrderActionMode) => void;
}

type SwitchMethod = "CASH" | "MPOS" | "BANK_TRANSFER";

const METHOD_OPTIONS: Array<{
  value: SwitchMethod;
  label: string;
  icon: typeof Banknote;
}> = [
  { value: "CASH", label: "Tiền mặt", icon: Banknote },
  { value: "MPOS", label: "Quẹt thẻ / MPOS", icon: CreditCard },
  { value: "BANK_TRANSFER", label: "Chuyển khoản NH", icon: Building2 },
];

export function PendingOrderActionModal({
  order,
  mode,
  onClose,
  onSuccess,
}: PendingOrderActionModalProps) {
  const toast = useToast();
  const [selectedMethod, setSelectedMethod] = useState<SwitchMethod>("CASH");
  const [noteOrReason, setNoteOrReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!order || !mode) return null;

  const isCancel = mode === "CANCEL";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanText = noteOrReason.trim();

    if (isCancel && cleanText.length < 3) {
      toast.error("Vui lòng nhập lý do hủy đơn tối thiểu 3 ký tự");
      return;
    }

    try {
      setSubmitting(true);
      if (isCancel) {
        const res = await api.post<ApiEnvelope<Order>>(
          `/pos/orders/${order.id}/cancel`,
          { reason: cleanText },
        );
        const updated = unwrap(res.data);
        toast.success(
          `Đã hủy đơn ${updated.orderCode}`,
          "Tồn kho FEFO và điểm Loyalty đã được hoàn trả",
        );
        setNoteOrReason("");
        onSuccess(updated, "CANCEL");
      } else {
        const res = await api.post<ApiEnvelope<Order>>(
          `/pos/orders/${order.id}/switch-payment`,
          {
            paymentMethod: selectedMethod,
            note: cleanText || undefined,
          },
        );
        const updated = unwrap(res.data);
        toast.success(
          `Đã thu tiền đơn ${updated.orderCode}`,
          `Phương thức mới: ${updated.paymentMethod}`,
        );
        setNoteOrReason("");
        onSuccess(updated, "SWITCH_PAYMENT");
      }
    } catch (err) {
      toast.error(
        isCancel ? "Hủy đơn thất bại" : "Đổi phương thức thanh toán thất bại",
        getErrorMessage(err),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/45 backdrop-blur-[2px]">
      <div className="w-full max-w-md bg-surface border border-cream-200 rounded-3xl p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-espresso-900">
              {isCancel
                ? "Hủy đơn chờ thanh toán (PENDING)"
                : "Chuyển phương thức & Thu tiền đơn PENDING"}
            </h3>
            <p className="text-xs text-espresso-500 mt-0.5">
              Mã đơn:{" "}
              <span className="font-mono font-bold text-espresso-800">
                {order.orderCode}
              </span>{" "}
              • Tổng tiền:{" "}
              <span className="font-bold text-amber-700 tabular-nums">
                {formatVnd(order.totalAmount)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {isCancel ? (
            <>
              <div className="p-3 rounded-xl bg-terracotta-50 border border-terracotta-600/20 text-xs text-terracotta-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-terracotta-700" />
                <div>
                  Thao tác này sẽ chuyển đơn sang <strong>CANCELLED</strong>,
                  hoàn lại toàn bộ số lượng sản phẩm vào đúng lô{" "}
                  <strong>FEFO</strong> đã xuất và hoàn{" "}
                  <strong>{order.pointsUsed ?? 0} điểm Loyalty</strong> (nếu
                  có).
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-espresso-700 mb-1">
                  Lý do hủy đơn *
                </label>
                <textarea
                  rows={3}
                  value={noteOrReason}
                  onChange={(e) => setNoteOrReason(e.target.value)}
                  placeholder="VD: Khách đổi ý không thanh toán VietQR, tạo nhầm đơn..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 focus:outline-none focus:border-terracotta-600"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
                  Chọn phương thức thực thu thay thế VietQR *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {METHOD_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = selectedMethod === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setSelectedMethod(opt.value)}
                        className={`p-2.5 rounded-xl border text-center flex flex-col items-center gap-1 text-[11px] font-bold cursor-pointer transition ${
                          active
                            ? "bg-amber-500 text-white border-amber-500"
                            : "bg-cream-50 text-espresso-700 border-cream-200 hover:bg-cream-100"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-espresso-700 mb-1">
                  Ghi chú thu tiền (tùy chọn)
                </label>
                <input
                  type="text"
                  value={noteOrReason}
                  onChange={(e) => setNoteOrReason(e.target.value)}
                  placeholder="VD: App ngân hàng bảo trì, khách trả tiền mặt..."
                  className="w-full px-3.5 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 focus:outline-none focus:border-amber-500"
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 text-xs font-semibold cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`px-4 py-2 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                isCancel
                  ? "bg-terracotta-600 hover:bg-terracotta-700"
                  : "bg-sage-600 hover:bg-sage-700"
              }`}
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isCancel ? (
                <XCircle className="w-3.5 h-3.5" />
              ) : (
                <Banknote className="w-3.5 h-3.5" />
              )}
              {isCancel ? "Xác nhận Hủy & Hoàn tồn" : "Xác nhận Đã thu tiền"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
