import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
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
  BellRing,
  ClipboardCheck,
  Plus,
  Trash2,
  History,
  CheckCircle2,
  PackagePlus,
  Pencil,
  Barcode,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import {
  daysUntilExpiry,
  formatDate,
  formatDateTime,
  formatVnd,
} from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/components/ui/toast-context";
import { ProductFormModal } from "@/components/inventory/ProductFormModal";
import { StockInPanel } from "@/components/inventory/StockInPanel";
import type {
  Branch,
  InventoryAlertsResponse,
  Product,
  StocktakeBatchesResponse,
  StocktakeCandidateBatch,
  StocktakeRecord,
} from "@/types";
import {
  BarcodeLabelPrintModal,
  type BarcodePrintItem,
} from "@/components/print/BarcodeLabelPrintModal";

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

interface StocktakeDraftRow {
  batch: StocktakeCandidateBatch;
  actualQty: number;
  reason: string;
}

type InventoryTab = "STOCK" | "ALERTS" | "STOCKIN" | "STOCKTAKE";
type AlertDaysFilter = 30 | 60;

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
      className: "bg-amber-100 text-amber-800 border-amber-300",
      isUrgent: true,
    };
  }
  if (days <= 60) {
    return {
      label: `Còn ${days} ngày • ${formatDate(expiryDate)}`,
      className: "bg-amber-50 text-amber-700 border-amber-200",
      isUrgent: false,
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
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const canViewCostPrice = user?.role !== "STAFF";
  const canCreateStocktake = user?.role === "ADMIN" || user?.role === "MANAGER";
  const canViewStocktakes =
    user?.role === "ADMIN" ||
    user?.role === "MANAGER" ||
    user?.role === "ACCOUNTANT";

  const [activeTab, setActiveTab] = useState<InventoryTab>("STOCK");

  // Catalog & Products
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [onlyNearExpiry, setOnlyNearExpiry] = useState(false);
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [expandedProductIds, setExpandedProductIds] = useState<
    Record<string, boolean>
  >({});

  // Smart Alerts (FEFO 30/60 ngày & Low Stock)
  const [alerts, setAlerts] = useState<InventoryAlertsResponse | null>(null);
  const [alertDays, setAlertDays] = useState<AlertDaysFilter>(60);
  const [loadingAlerts, setLoadingAlerts] = useState(false);

  // Stocktake (Phiếu Kiểm kho)
  const [stocktakeBranches, setStocktakeBranches] = useState<Branch[]>([]);
  const [stocktakeBranchId, setStocktakeBranchId] = useState<string>("");
  const [candidateBatches, setCandidateBatches] = useState<
    StocktakeCandidateBatch[]
  >([]);
  const [batchSearch, setBatchSearch] = useState("");
  const [draftRows, setDraftRows] = useState<StocktakeDraftRow[]>([]);
  const [stocktakeNote, setStocktakeNote] = useState("");
  const [submittingStocktake, setSubmittingStocktake] = useState(false);
  const [stocktakes, setStocktakes] = useState<StocktakeRecord[]>([]);
  const [loadingStocktakes, setLoadingStocktakes] = useState(false);
  const [expandedStocktakeIds, setExpandedStocktakeIds] = useState<
    Record<string, boolean>
  >({});

  // Modal Xả bao 10kg -> 1kg
  const [breakBulkPair, setBreakBulkPair] = useState<{
    parent: Product;
    child: Product;
    rate: number;
  } | null>(null);
  // Modal Tạo / Sửa SKU (ADMIN | MANAGER)

  const [bulkQuantity, setBulkQuantity] = useState("1");
  const [breakingBulk, setBreakingBulk] = useState(false);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [barcodePrintItem, setBarcodePrintItem] =
    useState<BarcodePrintItem | null>(null);
  const [breakBulkSuccess, setBreakBulkSuccess] = useState<{
    res: BreakBulkResponse;
    child: Product;
  } | null>(null);

  const fetchCatalogAndProducts = useCallback(async (q = "") => {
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
      toastRef.current.error("Không tải được tồn kho", getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchAlerts = useCallback(
    async (days: AlertDaysFilter = alertDays) => {
      setLoadingAlerts(true);
      try {
        const { data } = await api.get<ApiEnvelope<InventoryAlertsResponse>>(
          "/products/alerts",
          { params: { days } },
        );
        setAlerts(unwrap(data));
      } catch (err) {
        toastRef.current.error(
          "Không tải được cảnh báo kho",
          getErrorMessage(err),
        );
      } finally {
        setLoadingAlerts(false);
      }
    },
    [alertDays],
  );

  const fetchStocktakeData = useCallback(
    async (branchOverride?: string) => {
      if (!canViewStocktakes) return;
      setLoadingStocktakes(true);
      try {
        const [historyRes, batchesRes] = await Promise.all([
          api.get<ApiEnvelope<StocktakeRecord[]>>("/products/stocktakes"),
          canCreateStocktake
            ? api.get<ApiEnvelope<StocktakeBatchesResponse>>(
                "/products/stocktakes/batches",
                {
                  params: branchOverride ? { branchId: branchOverride } : {},
                },
              )
            : Promise.resolve(null),
        ]);

        setStocktakes(unwrap(historyRes.data));
        if (batchesRes) {
          const payload = unwrap(batchesRes.data);
          setStocktakeBranches(payload.branches);
          setStocktakeBranchId(payload.branchId);
          setCandidateBatches(payload.batches);
        }
      } catch (err) {
        toastRef.current.error(
          "Không tải được dữ liệu kiểm kho",
          getErrorMessage(err),
        );
      } finally {
        setLoadingStocktakes(false);
      }
    },
    [canViewStocktakes, canCreateStocktake],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchCatalogAndProducts(searchTerm);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchTerm, fetchCatalogAndProducts]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get<ApiEnvelope<InventoryAlertsResponse>>(
          "/products/alerts",
          { params: { days: alertDays } },
        );
        if (!cancelled) setAlerts(unwrap(data));
      } catch (err) {
        if (!cancelled) {
          toastRef.current.error(
            "Không tải được cảnh báo kho",
            getErrorMessage(err),
          );
        }
      } finally {
        if (!cancelled) setLoadingAlerts(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [alertDays]);

  useEffect(() => {
    if (activeTab !== "STOCKTAKE" || !canViewStocktakes) return;
    let cancelled = false;
    (async () => {
      try {
        const [historyRes, batchesRes] = await Promise.all([
          api.get<ApiEnvelope<StocktakeRecord[]>>("/products/stocktakes"),
          canCreateStocktake
            ? api.get<ApiEnvelope<StocktakeBatchesResponse>>(
                "/products/stocktakes/batches",
              )
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setStocktakes(unwrap(historyRes.data));
        if (batchesRes) {
          const payload = unwrap(batchesRes.data);
          setStocktakeBranches(payload.branches);
          setStocktakeBranchId(payload.branchId);
          setCandidateBatches(payload.batches);
        }
      } catch (err) {
        if (!cancelled) {
          toastRef.current.error(
            "Không tải được dữ liệu kiểm kho",
            getErrorMessage(err),
          );
        }
      } finally {
        if (!cancelled) setLoadingStocktakes(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTab, canViewStocktakes, canCreateStocktake]);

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
      if (onlyLowStock) {
        const threshold = p.minStock ?? 5;
        if (p.totalStock > threshold) return false;
      }
      return true;
    });
  }, [products, selectedCategory, onlyNearExpiry, onlyLowStock]);

  // Thống kê KPI trên cùng
  const kpi = useMemo(() => {
    let totalUnits = 0;
    let urgentBatchCount = 0;
    let lowStockCount = 0;
    let totalCostValue = 0;
    let totalRetailValue = 0;

    for (const p of catalog) {
      totalUnits += p.totalStock;
      totalRetailValue += p.totalStock * p.sellPrice;
      if (p.totalStock <= (p.minStock ?? 5)) {
        lowStockCount += 1;
      }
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
      lowStockCount,
      totalCostValue,
      totalRetailValue,
    };
  }, [catalog]);

  const totalAlertBadge =
    (alerts?.summary.expiredCount ?? 0) +
    (alerts?.summary.within30Count ?? 0) +
    (alerts?.summary.within60Count ?? 0) +
    (alerts?.summary.lowStockCount ?? 0);

  const toggleExpand = (productId: string) => {
    setExpandedProductIds((prev) => ({
      ...prev,
      [productId]: !prev[productId],
    }));
  };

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
    setBreakBulkSuccess(null);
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
      setBreakBulkSuccess({ res, child: breakBulkPair.child });
      await Promise.all([
        fetchCatalogAndProducts(searchTerm),
        fetchAlerts(alertDays),
      ]);
    } catch (err) {
      toast.error("Xả bao thất bại", getErrorMessage(err));
    } finally {
      setBreakingBulk(false);
    }
  };

  // Lọc lô cho form Phiếu Kiểm kho
  const filteredCandidateBatches = useMemo(() => {
    const kw = batchSearch.trim().toLowerCase();
    const addedIds = new Set(draftRows.map((r) => r.batch.batchId));
    return candidateBatches
      .filter((b) => !addedIds.has(b.batchId))
      .filter((b) => {
        if (!kw) return true;
        return (
          b.batchCode.toLowerCase().includes(kw) ||
          b.product.sku.toLowerCase().includes(kw) ||
          b.product.name.toLowerCase().includes(kw)
        );
      })
      .slice(0, 12);
  }, [candidateBatches, batchSearch, draftRows]);

  const addBatchToDraft = (batch: StocktakeCandidateBatch) => {
    setDraftRows((prev) => [
      ...prev,
      { batch, actualQty: batch.systemQty, reason: "" },
    ]);
    setBatchSearch("");
  };

  const updateDraftActualQty = (batchId: string, nextActual: number) => {
    const clamped = Math.max(
      0,
      Math.floor(Number.isFinite(nextActual) ? nextActual : 0),
    );
    setDraftRows((prev) =>
      prev.map((r) =>
        r.batch.batchId === batchId ? { ...r, actualQty: clamped } : r,
      ),
    );
  };

  const updateDraftDiffQty = (batchId: string, nextDiff: number) => {
    const safeDiff = Math.floor(Number.isFinite(nextDiff) ? nextDiff : 0);
    setDraftRows((prev) =>
      prev.map((r) => {
        if (r.batch.batchId !== batchId) return r;
        const computedActual = Math.max(0, r.batch.systemQty + safeDiff);
        return { ...r, actualQty: computedActual };
      }),
    );
  };

  const updateDraftReason = (batchId: string, reason: string) => {
    setDraftRows((prev) =>
      prev.map((r) => (r.batch.batchId === batchId ? { ...r, reason } : r)),
    );
  };

  const removeDraftRow = (batchId: string) => {
    setDraftRows((prev) => prev.filter((r) => r.batch.batchId !== batchId));
  };

  const handleSubmitStocktake = async (e: FormEvent) => {
    e.preventDefault();
    if (draftRows.length === 0) {
      toast.warning("Vui lòng chọn ít nhất 1 lô hàng để kiểm kho");
      return;
    }
    if (stocktakeNote.trim().length < 3) {
      toast.warning("Vui lòng nhập ghi chú phiếu kiểm kho (tối thiểu 3 ký tự)");
      return;
    }
    const invalidRow = draftRows.find((r) => r.reason.trim().length < 3);
    if (invalidRow) {
      toast.warning(
        "Thiếu lý do điều chỉnh",
        `Lô ${invalidRow.batch.batchCode} cần nhập lý do tối thiểu 3 ký tự`,
      );
      return;
    }

    setSubmittingStocktake(true);
    try {
      const { data } = await api.post<ApiEnvelope<StocktakeRecord>>(
        "/products/stocktakes",
        {
          ...(stocktakeBranchId ? { branchId: stocktakeBranchId } : {}),
          note: stocktakeNote.trim(),
          items: draftRows.map((r) => ({
            batchId: r.batch.batchId,
            actualQty: r.actualQty,
            reason: r.reason.trim(),
          })),
        },
      );
      const created = unwrap(data);
      toast.success(
        `Đã chốt phiếu kiểm kho ${created.code}`,
        `Đã cập nhật tồn kho ${created.items.length} lô & ghi AuditLog`,
      );
      setDraftRows([]);
      setStocktakeNote("");
      await Promise.all([
        fetchCatalogAndProducts(searchTerm),
        fetchAlerts(alertDays),
        fetchStocktakeData(stocktakeBranchId || undefined),
      ]);
    } catch (err) {
      toast.error("Lập phiếu kiểm kho thất bại", getErrorMessage(err));
    } finally {
      setSubmittingStocktake(false);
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

        <button
          type="button"
          onClick={() => setActiveTab("ALERTS")}
          className="text-left bg-surface hover:bg-cream-50 border border-cream-200 rounded-2xl p-4 flex items-center gap-3.5 transition cursor-pointer"
        >
          <div
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
              kpi.urgentBatchCount > 0 || kpi.lowStockCount > 0
                ? "bg-amber-100 border-amber-300 text-amber-700"
                : "bg-sage-50 border-sage-600/20 text-sage-600"
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-espresso-500">
              Cảnh báo FEFO / Sắp hết
            </p>
            <p className="text-xl font-bold text-espresso-900 tabular-nums">
              {kpi.urgentBatchCount}{" "}
              <span className="text-xs font-medium text-espresso-500">
                lô ≤30d • {kpi.lowStockCount} sắp hết
              </span>
            </p>
          </div>
        </button>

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

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-surface border border-cream-200 rounded-2xl p-2">
        <button
          type="button"
          onClick={() => setActiveTab("STOCK")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
            activeTab === "STOCK"
              ? "bg-amber-500 text-white shadow-xs"
              : "bg-cream-50 text-espresso-700 hover:bg-cream-100"
          }`}
        >
          <Boxes className="w-4 h-4" />
          Tồn kho & Lô FEFO
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("ALERTS")}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
            activeTab === "ALERTS"
              ? "bg-amber-500 text-white shadow-xs"
              : "bg-cream-50 text-espresso-700 hover:bg-cream-100"
          }`}
        >
          <BellRing className="w-4 h-4" />
          Cảnh báo Kho thông minh
          {totalAlertBadge > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                activeTab === "ALERTS"
                  ? "bg-white/25 text-white"
                  : "bg-terracotta-50 text-terracotta-700 border border-terracotta-600/20"
              }`}
            >
              {totalAlertBadge}
            </span>
          )}
        </button>

        {canViewStocktakes && (
          <button
            type="button"
            onClick={() => setActiveTab("STOCKIN")}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === "STOCKIN"
                ? "bg-amber-500 text-white shadow-xs"
                : "bg-cream-50 text-espresso-700 hover:bg-cream-100"
            }`}
          >
            <PackagePlus className="w-4 h-4" />
            Nhập kho theo Lô
          </button>
        )}

        {canViewStocktakes && (
          <button
            type="button"
            onClick={() => setActiveTab("STOCKTAKE")}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === "STOCKTAKE"
                ? "bg-amber-500 text-white shadow-xs"
                : "bg-cream-50 text-espresso-700 hover:bg-cream-100"
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            Phiếu Kiểm kho & Điều chỉnh
          </button>
        )}
      </div>

      {/* TAB 1: TỒN KHO & LÔ FEFO */}
      {activeTab === "STOCK" && (
        <>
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

            <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                onClick={() => setOnlyLowStock((v) => !v)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition cursor-pointer ${
                  onlyLowStock
                    ? "bg-terracotta-50 text-terracotta-700 border-terracotta-600/30"
                    : "bg-cream-50 text-espresso-700 border-cream-200 hover:bg-cream-100"
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Sắp hết tồn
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

              {canCreateStocktake && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingProduct(null);
                    setProductModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tạo SKU mới
                </button>
              )}
            </div>
          </div>

          <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden">
            {loading && products.length === 0 ? (
              <div className="p-12 flex flex-col items-center justify-center gap-2 text-espresso-500">
                <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
                <span className="text-sm">
                  Đang tải dữ liệu kho chi nhánh...
                </span>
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
                      <th className="py-3 px-3 font-semibold">
                        Sản phẩm / SKU
                      </th>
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
                      const isExpanded = Boolean(
                        expandedProductIds[product.id],
                      );
                      const firstBatch = product.batches[0];
                      const linkedChild = childByParentId.get(product.id);
                      const linkedParent = product.parentId
                        ? parentById.get(product.parentId)
                        : undefined;
                      const canBreakBulk = Boolean(linkedChild || linkedParent);
                      const threshold = product.minStock ?? 5;

                      const margin =
                        canViewCostPrice &&
                        typeof product.costPrice === "number"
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
                                {product.barcode
                                  ? ` • BC: ${product.barcode}`
                                  : ""}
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
                                    : product.totalStock <= threshold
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
                                    onClick={() =>
                                      openBreakBulkForProduct(product)
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-semibold shadow-xs transition cursor-pointer"
                                  >
                                    <Scissors className="w-3.5 h-3.5" />
                                    Xả bao
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBarcodePrintItem({
                                      productId: product.id,
                                      sku: product.sku,
                                      barcode: product.barcode,
                                      name: product.name,
                                      sellPrice: product.sellPrice,
                                      unit: product.unit,
                                      batchCode: firstBatch?.batchCode ?? null,
                                      expiryDate:
                                        firstBatch?.expiryDate ?? null,
                                      defaultQuantity: 1,
                                      availableBatches: product.batches.map(
                                        (b) => ({
                                          batchCode: b.batchCode,
                                          expiryDate: b.expiryDate,
                                          quantity: b.quantity,
                                        }),
                                      ),
                                    })
                                  }
                                  title="In tem mã vạch sản phẩm"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold cursor-pointer"
                                >
                                  <Barcode className="w-3.5 h-3.5" />
                                  Tem
                                </button>
                                {canCreateStocktake && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingProduct(product);
                                      setProductModalOpen(true);
                                    }}
                                    title="Chỉnh sửa sản phẩm"
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    Sửa
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>

                          {isExpanded && product.batches.length > 0 && (
                            <tr className="bg-cream-50/90">
                              <td
                                colSpan={canViewCostPrice ? 9 : 7}
                                className="px-6 py-3"
                              >
                                <div className="rounded-xl border border-cream-200 bg-surface p-3 space-y-2">
                                  <p className="text-[11px] font-bold text-espresso-700 uppercase tracking-wide">
                                    Thứ tự xuất kho FEFO (Lô trên cùng xuất
                                    trước)
                                  </p>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {product.batches.map((b, idx) => {
                                      const badge = getExpiryBadge(
                                        b.expiryDate,
                                      );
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
                                          <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-espresso-900 tabular-nums">
                                              {b.quantity} {product.unit}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setBarcodePrintItem({
                                                  productId: product.id,
                                                  sku: product.sku,
                                                  barcode: product.barcode,
                                                  name: product.name,
                                                  sellPrice: product.sellPrice,
                                                  unit: product.unit,
                                                  batchCode: b.batchCode,
                                                  expiryDate: b.expiryDate,
                                                  defaultQuantity: 1,
                                                  availableBatches:
                                                    product.batches.map(
                                                      (batch) => ({
                                                        batchCode:
                                                          batch.batchCode,
                                                        expiryDate:
                                                          batch.expiryDate,
                                                        quantity:
                                                          batch.quantity,
                                                      }),
                                                    ),
                                                })
                                              }
                                              title={`In tem lô ${b.batchCode}`}
                                              className="p-1.5 rounded-lg bg-surface border border-cream-200 hover:bg-amber-50 text-espresso-700 cursor-pointer"
                                            >
                                              <Barcode className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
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
        </>
      )}

      {/* TAB 2: CẢNH BÁO KHO THÔNG MINH */}
      {activeTab === "ALERTS" && (
        <div className="space-y-4">
          <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-espresso-700 mr-1">
                Cửa sổ cảnh báo HSD:
              </span>
              {([30, 60] as AlertDaysFilter[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setAlertDays(d)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    alertDays === d
                      ? "bg-amber-500 text-white border-amber-500"
                      : "bg-cream-50 text-espresso-700 border-cream-200 hover:bg-cream-100"
                  }`}
                >
                  Trong {d} ngày tới
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void fetchAlerts(alertDays)}
              className="px-3 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 border border-cream-200 text-espresso-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingAlerts ? "animate-spin" : ""}`}
              />
              Quét lại kho
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-4 py-3.5 border-b border-cream-200 flex items-center justify-between bg-cream-50">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-amber-600" />
                  <h3 className="text-sm font-bold text-espresso-900">
                    Lô hàng Hết hạn & Cận date (FEFO)
                  </h3>
                </div>
                <span className="text-xs font-bold text-amber-700 tabular-nums">
                  {alerts?.expiryAlerts.length ?? 0} lô
                </span>
              </div>

              {loadingAlerts && !alerts ? (
                <div className="p-10 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
                </div>
              ) : !alerts || alerts.expiryAlerts.length === 0 ? (
                <div className="p-10 text-center space-y-2 text-xs text-espresso-500">
                  <CheckCircle2 className="w-8 h-8 text-sage-600 mx-auto" />
                  <p>
                    Không có lô hàng nào hết hạn hoặc cận date trong {alertDays}{" "}
                    ngày tới.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-cream-200 text-[11px] uppercase text-espresso-500 bg-cream-100/60">
                        <th className="py-2.5 px-3 font-semibold">
                          Sản phẩm / Lô
                        </th>
                        <th className="py-2.5 px-3 font-semibold">Chi nhánh</th>
                        <th className="py-2.5 px-3 font-semibold text-right">
                          Tồn lô
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-right">
                          Trạng thái HSD
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-100">
                      {alerts.expiryAlerts.map((item) => (
                        <tr
                          key={item.inventoryId}
                          className="hover:bg-cream-50/70"
                        >
                          <td className="py-3 px-3">
                            <p className="font-bold text-espresso-900">
                              {item.productName}
                            </p>
                            <p className="font-mono text-[11px] text-espresso-500">
                              {item.sku} • Lô: <strong>{item.batchCode}</strong>
                            </p>
                          </td>
                          <td className="py-3 px-3 font-mono text-espresso-700">
                            {item.branchCode}
                          </td>
                          <td className="py-3 px-3 text-right font-bold tabular-nums">
                            {item.quantity} {item.unit}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                item.severity === "EXPIRED"
                                  ? "bg-terracotta-50 text-terracotta-700 border-terracotta-600/25"
                                  : item.severity === "CRITICAL_30"
                                    ? "bg-amber-100 text-amber-800 border-amber-300"
                                    : "bg-amber-50 text-amber-700 border-amber-200"
                              }`}
                            >
                              {item.daysRemaining <= 0
                                ? `Hết hạn (${formatDate(item.expiryDate)})`
                                : `Còn ${item.daysRemaining} ngày (${formatDate(item.expiryDate)})`}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-4 py-3.5 border-b border-cream-200 flex items-center justify-between bg-cream-50">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-terracotta-600" />
                  <h3 className="text-sm font-bold text-espresso-900">
                    Sản phẩm Sắp hết / Hết tồn kho
                  </h3>
                </div>
                <span className="text-xs font-bold text-terracotta-700 tabular-nums">
                  {alerts?.lowStockAlerts.length ?? 0} SKU
                </span>
              </div>

              {loadingAlerts && !alerts ? (
                <div className="p-10 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
                </div>
              ) : !alerts || alerts.lowStockAlerts.length === 0 ? (
                <div className="p-10 text-center space-y-2 text-xs text-espresso-500">
                  <CheckCircle2 className="w-8 h-8 text-sage-600 mx-auto" />
                  <p>Tất cả sản phẩm đều đạt ngưỡng tồn kho an toàn.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-cream-200 text-[11px] uppercase text-espresso-500 bg-cream-100/60">
                        <th className="py-2.5 px-3 font-semibold">
                          Sản phẩm / SKU
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-right">
                          Tồn hiện tại
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-right">
                          Định mức
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-right">
                          Cần nhập thêm
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-100">
                      {alerts.lowStockAlerts.map((item) => (
                        <tr
                          key={item.productId}
                          className="hover:bg-cream-50/70"
                        >
                          <td className="py-3 px-3">
                            <p className="font-bold text-espresso-900">
                              {item.name}
                            </p>
                            <p className="font-mono text-[11px] text-espresso-500">
                              {item.sku} • {item.category}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-right">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md font-bold tabular-nums ${
                                item.severity === "OUT_OF_STOCK"
                                  ? "bg-terracotta-50 text-terracotta-700"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {item.totalStock} {item.unit}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right text-espresso-600 tabular-nums">
                            {item.minStock} {item.unit}
                          </td>
                          <td className="py-3 px-3 text-right font-bold text-amber-700 tabular-nums">
                            {item.shortageQty > 0
                              ? `+${item.shortageQty} ${item.unit}`
                              : "Chạm ngưỡng"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* TAB NHẬP KHO THEO LÔ FEFO */}
      {activeTab === "STOCKIN" && canViewStocktakes && (
        <StockInPanel
          catalog={catalog}
          onStockInSuccess={() => {
            void fetchCatalogAndProducts(searchTerm);
            void fetchAlerts(alertDays);
          }}
        />
      )}
      {/* TAB 3: PHIẾU KIỂM KHO & ĐIỀU CHỈNH TỒN KHO */}
      {activeTab === "STOCKTAKE" && canViewStocktakes && (
        <div className="space-y-5">
          {canCreateStocktake && (
            <form
              onSubmit={handleSubmitStocktake}
              className="bg-surface border border-cream-200 rounded-2xl p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-espresso-900 flex items-center gap-2">
                    <ClipboardCheck className="w-5 h-5 text-amber-600" />
                    Lập Phiếu Kiểm kho / Điều chỉnh tồn kho theo Lô
                  </h3>
                  <p className="text-xs text-espresso-500 mt-0.5">
                    Cập nhật atomic vào tồn kho chi nhánh và bắt buộc ghi nhận
                    lý do vào AuditLog.
                  </p>
                </div>

                {stocktakeBranches.length > 0 && (
                  <select
                    value={stocktakeBranchId}
                    disabled={user?.role !== "ADMIN"}
                    onChange={(e) => {
                      const nextBranch = e.target.value;
                      setStocktakeBranchId(nextBranch);
                      setDraftRows([]);
                      void fetchStocktakeData(nextBranch);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-bold text-espresso-900 focus:outline-none focus:border-amber-500 disabled:opacity-75"
                  >
                    {stocktakeBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        Chi nhánh: {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-espresso-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={batchSearch}
                  onChange={(e) => setBatchSearch(e.target.value)}
                  placeholder="Gõ tên sản phẩm, SKU hoặc mã lô (VD: LOT-MED-CAN-DATE) để thêm vào phiếu kiểm..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                />

                {batchSearch.trim() && (
                  <div className="mt-1.5 rounded-xl border border-cream-300 bg-surface shadow-md divide-y divide-cream-100 max-h-60 overflow-y-auto">
                    {filteredCandidateBatches.length === 0 ? (
                      <div className="p-3 text-center text-xs text-espresso-500">
                        Không tìm thấy lô hàng phù hợp (hoặc đã thêm vào phiếu).
                      </div>
                    ) : (
                      filteredCandidateBatches.map((b) => (
                        <button
                          key={b.batchId}
                          type="button"
                          onClick={() => addBatchToDraft(b)}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-amber-50 flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div>
                            <p className="text-xs font-bold text-espresso-900">
                              {b.product.name}
                            </p>
                            <p className="text-[11px] font-mono text-espresso-500">
                              {b.product.sku} • Lô:{" "}
                              <strong>{b.batchCode}</strong>
                              {b.expiryDate
                                ? ` • HSD ${formatDate(b.expiryDate)}`
                                : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-bold text-espresso-700 tabular-nums">
                              HT: {b.systemQty} {b.product.unit}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500 text-white text-[11px] font-bold">
                              <Plus className="w-3 h-3" /> Chọn
                            </span>
                          </div>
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
                        <th className="py-2.5 px-3 font-semibold">
                          Sản phẩm / Lô
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-right">
                          Tồn hệ thống
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-center w-28">
                          Thực tế
                        </th>
                        <th className="py-2.5 px-3 font-semibold text-center w-28">
                          Chênh lệch (+/-)
                        </th>
                        <th className="py-2.5 px-3 font-semibold">
                          Lý do điều chỉnh (*)
                        </th>
                        <th className="py-2.5 px-3 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-100">
                      {draftRows.map((row) => {
                        const diff = row.actualQty - row.batch.systemQty;
                        return (
                          <tr key={row.batch.batchId}>
                            <td className="py-2.5 px-3">
                              <p className="font-bold text-espresso-900">
                                {row.batch.product.name}
                              </p>
                              <p className="font-mono text-[11px] text-espresso-500">
                                {row.batch.batchCode}
                                {row.batch.expiryDate
                                  ? ` • HSD ${formatDate(row.batch.expiryDate)}`
                                  : ""}
                              </p>
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold tabular-nums text-espresso-700">
                              {row.batch.systemQty} {row.batch.product.unit}
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="number"
                                min={0}
                                value={row.actualQty}
                                onChange={(e) =>
                                  updateDraftActualQty(
                                    row.batch.batchId,
                                    Number(e.target.value),
                                  )
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg bg-cream-50 border border-cream-300 text-center font-bold tabular-nums focus:outline-none focus:border-amber-500"
                              />
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="number"
                                value={diff}
                                onChange={(e) =>
                                  updateDraftDiffQty(
                                    row.batch.batchId,
                                    Number(e.target.value),
                                  )
                                }
                                className={`w-full px-2.5 py-1.5 rounded-lg border text-center font-bold tabular-nums focus:outline-none focus:border-amber-500 ${
                                  diff < 0
                                    ? "bg-terracotta-50 border-terracotta-600/30 text-terracotta-700"
                                    : diff > 0
                                      ? "bg-sage-50 border-sage-600/30 text-sage-700"
                                      : "bg-cream-50 border-cream-200 text-espresso-600"
                                }`}
                              />
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="text"
                                required
                                value={row.reason}
                                onChange={(e) =>
                                  updateDraftReason(
                                    row.batch.batchId,
                                    e.target.value,
                                  )
                                }
                                placeholder="VD: Hao hụt rách bao / Hủy hàng hết hạn..."
                                className="w-full px-3 py-1.5 rounded-lg bg-cream-50 border border-cream-200 text-xs focus:outline-none focus:border-amber-500"
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  removeDraftRow(row.batch.batchId)
                                }
                                className="p-1 rounded-lg text-espresso-400 hover:text-terracotta-600 hover:bg-terracotta-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-espresso-700 mb-1">
                    Ghi chú chung phiếu kiểm kho (*)
                  </label>
                  <input
                    type="text"
                    required
                    value={stocktakeNote}
                    onChange={(e) => setStocktakeNote(e.target.value)}
                    placeholder="VD: Kiểm kho định kỳ cuối tuần / Xử lý lô cận date..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingStocktake || draftRows.length === 0}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  {submittingStocktake ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  Chốt Phiếu Kiểm kho ({draftRows.length} lô)
                </button>
              </div>
            </form>
          )}

          {/* Lịch sử Phiếu Kiểm kho */}
          <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-cream-200 flex items-center justify-between bg-cream-50">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-espresso-900">
                  Lịch sử Phiếu Kiểm kho & Điều chỉnh tồn
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  void fetchStocktakeData(stocktakeBranchId || undefined)
                }
                className="px-2.5 py-1.5 rounded-lg bg-cream-100 hover:bg-cream-200 text-xs font-semibold text-espresso-700 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingStocktakes ? "animate-spin" : ""}`}
                />
                Làm mới
              </button>
            </div>

            {loadingStocktakes && stocktakes.length === 0 ? (
              <div className="p-10 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
              </div>
            ) : stocktakes.length === 0 ? (
              <div className="p-10 text-center text-xs text-espresso-500">
                Chưa có phiếu kiểm kho nào được ghi nhận.
              </div>
            ) : (
              <div className="divide-y divide-cream-100">
                {stocktakes.map((st) => {
                  const isOpen = Boolean(expandedStocktakeIds[st.id]);
                  return (
                    <div key={st.id} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-xs px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                            {st.code}
                          </span>
                          <span className="text-xs font-bold text-espresso-900">
                            {st.branch.code}
                          </span>
                          <span className="text-xs text-espresso-500">
                            • {st.staff.fullName} •{" "}
                            {formatDateTime(st.createdAt)}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedStocktakeIds((prev) => ({
                              ...prev,
                              [st.id]: !prev[st.id],
                            }))
                          }
                          className="px-3 py-1 rounded-lg bg-cream-100 hover:bg-cream-200 text-xs font-semibold text-espresso-700 cursor-pointer"
                        >
                          {isOpen
                            ? "Thu gọn"
                            : `Xem ${st.items.length} lô điều chỉnh`}
                        </button>
                      </div>

                      <p className="text-xs text-espresso-700">
                        <strong>Ghi chú:</strong> {st.note}
                      </p>

                      {isOpen && (
                        <div className="overflow-x-auto rounded-xl border border-cream-200 bg-cream-50/70">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-cream-200 text-[11px] uppercase text-espresso-500">
                                <th className="py-2 px-3">Sản phẩm / Lô</th>
                                <th className="py-2 px-3 text-right">
                                  Hệ thống
                                </th>
                                <th className="py-2 px-3 text-right">
                                  Thực tế
                                </th>
                                <th className="py-2 px-3 text-right">
                                  Chênh lệch
                                </th>
                                <th className="py-2 px-3">Lý do</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-cream-200/70">
                              {st.items.map((it) => (
                                <tr key={it.id}>
                                  <td className="py-2 px-3">
                                    <span className="font-bold text-espresso-900">
                                      {it.product.name}
                                    </span>{" "}
                                    <span className="font-mono text-[11px] text-espresso-500">
                                      ({it.batch.batchCode})
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums">
                                    {it.systemQty} {it.product.unit}
                                  </td>
                                  <td className="py-2 px-3 text-right font-bold tabular-nums">
                                    {it.actualQty} {it.product.unit}
                                  </td>
                                  <td
                                    className={`py-2 px-3 text-right font-bold tabular-nums ${
                                      it.diffQty < 0
                                        ? "text-terracotta-700"
                                        : it.diffQty > 0
                                          ? "text-sage-700"
                                          : "text-espresso-500"
                                    }`}
                                  >
                                    {it.diffQty > 0
                                      ? `+${it.diffQty}`
                                      : it.diffQty}
                                  </td>
                                  <td className="py-2 px-3 text-espresso-700">
                                    {it.reason}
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
        </div>
      )}

      {/* Modal Xả bao 10kg -> Túi 1kg */}
      {breakBulkPair && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/40 backdrop-blur-[2px]">
          <div className="w-full max-w-lg bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-5 relative">
            <button
              type="button"
              onClick={() => {
                setBreakBulkPair(null);
                setBreakBulkSuccess(null);
              }}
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
            {breakBulkSuccess ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-sage-50 border border-sage-600/25 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-sage-700 text-sm">
                    <CheckCircle2 className="w-5 h-5" />
                    Đã xả bao thành công!
                  </div>
                  <p className="text-espresso-700">
                    Đã tạo{" "}
                    <strong>
                      +{breakBulkSuccess.res.retailQuantityAdded}{" "}
                      {breakBulkSuccess.child.unit}
                    </strong>{" "}
                    cho <strong>{breakBulkSuccess.child.name}</strong>.
                  </p>
                  <div className="space-y-1 pt-1">
                    {breakBulkSuccess.res.batchesAffected.map((b) => (
                      <div
                        key={b.childBatchCode}
                        className="flex items-center justify-between rounded-lg bg-white/80 px-2.5 py-1.5 border border-sage-600/15 font-mono text-[11px]"
                      >
                        <span className="font-bold text-espresso-900">
                          {b.childBatchCode} (+{b.addedRetailQty})
                        </span>
                        <span className="text-espresso-500">
                          HSD: {formatDate(b.expiryDate)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setBreakBulkPair(null);
                      setBreakBulkSuccess(null);
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold text-xs cursor-pointer"
                  >
                    Đóng
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const { res, child } = breakBulkSuccess;
                      const firstBatchAffected = res.batchesAffected[0];
                      setBarcodePrintItem({
                        productId: child.id,
                        sku: child.sku,
                        barcode: child.barcode,
                        name: child.name,
                        sellPrice: child.sellPrice,
                        unit: child.unit,
                        batchCode: firstBatchAffected?.childBatchCode ?? null,
                        expiryDate: firstBatchAffected?.expiryDate ?? null,
                        defaultQuantity: Math.min(200, res.retailQuantityAdded),
                        availableBatches: res.batchesAffected.map((b) => ({
                          batchCode: b.childBatchCode,
                          expiryDate: b.expiryDate,
                          quantity: b.addedRetailQty,
                        })),
                      });
                      setBreakBulkPair(null);
                      setBreakBulkSuccess(null);
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Barcode className="w-4 h-4" />
                    In {breakBulkSuccess.res.retailQuantityAdded} tem túi chiết
                  </button>
                </div>
              </div>
            ) : (
              <>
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
                      onClick={() => {
                        setBreakBulkPair(null);
                        setBreakBulkSuccess(null);
                      }}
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
                      {breakingBulk && (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      )}
                      Xác nhận Xả bao
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
      {/* Modal Tạo / Sửa Sản phẩm (SKU) */}
      <ProductFormModal
        open={productModalOpen}
        editingProduct={editingProduct}
        parentCandidates={catalog}
        onClose={() => setProductModalOpen(false)}
        onSaved={() => {
          void fetchCatalogAndProducts(searchTerm);
          void fetchAlerts(alertDays);
        }}
      />
      <BarcodeLabelPrintModal
        item={barcodePrintItem}
        onClose={() => setBarcodePrintItem(null)}
      />
    </div>
  );
}
