import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  Barcode,
  Plus,
  Minus,
  Trash2,
  Banknote,
  QrCode,
  CreditCard,
  Landmark,
  Phone,
  UserPlus,
  X,
  CheckCircle2,
  Loader2,
  Sparkles,
  Receipt,
  RotateCcw,
  Volume2,
  VolumeX,
  LayoutGrid,
  Truck,
  Clock,
  PawPrint,
  Printer,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import {
  daysUntilExpiry,
  formatDate,
  formatDateTime,
  formatVnd,
} from "@/lib/format";
import { playScanSound } from "@/lib/sound";
import { useAuth } from "@/contexts/auth-context";
import { useSocket } from "@/contexts/socket-context";
import { useToast } from "@/components/ui/toast-context";
import { CustomerCreateModal } from "@/components/pos/CustomerCreateModal";
import { ReceiptModal } from "@/components/pos/ReceiptModal";
import { PosReturnModal } from "@/components/pos/PosReturnModal";
import {
  PendingOrderActionModal,
  type PendingOrderActionMode,
} from "@/components/pos/PendingOrderActionModal";

import type { Customer, Order, PaymentMethod, Product } from "@/types";

interface CartItem {
  product: Product;
  quantity: number;
}

interface InvoiceTab {
  id: string;
  label: string;
  cart: CartItem[];
  customer: Customer | null;
  paymentMethod: PaymentMethod;
  cashGiven: string;
  pointsToUse: string;
  shippingFee: string;
  shippingProvider: string;
}

interface VietQrPaymentSuccessEvent {
  orderId: string;
  orderCode: string;
  branchCode: string;
  totalAmount: number;
  paymentStatus: "PAID";
  transactionId: string;
  paidAt: string;
}

const WEBHOOK_SECRET =
  import.meta.env.VITE_VIETQR_WEBHOOK_SECRET ||
  "golden-petshop-vietqr-secret-2026";

const createEmptyTab = (indexNumber: number): InvoiceTab => ({
  id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  label: `Hóa đơn ${indexNumber}`,
  cart: [],
  customer: null,
  paymentMethod: "CASH",
  cashGiven: "",
  pointsToUse: "",
  shippingFee: "0",
  shippingProvider: "",
});

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethod;
  label: string;
  sub: string;
  icon: typeof Banknote;
}> = [
  { id: "CASH", label: "Tiền mặt", sub: "Thu tại két", icon: Banknote },
  { id: "VIETQR", label: "VietQR", sub: "QR tự động", icon: QrCode },
  {
    id: "BANK_TRANSFER",
    label: "Chuyển khoản",
    sub: "CK Ngân hàng",
    icon: Landmark,
  },
  { id: "MPOS", label: "MPOS", sub: "QR / Thẻ NFC", icon: CreditCard },
];

export function PosPage() {
  const { user } = useAuth();
  const { socket } = useSocket();
  const toast = useToast();

  const storageKey = `gp_pos_tabs_${user?.id || "guest"}`;

  // Multi-tab hóa đơn (khôi phục từ localStorage nếu lỡ F5)
  const [tabs, setTabs] = useState<InvoiceTab[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as InvoiceTab[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return [createEmptyTab(1)];
  });
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  // Persist tabs mỗi khi thay đổi
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(tabs));
    } catch {
      // ignore
    }
  }, [tabs, storageKey]);

  // Sản phẩm từ Server
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);

  // Scan Bar & Dropdown gợi ý
  const [scanInput, setScanInput] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Tìm Khách hàng theo SĐT
  const [phoneQuery, setPhoneQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const [searchingCustomer, setSearchingCustomer] = useState(false);
  const [hasSearchedPhone, setHasSearchedPhone] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);

  // Modals phụ
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [showShipping, setShowShipping] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    order: Order;
    mode: PendingOrderActionMode;
  } | null>(null);

  // Đơn hàng gần đây & Thanh toán
  const [orders, setOrders] = useState<Order[]>([]);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [qrOrder, setQrOrder] = useState<Order | null>(null);
  const [qrPaidInfo, setQrPaidInfo] = useState<{
    transactionId: string;
    paidAt: string;
  } | null>(null);
  const [simulatingWebhook, setSimulatingWebhook] = useState(false);
  const [receiptModalData, setReceiptModalData] = useState<{
    order: Order;
    cashGiven?: number;
  } | null>(null);

  // Refs cho Hotkeys
  const scanInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);

  const focusScanBar = useCallback(() => {
    window.setTimeout(() => {
      scanInputRef.current?.focus();
    }, 30);
  }, []);

  const fetchProducts = useCallback(async () => {
    setLoadingProducts(true);
    try {
      const { data } = await api.get<ApiEnvelope<Product[]>>("/products");
      setAllProducts(unwrap(data));
    } catch (err) {
      toast.error("Không tải được danh sách sản phẩm", getErrorMessage(err));
    } finally {
      setLoadingProducts(false);
    }
  }, [toast]);

  const fetchOrders = useCallback(async () => {
    try {
      const { data } = await api.get<ApiEnvelope<Order[]>>("/pos/orders");
      setOrders(unwrap(data));
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [prodRes, ordRes] = await Promise.all([
          api.get<ApiEnvelope<Product[]>>("/products"),
          api.get<ApiEnvelope<Order[]>>("/pos/orders"),
        ]);
        if (cancelled) return;
        setAllProducts(unwrap(prodRes.data));
        setOrders(unwrap(ordRes.data));
      } catch (err) {
        if (!cancelled) {
          toast.error(
            "Không tải được danh sách sản phẩm",
            getErrorMessage(err),
          );
        }
      } finally {
        if (!cancelled) setLoadingProducts(false);
      }
    })();
    focusScanBar();
    return () => {
      cancelled = true;
    };
  }, [focusScanBar, toast]);

  // Helper cập nhật tab đang chọn
  const updateActiveTab = useCallback(
    (updater: (tab: InvoiceTab) => InvoiceTab) => {
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? updater(t) : t)),
      );
    },
    [activeTab.id],
  );

  // Socket VietQR Real-time
  useEffect(() => {
    if (!socket) return;
    const onPaymentSuccess = (payload: VietQrPaymentSuccessEvent) => {
      setOrders((prev) =>
        prev.map((o) =>
          o.orderCode === payload.orderCode
            ? { ...o, paymentStatus: "PAID" }
            : o,
        ),
      );
      setQrOrder((curr) => {
        if (curr && curr.orderCode === payload.orderCode) {
          setQrPaidInfo({
            transactionId: payload.transactionId,
            paidAt: payload.paidAt,
          });
          if (soundEnabled) playScanSound("success");
          return { ...curr, paymentStatus: "PAID" };
        }
        return curr;
      });
    };

    socket.on("pos:payment_success", onPaymentSuccess);
    return () => {
      socket.off("pos:payment_success", onPaymentSuccess);
    };
  }, [socket, soundEnabled]);

  // Lọc sản phẩm cho dropdown gợi ý khi gõ vào thanh Scan
  const scanSuggestions = useMemo(() => {
    const kw = scanInput.trim().toLowerCase();
    if (!kw) return [];
    const removeTones = (s: string) =>
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .toLowerCase();
    const normKw = removeTones(kw);

    return allProducts
      .filter((p) => {
        const matchSku = p.sku.toLowerCase().includes(kw);
        const matchBarcode = p.barcode?.toLowerCase().includes(kw);
        const matchName = removeTones(p.name).includes(normKw);
        return matchSku || matchBarcode || matchName;
      })
      .slice(0, 8);
  }, [allProducts, scanInput]);

  const safeHighlightIdx =
    scanSuggestions.length > 0
      ? Math.min(highlightIdx, scanSuggestions.length - 1)
      : 0;

  // Thêm sản phẩm vào giỏ của Tab hiện tại
  const addProductToActiveCart = useCallback(
    (product: Product) => {
      if (product.totalStock <= 0) {
        if (soundEnabled) playScanSound("error");
        toast.warning(`Hết hàng`, `${product.name} hiện đã hết tồn kho`);
        return false;
      }

      let added = true;
      updateActiveTab((tab) => {
        const existing = tab.cart.find((c) => c.product.id === product.id);
        if (existing) {
          if (existing.quantity >= product.totalStock) {
            added = false;
            return tab;
          }
          return {
            ...tab,
            cart: tab.cart.map((c) =>
              c.product.id === product.id
                ? { ...c, quantity: c.quantity + 1 }
                : c,
            ),
          };
        }
        return {
          ...tab,
          cart: [...tab.cart, { product, quantity: 1 }],
        };
      });

      if (!added) {
        if (soundEnabled) playScanSound("error");
        toast.warning(
          "Đạt tối đa tồn kho",
          `${product.name} chỉ còn ${product.totalStock} ${product.unit}`,
        );
        return false;
      }

      if (soundEnabled) playScanSound("success");
      return true;
    },
    [soundEnabled, toast, updateActiveTab],
  );

  // Xử lý phím trong ô Scan Barcode
  const handleScanKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && scanSuggestions.length > 0) {
      e.preventDefault();
      setShowSuggestions(true);
      setHighlightIdx((i) => Math.min(i + 1, scanSuggestions.length - 1));
      return;
    }
    if (e.key === "ArrowUp" && scanSuggestions.length > 0) {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const kw = scanInput.trim().toLowerCase();
      if (!kw) return;

      const exactProduct = allProducts.find(
        (p) => p.barcode?.toLowerCase() === kw || p.sku.toLowerCase() === kw,
      );

      const chosen =
        exactProduct ||
        (scanSuggestions.length > 0 ? scanSuggestions[safeHighlightIdx] : null);

      if (chosen) {
        addProductToActiveCart(chosen);
        setScanInput("");
        setShowSuggestions(false);
      } else {
        if (soundEnabled) playScanSound("error");
        toast.error(
          "Không tìm thấy mã sản phẩm",
          `Mã vừa quét: "${scanInput}"`,
        );
        setScanInput("");
      }
    }
  };

  const updateItemQuantity = (productId: string, qty: number) => {
    if (Number.isNaN(qty)) return;
    updateActiveTab((tab) => ({
      ...tab,
      cart: tab.cart
        .map((c) => {
          if (c.product.id !== productId) return c;
          if (qty <= 0) return null;
          const clamped = Math.min(qty, c.product.totalStock);
          if (qty > c.product.totalStock) {
            toast.warning(
              "Vượt tồn kho",
              `${c.product.name} chỉ còn ${c.product.totalStock} ${c.product.unit}`,
            );
          }
          return { ...c, quantity: clamped };
        })
        .filter((x): x is CartItem => x !== null),
    }));
  };

  // Tìm khách hàng theo SĐT (debounce)
  useEffect(() => {
    const clean = phoneQuery.trim();
    if (clean.length < 3) {
      return;
    }

    const timer = window.setTimeout(async () => {
      setSearchingCustomer(true);
      try {
        const { data } = await api.get<ApiEnvelope<Customer[]>>(
          "/customers/lookup",
          { params: { phone: clean } },
        );
        const list = unwrap(data);
        setCustomerResults(list);
        setHasSearchedPhone(true);
      } catch {
        setCustomerResults([]);
      } finally {
        setSearchingCustomer(false);
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [phoneQuery]);

  const exactPhoneMatch = useMemo(
    () => customerResults.find((c) => c.phone === phoneQuery.trim()),
    [customerResults, phoneQuery],
  );

  // Quản lý Multi-Tab Hóa đơn
  const handleCreateNewTab = useCallback(() => {
    const maxNum = tabs.reduce((max, t) => {
      const m = t.label.match(/(\d+)$/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const newTab = createEmptyTab(maxNum + 1);
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setPhoneQuery("");
    focusScanBar();
  }, [tabs, focusScanBar]);

  const handleCloseTab = (tabId: string) => {
    if (tabs.length === 1) {
      const fresh = createEmptyTab(1);
      setTabs([fresh]);
      setActiveTabId(fresh.id);
      setPhoneQuery("");
      focusScanBar();
      return;
    }
    const idx = tabs.findIndex((t) => t.id === tabId);
    const nextTabs = tabs.filter((t) => t.id !== tabId);
    setTabs(nextTabs);
    if (activeTabId === tabId) {
      const nextActive = nextTabs[Math.max(0, idx - 1)];
      setActiveTabId(nextActive.id);
    }
    focusScanBar();
  };

  // Tính tổng tiền & Đổi điểm Loyalty
  const subtotal = useMemo(
    () =>
      activeTab.cart.reduce(
        (sum, item) => sum + item.product.sellPrice * item.quantity,
        0,
      ),
    [activeTab.cart],
  );

  const maxRedeemPoints = activeTab.customer
    ? Math.min(activeTab.customer.points, Math.floor(subtotal / 1000))
    : 0;
  const parsedPointsToUse = Math.min(
    maxRedeemPoints,
    Math.max(0, Math.floor(Number(activeTab.pointsToUse) || 0)),
  );
  const loyaltyDiscount = parsedPointsToUse * 1000;

  const parsedShippingFee = Math.max(0, Number(activeTab.shippingFee) || 0);
  const grandTotal =
    Math.max(0, subtotal - loyaltyDiscount) + parsedShippingFee;

  const parsedCashGiven = Number(activeTab.cashGiven) || 0;
  const changeAmount = parsedCashGiven - grandTotal;

  // Thanh toán & Tạo đơn
  const handleCheckout = useCallback(async () => {
    if (submittingOrder) return;
    if (activeTab.cart.length === 0) {
      toast.warning(
        "Hóa đơn đang trống",
        "Vui lòng quét sản phẩm trước khi thanh toán",
      );
      focusScanBar();
      return;
    }
    if (
      activeTab.paymentMethod === "CASH" &&
      activeTab.cashGiven !== "" &&
      parsedCashGiven < grandTotal
    ) {
      toast.error(
        "Tiền khách đưa chưa đủ",
        `Cần thu thêm ${formatVnd(grandTotal - parsedCashGiven)}`,
      );
      cashInputRef.current?.focus();
      return;
    }

    setSubmittingOrder(true);
    try {
      const cashUsed =
        activeTab.paymentMethod === "CASH"
          ? parsedCashGiven > 0
            ? parsedCashGiven
            : grandTotal
          : undefined;

      const payload = {
        items: activeTab.cart.map((c) => ({
          productId: c.product.id,
          quantity: c.quantity,
        })),
        paymentMethod: activeTab.paymentMethod,
        shippingFee: parsedShippingFee,
        ...(parsedPointsToUse > 0 ? { pointsToUse: parsedPointsToUse } : {}),
        ...(activeTab.shippingProvider.trim()
          ? { shippingProvider: activeTab.shippingProvider.trim() }
          : {}),
        ...(activeTab.customer ? { customerId: activeTab.customer.id } : {}),
      };

      const { data } = await api.post<ApiEnvelope<Order>>(
        "/pos/orders",
        payload,
      );
      const createdOrder = unwrap(data);

      // Reset tab hiện tại sau khi hoàn tất
      updateActiveTab((tab) => ({
        ...createEmptyTab(1),
        id: tab.id,
        label: tab.label,
      }));
      setPhoneQuery("");

      await Promise.all([fetchProducts(), fetchOrders()]);

      if (
        createdOrder.paymentMethod === "VIETQR" &&
        createdOrder.paymentStatus === "PENDING" &&
        createdOrder.vietQrUrl
      ) {
        setQrPaidInfo(null);
        setQrOrder(createdOrder);
      } else {
        if (soundEnabled) playScanSound("success");
        setReceiptModalData({ order: createdOrder, cashGiven: cashUsed });
      }
    } catch (err) {
      if (soundEnabled) playScanSound("error");
      toast.error("Thanh toán thất bại", getErrorMessage(err));
    } finally {
      setSubmittingOrder(false);
    }
  }, [
    submittingOrder,
    activeTab,
    parsedCashGiven,
    grandTotal,
    parsedShippingFee,
    parsedPointsToUse,
    toast,
    focusScanBar,
    updateActiveTab,
    fetchProducts,
    fetchOrders,
    soundEnabled,
  ]);

  const handleSimulateWebhook = async () => {
    if (!qrOrder) return;
    setSimulatingWebhook(true);
    try {
      await api.post(
        "/pos/vietqr-webhook",
        {
          orderCode: qrOrder.orderCode,
          amount: qrOrder.totalAmount,
          transactionId: `DEMO-VQR-${Date.now().toString().slice(-6)}`,
        },
        { headers: { "x-webhook-secret": WEBHOOK_SECRET } },
      );
    } catch (err) {
      toast.error("Giả lập Webhook thất bại", getErrorMessage(err));
    } finally {
      setSimulatingWebhook(false);
    }
  };

  // Phím tắt toàn màn hình POS (F2, F3, F4, F6, F8, F9, F10, Esc)
  const checkoutRef = useRef(handleCheckout);
  const createTabRef = useRef(handleCreateNewTab);
  useEffect(() => {
    checkoutRef.current = handleCheckout;
    createTabRef.current = handleCreateNewTab;
  }, [handleCheckout, handleCreateNewTab]);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        scanInputRef.current?.focus();
        scanInputRef.current?.select();
      } else if (e.key === "F3") {
        e.preventDefault();
        setCatalogModalOpen((v) => !v);
      } else if (e.key === "F4") {
        e.preventDefault();
        createTabRef.current();
      } else if (e.key === "F6") {
        e.preventDefault();
        phoneInputRef.current?.focus();
      } else if (e.key === "F8") {
        e.preventDefault();
        setReturnModalOpen((v) => !v);
      } else if (e.key === "F9") {
        e.preventDefault();
        updateActiveTab((t) => ({ ...t, paymentMethod: "CASH" }));
        window.setTimeout(() => cashInputRef.current?.focus(), 30);
      } else if (e.key === "F10") {
        e.preventDefault();
        void checkoutRef.current();
      } else if (e.key === "Escape") {
        setShowSuggestions(false);
        setCatalogModalOpen(false);
        setHistoryModalOpen(false);
        setReturnModalOpen(false);
        setCustomerModalOpen(false);
        setReceiptModalData(null);
        focusScanBar();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusScanBar, updateActiveTab]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3.5">
      {/* Thanh Multi-Tab Hóa đơn & Phím chức năng */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 bg-surface border border-cream-200 rounded-2xl p-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            const itemCount = tab.cart.reduce((s, c) => s + c.quantity, 0);
            return (
              <div
                key={tab.id}
                onClick={() => {
                  setActiveTabId(tab.id);
                  focusScanBar();
                }}
                className={`group flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer shrink-0 ${
                  isActive
                    ? "bg-amber-500 text-white border-amber-500 shadow-xs"
                    : "bg-cream-50 text-espresso-700 border-cream-200 hover:bg-cream-100"
                }`}
              >
                <span>{tab.label}</span>
                {itemCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      isActive
                        ? "bg-white/25 text-white"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {itemCount}
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseTab(tab.id);
                  }}
                  title="Đóng / Làm mới hóa đơn"
                  className={`p-0.5 rounded-md transition cursor-pointer ${
                    isActive
                      ? "hover:bg-white/20 text-white/90"
                      : "hover:bg-cream-200 text-espresso-400"
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleCreateNewTab}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-bold transition cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Tạo đơn khác <kbd className="text-[10px] opacity-80">(F4)</kbd>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            title={soundEnabled ? "Tắt tiếng quét mã" : "Bật tiếng quét mã"}
            className="p-2 rounded-xl bg-cream-50 hover:bg-cream-100 border border-cream-200 text-espresso-700 cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-sage-600" />
            ) : (
              <VolumeX className="w-4 h-4 text-espresso-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setReturnModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cream-50 hover:bg-cream-100 border border-cream-200 text-espresso-700 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Đổi / Trả <kbd className="text-[10px] text-espresso-400">(F8)</kbd>
          </button>

          <button
            type="button"
            onClick={() => {
              fetchOrders();
              setHistoryModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cream-50 hover:bg-cream-100 border border-cream-200 text-espresso-700 text-xs font-semibold cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5 text-amber-600" />
            Đơn gần đây ({orders.length})
          </button>
        </div>
      </div>

      {/* Khu vực Cashier chính */}
      <div className="lg:flex-1 lg:min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* CỘT TRÁI */}
        <div className="lg:col-span-8 lg:h-full lg:min-h-0 bg-surface border border-cream-200 rounded-2xl flex flex-col">
          <div className="shrink-0 p-4 border-b border-cream-200 flex flex-col sm:flex-row gap-2.5 relative">
            <div className="relative flex-1">
              <Barcode className="w-5 h-5 text-amber-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={scanInputRef}
                type="text"
                value={scanInput}
                onChange={(e) => {
                  setScanInput(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => {
                  if (scanInput.trim()) setShowSuggestions(true);
                }}
                onKeyDown={handleScanKeyDown}
                placeholder="Quét Barcode / Nhập SKU hoặc gõ tên không dấu... (F2)"
                className="w-full pl-11 pr-20 py-3 rounded-xl bg-cream-50 border-2 border-amber-300 focus:border-amber-500 text-sm font-medium text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 transition"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-md bg-amber-100 text-amber-700 font-mono text-[11px] font-bold">
                F2
              </span>

              {showSuggestions && scanInput.trim() && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-surface border border-cream-300 rounded-2xl shadow-lg overflow-hidden max-h-80 overflow-y-auto">
                  {scanSuggestions.length === 0 ? (
                    <div className="p-4 text-center text-xs text-espresso-500">
                      Không tìm thấy sản phẩm khớp "{scanInput}"
                    </div>
                  ) : (
                    scanSuggestions.map((product, idx) => (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => {
                          addProductToActiveCart(product);
                          setScanInput("");
                          setShowSuggestions(false);
                          focusScanBar();
                        }}
                        className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 border-b border-cream-100 last:border-b-0 cursor-pointer ${
                          idx === safeHighlightIdx
                            ? "bg-amber-50"
                            : "hover:bg-cream-50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-espresso-900 truncate">
                            {product.name}
                          </p>
                          <p className="text-[11px] text-espresso-500 font-mono">
                            {product.sku}
                            {product.barcode ? ` • ${product.barcode}` : ""} •
                            Tồn:{" "}
                            <span
                              className={
                                product.totalStock > 0
                                  ? "text-sage-700 font-bold"
                                  : "text-terracotta-600 font-bold"
                              }
                            >
                              {product.totalStock} {product.unit}
                            </span>
                          </p>
                        </div>
                        <span className="text-sm font-bold text-amber-700 tabular-nums shrink-0">
                          {formatVnd(product.sellPrice)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCatalogModalOpen(true)}
              className="px-4 py-3 rounded-xl bg-cream-100 hover:bg-cream-200 border border-cream-200 text-espresso-900 text-xs font-bold flex items-center justify-center gap-2 shrink-0 cursor-pointer"
            >
              <LayoutGrid className="w-4 h-4 text-amber-600" />
              Chọn nhanh (F3)
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto">
            {activeTab.cart.length === 0 ? (
              <div className="h-full min-h-[300px] flex flex-col items-center justify-center p-8 text-center space-y-3">
                <div className="w-16 h-16 rounded-3xl bg-cream-100 flex items-center justify-center text-amber-600">
                  <Barcode className="w-8 h-8" />
                </div>
                <div>
                  <p className="text-base font-bold text-espresso-900">
                    Sẵn sàng quét sản phẩm cho {activeTab.label}
                  </p>
                  <p className="text-xs text-espresso-500 mt-1 max-w-md">
                    Đưa mã vạch vào máy quét để thêm nhanh vào hóa đơn, hoặc
                    nhấn{" "}
                    <kbd className="px-1.5 py-0.5 rounded bg-cream-100 border border-cream-300 font-mono text-[11px]">
                      F3
                    </kbd>{" "}
                    để chọn hàng không có tem mã vạch.
                  </p>
                </div>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-cream-100/70 border-b border-cream-200 text-[11px] uppercase tracking-wider text-espresso-500">
                    <th className="py-3 pl-4 pr-2 font-semibold w-10">#</th>
                    <th className="py-3 px-2 font-semibold">Mã SKU</th>
                    <th className="py-3 px-2 font-semibold">Tên sản phẩm</th>
                    <th className="py-3 px-2 font-semibold text-right">
                      Đơn giá
                    </th>
                    <th className="py-3 px-2 font-semibold text-center w-36">
                      Số lượng
                    </th>
                    <th className="py-3 px-2 font-semibold text-right">
                      Thành tiền
                    </th>
                    <th className="py-3 pl-2 pr-4 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-100 text-sm">
                  {activeTab.cart.map(({ product, quantity }, idx) => {
                    const nearestBatch = product.batches[0];
                    const expDays = daysUntilExpiry(nearestBatch?.expiryDate);
                    const isNearExpiry = expDays !== null && expDays <= 30;

                    return (
                      <tr key={product.id} className="hover:bg-cream-50/70">
                        <td className="py-3.5 pl-4 pr-2 text-xs text-espresso-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3.5 px-2 font-mono text-xs text-espresso-700 whitespace-nowrap">
                          {product.sku}
                        </td>
                        <td className="py-3.5 px-2">
                          <p className="font-bold text-espresso-900 leading-snug">
                            {product.name}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-espresso-500">
                            <span>ĐVT: {product.unit}</span>
                            <span>• Tồn: {product.totalStock}</span>
                            {isNearExpiry && (
                              <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-700 font-semibold">
                                FEFO: {formatDate(nearestBatch.expiryDate)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-2 text-right font-medium text-espresso-700 tabular-nums whitespace-nowrap">
                          {formatVnd(product.sellPrice)}
                        </td>
                        <td className="py-3.5 px-2">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateItemQuantity(product.id, quantity - 1)
                              }
                              className="w-8 h-8 rounded-lg bg-cream-100 hover:bg-cream-200 border border-cream-200 flex items-center justify-center text-espresso-900 cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={product.totalStock}
                              value={quantity}
                              onChange={(e) =>
                                updateItemQuantity(
                                  product.id,
                                  Number(e.target.value),
                                )
                              }
                              className="w-12 h-8 text-center rounded-lg bg-cream-50 border border-cream-200 font-bold text-sm tabular-nums focus:outline-none focus:border-amber-500"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateItemQuantity(product.id, quantity + 1)
                              }
                              className="w-8 h-8 rounded-lg bg-cream-100 hover:bg-cream-200 border border-cream-200 flex items-center justify-center text-espresso-900 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-2 text-right font-bold text-amber-700 tabular-nums whitespace-nowrap">
                          {formatVnd(product.sellPrice * quantity)}
                        </td>
                        <td className="py-3.5 pl-2 pr-4 text-right">
                          <button
                            type="button"
                            onClick={() => updateItemQuantity(product.id, 0)}
                            className="p-1.5 rounded-lg text-espresso-400 hover:text-terracotta-600 hover:bg-terracotta-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="shrink-0 px-4 py-2.5 border-t border-cream-200 bg-cream-100/50 rounded-b-2xl flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-espresso-500">
            <span>
              <kbd className="font-mono font-bold text-espresso-700">F2</kbd>{" "}
              Quét mã
            </span>
            <span>
              <kbd className="font-mono font-bold text-espresso-700">F3</kbd>{" "}
              Chọn SP
            </span>
            <span>
              <kbd className="font-mono font-bold text-espresso-700">F4</kbd>{" "}
              Thêm đơn treo
            </span>
            <span>
              <kbd className="font-mono font-bold text-espresso-700">F6</kbd>{" "}
              SĐT Khách
            </span>
            <span>
              <kbd className="font-mono font-bold text-espresso-700">F9</kbd>{" "}
              Tiền khách đưa
            </span>
            <span>
              <kbd className="font-mono font-bold text-espresso-700">F10</kbd>{" "}
              Thanh toán
            </span>
          </div>
        </div>

        {/* CỘT PHẢI */}
        <div className="lg:col-span-4 lg:h-full lg:min-h-0 flex flex-col gap-3.5">
          <div className="shrink-0 bg-surface border border-cream-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-espresso-700 uppercase tracking-wide">
                Khách hàng (F6)
              </span>
              {activeTab.customer && (
                <button
                  type="button"
                  onClick={() => {
                    updateActiveTab((t) => ({
                      ...t,
                      customer: null,
                      pointsToUse: "",
                    }));
                    setPhoneQuery("");
                  }}
                  className="text-xs font-semibold text-terracotta-600 hover:underline cursor-pointer"
                >
                  Đổi khách
                </button>
              )}
            </div>

            {activeTab.customer ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-espresso-900">
                    {activeTab.customer.gender === "CHI" ? "Chị" : "Anh"}{" "}
                    {activeTab.customer.name}
                  </p>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-bold tabular-nums">
                    {activeTab.customer.points} điểm
                  </span>
                </div>
                <p className="text-xs font-mono text-espresso-600">
                  SĐT: {activeTab.customer.phone}
                </p>
                {activeTab.customer.pets &&
                  activeTab.customer.pets.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {activeTab.customer.pets.map((pet) => (
                        <span
                          key={pet.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface border border-amber-200 text-[11px] text-espresso-700"
                        >
                          <PawPrint className="w-3 h-3 text-amber-600" />
                          {pet.name} ({pet.breed || pet.species})
                        </span>
                      ))}
                    </div>
                  )}
              </div>
            ) : (
              <div className="relative">
                <Phone className="w-4 h-4 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={phoneInputRef}
                  type="tel"
                  value={phoneQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPhoneQuery(val);
                    if (val.trim().length < 3) {
                      setCustomerResults([]);
                      setHasSearchedPhone(false);
                    }
                  }}
                  placeholder="Nhập SĐT khách hàng (từ 3 số)..."
                  className="w-full pl-10 pr-8 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm font-mono text-espresso-900 placeholder:font-sans placeholder:text-espresso-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                />
                {searchingCustomer && (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-600 absolute right-3 top-1/2 -translate-y-1/2" />
                )}

                {phoneQuery.trim().length >= 3 && hasSearchedPhone && (
                  <div className="mt-2 rounded-xl border border-cream-200 bg-cream-50 overflow-hidden divide-y divide-cream-200">
                    {customerResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          updateActiveTab((t) => ({
                            ...t,
                            customer: c,
                            pointsToUse: "",
                          }));
                          setPhoneQuery("");
                          focusScanBar();
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-amber-50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div>
                          <p className="text-xs font-bold text-espresso-900">
                            {c.gender === "CHI" ? "Chị" : "Anh"} {c.name}
                          </p>
                          <p className="text-[11px] font-mono text-espresso-500">
                            {c.phone}
                          </p>
                        </div>
                        <span className="text-[11px] font-bold text-amber-700 tabular-nums">
                          {c.points} đ
                        </span>
                      </button>
                    ))}

                    {!exactPhoneMatch && (
                      <button
                        type="button"
                        onClick={() => setCustomerModalOpen(true)}
                        className="w-full px-3 py-2.5 text-left bg-amber-50 hover:bg-amber-100 text-amber-700 flex items-center gap-2 text-xs font-bold cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4 shrink-0" />
                        <span>Thêm mới khách hàng ({phoneQuery.trim()})</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 bg-surface border border-cream-200 rounded-2xl p-4 flex flex-col justify-between gap-4 overflow-y-auto">
            <div className="space-y-4">
              <p className="text-xs font-bold text-espresso-700 uppercase tracking-wide">
                Phương thức thanh toán
              </p>
              <div className="grid grid-cols-2 gap-2">
                {PAYMENT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = activeTab.paymentMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updateActiveTab((t) => ({
                          ...t,
                          paymentMethod: opt.id,
                        }))
                      }
                      className={`p-2.5 rounded-xl border text-left transition flex items-center gap-2.5 cursor-pointer ${
                        active
                          ? "bg-amber-50 border-amber-500 text-amber-700 shadow-xs"
                          : "bg-cream-50 border-cream-200 text-espresso-700 hover:bg-cream-100"
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? "text-amber-600" : "text-espresso-500"
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold leading-tight truncate">
                          {opt.label}
                        </p>
                        <p className="text-[10px] opacity-75 truncate">
                          {opt.sub}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeTab.paymentMethod === "CASH" && (
              <div className="p-3 rounded-xl bg-cream-50 border border-cream-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-espresso-700">
                    Tiền khách đưa (F9)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveTab((t) => ({
                        ...t,
                        cashGiven: String(grandTotal),
                      }))
                    }
                    className="text-[11px] font-bold text-amber-700 hover:underline cursor-pointer"
                  >
                    Đủ tiền
                  </button>
                </div>

                <input
                  ref={cashInputRef}
                  type="number"
                  min={0}
                  step={1000}
                  value={activeTab.cashGiven}
                  onChange={(e) =>
                    updateActiveTab((t) => ({
                      ...t,
                      cashGiven: e.target.value,
                    }))
                  }
                  placeholder={String(grandTotal)}
                  className="w-full px-3 py-2 rounded-xl bg-surface border border-cream-300 text-right text-base font-bold text-espresso-900 tabular-nums focus:outline-none focus:border-amber-500"
                />

                <div className="grid grid-cols-3 gap-1.5">
                  {[100000, 200000, 500000].map((denom) => (
                    <button
                      key={denom}
                      type="button"
                      onClick={() =>
                        updateActiveTab((t) => ({
                          ...t,
                          cashGiven: String(denom),
                        }))
                      }
                      className="py-1 rounded-lg bg-surface hover:bg-amber-50 border border-cream-200 text-[11px] font-bold text-espresso-700 tabular-nums cursor-pointer"
                    >
                      {denom / 1000}k
                    </button>
                  ))}
                </div>

                {activeTab.cashGiven !== "" && (
                  <div className="flex justify-between items-center pt-1 border-t border-cream-200">
                    <span className="text-xs text-espresso-500">
                      {changeAmount >= 0
                        ? "Tiền thừa trả khách:"
                        : "Còn thiếu:"}
                    </span>
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        changeAmount >= 0
                          ? "text-sage-700"
                          : "text-terracotta-600"
                      }`}
                    >
                      {formatVnd(Math.abs(changeAmount))}
                    </span>
                  </div>
                )}
              </div>
            )}

            {activeTab.paymentMethod === "MPOS" && (
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-800">
                Xuất QR hoặc chạm thẻ <strong>Visa / NFC</strong> trên thiết bị
                MPOS, sau đó bấm <strong>Hoàn tất (F10)</strong>.
              </div>
            )}

            {/* Đổi điểm Loyalty */}
            {activeTab.customer && activeTab.customer.points > 0 && (
              <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-800">
                    Đổi điểm Loyalty ({activeTab.customer.points} điểm)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveTab((t) => ({
                        ...t,
                        pointsToUse: String(maxRedeemPoints),
                      }))
                    }
                    className="text-[11px] font-bold text-amber-700 hover:underline cursor-pointer"
                  >
                    Dùng tối đa ({maxRedeemPoints})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={maxRedeemPoints}
                    value={activeTab.pointsToUse ?? ""}
                    onChange={(e) =>
                      updateActiveTab((t) => ({
                        ...t,
                        pointsToUse: e.target.value,
                      }))
                    }
                    placeholder="Nhập điểm (1đ = 1.000đ)"
                    className="flex-1 px-3 py-1.5 rounded-lg bg-surface border border-amber-300 text-xs font-bold tabular-nums focus:outline-none focus:border-amber-500"
                  />
                  {parsedPointsToUse > 0 && (
                    <span className="text-xs font-bold text-sage-700 tabular-nums shrink-0">
                      -{formatVnd(loyaltyDiscount)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Phí giao hàng thu gọn */}
            <div>
              <button
                type="button"
                onClick={() => setShowShipping((v) => !v)}
                className="text-xs font-semibold text-espresso-500 hover:text-amber-700 flex items-center gap-1.5 cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5" />
                {showShipping
                  ? "Ẩn tùy chọn giao hàng"
                  : "+ Thêm phí giao hàng / Shipper"}
              </button>

              {showShipping && (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={activeTab.shippingFee}
                    onChange={(e) =>
                      updateActiveTab((t) => ({
                        ...t,
                        shippingFee: e.target.value,
                      }))
                    }
                    placeholder="Phí ship"
                    className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs tabular-nums focus:outline-none focus:border-amber-500"
                  />
                  <input
                    type="text"
                    value={activeTab.shippingProvider}
                    onChange={(e) =>
                      updateActiveTab((t) => ({
                        ...t,
                        shippingProvider: e.target.value,
                      }))
                    }
                    placeholder="Grab / Ahamove..."
                    className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
              )}
            </div>

            {/* Tổng tiền & Nút F10 */}
            <div className="pt-3 border-t border-cream-200 space-y-3 shrink-0">
              <div className="flex justify-between items-baseline">
                <span className="text-sm font-bold text-espresso-700">
                  Khách cần trả
                </span>
                <span className="text-2xl font-bold text-amber-700 tabular-nums">
                  {formatVnd(grandTotal)}
                </span>
              </div>

              <button
                type="button"
                disabled={activeTab.cart.length === 0 || submittingOrder}
                onClick={handleCheckout}
                className="w-full h-14 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-base shadow-sm transition flex items-center justify-center gap-2.5 cursor-pointer"
              >
                {submittingOrder ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-5 h-5" />
                )}
                <span>
                  {activeTab.paymentMethod === "VIETQR" && grandTotal > 0
                    ? "Tạo đơn & Hiện VietQR"
                    : "Hoàn tất & Thanh toán"}
                </span>
                <kbd className="px-2 py-0.5 rounded-lg bg-white/20 text-xs font-mono">
                  F10
                </kbd>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modal 1: Popup Thêm mới Khách hàng */}
      <CustomerCreateModal
        isOpen={customerModalOpen}
        initialPhone={phoneQuery.trim()}
        onClose={() => setCustomerModalOpen(false)}
        onCreated={(newCustomer) => {
          updateActiveTab((t) => ({
            ...t,
            customer: newCustomer,
            pointsToUse: "",
          }));
          setPhoneQuery("");
          toast.success(
            "Đã thêm khách hàng",
            `${newCustomer.gender === "CHI" ? "Chị" : "Anh"} ${newCustomer.name}`,
          );
          focusScanBar();
        }}
      />

      {/* Modal 2: Chọn nhanh sản phẩm (F3) */}
      {catalogModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/40 backdrop-blur-[2px]">
          <div className="w-full max-w-3xl bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-espresso-900">
                Chọn nhanh sản phẩm (F3)
              </h3>
              <button
                type="button"
                onClick={() => setCatalogModalOpen(false)}
                className="p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingProducts ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 overflow-y-auto pr-1">
                {allProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={p.totalStock <= 0}
                    onClick={() => {
                      addProductToActiveCart(p);
                      setCatalogModalOpen(false);
                      focusScanBar();
                    }}
                    className="text-left p-3.5 rounded-2xl bg-cream-50 hover:bg-amber-50 border border-cream-200 hover:border-amber-300 disabled:opacity-50 transition space-y-1.5 cursor-pointer"
                  >
                    <p className="text-[11px] font-mono text-espresso-500">
                      {p.sku}
                    </p>
                    <p className="text-xs font-bold text-espresso-900 line-clamp-2">
                      {p.name}
                    </p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-sm font-bold text-amber-700 tabular-nums">
                        {formatVnd(p.sellPrice)}
                      </span>
                      <span className="text-[11px] text-espresso-500">
                        Tồn: {p.totalStock}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal 3: Lịch sử đơn hàng gần đây */}
      {historyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/40 backdrop-blur-[2px]">
          <div className="w-full max-w-4xl bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-espresso-900">
                Đơn hàng gần đây tại chi nhánh
              </h3>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(false)}
                className="p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-cream-200 text-espresso-500">
                    <th className="py-2 pr-3 font-semibold">Mã đơn</th>
                    <th className="py-2 pr-3 font-semibold">Thời gian</th>
                    <th className="py-2 pr-3 font-semibold">Phương thức</th>
                    <th className="py-2 pr-3 font-semibold">Trạng thái</th>
                    <th className="py-2 pr-3 font-semibold text-right">
                      Tổng tiền
                    </th>
                    <th className="py-2 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-100">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-cream-50">
                      <td className="py-2.5 pr-3 font-mono font-bold text-espresso-900">
                        {o.orderCode}
                      </td>
                      <td className="py-2.5 pr-3 text-espresso-500">
                        {formatDateTime(o.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">
                        {o.paymentMethod}
                      </td>
                      <td className="py-2.5 pr-3">
                        {o.paymentStatus === "PAID" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-50 text-sage-700 font-semibold">
                            <CheckCircle2 className="w-3 h-3" /> Đã thanh toán
                          </span>
                        ) : o.paymentStatus === "CANCELLED" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-terracotta-50 text-terracotta-700 font-semibold">
                            Đã hủy
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-semibold">
                            <Clock className="w-3 h-3" /> Chờ thanh toán
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-bold tabular-nums">
                        {formatVnd(o.totalAmount)}
                      </td>
                      <td className="py-2.5 text-right space-x-1.5">
                        {o.paymentMethod === "VIETQR" &&
                          o.paymentStatus === "PENDING" && (
                            <button
                              type="button"
                              onClick={() => {
                                setHistoryModalOpen(false);
                                setQrPaidInfo(null);
                                setQrOrder({
                                  ...o,
                                  vietQrUrl:
                                    o.vietQrUrl ||
                                    `https://img.vietqr.io/image/MB-0901234567-compact2.png?amount=${Math.round(
                                      o.totalAmount,
                                    )}&addInfo=${encodeURIComponent(
                                      o.orderCode,
                                    )}&accountName=GOLDEN%20PETSHOP`,
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-700 font-semibold cursor-pointer"
                            >
                              Mở QR
                            </button>
                          )}
                        {o.paymentStatus === "PENDING" && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingAction({
                                  order: o,
                                  mode: "SWITCH_PAYMENT",
                                })
                              }
                              className="px-2 py-1 rounded-lg bg-sage-50 hover:bg-sage-100 text-sage-700 font-semibold cursor-pointer"
                            >
                              Thu khác
                            </button>
                            {(o.orderType ?? "RETAIL") === "RETAIL" && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingAction({
                                    order: o,
                                    mode: "CANCEL",
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-terracotta-50 hover:bg-terracotta-100 text-terracotta-700 font-semibold cursor-pointer"
                              >
                                Hủy
                              </button>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setHistoryModalOpen(false);
                            setReceiptModalData({ order: o });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold cursor-pointer"
                        >
                          <Printer className="w-3 h-3" /> Bill
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Đổi / Trả hàng (F8) */}
      <PosReturnModal
        open={returnModalOpen}
        onClose={() => {
          setReturnModalOpen(false);
          focusScanBar();
        }}
        recentOrders={orders}
        onReturnSuccess={() => {
          void fetchOrders();
          void api
            .get<ApiEnvelope<Product[]>>("/products")
            .then((res) => setAllProducts(unwrap(res.data)))
            .catch(() => {});
        }}
      />

      {/* Modal 5: VietQR Real-time */}
      {qrOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/40 backdrop-blur-[2px]">
          <div className="w-full max-w-md bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-5 relative">
            <button
              type="button"
              onClick={() => setQrOrder(null)}
              className="absolute right-4 top-4 p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-center space-y-1">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-700 text-xs font-semibold">
                <QrCode className="w-3.5 h-3.5" />
                Thanh toán VietQR Real-time
              </span>
              <h3 className="text-lg font-bold text-espresso-900 pt-1">
                Đơn{" "}
                <span className="font-mono text-amber-700">
                  {qrOrder.orderCode}
                </span>
              </h3>
              <p className="text-2xl font-bold text-espresso-900 tabular-nums">
                {formatVnd(qrOrder.totalAmount)}
              </p>
            </div>

            {qrOrder.paymentStatus === "PAID" ? (
              <div className="py-6 px-4 rounded-2xl bg-sage-50 border border-sage-600/20 text-center space-y-3">
                <CheckCircle2 className="w-12 h-12 text-sage-600 mx-auto" />
                <div>
                  <p className="text-lg font-bold text-sage-700">
                    Thanh toán thành công!
                  </p>
                  <p className="text-xs text-sage-700/80 mt-1">
                    Nhận xác nhận qua Socket{" "}
                    <span className="font-mono">pos:payment_success</span>
                  </p>
                </div>
                {qrPaidInfo && (
                  <p className="text-xs font-mono text-sage-700 bg-surface/80 rounded-xl p-2">
                    Mã GD: {qrPaidInfo.transactionId}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const paidOrder = qrOrder;
                      setQrOrder(null);
                      setReceiptModalData({ order: paidOrder });
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-sage-600 hover:bg-sage-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" /> In hóa đơn
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQrOrder(null);
                      focusScanBar();
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-surface border border-sage-600/30 text-sage-700 font-semibold text-xs cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="bg-cream-50 border border-cream-200 rounded-2xl p-4 flex flex-col items-center">
                  {qrOrder.vietQrUrl && (
                    <img
                      src={qrOrder.vietQrUrl}
                      alt={`VietQR ${qrOrder.orderCode}`}
                      className="w-56 h-56 object-contain rounded-xl bg-white p-2 border border-cream-200"
                    />
                  )}
                  <div className="flex items-center gap-2 text-xs text-amber-700 font-semibold mt-3">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Đang chờ ngân hàng báo có...
                  </div>
                </div>

                <button
                  type="button"
                  disabled={simulatingWebhook}
                  onClick={handleSimulateWebhook}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white font-semibold text-xs transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  {simulatingWebhook ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  Giả lập Webhook VietQR (Test Real-time)
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal 6: Phiếu In Hóa đơn 80mm */}
      <ReceiptModal
        order={receiptModalData?.order ?? null}
        branchName={user?.branch.name || "Golden Petshop"}
        cashGiven={receiptModalData?.cashGiven}
        onClose={() => {
          setReceiptModalData(null);
          focusScanBar();
        }}
      />
      <PendingOrderActionModal
        order={pendingAction?.order ?? null}
        mode={pendingAction?.mode ?? null}
        onClose={() => setPendingAction(null)}
        onSuccess={async (updated, mode) => {
          setPendingAction(null);
          await Promise.all([fetchOrders(), fetchProducts()]);
          if (mode === "SWITCH_PAYMENT") {
            setHistoryModalOpen(false);
            setReceiptModalData({ order: updated });
          }
        }}
      />
    </div>
  );
}
