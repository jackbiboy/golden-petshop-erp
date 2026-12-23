import { Printer, X, CheckCircle2 } from "lucide-react";
import { formatDateTime, formatVnd } from "@/lib/format";
import type { Order } from "@/types";

interface ReceiptModalProps {
  order: Order | null;
  branchName: string;
  cashGiven?: number;
  onClose: () => void;
  isReprint?: boolean;
}

const PAYMENT_LABEL: Record<Order["paymentMethod"], string> = {
  CASH: "Tiền mặt",
  VIETQR: "VietQR Ngân hàng",
  BANK_TRANSFER: "Chuyển khoản NH",
  MPOS: "MPOS (QR / Thẻ NFC)",
};

export function ReceiptModal({
  order,
  branchName,
  cashGiven,
  onClose,
  isReprint = false,
}: ReceiptModalProps) {
  if (!order) return null;

  const changeAmount =
    order.paymentMethod === "CASH" &&
    cashGiven &&
    cashGiven >= order.totalAmount
      ? cashGiven - order.totalAmount
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/40 backdrop-blur-[2px]">
      <div className="w-full max-w-sm bg-surface border border-cream-200 rounded-3xl p-5 shadow-xl space-y-4 relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 text-sage-700">
          <CheckCircle2 className="w-5 h-5" />
          <span className="text-sm font-bold">
            {isReprint ? "In lại hóa đơn 80mm" : "Thanh toán hoàn tất!"}
          </span>
        </div>

        {/* Khung phiếu in nhiệt 80mm */}
        <div
          id="pos-receipt-print"
          className="bg-white text-black border border-cream-200 rounded-2xl p-4 font-mono text-xs space-y-3"
        >
          <div className="text-center border-b border-dashed border-gray-300 pb-2.5">
            <p className="text-sm font-bold uppercase">GOLDEN PETSHOP</p>
            <p className="text-[11px] text-gray-600">{branchName}</p>
            <p className="text-[11px] font-bold mt-1">HÓA ĐƠN BÁN LẺ</p>
          </div>

          <div className="space-y-0.5 text-[11px]">
            <div className="flex justify-between">
              <span>Mã ĐH:</span>
              <span className="font-bold">{order.orderCode}</span>
            </div>
            <div className="flex justify-between">
              <span>Ngày:</span>
              <span>{formatDateTime(order.createdAt)}</span>
            </div>
            <div className="flex justify-between">
              <span>TT:</span>
              <span>{PAYMENT_LABEL[order.paymentMethod]}</span>
            </div>
            {order.customer && (
              <div className="flex justify-between">
                <span>Khách:</span>
                <span className="font-semibold">
                  {order.customer.name} ({order.customer.phone})
                </span>
              </div>
            )}
          </div>

          <div className="border-t border-b border-dashed border-gray-300 py-2 space-y-1.5">
            {(order.items ?? []).map((item) => (
              <div key={item.id}>
                <p className="font-semibold">{item.product.name}</p>
                <div className="flex justify-between text-[11px] text-gray-700">
                  <span>
                    {item.quantity} {item.product.unit} ×{" "}
                    {formatVnd(item.unitPrice)}
                  </span>
                  <span className="font-bold">
                    {formatVnd(item.quantity * item.unitPrice)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-1 text-[11px]">
            {(order.discountAmount ?? 0) > 0 && (
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>
                  Đổi điểm Loyalty
                  {(order.pointsUsed ?? 0) > 0
                    ? ` (-${order.pointsUsed}đ)`
                    : ""}
                  :
                </span>
                <span>-{formatVnd(order.discountAmount)}</span>
              </div>
            )}
            {order.shippingFee > 0 && (
              <div className="flex justify-between">
                <span>Phí giao hàng:</span>
                <span>{formatVnd(order.shippingFee)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold pt-1">
              <span>TỔNG CỘNG:</span>
              <span>{formatVnd(order.totalAmount)}</span>
            </div>
            {changeAmount !== null && (
              <>
                <div className="flex justify-between text-gray-600">
                  <span>Khách đưa:</span>
                  <span>{formatVnd(cashGiven)}</span>
                </div>
                <div className="flex justify-between text-gray-700 font-semibold">
                  <span>Tiền thừa:</span>
                  <span>{formatVnd(changeAmount)}</span>
                </div>
              </>
            )}
            {(order.pointsEarned ?? 0) > 0 && (
              <div className="flex justify-between text-gray-700 pt-0.5">
                <span>Điểm tích lũy mới:</span>
                <span className="font-bold">+{order.pointsEarned} điểm</span>
              </div>
            )}
          </div>

          <p className="text-center text-[10px] text-gray-500 pt-2 border-t border-dashed border-gray-300">
            Cảm ơn Quý khách & hẹn gặp lại!
          </p>
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold text-xs cursor-pointer"
          >
            {isReprint ? "Đóng" : "Đơn mới (Esc)"}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            In hóa đơn 80mm
          </button>
        </div>
      </div>
    </div>
  );
}
