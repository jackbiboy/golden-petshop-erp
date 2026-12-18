import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";

export interface ServiceTicketPrintData {
  mode: "CHECKIN_SLIP" | "INVOICE";
  category: "SPA" | "HOTEL";
  ticketCode: string;
  branchName: string;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  petName: string;
  petBreedOrSpecies: string;
  petWeight?: number | null;
  petNote?: string | null;
  itemTitle: string;
  itemSubtitle?: string;
  unitPrice: number;
  quantityOrNights: number;
  subtotal: number;
  depositPaidAmount: number;
  finalAmount: number;
  paymentMethod?: string;
  paymentStatusLabel?: string;
  staffName?: string;
}

interface Props {
  data: ServiceTicketPrintData | null;
  onClose: () => void;
}

const fmtVnd = (n: number) => `${n.toLocaleString("vi-VN")}đ`;

function ReceiptSheet({ data }: { data: ServiceTicketPrintData }) {
  const title =
    data.mode === "CHECKIN_SLIP"
      ? data.category === "SPA"
        ? "PHIẾU NHẬN BÉ SPA"
        : "PHIẾU NHẬN BÉ LƯU TRÚ"
      : data.category === "SPA"
        ? "HÓA ĐƠN DỊCH VỤ SPA"
        : "HÓA ĐƠN PET HOTEL";

  return (
    <div className="w-full bg-white p-2 font-mono text-[11px] leading-relaxed text-black">
      <div className="border-b border-dashed border-black pb-2 text-center">
        <div className="text-sm font-bold uppercase">GOLDEN PETSHOP</div>
        <div className="text-[11px]">{data.branchName}</div>
        <div className="mt-1 text-xs font-bold">{title}</div>
        <div className="text-[11px]">Mã: #{data.ticketCode}</div>
        <div className="text-[11px]">
          {new Date(data.createdAt).toLocaleString("vi-VN")}
        </div>
      </div>

      <div className="space-y-0.5 border-b border-dashed border-black py-2 text-[11px]">
        <div>
          <span className="font-bold">Khách hàng:</span> {data.customerName}
        </div>
        <div>
          <span className="font-bold">SĐT:</span> {data.customerPhone}
        </div>
        <div>
          <span className="font-bold">Thú cưng:</span> {data.petName} (
          {data.petBreedOrSpecies})
        </div>
        {typeof data.petWeight === "number" && (
          <div>
            <span className="font-bold">Cân nặng ghi nhận:</span>{" "}
            {data.petWeight} kg
          </div>
        )}
        {data.petNote && (
          <div className="italic">
            <span className="font-bold not-italic">Lưu ý bé:</span>{" "}
            {data.petNote}
          </div>
        )}
      </div>

      <div className="border-b border-dashed border-black py-2 text-[11px]">
        <div className="font-bold">{data.itemTitle}</div>
        {data.itemSubtitle && (
          <div className="text-[10px]">{data.itemSubtitle}</div>
        )}
        <div className="mt-1 flex justify-between">
          <span>
            {fmtVnd(data.unitPrice)} x {data.quantityOrNights}
          </span>
          <span className="font-bold">{fmtVnd(data.subtotal)}</span>
        </div>
      </div>

      <div className="space-y-1 border-b border-dashed border-black py-2 text-[11px]">
        <div className="flex justify-between">
          <span>Tạm tính:</span>
          <span>{fmtVnd(data.subtotal)}</span>
        </div>
        <div className="flex justify-between">
          <span>Đã đặt cọc:</span>
          <span>-{fmtVnd(data.depositPaidAmount)}</span>
        </div>
        <div className="flex justify-between text-xs font-bold">
          <span>
            {data.mode === "CHECKIN_SLIP"
              ? "Còn lại dự kiến:"
              : "TỔNG THANH TOÁN:"}
          </span>
          <span>{fmtVnd(Math.max(0, data.finalAmount))}</span>
        </div>
        {data.paymentMethod && (
          <div className="flex justify-between text-[11px]">
            <span>Hình thức:</span>
            <span>{data.paymentMethod}</span>
          </div>
        )}
        {data.paymentStatusLabel && (
          <div className="flex justify-between text-[11px]">
            <span>Trạng thái:</span>
            <span className="font-bold">{data.paymentStatusLabel}</span>
          </div>
        )}
      </div>

      {data.mode === "CHECKIN_SLIP" ? (
        <div className="pt-2 text-[10px]">
          <p className="italic">
            * Chủ nuôi xác nhận tình trạng sức khỏe bé bình thường tại thời điểm
            bàn giao.
          </p>
          <div className="mt-4 grid grid-cols-2 text-center font-bold">
            <div>Nhân viên nhận</div>
            <div>Chủ nuôi ký tên</div>
          </div>
          <div className="h-10" />
        </div>
      ) : (
        <div className="pt-2 text-center text-[11px]">
          <div className="font-bold">
            Cảm ơn ba mẹ đã tin tưởng Golden Petshop!
          </div>
          {data.staffName && (
            <div className="text-[10px]">Thu ngân: {data.staffName}</div>
          )}
        </div>
      )}
    </div>
  );
}

export function ServicePrintModal({ data, onClose }: Props) {
  if (!data) return null;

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
      {/* Modal xem trước trên màn hình */}
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
        <div className="flex max-h-[92vh] w-full max-w-md flex-col rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#E6DEC8] px-5 py-3">
            <span className="text-sm font-bold text-[#2C241B]">
              Xem trước bản in (80mm)
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[#7A6A58] hover:bg-[#FBF7EE] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="overflow-y-auto bg-[#F4EFE6] p-4">
            <div className="mx-auto w-[280px] bg-white p-2 shadow-sm">
              <ReceiptSheet data={data} />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#E6DEC8] px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#E6DEC8] px-4 py-2 text-sm font-medium text-[#5C4E41] hover:bg-[#FBF7EE] cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 rounded-xl bg-[#14532D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#166534] cursor-pointer"
            >
              <Printer className="h-4 w-4" /> In phiếu 80mm
            </button>
          </div>
        </div>
      </div>

      {/* Portal tách riêng ra document.body để chỉ in đúng 1 trang sạch sẽ */}
      {createPortal(
        <div id="service-thermal-print-portal">
          <ReceiptSheet data={data} />
        </div>,
        document.body,
      )}
    </>
  );
}
