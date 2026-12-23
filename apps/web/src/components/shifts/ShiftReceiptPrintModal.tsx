import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import { formatDateTime, formatVnd } from "@/lib/format";
import type { CashShiftRecord } from "@/types/shift";

interface ShiftReceiptPrintModalProps {
  shift: CashShiftRecord | null;
  onClose: () => void;
}

function ShiftReceiptSheet({ shift }: { shift: CashShiftRecord }) {
  const discrepancy = shift.discrepancy ?? 0;
  const discrepancyLabel =
    discrepancy === 0
      ? "0đ (Khớp két)"
      : discrepancy > 0
        ? `+${formatVnd(discrepancy)} (Thừa)`
        : `${formatVnd(discrepancy)} (Thiếu)`;

  return (
    <div className="w-full bg-white p-2 font-mono text-[11px] leading-relaxed text-black">
      <div className="border-b border-dashed border-black pb-2 text-center">
        <div className="text-sm font-bold uppercase">GOLDEN PETSHOP</div>
        <div className="text-[11px]">
          {shift.branch?.name ?? "Chi nhánh"} ({shift.branch?.code ?? ""})
        </div>
        <div className="mt-1 text-xs font-bold">PHIẾU BÀN GIAO CA THU NGÂN</div>
        <div className="text-[11px] font-bold">Mã ca: {shift.code}</div>
        <div className="text-[10px]">
          Trạng thái: {shift.status === "CLOSED" ? "ĐÃ CHỐT CA" : "ĐANG MỞ CA"}
        </div>
      </div>

      <div className="space-y-0.5 border-b border-dashed border-black py-2 text-[11px]">
        <div className="flex justify-between gap-2">
          <span>Mở ca:</span>
          <span>{formatDateTime(shift.openedAt)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>Người mở:</span>
          <span className="font-bold">{shift.openedBy?.fullName ?? "-"}</span>
        </div>
        {shift.closedAt && (
          <div className="flex justify-between gap-2">
            <span>Chốt ca:</span>
            <span>{formatDateTime(shift.closedAt)}</span>
          </div>
        )}
        {shift.closedBy && (
          <div className="flex justify-between gap-2">
            <span>Người chốt:</span>
            <span className="font-bold">{shift.closedBy.fullName}</span>
          </div>
        )}
      </div>

      <div className="space-y-0.5 border-b border-dashed border-black py-2 text-[11px]">
        <div className="font-bold uppercase text-[10px] mb-1">
          Doanh thu trong ca ({shift.ordersCount} đơn)
        </div>
        <div className="flex justify-between">
          <span>Tiền mặt (CASH):</span>
          <span>{formatVnd(shift.cashSales)}</span>
        </div>
        <div className="flex justify-between">
          <span>VietQR Ngân hàng:</span>
          <span>{formatVnd(shift.vietqrSales)}</span>
        </div>
        <div className="flex justify-between">
          <span>Chuyển khoản NH:</span>
          <span>{formatVnd(shift.bankTransferSales)}</span>
        </div>
        <div className="flex justify-between">
          <span>Thẻ / MPOS:</span>
          <span>{formatVnd(shift.mposSales)}</span>
        </div>
        <div className="flex justify-between font-bold pt-0.5">
          <span>Tổng thu bán hàng:</span>
          <span>{formatVnd(shift.totalSales)}</span>
        </div>

        {(shift.retailSales !== undefined ||
          shift.spaSales !== undefined ||
          shift.hotelSales !== undefined) && (
          <div className="pt-1 text-[10px] text-gray-700">
            <div>
              POS: {formatVnd(shift.retailSales ?? 0)} | Spa:{" "}
              {formatVnd(shift.spaSales ?? 0)} | Hotel:{" "}
              {formatVnd(shift.hotelSales ?? 0)}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-0.5 border-b border-dashed border-black py-2 text-[11px]">
        <div className="font-bold uppercase text-[10px] mb-1">
          Hoàn trả & Doanh thu thuần ({shift.returnsCount} phiếu)
        </div>
        <div className="flex justify-between">
          <span>Hoàn tiền mặt:</span>
          <span>-{formatVnd(shift.cashRefunds)}</span>
        </div>
        <div className="flex justify-between">
          <span>Hoàn CK/Khác:</span>
          <span>-{formatVnd(shift.nonCashRefunds)}</span>
        </div>
        <div className="flex justify-between font-bold pt-0.5">
          <span>DOANH THU THUẦN:</span>
          <span>{formatVnd(shift.netRevenue)}</span>
        </div>
      </div>

      <div className="space-y-1 border-b border-dashed border-black py-2 text-[11px]">
        <div className="font-bold uppercase text-[10px]">
          Đối soát két tiền mặt
        </div>
        <div className="flex justify-between">
          <span>Tiền mặt đầu ca:</span>
          <span>{formatVnd(shift.openingCash)}</span>
        </div>
        <div className="flex justify-between">
          <span>(+) Thu tiền mặt:</span>
          <span>+{formatVnd(shift.cashSales)}</span>
        </div>
        <div className="flex justify-between">
          <span>(-) Hoàn tiền mặt:</span>
          <span>-{formatVnd(shift.cashRefunds)}</span>
        </div>
        <div className="flex justify-between">
          <span>(+) Thu thêm vào két:</span>
          <span>+{formatVnd(shift.cashIn ?? 0)}</span>
        </div>
        <div className="flex justify-between">
          <span>(-) Chi tiền tại két:</span>
          <span>-{formatVnd(shift.cashOut ?? 0)}</span>
        </div>
        <div className="flex justify-between font-bold">
          <span>(=) Tiền mặt dự kiến:</span>
          <span>{formatVnd(shift.expectedCash)}</span>
        </div>
        {shift.actualCash !== null && (
          <>
            <div className="flex justify-between font-bold text-xs pt-0.5">
              <span>Thực kiểm tại két:</span>
              <span>{formatVnd(shift.actualCash)}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Chênh lệch:</span>
              <span>{discrepancyLabel}</span>
            </div>
          </>
        )}
      </div>
      {(shift.transactions?.length ?? 0) > 0 && (
        <div className="space-y-1 border-b border-dashed border-black py-2 text-[10px]">
          <div className="font-bold uppercase">
            Chi tiết Thu / Chi két ({shift.transactions!.length} phiếu)
          </div>
          {shift.transactions!.map((tx) => (
            <div key={tx.id} className="flex justify-between gap-2">
              <span className="truncate">
                [{tx.type === "CASH_IN" ? "THU" : "CHI"}] {tx.reason}
              </span>
              <span className="shrink-0 font-bold">
                {tx.type === "CASH_IN" ? "+" : "-"}
                {formatVnd(tx.amount)}
              </span>
            </div>
          ))}
        </div>
      )}
      {(shift.note || shift.closingNote) && (
        <div className="border-b border-dashed border-black py-2 text-[10px] space-y-0.5">
          {shift.note && (
            <div>
              <span className="font-bold">Ghi chú mở ca:</span> {shift.note}
            </div>
          )}
          {shift.closingNote && (
            <div>
              <span className="font-bold">Ghi chú chốt ca:</span>{" "}
              {shift.closingNote}
            </div>
          )}
        </div>
      )}

      <div className="pt-3 text-[10px]">
        <div className="grid grid-cols-2 text-center font-bold">
          <div>Thu ngân giao ca</div>
          <div>Quản lý nhận ca</div>
        </div>
        <div className="h-12" />
        <div className="text-center text-[9px] text-gray-600">
          Cập nhật: {formatDateTime(shift.closedAt ?? shift.openedAt)}
        </div>
      </div>
    </div>
  );
}

export function ShiftReceiptPrintModal({
  shift,
  onClose,
}: ShiftReceiptPrintModalProps) {
  if (!shift) return null;

  const handlePrint = () => {
    const cleanup = () => {
      document.body.classList.remove("printing-service-ticket");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    document.body.classList.add("printing-service-ticket");
    window.print();
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-espresso-900/45 p-4 backdrop-blur-[2px]">
        <div className="flex max-h-[92vh] w-full max-w-md flex-col rounded-3xl border border-cream-200 bg-surface shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-cream-200 px-5 py-3.5 bg-cream-50">
            <span className="text-sm font-bold text-espresso-900">
              Phiếu bàn giao ca Thu ngân (80mm)
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-espresso-500 hover:bg-cream-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="overflow-y-auto bg-cream-100 p-4">
            <div className="mx-auto w-[290px] bg-white p-2 shadow-sm rounded-lg">
              <ShiftReceiptSheet shift={shift} />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-cream-200 px-5 py-3.5 bg-surface">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-cream-200 bg-cream-100 hover:bg-cream-200 px-4 py-2 text-xs font-semibold text-espresso-700 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 px-5 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              In phiếu 80mm
            </button>
          </div>
        </div>
      </div>

      {createPortal(
        <div id="service-thermal-print-portal">
          <ShiftReceiptSheet shift={shift} />
        </div>,
        document.body,
      )}
    </>
  );
}
