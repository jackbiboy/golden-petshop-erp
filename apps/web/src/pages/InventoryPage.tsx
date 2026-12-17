import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  Search,
  Package,
  Boxes,
  AlertTriangle,
  ShieldCheck,
  Scissors,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  ArrowRight,
  Loader2,
  X,
  CalendarClock,
  TrendingUp,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { daysUntilExpiry, formatDate, formatVnd } from "@/lib/format";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/components/ui/Toast";
import type { Product } from "@/types";

interface BreakBulkResponse {
  message: string;
  branchId: string;
  parentProduct: { id: string; sku: string; name: string };
  childProduct: { id: string; sku: string; name: string };
  bulkQuantityBroken: number;
  retailQuantityAdded: number;
  batchesAffected: Array<{
    parentBatchCode: string;
    childBatchCode: string;
    brokenBulkQty: number;
    addedRetailQty: number;
    expiryDate: string | null;
  }>;
}

function getExpiryBadge(expiryDate: string | null) {
  const days = daysUntilExpiry(expiryDate);
  if (days === null) {
    return {
      label: "Không HSD",
      className: "bg-cream-100 text-espresso-600 border-cream-200",
      isUrgent: false,
    };
  }
  if (days <= 0) {
    return {
      label: `Hết hạn (${formatDate(expiryDate)})`,
      className:
        "bg-terracotta-50 text-terracotta-700 border-terracotta-600/25",
      isUrgent: true,
    };
  }
  if (days <= 30) {
    return {
      label: `Còn ${days} ngày • ${formatDate(expiryDate)}`,
      className: "bg-amber-100 text-amber-700 border-amber-300",
      isUrgent: true,
    };
  }
  return {
    label: `HSD ${formatDate(expiryDate)}`,
    className: "bg-sage-50 text-sage-700 border-sage-600/20",
    isUrgent: false,
  };
}

export function InventoryPage() {
  const { user } = useAuth();
  const toast = useToast();

  const canViewCostPrice = user?.role !== "STAFF";

  // Lưu catalog đầy đủ để luôn tra được quan hệ Bao cha <-> Túi chiết
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [onlyNearExpiry, setOnlyNearExpiry] = useState(false);
  const [expandedProductIds, setExpandedProductIds] = useState<
    Record<string, boolean>
  >({});

  // State Modal Xả bao 10kg -> 1kg
  const [breakBulkPair, setBreakBulkPair] = useState<{
    parent: Product;
    child: Product;
    rate: number;
  } | null>(null);
  const [bulkQuantity, setBulkQuantity] = useState("1");
  const [breakingBulk, setBreakingBulk] = useState(false);

  const fetchCatalogAndProducts = useCallback(
    async (q = "") => {
      setLoading(true);
      try {
        const [fullRes, filteredRes] = await Promise.all([
          api.get<ApiEnvelope<Product[]>>("/products"),
          q.trim()
            ? api.get<ApiEnvelope<Product[]>>("/products", {
                params: { q: q.trim() },
              })
            : Promise.resolve(null),
        ]);

        const fullList = unwrap(fullRes.data);
        setCatalog(fullList);
        setProducts(filteredRes ? unwrap(filteredRes.data) : fullList);
      } catch (err) {
        toast.error("Không tải được tồn kho", getErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchCatalogAndProducts(searchTerm);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchTerm, fetchCatalogAndProducts]);

  // Map quan hệ Bao lớn <-> Túi chiết
  const { childByParentId, parentById } = useMemo(() => {
    const childMap = new Map<string, Product>();
    const parentMap = new Map<string, Product>();

    for (const p of catalog) {
      parentMap.set(p.id, p);
      if (p.parentId) {
        childMap.set(p.parentId, p);
      }
    }
    return { childByParentId: childMap, parentById: parentMap };
  }, [catalog]);

  const categories = useMemo(() => {
    const set = new Set(catalog.map((p) => p.category).filter(Boolean));
    return ["ALL", ...Array.from(set)];
  }, [catalog]);

  const displayedProducts = useMemo(() => {
    return products.filter((p) => {
      if (selectedCategory !== "ALL" && p.category !== selectedCategory) {
        return false;
      }
      if (onlyNearExpiry) {
        const hasUrgentBatch = p.batches.some((b) => {
          const days = daysUntilExpiry(b.expiryDate);
          return days !== null && days <= 30;
        });
        if (!hasUrgentBatch) return false;
      }
      return true;
    });
  }, [products, selectedCategory, onlyNearExpiry]);

  // Thống kê KPI trên cùng (dựa theo toàn bộ kho chi nhánh)
  const kpi = useMemo(() => {
    let totalUnits = 0;
    let urgentBatchCount = 0;
    let totalCostValue = 0;
    let totalRetailValue = 0;

    for (const p of catalog) {
      totalUnits += p.totalStock;
      totalRetailValue += p.totalStock * p.sellPrice;
      if (typeof p.costPrice === "number") {
        totalCostValue += p.totalStock * p.costPrice;
      }
      for (const b of p.batches) {
        const days = daysUntilExpiry(b.expiryDate);
        if (days !== null && days <= 30) {
          urgentBatchCount += 1;
        }
      }
    }

    return {
      skuCount: catalog.length,
      inStockSkuCount: catalog.filter((p) => p.totalStock > 0).length,
      totalUnits,
      urgentBatchCount,
      totalCostValue,
      totalRetailValue,
    };
  }, [catalog]);

  const toggleExpand = (productId: string) => {
    setExpandedProductIds((prev) => ({
      ...prev,
      [productId]: !prev[productId],
    }));
  };

  // Xác định cặp Bao cha - Túi con khi bấm nút Xả bao
  const openBreakBulkForProduct = (product: Product) => {
    let parent: Product | undefined;
    let child: Product | undefined;

    if (product.parentId) {
      child = product;
      parent = parentById.get(product.parentId);
    } else {
      parent = product;
      child = childByParentId.get(product.id);
    }

    if (!parent || !child) {
      toast.warning("Sản phẩm này chưa liên kết quy cách xả bao");
      return;
    }

    const rate =
      child.conversionRate > 1 ? child.conversionRate : parent.conversionRate;

    setBulkQuantity("1");
    setBreakBulkPair({ parent, child, rate });
  };

  const handleConfirmBreakBulk = async (e: FormEvent) => {
    e.preventDefault();
    if (!breakBulkPair) return;

    const qty = Math.floor(Number(bulkQuantity));
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.warning("Số lượng bao cần xả phải lớn hơn 0");
      return;
    }
    if (qty > breakBulkPair.parent.totalStock) {
      toast.error(
        "Không đủ tồn kho bao lớn",
        `${breakBulkPair.parent.name} chỉ còn ${breakBulkPair.parent.totalStock} ${breakBulkPair.parent.unit}`,
      );
      return;
    }

    setBreakingBulk(true);
    try {
      const { data } = await api.post<ApiEnvelope<BreakBulkResponse>>(
        "/products/break-bulk",
        {
          productId: breakBulkPair.parent.id,
          bulkQuantity: qty,
        },
      );
      const res = unwrap(data);
      const createdBatches = res.batchesAffected
        .map((b) => `${b.childBatchCode} (+${b.addedRetailQty})`)
        .join(", ");

      toast.success(res.message, `Lô chiết mới: ${createdBatches}`);
      setBreakBulkPair(null);
      await fetchCatalogAndProducts(searchTerm);
    } catch (err) {
      toast.error("Xả bao thất bại", getErrorMessage(err));
    } finally {
      setBreakingBulk(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Banner RBAC cho STAFF */}
      {!canViewCostPrice && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
          <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0" />
          <div>
            <span className="font-bold">
              Bảo mật RBAC đang bật ({user?.role}):
            </span>{" "}
            Cột <strong>Giá vốn</strong> và <strong>Giá trị tồn kho vốn</strong>{" "}
            đã được ẩn tuyệt đối từ tầng Database & API.
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-espresso-500">
              Đầu mục sản phẩm
            </p>
            <p className="text-xl font-bold text-espresso-900 tabular-nums">
              {kpi.skuCount}{" "}
              <span className="text-xs font-medium text-sage-700">
                ({kpi.inStockSkuCount} còn hàng)
              </span>
            </p>
          </div>
        </div>

        <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-cream-100 border border-cream-200 text-espresso-700 flex items-center justify-center shrink-0">
            <Boxes className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-espresso-500">
              Tổng số lượng tồn kho
            </p>
            <p className="text-xl font-bold text-espresso-900 tabular-nums">
              {kpi.totalUnits.toLocaleString("vi-VN")}{" "}
              <span className="text-xs font-medium text-espresso-500">
                đơn vị
              </span>
            </p>
          </div>
        </div>

        <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex items-center gap-3.5">
          <div
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
              kpi.urgentBatchCount > 0
                ? "bg-amber-100 border-amber-300 text-amber-700"
                : "bg-sage-50 border-sage-600/20 text-sage-600"
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-espresso-500">
              Lô cận date (FEFO ≤ 30 ngày)
            </p>
            <p className="text-xl font-bold text-espresso-900 tabular-nums">
              {kpi.urgentBatchCount}{" "}
              <span className="text-xs font-medium text-espresso-500">
                lô hàng
              </span>
            </p>
          </div>
        </div>

        {canViewCostPrice ? (
          <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-sage-50 border border-sage-600/20 text-sage-600 flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-espresso-500">
                Tổng giá trị vốn tồn kho
              </p>
              <p className="text-xl font-bold text-sage-700 tabular-nums truncate">
                {formatVnd(kpi.totalCostValue)}
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-sage-50 border border-sage-600/20 text-sage-600 flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-espresso-500">
                Giá trị bán lẻ dự kiến
              </p>
              <p className="text-xl font-bold text-amber-700 tabular-nums truncate">
                {formatVnd(kpi.totalRetailValue)}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Bộ lọc & Tìm kiếm */}
      <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm tên không dấu, mã SKU, Barcode..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-cream-50 border border-cream-200 text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  selectedCategory === cat
                    ? "bg-amber-500 text-white border-amber-500"
                    : "bg-cream-50 text-espresso-700 border-cream-200 hover:bg-cream-100"
                }`}
              >
                {cat === "ALL" ? "Tất cả nhóm" : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setOnlyNearExpiry((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition cursor-pointer ${
              onlyNearExpiry
                ? "bg-amber-100 text-amber-800 border-amber-300"
                : "bg-cream-50 text-espresso-700 border-cream-200 hover:bg-cream-100"
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            Cận date (≤ 30 ngày)
          </button>

          <button
            type="button"
            onClick={() => fetchCatalogAndProducts(searchTerm)}
            className="px-3 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 border border-cream-200 text-espresso-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Làm mới
          </button>
        </div>
      </div>

      {/* Bảng Tồn kho & Lô FEFO */}
      <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden">
        {loading && products.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center gap-2 text-espresso-500">
            <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
            <span className="text-sm">Đang tải dữ liệu kho chi nhánh...</span>
          </div>
        ) : displayedProducts.length === 0 ? (
          <div className="p-12 text-center text-sm text-espresso-500">
            Không có sản phẩm nào khớp bộ lọc hiện tại.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-cream-100/80 border-b border-cream-200 text-[11px] uppercase tracking-wider text-espresso-500">
                  <th className="py-3 pl-4 pr-2 font-semibold w-8"></th>
                  <th className="py-3 px-3 font-semibold">Sản phẩm / SKU</th>
                  <th className="py-3 px-3 font-semibold">Nhóm</th>
                  {canViewCostPrice && (
                    <th className="py-3 px-3 font-semibold text-right">
                      Giá vốn
                    </th>
                  )}
                  <th className="py-3 px-3 font-semibold text-right">
                    Giá bán
                  </th>
                  {canViewCostPrice && (
                    <th className="py-3 px-3 font-semibold text-right">
                      Lợi nhuận
                    </th>
                  )}
                  <th className="py-3 px-3 font-semibold text-right">
                    Tồn kho
                  </th>
                  <th className="py-3 px-3 font-semibold">
                    Lô xuất trước (FEFO)
                  </th>
                  <th className="py-3 pl-3 pr-4 font-semibold text-right">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-100">
                {displayedProducts.map((product) => {
                  const isExpanded = Boolean(expandedProductIds[product.id]);
                  const firstBatch = product.batches[0];
                  const linkedChild = childByParentId.get(product.id);
                  const linkedParent = product.parentId
                    ? parentById.get(product.parentId)
                    : undefined;
                  const canBreakBulk = Boolean(linkedChild || linkedParent);

                  const margin =
                    canViewCostPrice && typeof product.costPrice === "number"
                      ? product.sellPrice - product.costPrice
                      : null;
                  const marginPct =
                    margin !== null && product.sellPrice > 0
                      ? Math.round((margin / product.sellPrice) * 100)
                      : null;

                  return (
                    <Fragment key={product.id}>
                      <tr className="hover:bg-cream-50/70 transition">
                        <td className="py-3.5 pl-4 pr-2">
                          {product.batches.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleExpand(product.id)}
                              title="Xem chi tiết các lô FEFO"
                              className="p-1 rounded-lg hover:bg-cream-200 text-espresso-500 cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </button>
                          )}
                        </td>

                        <td className="py-3.5 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-sm text-espresso-900">
                              {product.name}
                            </span>
                            {linkedChild && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-bold">
                                Bao lớn (1→{linkedChild.conversionRate})
                              </span>
                            )}
                            {linkedParent && (
                              <span className="px-2 py-0.5 rounded-full bg-cream-100 border border-cream-300 text-espresso-700 text-[10px] font-semibold">
                                Túi chiết từ {linkedParent.sku}
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-espresso-500 mt-0.5">
                            SKU: {product.sku}
                            {product.barcode ? ` • BC: ${product.barcode}` : ""}
                          </p>
                        </td>

                        <td className="py-3.5 px-3 text-espresso-700">
                          {product.category}
                        </td>

                        {canViewCostPrice && (
                          <td className="py-3.5 px-3 text-right font-medium text-espresso-700 tabular-nums whitespace-nowrap">
                            {formatVnd(product.costPrice)}
                          </td>
                        )}

                        <td className="py-3.5 px-3 text-right font-bold text-espresso-900 tabular-nums whitespace-nowrap">
                          {formatVnd(product.sellPrice)}
                        </td>

                        {canViewCostPrice && (
                          <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                            {margin !== null ? (
                              <div>
                                <span className="font-semibold text-sage-700">
                                  {formatVnd(margin)}
                                </span>
                                <span className="ml-1 text-[10px] text-espresso-500">
                                  ({marginPct}%)
                                </span>
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                        )}

                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg font-bold tabular-nums ${
                              product.totalStock <= 0
                                ? "bg-terracotta-50 text-terracotta-700"
                                : product.totalStock <= 5
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-sage-50 text-sage-700"
                            }`}
                          >
                            {product.totalStock} {product.unit}
                          </span>
                        </td>

                        <td className="py-3.5 px-3">
                          {firstBatch ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-semibold text-espresso-900">
                                  {firstBatch.batchCode}
                                </span>
                                <span className="text-espresso-500 tabular-nums">
                                  (SL: {firstBatch.quantity})
                                </span>
                              </div>
                              <div>
                                {(() => {
                                  const badge = getExpiryBadge(
                                    firstBatch.expiryDate,
                                  );
                                  return (
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badge.className}`}
                                    >
                                      {badge.label}
                                    </span>
                                  );
                                })()}
                              </div>
                            </div>
                          ) : (
                            <span className="text-espresso-400">
                              Hết lô tồn
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {product.batches.length > 1 && (
                              <button
                                type="button"
                                onClick={() => toggleExpand(product.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold cursor-pointer"
                              >
                                {isExpanded
                                  ? "Ẩn lô"
                                  : `${product.batches.length} lô`}
                              </button>
                            )}

                            {canBreakBulk && (
                              <button
                                type="button"
                                onClick={() => openBreakBulkForProduct(product)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-semibold shadow-xs transition cursor-pointer"
                              >
                                <Scissors className="w-3.5 h-3.5" />
                                Xả bao
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Dòng xổ chi tiết tất cả các lô theo thứ tự FEFO */}
                      {isExpanded && product.batches.length > 0 && (
                        <tr className="bg-cream-50/90">
                          <td
                            colSpan={canViewCostPrice ? 9 : 7}
                            className="px-6 py-3"
                          >
                            <div className="rounded-xl border border-cream-200 bg-surface p-3 space-y-2">
                              <p className="text-[11px] font-bold text-espresso-700 uppercase tracking-wide">
                                Thứ tự xuất kho FEFO (Lô trên cùng xuất trước)
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {product.batches.map((b, idx) => {
                                  const badge = getExpiryBadge(b.expiryDate);
                                  return (
                                    <div
                                      key={b.batchId}
                                      className="p-2.5 rounded-xl bg-cream-50 border border-cream-200 flex items-center justify-between gap-2"
                                    >
                                      <div>
                                        <p className="font-mono font-bold text-espresso-900">
                                          #{idx + 1} • {b.batchCode}
                                        </p>
                                        <span
                                          className={`inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badge.className}`}
                                        >
                                          {badge.label}
                                        </span>
                                      </div>
                                      <span className="text-xs font-bold text-espresso-900 tabular-nums">
                                        {b.quantity} {product.unit}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Xả bao 10kg -> Túi 1kg */}
      {breakBulkPair && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/40 backdrop-blur-[2px]">
          <div className="w-full max-w-lg bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-5 relative">
            <button
              type="button"
              onClick={() => setBreakBulkPair(null)}
              className="absolute right-4 top-4 p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
                <Scissors className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-espresso-900">
                  Xả bao lớn thành túi chiết lẻ
                </h3>
                <p className="text-xs text-espresso-500">
                  Trừ kho FEFO & tự động kế thừa HSD sang lô{" "}
                  <code>CHIET-...</code>
                </p>
              </div>
            </div>

            {/* Sơ đồ quy đổi trực quan */}
            <div className="grid grid-cols-11 items-center gap-2 p-3.5 rounded-2xl bg-cream-50 border border-cream-200">
              <div className="col-span-5 space-y-0.5">
                <span className="text-[10px] font-bold uppercase text-espresso-500">
                  Trừ bao gốc
                </span>
                <p className="text-xs font-bold text-espresso-900 leading-snug">
                  {breakBulkPair.parent.name}
                </p>
                <p className="text-[11px] font-mono text-espresso-500">
                  Tồn: {breakBulkPair.parent.totalStock}{" "}
                  {breakBulkPair.parent.unit}
                </p>
              </div>

              <div className="col-span-1 flex flex-col items-center text-amber-600">
                <ArrowRight className="w-5 h-5" />
                <span className="text-[10px] font-bold">
                  ×{breakBulkPair.rate}
                </span>
              </div>

              <div className="col-span-5 space-y-0.5 text-right">
                <span className="text-[10px] font-bold uppercase text-sage-700">
                  Cộng túi chiết
                </span>
                <p className="text-xs font-bold text-espresso-900 leading-snug">
                  {breakBulkPair.child.name}
                </p>
                <p className="text-[11px] font-mono text-espresso-500">
                  Tồn: {breakBulkPair.child.totalStock}{" "}
                  {breakBulkPair.child.unit}
                </p>
              </div>
            </div>

            <form onSubmit={handleConfirmBreakBulk} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-espresso-700 mb-1.5">
                  Số lượng {breakBulkPair.parent.unit} muốn xả (Tối đa:{" "}
                  {breakBulkPair.parent.totalStock})
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, breakBulkPair.parent.totalStock)}
                  value={bulkQuantity}
                  onChange={(e) => setBulkQuantity(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-base font-bold text-espresso-900 tabular-nums focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                />
              </div>

              {/* Preview kết quả */}
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs">
                <span className="text-amber-800 font-medium">
                  Số lượng túi chiết sẽ nhận:
                </span>
                <span className="text-sm font-bold text-amber-700 tabular-nums">
                  +
                  {(
                    Math.max(0, Math.floor(Number(bulkQuantity) || 0)) *
                    breakBulkPair.rate
                  ).toLocaleString("vi-VN")}{" "}
                  {breakBulkPair.child.unit}
                </span>
              </div>

              {breakBulkPair.parent.batches[0] && (
                <p className="text-[11px] text-espresso-500">
                  Lô FEFO mở trước:{" "}
                  <span className="font-mono font-semibold text-espresso-700">
                    {breakBulkPair.parent.batches[0].batchCode}
                  </span>{" "}
                  • HSD kế thừa:{" "}
                  <strong>
                    {formatDate(breakBulkPair.parent.batches[0].expiryDate)}
                  </strong>
                </p>
              )}

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setBreakBulkPair(null)}
                  className="flex-1 py-2.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold text-xs cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={
                    breakingBulk || breakBulkPair.parent.totalStock <= 0
                  }
                  className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  {breakingBulk && <Loader2 className="w-4 h-4 animate-spin" />}
                  Xác nhận Xả bao
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
