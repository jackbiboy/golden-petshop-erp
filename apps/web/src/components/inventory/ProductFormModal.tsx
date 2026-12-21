import { useEffect, useState, type FormEvent } from "react";
import { Loader2, PackagePlus, Save, X } from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";
import type { Product } from "@/types";

interface ProductFormModalProps {
  open: boolean;
  editingProduct: Product | null;
  parentCandidates: Product[];
  onClose: () => void;
  onSaved: () => void;
}

export function ProductFormModal({
  open,
  editingProduct,
  parentCandidates,
  onClose,
  onSaved,
}: ProductFormModalProps) {
  const toast = useToast();

  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Thức ăn hạt");
  const [unit, setUnit] = useState("Túi");
  const [costPrice, setCostPrice] = useState("0");
  const [sellPrice, setSellPrice] = useState("0");
  const [minStock, setMinStock] = useState("5");
  const [parentId, setParentId] = useState("");
  const [conversionRate, setConversionRate] = useState("1");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setSku(editingProduct.sku);
      setBarcode(editingProduct.barcode ?? "");
      setName(editingProduct.name);
      setCategory(editingProduct.category);
      setUnit(editingProduct.unit);
      setCostPrice(String(editingProduct.costPrice ?? 0));
      setSellPrice(String(editingProduct.sellPrice));
      setMinStock(String(editingProduct.minStock ?? 5));
      setParentId(editingProduct.parentId ?? "");
      setConversionRate(String(editingProduct.conversionRate ?? 1));
    } else {
      setSku("");
      setBarcode("");
      setName("");
      setCategory("Thức ăn hạt");
      setUnit("Túi");
      setCostPrice("0");
      setSellPrice("0");
      setMinStock("5");
      setParentId("");
      setConversionRate("1");
    }
  }, [open, editingProduct]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        sku: sku.trim().toUpperCase(),
        barcode: barcode.trim() || null,
        name: name.trim(),
        category: category.trim(),
        unit: unit.trim(),
        costPrice: Math.max(0, Number(costPrice) || 0),
        sellPrice: Math.max(0, Number(sellPrice) || 0),
        minStock: Math.max(0, Math.floor(Number(minStock) || 0)),
        parentId: parentId || null,
        conversionRate: Math.max(1, Math.floor(Number(conversionRate) || 1)),
      };

      if (editingProduct) {
        const { data } = await api.patch<ApiEnvelope<Product>>(
          `/products/${editingProduct.id}`,
          payload,
        );
        const updated = unwrap(data);
        toast.success(`Đã cập nhật ${updated.sku}`, updated.name);
      } else {
        const { data } = await api.post<ApiEnvelope<Product>>(
          "/products",
          payload,
        );
        const created = unwrap(data);
        toast.success(`Đã tạo SKU ${created.sku}`, created.name);
      }

      onSaved();
      onClose();
    } catch (err) {
      toast.error(
        editingProduct ? "Cập nhật sản phẩm thất bại" : "Tạo sản phẩm thất bại",
        getErrorMessage(err),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/45 backdrop-blur-[2px]">
      <div className="w-full max-w-xl bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-4 relative max-h-[90vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
            <PackagePlus className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-espresso-900">
              {editingProduct
                ? "Chỉnh sửa Sản phẩm (SKU)"
                : "Tạo Sản phẩm (SKU) mới"}
            </h3>
            <p className="text-xs text-espresso-500">
              Chỉ ADMIN / MANAGER • Thay đổi giá vốn/bán được ghi vào AuditLog
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Mã SKU (*)
              </label>
              <input
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="VD: RC-POODLE-1KG"
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-mono uppercase focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Mã vạch (Barcode)
              </label>
              <input
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="VD: 8930000123456"
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-mono focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-espresso-700 mb-1">
              Tên sản phẩm (*)
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: Hạt Royal Canin Poodle Adult 1.5kg"
              className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Nhóm hàng (*)
              </label>
              <input
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Thức ăn hạt / Phụ kiện / Thuốc"
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Đơn vị tính (*)
              </label>
              <input
                type="text"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="Bao / Túi / Hộp / Chai"
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Định mức tồn tối thiểu
              </label>
              <input
                type="number"
                min={0}
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 tabular-nums focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Giá vốn mặc định (VNĐ) (*)
              </label>
              <input
                type="number"
                min={0}
                required
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-bold tabular-nums focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Giá bán lẻ (VNĐ) (*)
              </label>
              <input
                type="number"
                min={0}
                required
                value={sellPrice}
                onChange={(e) => setSellPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-bold text-amber-700 tabular-nums focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-cream-50 border border-cream-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Liên kết Bao lớn (nếu là túi chiết)
              </label>
              <select
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-surface border border-cream-200 focus:outline-none focus:border-amber-500"
              >
                <option value="">Không liên kết</option>
                {parentCandidates
                  .filter((p) => p.id !== editingProduct?.id && !p.parentId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-espresso-700 mb-1">
                Tỷ lệ xả bao (1 bao → N túi)
              </label>
              <input
                type="number"
                min={1}
                value={conversionRate}
                onChange={(e) => setConversionRate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-surface border border-cream-200 tabular-nums focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {editingProduct ? "Lưu thay đổi" : "Tạo Sản phẩm"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
