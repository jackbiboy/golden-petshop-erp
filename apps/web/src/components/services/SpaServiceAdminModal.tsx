import { useEffect, useState } from "react";
import { Plus, Sparkles, Trash2, X } from "lucide-react";
import { api, unwrap } from "@/lib/api";

export interface SpaTierForm {
  species: "DOG" | "CAT" | "ALL" | "OTHER";
  minWeight: number;
  maxWeight: number;
  price: number;
}

export interface SpaServiceAdminData {
  id: string;
  name: string;
  description?: string | null;
  durationMins?: number;
  durationMinutes?: number;
  isActive?: boolean;
  tiers?: SpaTierForm[];
}

interface Props {
  open: boolean;
  editingService: SpaServiceAdminData | null;
  onNotify: (type: "ok" | "err", text: string) => void;
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_TIER: SpaTierForm = {
  species: "DOG",
  minWeight: 0,
  maxWeight: 5,
  price: 150000,
};

export function SpaServiceAdminModal({
  open,
  editingService,
  onNotify,
  onClose,
  onSaved,
}: Props) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [durationMins, setDurationMins] = useState(60);
  const [isActive, setIsActive] = useState(true);
  const [tiers, setTiers] = useState<SpaTierForm[]>([{ ...DEFAULT_TIER }]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingService) {
      setName(editingService.name);
      setDescription(editingService.description ?? "");
      setDurationMins(
        editingService.durationMins ?? editingService.durationMinutes ?? 60,
      );
      setIsActive(editingService.isActive ?? true);
      setTiers(
        editingService.tiers && editingService.tiers.length > 0
          ? editingService.tiers.map((t) => ({ ...t }))
          : [{ ...DEFAULT_TIER }],
      );
    } else {
      setName("");
      setDescription("");
      setDurationMins(60);
      setIsActive(true);
      setTiers([
        { species: "DOG", minWeight: 0, maxWeight: 5, price: 150000 },
        { species: "DOG", minWeight: 5, maxWeight: 15, price: 220000 },
        { species: "CAT", minWeight: 0, maxWeight: 10, price: 180000 },
      ]);
    }
  }, [open, editingService]);

  if (!open) return null;

  const updateTier = <K extends keyof SpaTierForm>(
    index: number,
    field: K,
    value: SpaTierForm[K],
  ) => {
    setTiers((prev) =>
      prev.map((t, idx) => (idx === index ? { ...t, [field]: value } : t)),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotify("err", "Vui lòng nhập tên dịch vụ.");
      return;
    }
    if (tiers.some((t) => t.minWeight >= t.maxWeight)) {
      onNotify("err", "Cân nặng từ phải nhỏ hơn cân nặng đến.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        durationMins: Number(durationMins),
        durationMinutes: Number(durationMins),
        isActive,
        tiers: tiers.map((t) => ({
          species: t.species === "ALL" ? "DOG" : t.species,
          minWeight: Number(t.minWeight),
          maxWeight: Number(t.maxWeight),
          price: Number(t.price),
        })),
      };

      if (editingService) {
        await unwrap(api.patch(`/spa/services/${editingService.id}`, payload));
        onNotify("ok", "Đã cập nhật dịch vụ Spa!");
      } else {
        await unwrap(api.post("/spa/services", payload));
        onNotify("ok", "Đã tạo dịch vụ Spa mới!");
      }
      onSaved();
      onClose();
    } catch (err) {
      onNotify(
        "err",
        err instanceof Error ? err.message : "Không thể lưu dịch vụ Spa.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-[#E6DEC8] pb-3">
          <div className="flex items-center gap-2 text-[#2C241B]">
            <Sparkles className="h-5 w-5 text-[#D98218]" />
            <h3 className="text-lg font-bold">
              {editingService
                ? "Chỉnh sửa dịch vụ Spa"
                : "Thêm dịch vụ Spa mới"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#7A6A58] hover:bg-[#FBF7EE] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
                Tên dịch vụ *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Tắm gội + Cắt tỉa tạo kiểu"
                className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm text-[#2C241B] focus:border-[#D98218] focus:outline-none"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
                Thời lượng (phút)
              </label>
              <input
                type="number"
                min={15}
                step={15}
                value={durationMins}
                onChange={(e) => setDurationMins(Number(e.target.value))}
                className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm text-[#2C241B] focus:border-[#D98218] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
              Mô tả quy trình (tùy chọn)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Vệ sinh tai, cắt mài móng, tắm 2 nước, sấy tạo phồng..."
              className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm text-[#2C241B] focus:border-[#D98218] focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-[#5C4E41]">
                Bảng giá theo Loài & Cân nặng (kg)
              </span>
              <button
                type="button"
                onClick={() =>
                  setTiers((prev) => [...prev, { ...DEFAULT_TIER }])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#166534] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Thêm bậc giá
              </button>
            </div>

            <div className="space-y-2">
              {tiers.map((tier, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-center gap-2 rounded-lg border border-[#E6DEC8] bg-white p-2"
                >
                  <select
                    value={tier.species}
                    onChange={(e) =>
                      updateTier(
                        idx,
                        "species",
                        e.target.value as SpaTierForm["species"],
                      )
                    }
                    className="col-span-3 rounded-lg border border-[#E6DEC8] px-2 py-1.5 text-xs font-medium"
                  >
                    <option value="DOG">Chó (DOG)</option>
                    <option value="CAT">Mèo (CAT)</option>
                    <option value="OTHER">Khác</option>
                  </select>

                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={tier.minWeight}
                    onChange={(e) =>
                      updateTier(idx, "minWeight", Number(e.target.value))
                    }
                    className="col-span-2 rounded-lg border border-[#E6DEC8] px-2 py-1.5 text-xs"
                  />

                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={tier.maxWeight}
                    onChange={(e) =>
                      updateTier(idx, "maxWeight", Number(e.target.value))
                    }
                    className="col-span-2 rounded-lg border border-[#E6DEC8] px-2 py-1.5 text-xs"
                  />

                  <input
                    type="number"
                    step="10000"
                    min="0"
                    value={tier.price}
                    onChange={(e) =>
                      updateTier(idx, "price", Number(e.target.value))
                    }
                    className="col-span-4 rounded-lg border border-[#E6DEC8] px-2 py-1.5 text-xs font-semibold text-[#14532D]"
                  />

                  <button
                    type="button"
                    disabled={tiers.length <= 1}
                    onClick={() =>
                      setTiers((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="col-span-1 flex justify-center text-red-500 hover:text-red-700 disabled:opacity-30 cursor-pointer"
                    title="Xóa bậc giá"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {editingService && (
            <label className="flex items-center gap-2 text-sm text-[#2C241B] cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded accent-[#14532D]"
              />
              Đang mở bán dịch vụ này
            </label>
          )}

          <div className="flex justify-end gap-2 border-t border-[#E6DEC8] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#E6DEC8] px-4 py-2 text-sm font-medium text-[#5C4E41] hover:bg-[#FBF7EE] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#D98218] px-5 py-2 text-sm font-semibold text-white hover:bg-[#B86B11] disabled:opacity-60 cursor-pointer"
            >
              {saving
                ? "Đang lưu..."
                : editingService
                  ? "Cập nhật dịch vụ"
                  : "Tạo dịch vụ"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
