import { useEffect, useState } from "react";
import { PawPrint, Plus, Search, UserPlus, X } from "lucide-react";
import { api, unwrap } from "../lib/api";
import type { CustomerSummary, PetSummary } from "../types/services";

interface CustomerPetPickerProps {
  onSelect: (customer: CustomerSummary | null, pet: PetSummary | null) => void;
  onError?: (msg: string) => void;
}

function extractCustomerList(raw: unknown): CustomerSummary[] {
  if (Array.isArray(raw)) return raw as CustomerSummary[];
  if (raw && typeof raw === "object") {
    const obj = raw as {
      customers?: CustomerSummary[];
      items?: CustomerSummary[];
      data?: CustomerSummary[];
    };
    if (Array.isArray(obj.customers)) return obj.customers;
    if (Array.isArray(obj.items)) return obj.items;
    if (Array.isArray(obj.data)) return obj.data;
  }
  return [];
}

function extractCustomerDetail(raw: unknown): CustomerSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as {
    customer?: CustomerSummary;
    pets?: PetSummary[];
  } & CustomerSummary;
  const base = obj.customer ?? obj;
  if (!base?.id) return null;
  return {
    ...base,
    pets: base.pets ?? obj.pets ?? [],
  };
}

export function CustomerPetPicker({
  onSelect,
  onError,
}: CustomerPetPickerProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CustomerSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);

  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerSummary | null>(null);
  const [pets, setPets] = useState<PetSummary[]>([]);
  const [selectedPetId, setSelectedPetId] = useState("");

  // Form tạo nhanh Khách & Bé mới inline
  const [quickMode, setQuickMode] = useState<
    "NONE" | "NEW_CUSTOMER" | "NEW_PET"
  >("NONE");
  const [savingQuick, setSavingQuick] = useState(false);

  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newGender, setNewGender] = useState<"ANH" | "CHI">("CHI");

  const [petName, setPetName] = useState("");
  const [petSpecies, setPetSpecies] = useState<"DOG" | "CAT">("DOG");
  const [petBreed, setPetBreed] = useState("");
  const [petWeight, setPetWeight] = useState("4");

  // Tìm kiếm khách (tương thích cả param q / search & lookup SĐT)
  useEffect(() => {
    const kw = query.trim();
    if (selectedCustomer || kw.length < 1) {
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        // Thử tìm qua GET /customers với cả q & search
        const res = await api.get("/customers", {
          params: { search: kw, q: kw },
        });
        let list = extractCustomerList(unwrap<unknown>(res.data));

        // Lọc thêm phía client đề phòng backend chưa filter hoặc trả full list
        const lower = kw.toLowerCase();
        list = list.filter(
          (c) => c.name.toLowerCase().includes(lower) || c.phone.includes(kw),
        );

        // Nếu gõ đúng SĐT (>= 9 số) mà list rỗng, thử gọi /customers/lookup
        if (list.length === 0 && /^\d{9,11}$/.test(kw)) {
          try {
            const lookupRes = await api.get("/customers/lookup", {
              params: { phone: kw },
            });
            const found = extractCustomerDetail(
              unwrap<unknown>(lookupRes.data),
            );
            if (found) list = [found];
          } catch {
            // ignore 404 lookup
          }
        }

        setResults(list.slice(0, 8));
        setShowDropdown(true);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [query, selectedCustomer]);

  const handlePickCustomer = async (cust: CustomerSummary) => {
    setSelectedCustomer(cust);
    setQuery(`${cust.name} — ${cust.phone}`);
    setShowDropdown(false);
    setResults([]);
    setQuickMode("NONE");

    try {
      const res = await api.get(`/customers/${cust.id}`);
      const detail = extractCustomerDetail(unwrap<unknown>(res.data));
      const loadedPets = detail?.pets ?? cust.pets ?? [];
      setPets(loadedPets);
      const firstPet = loadedPets[0] ?? null;
      setSelectedPetId(firstPet?.id ?? "");
      onSelect(detail ?? cust, firstPet);
    } catch {
      const fallbackPets = cust.pets ?? [];
      setPets(fallbackPets);
      const firstPet = fallbackPets[0] ?? null;
      setSelectedPetId(firstPet?.id ?? "");
      onSelect(cust, firstPet);
    }
  };

  const handleChangePet = (petId: string) => {
    setSelectedPetId(petId);
    const found = pets.find((p) => p.id === petId) ?? null;
    onSelect(selectedCustomer, found);
  };

  const handleClearCustomer = () => {
    setSelectedCustomer(null);
    setQuery("");
    setPets([]);
    setSelectedPetId("");
    setQuickMode("NONE");
    setResults([]);
    setShowDropdown(false);
    onSelect(null, null);
  };

  const handleQuickCreateCustomerAndPet = async () => {
    if (!newName.trim() || !newPhone.trim() || !petName.trim()) {
      onError?.("Vui lòng nhập Tên khách, SĐT và Tên thú cưng.");
      return;
    }
    setSavingQuick(true);
    try {
      const custRes = await api.post("/customers", {
        name: newName.trim(),
        phone: newPhone.trim(),
        gender: newGender,
      });
      const createdCust = extractCustomerDetail(unwrap<unknown>(custRes.data));
      if (!createdCust) throw new Error("Không tạo được khách hàng");

      const petRes = await api.post(`/customers/${createdCust.id}/pets`, {
        name: petName.trim(),
        species: petSpecies,
        breed: petBreed.trim() || undefined,
        weight: Number(petWeight) || 4,
      });
      const rawPet = unwrap<{ pet?: PetSummary } & PetSummary>(petRes.data);
      const createdPet = rawPet.pet ?? rawPet;

      setSelectedCustomer(createdCust);
      setQuery(`${createdCust.name} — ${createdCust.phone}`);
      setPets([createdPet]);
      setSelectedPetId(createdPet.id);
      setQuickMode("NONE");
      setNewName("");
      setNewPhone("");
      setPetName("");
      setPetBreed("");
      onSelect(createdCust, createdPet);
    } catch {
      onError?.("Không thể tạo nhanh khách (có thể SĐT đã tồn tại).");
    } finally {
      setSavingQuick(false);
    }
  };

  const handleQuickAddPetOnly = async () => {
    if (!selectedCustomer || !petName.trim()) {
      onError?.("Vui lòng nhập Tên thú cưng.");
      return;
    }
    setSavingQuick(true);
    try {
      const petRes = await api.post(`/customers/${selectedCustomer.id}/pets`, {
        name: petName.trim(),
        species: petSpecies,
        breed: petBreed.trim() || undefined,
        weight: Number(petWeight) || 4,
      });
      const rawPet = unwrap<{ pet?: PetSummary } & PetSummary>(petRes.data);
      const createdPet = rawPet.pet ?? rawPet;
      const nextPets = [...pets, createdPet];
      setPets(nextPets);
      setSelectedPetId(createdPet.id);
      setQuickMode("NONE");
      setPetName("");
      setPetBreed("");
      onSelect(selectedCustomer, createdPet);
    } catch {
      onError?.("Không thể thêm thú cưng mới.");
    } finally {
      setSavingQuick(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* 1. Tìm Khách hàng + nút Tạo nhanh */}
      <div className="relative">
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs font-semibold">
            1. Khách hàng (Tìm SĐT / Tên hoặc tạo mới)
          </label>
          {!selectedCustomer ? (
            <button
              type="button"
              onClick={() => {
                setQuickMode(
                  quickMode === "NEW_CUSTOMER" ? "NONE" : "NEW_CUSTOMER",
                );
                if (/^\d+$/.test(query.trim())) setNewPhone(query.trim());
                else if (query.trim()) setNewName(query.trim());
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#D98218] hover:underline cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {quickMode === "NEW_CUSTOMER"
                ? "Đóng form tạo nhanh"
                : "+ Tạo nhanh Khách & Bé"}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleClearCustomer}
              className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Đổi khách khác
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#7A6A58] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => {
              const nextVal = e.target.value;
              setQuery(nextVal);
              if (!nextVal.trim()) {
                setResults([]);
                setShowDropdown(false);
              }
              if (selectedCustomer) handleClearCustomer();
            }}
            onFocus={() => {
              if (results.length > 0) setShowDropdown(true);
            }}
            placeholder="Nhập tên hoặc SĐT khách..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] text-sm"
          />
        </div>

        {showDropdown && !selectedCustomer && (
          <div className="absolute z-30 mt-1 w-full bg-[#FFFDF9] border border-[#E6DEC8] rounded-xl shadow-lg max-h-48 overflow-y-auto">
            {searching ? (
              <div className="px-3 py-2 text-xs text-[#7A6A58]">
                Đang tìm...
              </div>
            ) : results.length === 0 ? (
              <div className="p-3 text-xs text-[#7A6A58] flex items-center justify-between">
                <span>Không tìm thấy khách phù hợp.</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowDropdown(false);
                    setQuickMode("NEW_CUSTOMER");
                    if (/^\d+$/.test(query.trim())) setNewPhone(query.trim());
                    else setNewName(query.trim());
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#D98218] text-white font-semibold cursor-pointer"
                >
                  + Tạo khách mới
                </button>
              </div>
            ) : (
              results.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => void handlePickCustomer(c)}
                  className="w-full text-left px-3 py-2 hover:bg-[#F5EEDB] text-xs border-b border-[#E6DEC8]/50 last:border-none cursor-pointer"
                >
                  <div className="font-bold text-[#2C241B]">{c.name}</div>
                  <div className="text-[#7A6A58]">{c.phone}</div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Form Inline Tạo nhanh Khách + Bé */}
      {quickMode === "NEW_CUSTOMER" && (
        <div className="p-3.5 rounded-xl bg-amber-50/70 border border-[#D98218]/40 space-y-2.5 text-xs">
          <div className="font-bold text-[#B86B11] flex items-center gap-1.5">
            <UserPlus className="w-4 h-4" />
            Tạo nhanh Khách hàng & Thú cưng đầu tiên
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={newGender}
              onChange={(e) => setNewGender(e.target.value as "ANH" | "CHI")}
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            >
              <option value="CHI">Chị</option>
              <option value="ANH">Anh</option>
            </select>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Tên khách hàng *"
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            />
            <input
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Số điện thoại *"
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <input
              value={petName}
              onChange={(e) => setPetName(e.target.value)}
              placeholder="Tên bé *"
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            />
            <select
              value={petSpecies}
              onChange={(e) => setPetSpecies(e.target.value as "DOG" | "CAT")}
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            >
              <option value="DOG">Chó (DOG)</option>
              <option value="CAT">Mèo (CAT)</option>
            </select>
            <input
              value={petBreed}
              onChange={(e) => setPetBreed(e.target.value)}
              placeholder="Giống (Corgi...)"
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            />
            <input
              type="number"
              step="0.1"
              min="0.2"
              value={petWeight}
              onChange={(e) => setPetWeight(e.target.value)}
              placeholder="Cân nặng (kg)"
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setQuickMode("NONE")}
              className="px-3 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={savingQuick}
              onClick={() => void handleQuickCreateCustomerAndPet()}
              className="px-3.5 py-1.5 rounded-lg bg-[#14532D] text-white font-semibold cursor-pointer"
            >
              {savingQuick ? "Đang lưu..." : "Lưu & Chọn ngay"}
            </button>
          </div>
        </div>
      )}

      {/* 2. Chọn Thú cưng (kèm nút + Thêm bé nếu khách có bé mới) */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs font-semibold">2. Chọn Thú cưng</label>
          {selectedCustomer && (
            <button
              type="button"
              onClick={() =>
                setQuickMode(quickMode === "NEW_PET" ? "NONE" : "NEW_PET")
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#14532D] hover:underline cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm bé mới cho khách này
            </button>
          )}
        </div>

        <select
          value={selectedPetId}
          onChange={(e) => handleChangePet(e.target.value)}
          className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] text-sm"
          required
        >
          <option value="">
            {selectedCustomer
              ? pets.length === 0
                ? "-- Khách chưa có bé nào, hãy bấm '+ Thêm bé mới' --"
                : "-- Chọn bé --"
              : "-- Chọn khách hàng trước --"}
          </option>
          {pets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.species} · {p.weight ?? "?"}kg)
            </option>
          ))}
        </select>
      </div>

      {/* Form Inline Thêm bé mới cho khách cũ */}
      {quickMode === "NEW_PET" && selectedCustomer && (
        <div className="p-3 rounded-xl bg-emerald-50/70 border border-[#14532D]/30 space-y-2 text-xs">
          <div className="font-bold text-[#14532D] flex items-center gap-1.5">
            <PawPrint className="w-4 h-4" />
            Thêm thú cưng mới cho {selectedCustomer.name}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <input
              value={petName}
              onChange={(e) => setPetName(e.target.value)}
              placeholder="Tên bé *"
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            />
            <select
              value={petSpecies}
              onChange={(e) => setPetSpecies(e.target.value as "DOG" | "CAT")}
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            >
              <option value="DOG">Chó (DOG)</option>
              <option value="CAT">Mèo (CAT)</option>
            </select>
            <input
              value={petBreed}
              onChange={(e) => setPetBreed(e.target.value)}
              placeholder="Giống"
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            />
            <input
              type="number"
              step="0.1"
              min="0.2"
              value={petWeight}
              onChange={(e) => setPetWeight(e.target.value)}
              placeholder="Cân nặng (kg)"
              className="px-2.5 py-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setQuickMode("NONE")}
              className="px-3 py-1 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={savingQuick}
              onClick={() => void handleQuickAddPetOnly()}
              className="px-3 py-1 rounded-lg bg-[#14532D] text-white font-semibold cursor-pointer"
            >
              {savingQuick ? "Đang lưu..." : "Lưu & Chọn bé"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
