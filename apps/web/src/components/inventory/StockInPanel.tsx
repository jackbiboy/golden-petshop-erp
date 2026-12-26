import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  CheckCircle2,
  History,
  Loader2,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Printer,
  Barcode,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { formatDate, formatDateTime, formatVnd } from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/components/ui/toast-context";
import type {
  Branch,
  Product,
  StockReceiptRecord,
  StocktakeBatchesResponse,
} from "@/types";
import {
  ErpVoucherPrintModal,
  type ErpVoucherPrintPayload,
} from "@/components/print/ErpVoucherPrintModal";
import {
  BarcodeLabelPrintModal,
  type BarcodePrintItem,
} from "@/components/print/BarcodeLabelPrintModal";

interface StockInPanelProps {
  catalog: Product[];
  onStockInSuccess: () => void;
}

interface DraftReceiptRow {
  product: Product;
  batchCode: string;
  expiryDate: string;
  quantity: number;
  unitCost: number;
}

function buildDefaultBatchCode(sku: string): string {
  const ymd = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const cleanSku = sku
    .replace(/[^A-Z0-9-]/gi, "")
    .slice(0, 12)
    .toUpperCase();
  const rnd = Math.random().toString(36).substring(2, 4).toUpperCase();
  return `LOT-${cleanSku}-${ymd}${rnd}`;
}

export function StockInPanel({ catalog, onStockInSuccess }: StockInPanelProps) {
  const { user } = useAuth();
  const toast = useToast();

  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const canCreateStockIn = user?.role === "ADMIN" || user?.role === "MANAGER";

  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<string>(user?.branchId ?? "");
  const [supplierName, setSupplierName] = useState("");
  const [note, setNote] = useState("");
  const [updateProductCostPrice, setUpdateProductCostPrice] = useState(true);

  const [productSearch, setProductSearch] = useState("");
  const [draftRows, setDraftRows] = useState<DraftReceiptRow[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [receipts, setReceipts] = useState<StockReceiptRecord[]>([]);
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const [printVoucher, setPrintVoucher] =
    useState<ErpVoucherPrintPayload | null>(null);
  const [barcodeItem, setBarcodeItem] = useState<BarcodePrintItem | null>(null);

  const loadData = useCallback(async () => {
    setLoadingReceipts(true);
    try {
      const [historyRes, branchRes] = await Promise.all([
        api.get<ApiEnvelope<StockReceiptRecord[]>>("/products/stock-ins"),
        canCreateStockIn
          ? api.get<ApiEnvelope<StocktakeBatchesResponse>>(
              "/products/stocktakes/batches",
            )
          : Promise.resolve(null),
      ]);
      setReceipts(unwrap(historyRes.data));
      if (branchRes) {
        const payload = unwrap(branchRes.data);
        setBranches(payload.branches);
        setBranchId((prev) => prev || payload.branchId);
      }
    } catch (err) {
      toastRef.current.error(
        "Không tải được dữ liệu nhập kho",
        getErrorMessage(err),
      );
    } finally {
      setLoadingReceipts(false);
    }
  }, [canCreateStockIn]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [historyRes, branchRes] = await Promise.all([
          api.get<ApiEnvelope<StockReceiptRecord[]>>("/products/stock-ins"),
          canCreateStockIn
            ? api.get<ApiEnvelope<StocktakeBatchesResponse>>(
                "/products/stocktakes/batches",
              )
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setReceipts(unwrap(historyRes.data));
        if (branchRes) {
          const payload = unwrap(branchRes.data);
          setBranches(payload.branches);
          setBranchId((prev) => prev || payload.branchId);
        }
      } catch (err) {
        if (!cancelled) {
          toastRef.current.error(
            "Không tải được dữ liệu nhập kho",
            getErrorMessage(err),
          );
        }
      } finally {
        if (!cancelled) setLoadingReceipts(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canCreateStockIn]);

  const filteredProducts = useMemo(() => {
    const kw = productSearch.trim().toLowerCase();
    if (!kw) return [];
    return catalog
      .filter(
        (p) =>
          p.sku.toLowerCase().includes(kw) ||
          p.name.toLowerCase().includes(kw) ||
          (p.barcode?.toLowerCase().includes(kw) ?? false),
      )
      .slice(0, 10);
  }, [catalog, productSearch]);

  const addProductRow = (product: Product) => {
    setDraftRows((prev) => [
      ...prev,
      {
        product,
        batchCode: buildDefaultBatchCode(product.sku),
        expiryDate: "",
        quantity: 10,
        unitCost: product.costPrice ?? 0,
      },
    ]);
    setProductSearch("");
  };

  const totalCost = useMemo(
    () =>
      draftRows.reduce(
        (sum, r) => sum + Math.max(0, r.quantity) * Math.max(0, r.unitCost),
        0,
      ),
    [draftRows],
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (draftRows.length === 0) {
      toast.warning("Vui lòng chọn ít nhất 1 sản phẩm để nhập kho");
      return;
    }

    const batchCodes = draftRows.map((r) => r.batchCode.trim().toUpperCase());
    if (batchCodes.some((c) => c.length < 2)) {
      toast.warning("Mã lô của mỗi dòng phải tối thiểu 2 ký tự");
      return;
    }
    if (new Set(batchCodes).size !== batchCodes.length) {
      toast.warning("Không được nhập trùng mã lô trong cùng 1 phiếu nhập");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.post<ApiEnvelope<StockReceiptRecord>>(
        "/products/stock-ins",
        {
          ...(branchId ? { branchId } : {}),
          supplierName: supplierName.trim() || null,
          note: note.trim() || null,
          updateProductCostPrice,
          items: draftRows.map((r) => ({
            productId: r.product.id,
            batchCode: r.batchCode.trim().toUpperCase(),
            expiryDate: r.expiryDate || null,
            quantity: Math.max(1, Math.floor(r.quantity)),
            unitCost: Math.max(0, Number(r.unitCost) || 0),
          })),
        },
      );
      const created = unwrap(data);
      toast.success(
        `Đã nhập kho phiếu ${created.code}`,
        `Tổng giá trị nhập: ${formatVnd(created.totalCost)}`,
      );
      setPrintVoucher({ type: "STOCK_IN", data: created });
      setDraftRows([]);
      setSupplierName("");
      setNote("");
      onStockInSuccess();
      void loadData();
    } catch (err) {
      toast.error("Tạo phiếu nhập kho thất bại", getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {canCreateStockIn && (
        <form
          onSubmit={handleSubmit}
          className="bg-surface border border-cream-200 rounded-2xl p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-espresso-900 flex items-center gap-2">
                <PackagePlus className="w-5 h-5 text-amber-600" />
                Lập Phiếu Nhập kho theo Lô (FEFO)
              </h3>
              <p className="text-xs text-espresso-500 mt-0.5">
                Tạo lô mới hoặc cộng thêm vào lô sẵn có, cập nhật tồn kho chi
                nhánh & ghi AuditLog.
              </p>
            </div>

            {branches.length > 0 && (
              <select
                value={branchId}
                disabled={user?.role !== "ADMIN"}
                onChange={(e) => setBranchId(e.target.value)}
                className="px-3.5 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-bold text-espresso-900 focus:outline-none focus:border-amber-500 disabled:opacity-75"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    Kho nhập: {b.code} — {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Tìm sản phẩm thêm vào phiếu nhập */}
          <div className="relative">
            <Search className="w-4 h-4 text-espresso-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Gõ tên sản phẩm, mã SKU hoặc Barcode để thêm dòng nhập..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
            />

            {productSearch.trim() && (
              <div className="mt-1.5 rounded-xl border border-cream-300 bg-surface shadow-md divide-y divide-cream-100 max-h-60 overflow-y-auto">
                {filteredProducts.length === 0 ? (
                  <div className="p-3 text-center text-xs text-espresso-500">
                    Không tìm thấy sản phẩm khớp từ khóa.
                  </div>
                ) : (
                  filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductRow(p)}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-amber-50 flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div>
                        <p className="text-xs font-bold text-espresso-900">
                          {p.name}
                        </p>
                        <p className="text-[11px] font-mono text-espresso-500">
                          {p.sku} • ĐVT: {p.unit} • Tồn hiện tại: {p.totalStock}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[11px] font-bold shrink-0">
                        <Plus className="w-3 h-3" /> Thêm
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {draftRows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-cream-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-cream-100/80 border-b border-cream-200 text-[11px] uppercase text-espresso-500">
                    <th className="py-2.5 px-3 font-semibold">Sản phẩm</th>
                    <th className="py-2.5 px-3 font-semibold w-44">
                      Mã lô (*)
                    </th>
                    <th className="py-2.5 px-3 font-semibold w-36">
                      Hạn sử dụng
                    </th>
                    <th className="py-2.5 px-3 font-semibold w-24 text-center">
                      SL Nhập
                    </th>
                    <th className="py-2.5 px-3 font-semibold w-32 text-right">
                      Đơn giá nhập
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right">
                      Thành tiền
                    </th>
                    <th className="py-2.5 px-2 w-9"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-100">
                  {draftRows.map((row, idx) => (
                    <tr key={`${row.product.id}-${idx}`}>
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-espresso-900">
                          {row.product.name}
                        </p>
                        <p className="font-mono text-[11px] text-espresso-500">
                          {row.product.sku} ({row.product.unit})
                        </p>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          required
                          value={row.batchCode}
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, batchCode: e.target.value }
                                  : r,
                              ),
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-cream-50 border border-cream-300 font-mono uppercase focus:outline-none focus:border-amber-500"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="date"
                          value={row.expiryDate}
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, expiryDate: e.target.value }
                                  : r,
                              ),
                            )
                          }
                          className="w-full px-2 py-1.5 rounded-lg bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          min={1}
                          required
                          value={row.quantity}
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? {
                                      ...r,
                                      quantity: Math.max(
                                        1,
                                        Math.floor(Number(e.target.value) || 1),
                                      ),
                                    }
                                  : r,
                              ),
                            )
                          }
                          className="w-full px-2 py-1.5 rounded-lg bg-cream-50 border border-cream-300 text-center font-bold tabular-nums focus:outline-none focus:border-amber-500"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          min={0}
                          required
                          value={row.unitCost}
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? {
                                      ...r,
                                      unitCost: Math.max(
                                        0,
                                        Number(e.target.value) || 0,
                                      ),
                                    }
                                  : r,
                              ),
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-cream-50 border border-cream-200 text-right font-semibold tabular-nums focus:outline-none focus:border-amber-500"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-espresso-900 tabular-nums whitespace-nowrap">
                        {formatVnd(row.quantity * row.unitCost)}
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftRows((prev) =>
                              prev.filter((_, i) => i !== idx),
                            )
                          }
                          className="p-1 rounded-lg text-espresso-400 hover:text-terracotta-600 hover:bg-terracotta-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Nhà cung cấp
              </label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="VD: Công ty TNHH Royal Canin VN"
                className="w-full px-3.5 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Ghi chú phiếu nhập
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="VD: Nhập lô hàng tháng 12..."
                className="w-full px-3.5 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-espresso-700 cursor-pointer">
              <input
                type="checkbox"
                checked={updateProductCostPrice}
                onChange={(e) => setUpdateProductCostPrice(e.target.checked)}
                className="rounded border-cream-300 text-amber-600 focus:ring-amber-500"
              />
              <span>
                Tự động cập nhật <strong>Giá vốn SKU</strong> theo đơn giá nhập
                mới
              </span>
            </label>

            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-[11px] text-espresso-500">Tổng tiền nhập</p>
                <p className="text-base font-bold text-amber-700 tabular-nums">
                  {formatVnd(totalCost)}
                </p>
              </div>
              <button
                type="submit"
                disabled={submitting || draftRows.length === 0}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                Xác nhận Nhập kho ({draftRows.length} dòng)
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Lịch sử Phiếu Nhập kho */}
      <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-cream-200 flex items-center justify-between bg-cream-50">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-bold text-espresso-900">
              Lịch sử Phiếu Nhập kho theo Lô
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-2.5 py-1.5 rounded-lg bg-cream-100 hover:bg-cream-200 text-xs font-semibold text-espresso-700 flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingReceipts ? "animate-spin" : ""}`}
            />
            Làm mới
          </button>
        </div>

        {loadingReceipts && receipts.length === 0 ? (
          <div className="p-10 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
          </div>
        ) : receipts.length === 0 ? (
          <div className="p-10 text-center text-xs text-espresso-500">
            Chưa có phiếu nhập kho nào được ghi nhận.
          </div>
        ) : (
          <div className="divide-y divide-cream-100">
            {receipts.map((rec) => {
              const isOpen = Boolean(expandedIds[rec.id]);
              return (
                <div key={rec.id} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-xs px-2.5 py-1 rounded-lg bg-sage-50 border border-sage-600/20 text-sage-700">
                        {rec.code}
                      </span>
                      <span className="text-xs font-bold text-espresso-900">
                        {rec.branch.code}
                      </span>
                      <span className="text-xs text-espresso-500">
                        • {rec.staff.fullName} • {formatDateTime(rec.createdAt)}
                      </span>
                      {rec.supplierName && (
                        <span className="text-xs font-semibold text-espresso-700">
                          • NCC: {rec.supplierName}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-amber-700 tabular-nums">
                        {formatVnd(rec.totalCost)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({
                            ...prev,
                            [rec.id]: !prev[rec.id],
                          }))
                        }
                        className="px-3 py-1 rounded-lg bg-cream-100 hover:bg-cream-200 text-xs font-semibold text-espresso-700 cursor-pointer"
                      >
                        {isOpen ? "Thu gọn" : `Xem ${rec.items.length} lô nhập`}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPrintVoucher({ type: "STOCK_IN", data: rec })
                        }
                        className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-xs font-semibold text-amber-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        In phiếu
                      </button>
                    </div>
                  </div>

                  {rec.note && (
                    <p className="text-xs text-espresso-600">
                      <strong>Ghi chú:</strong> {rec.note}
                    </p>
                  )}

                  {isOpen && (
                    <div className="overflow-x-auto rounded-xl border border-cream-200 bg-cream-50/70">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-cream-200 text-[11px] uppercase text-espresso-500">
                            <th className="py-2 px-3">Sản phẩm / Lô</th>
                            <th className="py-2 px-3">HSD</th>
                            <th className="py-2 px-3 text-right">SL Nhập</th>
                            <th className="py-2 px-3 text-right">Đơn giá</th>
                            <th className="py-2 px-3 text-right">Thành tiền</th>
                            <th className="py-2 px-3 text-right">Tem</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-cream-200/70">
                          {rec.items.map((it) => (
                            <tr key={it.id}>
                              <td className="py-2 px-3">
                                <span className="font-bold text-espresso-900">
                                  {it.product.name}
                                </span>{" "}
                                <span className="font-mono text-[11px] text-espresso-500">
                                  ({it.batchCode})
                                </span>
                              </td>
                              <td className="py-2 px-3 text-espresso-600">
                                {formatDate(it.expiryDate)}
                              </td>
                              <td className="py-2 px-3 text-right font-bold tabular-nums">
                                +{it.quantity} {it.product.unit}
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums">
                                {formatVnd(it.unitCost)}
                              </td>
                              <td className="py-2 px-3 text-right font-bold tabular-nums">
                                {formatVnd(it.quantity * it.unitCost)}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const catalogProd = catalog.find(
                                      (p) =>
                                        p.id === it.productId ||
                                        p.sku === it.product.sku,
                                    );
                                    setBarcodeItem({
                                      productId: it.productId,
                                      sku: it.product.sku,
                                      barcode: catalogProd?.barcode ?? null,
                                      name: it.product.name,
                                      sellPrice:
                                        catalogProd?.sellPrice ?? it.unitCost,
                                      unit: it.product.unit,
                                      batchCode: it.batchCode,
                                      expiryDate: it.expiryDate,
                                      defaultQuantity: Math.min(
                                        200,
                                        Math.max(1, it.quantity),
                                      ),
                                    });
                                  }}
                                  title={`In ${it.quantity} tem cho lô ${it.batchCode}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-cream-200 bg-surface px-2 py-1 text-[11px] font-semibold text-espresso-700 hover:bg-amber-50 cursor-pointer"
                                >
                                  <Barcode className="h-3.5 w-3.5" />
                                  Tem
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ErpVoucherPrintModal
        voucher={printVoucher}
        onClose={() => setPrintVoucher(null)}
      />
      <BarcodeLabelPrintModal
        item={barcodeItem}
        onClose={() => setBarcodeItem(null)}
      />
    </div>
  );
}
