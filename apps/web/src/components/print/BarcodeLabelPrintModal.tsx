import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import JsBarcode from "jsbarcode";
import { Barcode, Printer, X } from "lucide-react";
import { formatDate, formatVnd } from "@/lib/format";

export type BarcodeLabelSize = "50x30" | "35x22" | "2col-35x22";

export interface BarcodeBatchOption {
  batchCode: string;
  expiryDate: string | null;
  quantity?: number;
}

export interface BarcodePrintItem {
  productId: string;
  sku: string;
  barcode?: string | null;
  name: string;
  sellPrice: number;
  unit?: string;
  batchCode?: string | null;
  expiryDate?: string | null;
  defaultQuantity?: number;
  availableBatches?: BarcodeBatchOption[];
}

interface BarcodeLabelPrintModalProps {
  item: BarcodePrintItem | null;
  onClose: () => void;
}

function sanitizeBarcodeValue(raw: string): string {
  // Code-128 hỗ trợ chuẩn ASCII in được; loại bỏ ký tự ngoài ASCII tránh lỗi render
  return raw.replace(/[^\x20-\x7E]/g, "").trim();
}

function BarcodeSvg({ value, compact }: { value: string; compact: boolean }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cleanValue = sanitizeBarcodeValue(value);

  useEffect(() => {
    const el = svgRef.current;
    if (!el || !cleanValue) return;
    try {
      JsBarcode(el, cleanValue, {
        format: "CODE128",
        width: compact ? 1.15 : 1.45,
        height: compact ? 24 : 34,
        margin: 0,
        displayValue: true,
        fontSize: compact ? 8.5 : 10,
        fontOptions: "bold",
        textMargin: 1,
        lineColor: "#000000",
        background: "#ffffff",
      });
    } catch {
      el.replaceChildren();
    }
  }, [cleanValue, compact]);

  if (!cleanValue) {
    return (
      <div className="py-2 text-center font-mono text-[9px] text-rose-600">
        Mã vạch không hợp lệ
      </div>
    );
  }

  return (
    <svg
      ref={svgRef}
      className="mx-auto block max-w-full"
      aria-label={`Barcode ${cleanValue}`}
    />
  );
}

function SingleBarcodeSticker({
  size,
  name,
  code,
  sellPrice,
  showPrice,
  showShopHeader,
  showBatchMeta,
  batchCode,
  expiryDate,
}: {
  size: BarcodeLabelSize;
  name: string;
  code: string;
  sellPrice: number;
  showPrice: boolean;
  showShopHeader: boolean;
  showBatchMeta: boolean;
  batchCode: string | null;
  expiryDate: string | null;
}) {
  const isCompact = size !== "50x30";
  const boxDimensions =
    size === "50x30" ? "w-[48mm] h-[28mm]" : "w-[33.4mm] h-[20.4mm]";

  return (
    <div
      className={`${boxDimensions} box-border flex flex-col justify-between overflow-hidden bg-white px-[1mm] py-[0.8mm] text-black`}
    >
      <div>
        {showShopHeader && (
          <div className="flex items-center justify-between border-b border-black/30 pb-[0.3mm] text-[6.5pt] font-bold uppercase tracking-tight">
            <span>GOLDEN PETSHOP</span>
            {showPrice && <span>{formatVnd(sellPrice)}</span>}
          </div>
        )}
        <div
          className={`font-bold leading-tight text-black ${
            isCompact ? "line-clamp-1 text-[7pt]" : "line-clamp-2 text-[8pt]"
          } ${showShopHeader ? "mt-[0.4mm]" : ""}`}
        >
          {name}
        </div>
      </div>

      <div className="my-auto flex items-center justify-center">
        <BarcodeSvg value={code} compact={isCompact} />
      </div>

      <div className="flex items-center justify-between gap-1 text-[6.5pt] leading-none">
        {showBatchMeta && batchCode ? (
          <span className="truncate font-mono font-semibold">
            {batchCode}
            {expiryDate ? ` • ${formatDate(expiryDate)}` : ""}
          </span>
        ) : (
          <span />
        )}
        {!showShopHeader && showPrice && (
          <span className="shrink-0 font-bold text-[7.5pt]">
            {formatVnd(sellPrice)}
          </span>
        )}
      </div>
    </div>
  );
}

function BarcodeLabelPrintContent({
  item,
  onClose,
}: {
  item: BarcodePrintItem;
  onClose: () => void;
}) {
  const defaultCode = item.barcode?.trim() || item.sku;
  const [labelSize, setLabelSize] = useState<BarcodeLabelSize>("2col-35x22");
  const [codeSource, setCodeSource] = useState<"PRODUCT" | "BATCH" | "CUSTOM">(
    "PRODUCT",
  );
  const [customCode, setCustomCode] = useState(defaultCode);
  const [selectedBatchCode, setSelectedBatchCode] = useState(
    () => item.batchCode ?? item.availableBatches?.[0]?.batchCode ?? "",
  );
  const [quantity, setQuantity] = useState(() =>
    Math.min(200, Math.max(1, item.defaultQuantity ?? 1)),
  );
  const [showPrice, setShowPrice] = useState(true);
  const [showShopHeader, setShowShopHeader] = useState(true);
  const [showBatchMeta, setShowBatchMeta] = useState(() =>
    Boolean(item.batchCode || item.availableBatches?.length),
  );

  const activeBatch = useMemo(() => {
    if (!selectedBatchCode) return null;
    const found = item.availableBatches?.find(
      (b) => b.batchCode === selectedBatchCode,
    );
    if (found) return found;
    if (item.batchCode === selectedBatchCode) {
      return {
        batchCode: item.batchCode,
        expiryDate: item.expiryDate ?? null,
      };
    }
    return null;
  }, [
    item.availableBatches,
    item.batchCode,
    item.expiryDate,
    selectedBatchCode,
  ]);

  const effectiveCode =
    codeSource === "BATCH" && activeBatch?.batchCode
      ? activeBatch.batchCode
      : codeSource === "CUSTOM"
        ? customCode.trim() || defaultCode
        : defaultCode;

  const stickerIndices = useMemo(
    () => Array.from({ length: quantity }, (_, i) => i),
    [quantity],
  );

  const stickerPairs = useMemo(() => {
    const pairs: number[][] = [];
    for (let i = 0; i < stickerIndices.length; i += 2) {
      pairs.push(stickerIndices.slice(i, i + 2));
    }
    return pairs;
  }, [stickerIndices]);

  const handlePrint = () => {
    const cleanup = () => {
      document.body.classList.remove("printing-barcode-label");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    document.body.classList.add("printing-barcode-label");
    window.print();
  };

  const sheetClass =
    labelSize === "50x30"
      ? "barcode-sheet-50x30"
      : labelSize === "35x22"
        ? "barcode-sheet-35x22"
        : "barcode-sheet-2col-35x22";

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-espresso-900/45 p-4 backdrop-blur-[2px]">
        <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-cream-200 bg-surface shadow-2xl">
          <div className="flex items-center justify-between border-b border-cream-200 bg-cream-50 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <Barcode className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-espresso-900">
                  In Tem Mã Vạch Sản Phẩm / Lô Xả Bao
                </h3>
                <p className="text-xs text-espresso-500">
                  {item.name} • SKU:{" "}
                  <span className="font-mono font-semibold">{item.sku}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-espresso-500 hover:bg-cream-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-2">
            {/* Cột cấu hình */}
            <div className="space-y-4 text-xs">
              <div>
                <label className="mb-1.5 block font-bold text-espresso-700">
                  Khổ giấy máy in tem nhiệt
                </label>
                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      {
                        id: "2col-35x22",
                        label: "Cuộn 2 tem/hàng (35×22mm • Xprinter 74mm)",
                      },
                      {
                        id: "50x30",
                        label: "Tem đơn lớn (50×30mm)",
                      },
                      {
                        id: "35x22",
                        label: "Tem đơn nhỏ (35×22mm)",
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLabelSize(opt.id)}
                      className={`rounded-xl border px-3 py-2 text-left font-semibold transition cursor-pointer ${
                        labelSize === opt.id
                          ? "border-amber-500 bg-amber-50 text-amber-800"
                          : "border-cream-200 bg-cream-50 text-espresso-700 hover:bg-cream-100"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-bold text-espresso-700">
                  Mã vạch Code-128 cần in
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCodeSource("PRODUCT")}
                    className={`rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer ${
                      codeSource === "PRODUCT"
                        ? "border-amber-500 bg-amber-500 text-white"
                        : "border-cream-200 bg-cream-50 text-espresso-700"
                    }`}
                  >
                    {item.barcode ? "Barcode SP" : "SKU SP"} ({defaultCode})
                  </button>
                  {activeBatch && (
                    <button
                      type="button"
                      onClick={() => setCodeSource("BATCH")}
                      className={`rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer ${
                        codeSource === "BATCH"
                          ? "border-amber-500 bg-amber-500 text-white"
                          : "border-cream-200 bg-cream-50 text-espresso-700"
                      }`}
                    >
                      Mã Lô ({activeBatch.batchCode})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCodeSource("CUSTOM")}
                    className={`rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer ${
                      codeSource === "CUSTOM"
                        ? "border-amber-500 bg-amber-500 text-white"
                        : "border-cream-200 bg-cream-50 text-espresso-700"
                    }`}
                  >
                    Nhập tay
                  </button>
                </div>

                {codeSource === "CUSTOM" && (
                  <input
                    type="text"
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value)}
                    placeholder="Nhập mã ASCII không dấu..."
                    className="mt-2 w-full rounded-xl border border-cream-300 bg-cream-50 px-3 py-2 font-mono text-xs focus:border-amber-500 focus:outline-none"
                  />
                )}
              </div>

              {(item.availableBatches?.length || item.batchCode) && (
                <div>
                  <label className="mb-1.5 block font-bold text-espresso-700">
                    Thông tin Lô / HSD in trên tem
                  </label>
                  <select
                    value={selectedBatchCode}
                    onChange={(e) => setSelectedBatchCode(e.target.value)}
                    className="w-full rounded-xl border border-cream-200 bg-cream-50 px-3 py-2 font-mono text-xs focus:border-amber-500 focus:outline-none"
                  >
                    <option value="">-- Không chọn lô --</option>
                    {item.availableBatches &&
                    item.availableBatches.length > 0 ? (
                      item.availableBatches.map((b) => (
                        <option key={b.batchCode} value={b.batchCode}>
                          {b.batchCode}
                          {b.expiryDate
                            ? ` (HSD ${formatDate(b.expiryDate)})`
                            : ""}
                          {typeof b.quantity === "number"
                            ? ` • Tồn ${b.quantity}`
                            : ""}
                        </option>
                      ))
                    ) : item.batchCode ? (
                      <option value={item.batchCode}>
                        {item.batchCode}
                        {item.expiryDate
                          ? ` (HSD ${formatDate(item.expiryDate)})`
                          : ""}
                      </option>
                    ) : null}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1.5 block font-bold text-espresso-700">
                  Số lượng tem cần in (1–200)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={quantity}
                    onChange={(e) =>
                      setQuantity(
                        Math.min(
                          200,
                          Math.max(1, Math.floor(Number(e.target.value) || 1)),
                        ),
                      )
                    }
                    className="w-24 rounded-xl border border-cream-300 bg-cream-50 px-3 py-2 text-center font-bold tabular-nums focus:border-amber-500 focus:outline-none"
                  />
                  {[1, 5, 10, 20].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQuantity(preset)}
                      className="rounded-lg border border-cream-200 bg-cream-100 px-2.5 py-1.5 font-semibold text-espresso-700 hover:bg-cream-200 cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-cream-200 bg-cream-50 p-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showShopHeader}
                    onChange={(e) => setShowShopHeader(e.target.checked)}
                    className="rounded border-cream-300 text-amber-600"
                  />
                  <span>Hiện tên shop (GOLDEN PETSHOP)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPrice}
                    onChange={(e) => setShowPrice(e.target.checked)}
                    className="rounded border-cream-300 text-amber-600"
                  />
                  <span>Hiện giá bán ({formatVnd(item.sellPrice)})</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showBatchMeta}
                    onChange={(e) => setShowBatchMeta(e.target.checked)}
                    className="rounded border-cream-300 text-amber-600"
                  />
                  <span>Hiện Mã lô & Hạn sử dụng</span>
                </label>
              </div>
            </div>

            {/* Cột xem trước tem */}
            <div className="flex flex-col items-center justify-center rounded-2xl border border-cream-200 bg-cream-100 p-4">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                Xem trước mẫu tem ({labelSize})
              </p>

              <div className="rounded-lg border border-dashed border-espresso-400/50 bg-white p-2 shadow-sm">
                <SingleBarcodeSticker
                  size={labelSize}
                  name={item.name}
                  code={effectiveCode}
                  sellPrice={item.sellPrice}
                  showPrice={showPrice}
                  showShopHeader={showShopHeader}
                  showBatchMeta={showBatchMeta}
                  batchCode={activeBatch?.batchCode ?? null}
                  expiryDate={activeBatch?.expiryDate ?? null}
                />
              </div>

              <p className="mt-3 text-center text-[11px] text-espresso-500">
                Sẽ in tổng cộng <strong>{quantity}</strong> tem
                {labelSize === "2col-35x22"
                  ? ` (${stickerPairs.length} hàng × 2 tem)`
                  : ""}
                . Khi hộp thoại in mở ra, hãy chọn đúng máy in tem nhiệt & tắt
                lề (Margins: None).
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-cream-200 bg-surface px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-cream-200 bg-cream-100 px-4 py-2 text-xs font-semibold text-espresso-700 hover:bg-cream-200 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2 text-xs font-bold text-white hover:bg-amber-600 cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              In {quantity} tem ngay
            </button>
          </div>
        </div>
      </div>

      {createPortal(
        <div id="barcode-label-print-portal" className={sheetClass}>
          {labelSize === "2col-35x22"
            ? stickerPairs.map((pair, rowIdx) => (
                <div
                  key={`pair-${rowIdx}`}
                  className="barcode-label-page-break flex w-[71mm] items-start gap-[2.5mm]"
                >
                  {pair.map((idx) => (
                    <SingleBarcodeSticker
                      key={idx}
                      size="2col-35x22"
                      name={item.name}
                      code={effectiveCode}
                      sellPrice={item.sellPrice}
                      showPrice={showPrice}
                      showShopHeader={showShopHeader}
                      showBatchMeta={showBatchMeta}
                      batchCode={activeBatch?.batchCode ?? null}
                      expiryDate={activeBatch?.expiryDate ?? null}
                    />
                  ))}
                </div>
              ))
            : stickerIndices.map((idx) => (
                <div key={idx} className="barcode-label-page-break">
                  <SingleBarcodeSticker
                    size={labelSize}
                    name={item.name}
                    code={effectiveCode}
                    sellPrice={item.sellPrice}
                    showPrice={showPrice}
                    showShopHeader={showShopHeader}
                    showBatchMeta={showBatchMeta}
                    batchCode={activeBatch?.batchCode ?? null}
                    expiryDate={activeBatch?.expiryDate ?? null}
                  />
                </div>
              ))}
        </div>,
        document.body,
      )}
    </>
  );
}

export function BarcodeLabelPrintModal({
  item,
  onClose,
}: BarcodeLabelPrintModalProps) {
  if (!item) return null;
  return (
    <BarcodeLabelPrintContent
      key={`${item.productId}-${item.batchCode ?? ""}-${item.defaultQuantity ?? 1}`}
      item={item}
      onClose={onClose}
    />
  );
}
