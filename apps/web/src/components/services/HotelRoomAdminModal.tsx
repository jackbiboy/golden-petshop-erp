import { useEffect, useState } from "react";
import { BedDouble, X } from "lucide-react";
import { api, unwrap } from "@/lib/api";
import type { BranchItem } from "@/types/services";

export type HotelRoomType =
  | "STANDARD_DOG"
  | "VIP_DOG"
  | "STANDARD_CAT"
  | "VIP_CAT";

export interface HotelRoomFormData {
  id: string;
  branchId: string;
  code?: string;
  name: string;
  type?: HotelRoomType;
  species?: string;
  maxWeight?: number;
  pricePerNight: number;
  isActive?: boolean;
}

interface Props {
  open: boolean;
  branches: BranchItem[];
  defaultBranchId?: string;
  editingRoom: HotelRoomFormData | null;
  onNotify: (type: "ok" | "err", text: string) => void;
  onClose: () => void;
  onSaved: () => void;
}

const ROOM_TYPE_LABELS: Record<HotelRoomType, string> = {
  STANDARD_DOG: "Phòng Tiêu chuẩn (Chó)",
  VIP_DOG: "Phòng VIP Cabin (Chó)",
  STANDARD_CAT: "Phòng Tiêu chuẩn (Mèo)",
  VIP_CAT: "Phòng Condo VIP (Mèo)",
};

export function HotelRoomAdminModal({
  open,
  branches,
  defaultBranchId,
  editingRoom,
  onNotify,
  onClose,
  onSaved,
}: Props) {
  const [branchId, setBranchId] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<HotelRoomType>("STANDARD_DOG");
  const [species, setSpecies] = useState("DOG");
  const [maxWeight, setMaxWeight] = useState(15);
  const [pricePerNight, setPricePerNight] = useState(200000);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingRoom) {
      setBranchId(editingRoom.branchId);
      setCode(editingRoom.code ?? "");
      setName(editingRoom.name);
      setType(
        editingRoom.type ??
          (editingRoom.species === "CAT" ? "STANDARD_CAT" : "STANDARD_DOG"),
      );
      setSpecies(editingRoom.species ?? "DOG");
      setMaxWeight(editingRoom.maxWeight ?? 15);
      setPricePerNight(editingRoom.pricePerNight);
      setIsActive(editingRoom.isActive ?? true);
    } else {
      setBranchId(
        defaultBranchId && defaultBranchId !== "ALL"
          ? defaultBranchId
          : (branches[0]?.id ?? ""),
      );
      setCode("");
      setName("");
      setType("STANDARD_DOG");
      setSpecies("DOG");
      setMaxWeight(15);
      setPricePerNight(200000);
      setIsActive(true);
    }
  }, [open, editingRoom, branches, defaultBranchId]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotify("err", "Vui lòng nhập tên phòng.");
      return;
    }
    setSaving(true);
    try {
      if (editingRoom) {
        await unwrap(
          api.patch(`/hotel/rooms/${editingRoom.id}`, {
            name: name.trim(),
            type,
            pricePerNight: Number(pricePerNight),
            isActive,
          }),
        );
        onNotify("ok", "Đã cập nhật thông tin phòng!");
      } else {
        await unwrap(
          api.post("/hotel/rooms", {
            branchId,
            code: code.trim() || undefined,
            name: name.trim(),
            type,
            species,
            maxWeight: Number(maxWeight),
            pricePerNight: Number(pricePerNight),
          }),
        );
        onNotify("ok", "Đã thêm phòng Hotel mới!");
      }
      onSaved();
      onClose();
    } catch (err) {
      onNotify(
        "err",
        err instanceof Error ? err.message : "Không thể lưu phòng.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-[#E6DEC8] pb-3">
          <div className="flex items-center gap-2 text-[#2C241B]">
            <BedDouble className="h-5 w-5 text-[#14532D]" />
            <h3 className="text-lg font-bold">
              {editingRoom ? "Chỉnh sửa phòng Hotel" : "Thêm phòng Hotel mới"}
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

        <form onSubmit={handleSubmit} className="space-y-3.5 text-sm">
          {!editingRoom && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
                  Chi nhánh
                </label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm"
                  required
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
                  Mã phòng
                </label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="VD: VIP-D03"
                  className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
              Tên phòng *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: Cabin VIP Cún Lớn 03"
              className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm focus:border-[#D98218] focus:outline-none"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
                Loại phòng
              </label>
              <select
                value={type}
                onChange={(e) => {
                  const next = e.target.value as HotelRoomType;
                  setType(next);
                  setSpecies(next.includes("CAT") ? "CAT" : "DOG");
                }}
                className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm"
              >
                {(Object.keys(ROOM_TYPE_LABELS) as HotelRoomType[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {ROOM_TYPE_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
            </div>

            {!editingRoom && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
                  Cân nặng tối đa (kg)
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxWeight}
                  onChange={(e) => setMaxWeight(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm"
                />
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#5C4E41]">
              Giá mỗi đêm (VNĐ)
            </label>
            <input
              type="number"
              min={10000}
              step={10000}
              value={pricePerNight}
              onChange={(e) => setPricePerNight(Number(e.target.value))}
              className="w-full rounded-xl border border-[#E6DEC8] bg-white px-3 py-2 text-sm font-semibold text-[#14532D]"
              required
            />
          </div>

          {editingRoom && (
            <label className="flex items-center gap-2 text-sm text-[#2C241B] cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded accent-[#14532D]"
              />
              Phòng đang sẵn sàng đón khách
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
              className="rounded-xl bg-[#14532D] px-5 py-2 text-sm font-semibold text-white hover:bg-[#166534] disabled:opacity-60 cursor-pointer"
            >
              {saving
                ? "Đang lưu..."
                : editingRoom
                  ? "Cập nhật phòng"
                  : "Thêm phòng"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
