import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Banknote,
  QrCode,
  CheckCircle2,
  Loader2,
  PackageOpen,
  Clock,
  Sparkles,
  Truck,
  X,
  Receipt,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import {
  daysUntilExpiry,
  formatDate,
  formatDateTime,
  formatVnd,
} from "@/lib/format";
import { useSocket } from "@/contexts/SocketContext";
import { useToast } from "@/components/ui/Toast";
import type { Order, PaymentMethod, Product } from "@/types";

interface CartItem {
  product: Product;
  quantity: number;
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

export function PosPage() {
  const { socket } = useSocket();
  const toast = useToast();

  // Danh sách sản phẩm & tìm kiếm
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");

  // Giỏ hàng & Thanh toán
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("VIETQR");
  const [shippingFee, setShippingFee] = useState<string>("0");
  const [shippingProvider, setShippingProvider] = useState<string>("");
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Đơn hàng gần đây
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);

  // Modal VietQR Real-time
  const [qrOrder, setQrOrder] = useState<Order | null>(null);
  const [qrPaidInfo, setQrPaidInfo] = useState<{
    transactionId: string;
    paidAt: string;
  } | null>(null);
  const [simulatingWebhook, setSimulatingWebhook] = useState(false);

  const fetchProducts = useCallback(
    async (q = "") => {
      setLoadingProducts(true);
      try {
        const { data } = await api.get<ApiEnvelope<Product[]>>("/products", {
          params: q.trim() ? { q: q.trim() } : undefined,
        });
        setProducts(unwrap(data));
      } catch (err) {
        toast.error("Không tải được danh sách sản phẩm", getErrorMessage(err));
      } finally {
        setLoadingProducts(false);
      }
    },
    [toast],
  );

  const fetchOrders = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const { data } = await api.get<ApiEnvelope<Order[]>>("/pos/orders");
      setOrders(unwrap(data));
    } catch (err) {
      toast.error("Không tải được đơn hàng gần đây", getErrorMessage(err));
    } finally {
      setLoadingOrders(false);
    }
  }, [toast]);

  // Load ban đầu
  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // Debounce tìm kiếm sản phẩm server-side (hỗ trợ không dấu, SKU, barcode)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchProducts(searchTerm);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchTerm, fetchProducts]);

  // Lắng nghe Socket pos:payment_success để cập nhật Modal VietQR & danh sách đơn tức thì
  useEffect(() => {
    if (!socket) return;

    const handlePaymentSuccess = (payload: VietQrPaymentSuccessEvent) => {
      setOrders((prev) =>
        prev.map((o) =>
          o.orderCode === payload.orderCode
            ? { ...o, paymentStatus: "PAID" }
            : o,
        ),
      );

      setQrOrder((current) => {
        if (current && current.orderCode === payload.orderCode) {
          setQrPaidInfo({
            transactionId: payload.transactionId,
            paidAt: payload.paidAt,
          });
          return { ...current, paymentStatus: "PAID" };
        }
        return current;
      });
    };

    socket.on("pos:payment_success", handlePaymentSuccess);
    return () => {
      socket.off("pos:payment_success", handlePaymentSuccess);
    };
  }, [socket]);

  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category).filter(Boolean));
    return ["ALL", ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === "ALL") return products;
    return products.filter((p) => p.category === selectedCategory);
  }, [products, selectedCategory]);

  const addToCart = useCallback(
    (product: Product) => {
      if (product.totalStock <= 0) {
        toast.warning("Sản phẩm đã hết hàng tại chi nhánh");
        return;
      }

      setCart((prev) => {
        const existing = prev.find((c) => c.product.id === product.id);
        if (existing) {
          if (existing.quantity >= product.totalStock) {
            toast.warning(
              `Tối đa tồn kho`,
              `${product.name} chỉ còn ${product.totalStock} ${product.unit}`,
            );
            return prev;
          }
          return prev.map((c) =>
            c.product.id === product.id
              ? { ...c, quantity: c.quantity + 1 }
              : c,
          );
        }
        return [...prev, { product, quantity: 1 }];
      });
    },
    [toast],
  );

  const updateCartQty = (productId: string, nextQty: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.product.id !== productId) return c;
          if (nextQty <= 0) return null;
          const clamped = Math.min(nextQty, c.product.totalStock);
          if (nextQty > c.product.totalStock) {
            toast.warning(
              `Vượt tồn kho`,
              `Chỉ còn ${c.product.totalStock} ${c.product.unit}`,
            );
          }
          return { ...c, quantity: clamped };
        })
        .filter((item): item is CartItem => item !== null),
    );
  };

  // Hỗ trợ bấm Enter khi quét Barcode / nhập chính xác SKU
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || !searchTerm.trim()) return;
    const kw = searchTerm.trim().toLowerCase();
    const exactMatch = products.find(
      (p) => p.barcode?.toLowerCase() === kw || p.sku.toLowerCase() === kw,
    );
    const target =
      exactMatch ||
      (filteredProducts.length === 1 ? filteredProducts[0] : null);
    if (target) {
      e.preventDefault();
      addToCart(target);
      setSearchTerm("");
    }
  };

  const subtotal = useMemo(
    () =>
      cart.reduce(
        (sum, item) => sum + item.product.sellPrice * item.quantity,
        0,
      ),
    [cart],
  );

  const parsedShippingFee = Math.max(0, Number(shippingFee) || 0);
  const grandTotal = subtotal + parsedShippingFee;

  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast.warning("Giỏ hàng đang trống");
      return;
    }

    setSubmittingOrder(true);
    try {
      const payload = {
        items: cart.map((c) => ({
          productId: c.product.id,
          quantity: c.quantity,
        })),
        paymentMethod,
        shippingFee: parsedShippingFee,
        ...(shippingProvider.trim()
          ? { shippingProvider: shippingProvider.trim() }
          : {}),
      };

      const { data } = await api.post<ApiEnvelope<Order>>(
        "/pos/orders",
        payload,
      );
      const createdOrder = unwrap(data);

      // Xóa giỏ & cập nhật tồn kho + đơn hàng
      setCart([]);
      setShippingFee("0");
      setShippingProvider("");
      await Promise.all([fetchProducts(searchTerm), fetchOrders()]);

      if (createdOrder.paymentMethod === "VIETQR") {
        setQrPaidInfo(null);
        setQrOrder(createdOrder);
        toast.info(
          `Đã tạo đơn ${createdOrder.orderCode}`,
          "Đang chờ khách quét mã VietQR...",
        );
      } else {
        toast.success(
          `Thanh toán tiền mặt thành công`,
          `Đơn ${createdOrder.orderCode} • ${formatVnd(createdOrder.totalAmount)}`,
        );
      }
    } catch (err) {
      toast.error("Tạo đơn hàng thất bại", getErrorMessage(err));
    } finally {
      setSubmittingOrder(false);
    }
  };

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
        {
          headers: {
            "x-webhook-secret": WEBHOOK_SECRET,
          },
        },
      );
      // Trạng thái PAID sẽ được cập nhật qua Socket 'pos:payment_success'
    } catch (err) {
      toast.error("Giả lập Webhook thất bại", getErrorMessage(err));
    } finally {
      setSimulatingWebhook(false);
    }
  };

  const openQrFromHistory = (order: Order) => {
    const fallbackQrUrl = `https://img.vietqr.io/image/MB-0901234567-compact2.png?amount=${Math.round(
      order.totalAmount,
    )}&addInfo=${encodeURIComponent(order.orderCode)}&accountName=${encodeURIComponent(
      "GOLDEN PETSHOP",
    )}`;
    setQrPaidInfo(null);
    setQrOrder({
      ...order,
      vietQrUrl: order.vietQrUrl || fallbackQrUrl,
    });
  };

  return (
    <div className="space-y-6">
      {/* Khu vực POS chính: Sản phẩm (trái) + Giỏ hàng (phải) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Cột trái: Tìm kiếm & Danh sách sản phẩm */}
        <div className="xl:col-span-7 2xl:col-span-8 space-y-4">
          <div className="bg-surface border border-cream-200 rounded-2xl p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-espresso-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Tìm tên không dấu (VD: hat canin), mã SKU hoặc quét Barcode + Enter..."
                className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-espresso-400 hover:text-espresso-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Category filter */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold transition border cursor-pointer ${
                    selectedCategory === cat
                      ? "bg-amber-500 text-white border-amber-500"
                      : "bg-cream-50 text-espresso-700 border-cream-200 hover:bg-cream-100"
                  }`}
                >
                  {cat === "ALL" ? "Tất cả sản phẩm" : cat}
                </button>
              ))}
            </div>
          </div>

          {/* Grid sản phẩm */}
          {loadingProducts ? (
            <div className="bg-surface border border-cream-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-espresso-500">
              <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
              <span className="text-sm">Đang tải sản phẩm chi nhánh...</span>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="bg-surface border border-cream-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-2 text-espresso-500">
              <PackageOpen className="w-8 h-8 text-espresso-400" />
              <span className="text-sm font-medium">
                Không tìm thấy sản phẩm phù hợp
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredProducts.map((product) => {
                const nearestBatch = product.batches[0];
                const expiryDays = daysUntilExpiry(nearestBatch?.expiryDate);
                const isNearExpiry = expiryDays !== null && expiryDays <= 30;
                const inCart = cart.find((c) => c.product.id === product.id);
                const outOfStock = product.totalStock <= 0;

                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={outOfStock}
                    onClick={() => addToCart(product)}
                    className={`text-left p-4 rounded-2xl border transition flex flex-col justify-between gap-3 ${
                      outOfStock
                        ? "bg-cream-100/70 border-cream-200 opacity-60 cursor-not-allowed"
                        : inCart
                          ? "bg-amber-50/70 border-amber-400 shadow-xs cursor-pointer"
                          : "bg-surface border-cream-200 hover:border-amber-300 hover:bg-amber-50/30 cursor-pointer"
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-cream-100 text-espresso-700">
                          {product.sku}
                        </span>
                        {inCart && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-bold tabular-nums">
                            x{inCart.quantity}
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm font-bold text-espresso-900 line-clamp-2 leading-snug">
                        {product.name}
                      </h3>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[11px] text-espresso-500">
                          {product.category}
                        </span>
                        {isNearExpiry && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-700 text-[10px] font-semibold">
                            FEFO: HSD {formatDate(nearestBatch.expiryDate)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-cream-200 flex items-end justify-between gap-2">
                      <div>
                        <p className="text-base font-bold text-amber-700 tabular-nums">
                          {formatVnd(product.sellPrice)}
                        </p>
                        <p className="text-[11px] text-espresso-500">
                          / {product.unit}
                        </p>
                      </div>

                      <span
                        className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded-lg ${
                          outOfStock
                            ? "bg-terracotta-50 text-terracotta-700"
                            : "bg-sage-50 text-sage-700"
                        }`}
                      >
                        {outOfStock ? "Hết hàng" : `Tồn: ${product.totalStock}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Cột phải: Giỏ hàng & Thanh toán */}
        <div className="xl:col-span-5 2xl:col-span-4 bg-surface border border-cream-200 rounded-2xl p-5 space-y-4 sticky top-20">
          <div className="flex items-center justify-between pb-3 border-b border-cream-200">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-amber-600" />
              <h2 className="text-base font-bold text-espresso-900">
                Hóa đơn hiện tại
              </h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs font-semibold text-terracotta-600 hover:underline cursor-pointer"
              >
                Xóa giỏ
              </button>
            )}
          </div>

          {/* Danh sách món trong giỏ */}
          {cart.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <ShoppingCart className="w-8 h-8 text-cream-300 mx-auto" />
              <p className="text-sm font-medium text-espresso-500">
                Chưa có sản phẩm nào trong giỏ
              </p>
              <p className="text-xs text-espresso-400">
                Chọn sản phẩm bên trái hoặc quét Barcode để thêm
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {cart.map(({ product, quantity }) => (
                <div
                  key={product.id}
                  className="p-3 rounded-xl bg-cream-50 border border-cream-200 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-espresso-900 truncate">
                      {product.name}
                    </p>
                    <p className="text-[11px] text-espresso-500 tabular-nums mt-0.5">
                      {formatVnd(product.sellPrice)} × {quantity} ={" "}
                      <span className="font-semibold text-espresso-900">
                        {formatVnd(product.sellPrice * quantity)}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateCartQty(product.id, quantity - 1)}
                      className="w-7 h-7 rounded-lg bg-surface border border-cream-200 hover:bg-cream-200 flex items-center justify-center text-espresso-700 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center text-xs font-bold tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(product.id, quantity + 1)}
                      className="w-7 h-7 rounded-lg bg-surface border border-cream-200 hover:bg-cream-200 flex items-center justify-center text-espresso-700 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateCartQty(product.id, 0)}
                      className="w-7 h-7 rounded-lg text-espresso-400 hover:text-terracotta-600 flex items-center justify-center cursor-pointer ml-0.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Giao hàng (tùy chọn) */}
          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-cream-200">
            <div>
              <label className="block text-[11px] font-semibold text-espresso-500 mb-1">
                Phí ship (VNĐ)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={shippingFee}
                onChange={(e) => setShippingFee(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 tabular-nums focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-espresso-500 mb-1 flex items-center gap-1">
                <Truck className="w-3 h-3" /> ĐV vận chuyển
              </label>
              <input
                type="text"
                value={shippingProvider}
                onChange={(e) => setShippingProvider(e.target.value)}
                placeholder="Grab / Tự giao..."
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          {/* Phương thức thanh toán */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-espresso-500">
              Phương thức thanh toán
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPaymentMethod("VIETQR")}
                className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
                  paymentMethod === "VIETQR"
                    ? "bg-amber-50 border-amber-500 text-amber-700"
                    : "bg-cream-50 border-cream-200 text-espresso-700 hover:bg-cream-100"
                }`}
              >
                <QrCode className="w-4 h-4" />
                VietQR Bank
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod("CASH")}
                className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
                  paymentMethod === "CASH"
                    ? "bg-amber-50 border-amber-500 text-amber-700"
                    : "bg-cream-50 border-cream-200 text-espresso-700 hover:bg-cream-100"
                }`}
              >
                <Banknote className="w-4 h-4" />
                Tiền mặt
              </button>
            </div>
          </div>

          {/* Tổng cộng & Nút Thanh toán */}
          <div className="pt-3 border-t border-cream-200 space-y-2">
            <div className="flex justify-between text-xs text-espresso-500">
              <span>
                Tạm tính ({cart.reduce((s, c) => s + c.quantity, 0)} món)
              </span>
              <span className="tabular-nums font-medium">
                {formatVnd(subtotal)}
              </span>
            </div>
            {parsedShippingFee > 0 && (
              <div className="flex justify-between text-xs text-espresso-500">
                <span>Phí giao hàng</span>
                <span className="tabular-nums font-medium">
                  {formatVnd(parsedShippingFee)}
                </span>
              </div>
            )}
            <div className="flex justify-between items-baseline pt-1">
              <span className="text-sm font-bold text-espresso-900">
                Tổng thanh toán
              </span>
              <span className="text-xl font-bold text-amber-700 tabular-nums">
                {formatVnd(grandTotal)}
              </span>
            </div>

            <button
              type="button"
              disabled={cart.length === 0 || submittingOrder}
              onClick={handleCheckout}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer"
            >
              {submittingOrder && <Loader2 className="w-4 h-4 animate-spin" />}
              {paymentMethod === "VIETQR"
                ? "Tạo đơn & Hiện mã VietQR"
                : "Xác nhận thu tiền mặt"}
            </button>
          </div>
        </div>
      </div>

      {/* Lịch sử đơn hàng gần đây */}
      <div className="bg-surface border border-cream-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-amber-600" />
            <h2 className="text-base font-bold text-espresso-900">
              Đơn hàng gần đây tại chi nhánh
            </h2>
          </div>
          <button
            type="button"
            onClick={fetchOrders}
            className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer"
          >
            Làm mới
          </button>
        </div>

        {loadingOrders ? (
          <div className="py-6 text-center text-xs text-espresso-500">
            Đang tải lịch sử đơn hàng...
          </div>
        ) : orders.length === 0 ? (
          <div className="py-6 text-center text-xs text-espresso-500">
            Chưa có đơn hàng nào
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-cream-200 text-espresso-500">
                  <th className="py-2.5 pr-4 font-semibold">Mã đơn</th>
                  <th className="py-2.5 pr-4 font-semibold">Thời gian</th>
                  <th className="py-2.5 pr-4 font-semibold">Thu ngân</th>
                  <th className="py-2.5 pr-4 font-semibold">Phương thức</th>
                  <th className="py-2.5 pr-4 font-semibold">Trạng thái</th>
                  <th className="py-2.5 pr-4 font-semibold text-right">
                    Tổng tiền
                  </th>
                  <th className="py-2.5 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-100">
                {orders.slice(0, 12).map((order) => (
                  <tr key={order.id} className="hover:bg-cream-50/70">
                    <td className="py-2.5 pr-4 font-mono font-semibold text-espresso-900">
                      {order.orderCode}
                    </td>
                    <td className="py-2.5 pr-4 text-espresso-500 whitespace-nowrap">
                      {formatDateTime(order.createdAt)}
                    </td>
                    <td className="py-2.5 pr-4 text-espresso-700">
                      {order.staff?.fullName || "—"}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="px-2 py-0.5 rounded-md bg-cream-100 text-espresso-700 font-semibold">
                        {order.paymentMethod}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4">
                      {order.paymentStatus === "PAID" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-50 text-sage-700 font-semibold">
                          <CheckCircle2 className="w-3 h-3" /> Đã thanh toán
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-semibold">
                          <Clock className="w-3 h-3" /> Chờ thanh toán
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-bold text-espresso-900 tabular-nums">
                      {formatVnd(order.totalAmount)}
                    </td>
                    <td className="py-2.5 text-right">
                      {order.paymentMethod === "VIETQR" &&
                        order.paymentStatus === "PENDING" && (
                          <button
                            type="button"
                            onClick={() => openQrFromHistory(order)}
                            className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-700 font-semibold cursor-pointer"
                          >
                            Mở QR
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Thanh toán VietQR Real-time */}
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
                Đơn hàng{" "}
                <span className="font-mono text-amber-700">
                  {qrOrder.orderCode}
                </span>
              </h3>
              <p className="text-2xl font-bold text-espresso-900 tabular-nums">
                {formatVnd(qrOrder.totalAmount)}
              </p>
            </div>

            {qrOrder.paymentStatus === "PAID" ? (
              <div className="py-8 px-4 rounded-2xl bg-sage-50 border border-sage-600/20 text-center space-y-3">
                <CheckCircle2 className="w-14 h-14 text-sage-600 mx-auto" />
                <div>
                  <p className="text-lg font-bold text-sage-700">
                    Thanh toán thành công!
                  </p>
                  <p className="text-xs text-sage-700/80 mt-1">
                    Đã nhận tín hiệu từ Socket.io{" "}
                    <span className="font-mono">pos:payment_success</span>
                  </p>
                </div>
                {qrPaidInfo && (
                  <div className="text-xs font-mono text-sage-700 bg-surface/80 rounded-xl p-2.5 border border-sage-600/15">
                    Mã GD: {qrPaidInfo.transactionId}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setQrOrder(null)}
                  className="w-full py-2.5 rounded-xl bg-sage-600 hover:bg-sage-700 text-white font-semibold text-sm cursor-pointer"
                >
                  Hoàn tất & Đóng
                </button>
              </div>
            ) : (
              <>
                <div className="bg-cream-50 border border-cream-200 rounded-2xl p-4 flex flex-col items-center">
                  {qrOrder.vietQrUrl ? (
                    <img
                      src={qrOrder.vietQrUrl}
                      alt={`VietQR ${qrOrder.orderCode}`}
                      className="w-60 h-60 object-contain rounded-xl bg-white p-2 border border-cream-200"
                    />
                  ) : null}
                  <div className="flex items-center gap-2 text-xs text-amber-700 font-semibold mt-3">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Đang chờ ngân hàng báo có qua Webhook...
                  </div>
                </div>

                {/* Nút Giả lập Webhook để test Demo ngay trên UI */}
                <div className="pt-2 border-t border-cream-200 space-y-2">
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
                    Giả lập Webhook VietQR (Test Real-time ngay)
                  </button>
                  <p className="text-[11px] text-center text-espresso-400">
                    Bấm nút trên để gọi{" "}
                    <span className="font-mono">/api/pos/vietqr-webhook</span>{" "}
                    và nhận Socket tức thì.
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
