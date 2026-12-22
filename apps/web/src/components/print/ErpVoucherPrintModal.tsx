import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import { formatDate, formatDateTime, formatVnd } from "@/lib/format";
import type { OrderReturnRecord, StockReceiptRecord } from "@/types";

export type ErpVoucherPrintPayload =
  | { type: "STOCK_IN"; data: StockReceiptRecord }
  | { type: "ORDER_RETURN"; data: OrderReturnRecord };

interface ErpVoucherPrintModalProps {
  voucher: ErpVoucherPrintPayload | null;
  onClose: () => void;
}

function VoucherSheet({ voucher }: { voucher: ErpVoucherPrintPayload }) {
  if (voucher.type === "STOCK_IN") {
    const rec = voucher.data;
    return (
      <div className="w-full bg-white p-4 text-[11px] leading-relaxed text-black font-sans">
        <div className="flex items-start justify-between border-b border-black pb-2.5">
          <div>
            <p className="text-sm font-bold uppercase">GOLDEN PETSHOP ERP</p>
            <p>
              Chi nhánh: {rec.branch.code} — {rec.branch.name}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-bold uppercase">PHIẾU NHẬP KHO</p>
            <p className="font-mono font-bold">Số: {rec.code}</p>
            <p>{formatDateTime(rec.createdAt)}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 py-2.5 border-b border-dashed border-gray-400">
          <div>
            <span className="font-semibold">Nhà cung cấp:</span>{" "}
            {rec.supplierName || "Nhập lẻ / Nội bộ"}
          </div>
          <div>
            <span className="font-semibold">Người lập phiếu:</span>{" "}
            {rec.staff.fullName}
          </div>
          {rec.note && (
            <div className="col-span-2">
              <span className="font-semibold">Ghi chú:</span> {rec.note}
            </div>
          )}
        </div>

        <table className="w-full border-collapse my-3 text-[11px]">
          <thead>
            <tr className="border-y border-black bg-gray-100">
              <th className="py-1.5 px-1.5 text-left">STT</th>
              <th className="py-1.5 px-1.5 text-left">Sản phẩm / Mã lô</th>
              <th className="py-1.5 px-1.5 text-center">HSD</th>
              <th className="py-1.5 px-1.5 text-right">SL</th>
              <th className="py-1.5 px-1.5 text-right">Đơn giá</th>
              <th className="py-1.5 px-1.5 text-right">Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            {rec.items.map((it, idx) => (
              <tr key={it.id} className="border-b border-gray-300">
                <td className="py-1.5 px-1.5">{idx + 1}</td>
                <td className="py-1.5 px-1.5">
                  <div className="font-semibold">{it.product.name}</div>
                  <div className="font-mono text-[10px] text-gray-600">
                    {it.product.sku} • Lô: {it.batchCode}
                  </div>
                </td>
                <td className="py-1.5 px-1.5 text-center">
                  {formatDate(it.expiryDate)}
                </td>
                <td className="py-1.5 px-1.5 text-right font-semibold">
                  {it.quantity} {it.product.unit}
                </td>
                <td className="py-1.5 px-1.5 text-right">
                  {formatVnd(it.unitCost)}
                </td>
                <td className="py-1.5 px-1.5 text-right font-bold">
                  {formatVnd(it.quantity * it.unitCost)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end border-t border-black pt-2 text-xs font-bold">
          <span>TỔNG GIÁ TRỊ NHẬP: {formatVnd(rec.totalCost)}</span>
        </div>

        <div className="mt-6 grid grid-cols-3 text-center text-[10px] font-semibold">
          <div>Người giao hàng</div>
          <div>Thủ kho / Người lập</div>
          <div>Quản lý / Kế toán</div>
        </div>
        <div className="h-12" />
      </div>
    );
  }

  const ret = voucher.data;
  return (
    <div className="w-full bg-white p-4 text-[11px] leading-relaxed text-black font-sans">
      <div className="flex items-start justify-between border-b border-black pb-2.5">
        <div>
          <p className="text-sm font-bold uppercase">GOLDEN PETSHOP ERP</p>
          <p>
            Chi nhánh: {ret.branch.code} — {ret.branch.name}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-bold uppercase">PHIẾU ĐỔI / TRẢ HÀNG</p>
          <p className="font-mono font-bold">Số: {ret.code}</p>
          <p>{formatDateTime(ret.createdAt)}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5 py-2.5 border-b border-dashed border-gray-400">
        <div>
          <span className="font-semibold">Hóa đơn gốc:</span>{" "}
          <span className="font-mono font-bold">{ret.order.orderCode}</span>
        </div>
        <div>
          <span className="font-semibold">Hoàn tiền qua:</span>{" "}
          {ret.refundMethod}
        </div>
        <div>
          <span className="font-semibold">Nhân viên lập:</span>{" "}
          {ret.staff.fullName}
        </div>
        <div>
          <span className="font-semibold">Quản lý duyệt:</span>{" "}
          {ret.approvedBy.fullName}
        </div>
        <div className="col-span-2">
          <span className="font-semibold">Lý do hoàn trả:</span> {ret.reason}
        </div>
      </div>

      <table className="w-full border-collapse my-3 text-[11px]">
        <thead>
          <tr className="border-y border-black bg-gray-100">
            <th className="py-1.5 px-1.5 text-left">STT</th>
            <th className="py-1.5 px-1.5 text-left">Sản phẩm / Lô hoàn</th>
            <th className="py-1.5 px-1.5 text-right">SL Trả</th>
            <th className="py-1.5 px-1.5 text-right">Đơn giá</th>
            <th className="py-1.5 px-1.5 text-right">Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {ret.items.map((it, idx) => (
            <tr key={it.id} className="border-b border-gray-300">
              <td className="py-1.5 px-1.5">{idx + 1}</td>
              <td className="py-1.5 px-1.5">
                <div className="font-semibold">{it.product.name}</div>
                <div className="font-mono text-[10px] text-gray-600">
                  {it.product.sku} • Lô: {it.batch.batchCode}
                </div>
              </td>
              <td className="py-1.5 px-1.5 text-right font-semibold">
                {it.quantity} {it.product.unit}
              </td>
              <td className="py-1.5 px-1.5 text-right">
                {formatVnd(it.unitPrice)}
              </td>
              <td className="py-1.5 px-1.5 text-right font-bold">
                {formatVnd(it.quantity * it.unitPrice)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="space-y-1 border-t border-black pt-2 text-[11px]">
        <div className="flex justify-between">
          <span>Giá trị hàng trả (niêm yết):</span>
          <span>{formatVnd(ret.grossAmount)}</span>
        </div>
        {ret.discountAllocated > 0 && (
          <div className="flex justify-between">
            <span>Phân bổ giảm giá đơn gốc:</span>
            <span>-{formatVnd(ret.discountAllocated)}</span>
          </div>
        )}
        <div className="flex justify-between text-xs font-bold pt-1">
          <span>THỰC HOÀN CHO KHÁCH:</span>
          <span>{formatVnd(ret.refundAmount)}</span>
        </div>
        {(ret.pointsRefunded > 0 || ret.pointsDeducted > 0) && (
          <div className="flex justify-between text-[10px] text-gray-700">
            <span>Điều chỉnh điểm Loyalty:</span>
            <span>
              +{ret.pointsRefunded}đ hoàn / -{ret.pointsDeducted}đ thu hồi
            </span>
          </div>
        )}
      </div>

      <div className="mt-6 grid grid-cols-3 text-center text-[10px] font-semibold">
        <div>Khách hàng ký nhận</div>
        <div>Thu ngân lập phiếu</div>
        <div>Quản lý duyệt</div>
      </div>
      <div className="h-12" />
    </div>
  );
}

export function ErpVoucherPrintModal({
  voucher,
  onClose,
}: ErpVoucherPrintModalProps) {
  if (!voucher) return null;

  const handlePrint = () => {
    const cleanup = () => {
      document.body.classList.remove("printing-erp-voucher");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    document.body.classList.add("printing-erp-voucher");
    window.print();
  };

  return (
    <>
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
        <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl border border-cream-200 bg-surface shadow-2xl">
          <div className="flex items-center justify-between border-b border-cream-200 px-5 py-3">
            <span className="text-sm font-bold text-espresso-900">
              Xem trước chứng từ ERP (Khổ A5)
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-espresso-500 hover:bg-cream-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="overflow-y-auto bg-cream-100 p-4">
            <div className="mx-auto max-w-[540px] bg-white shadow-sm border border-cream-200">
              <VoucherSheet voucher={voucher} />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-cream-200 px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-cream-200 px-4 py-2 text-xs font-semibold text-espresso-700 hover:bg-cream-100 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 px-5 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Printer className="h-4 w-4" /> In chứng từ
            </button>
          </div>
        </div>
      </div>

      {createPortal(
        <div id="erp-voucher-print-portal">
          <VoucherSheet voucher={voucher} />
        </div>,
        document.body,
      )}
    </>
  );
}
