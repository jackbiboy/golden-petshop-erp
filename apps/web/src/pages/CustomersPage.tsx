import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  Search,
  UserPlus,
  PawPrint,
  Tag,
  QrCode,
  Plus,
  Download,
  Phone,
  Award,
  ShoppingBag,
  Save,
  Trash2,
  X,
  Dog,
  Cat,
  Pencil,
  StickyNote,
  BellRing,
  CalendarClock,
  Sparkles,
} from "lucide-react";
import {
  customersCrmApi,
  type CustomerDetail,
  type CustomerListItem,
  type DepositQrResponse,
  type SpaRemindersResponse,
} from "../services/customers.api";
import { exportToCsv, formatVnd } from "../services/reports.api";
import { useAuth } from "../contexts/auth-context";
import { useToast } from "../components/ui/toast-context";
import { api } from "../lib/api";
import { notifyCsvExportResult } from "@/lib/csv";

const PRESET_TAGS = [
  "Khách sỉ",
  "Hỏi Spa",
  "Hotel",
  "Hàng đặt",
  "Khiếu nại",
  "VIP",
];

type PetWithServiceMeta = CustomerDetail["pets"][number] & {
  isInService?: boolean;
  hasServiceHistory?: boolean;
  inServiceLabel?: string | null;
};

export const CustomersPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const canDeletePet = user?.role === "ADMIN" || user?.role === "MANAGER";

  const [viewMode, setViewMode] = useState<"CRM" | "SPA_REMINDERS">("CRM");
  const [daysSince, setDaysSince] = useState(30);
  const [reminders, setReminders] = useState<SpaRemindersResponse | null>(null);
  const [loadingReminders, setLoadingReminders] = useState(false);

  const [search, setSearch] = useState("");
  const [filterTag, setFilterTag] = useState("");
  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [noteDraft, setNoteDraft] = useState("");
  const [customTag, setCustomTag] = useState("");

  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    phone: "",
    name: "",
    gender: "CHI" as "ANH" | "CHI",
  });

  const [showAddPet, setShowAddPet] = useState(false);
  const [newPet, setNewPet] = useState({
    name: "",
    species: "DOG",
    breed: "",
    weight: "",
    note: "",
  });

  const [editingPet, setEditingPet] = useState<PetWithServiceMeta | null>(null);
  const [editPetForm, setEditPetForm] = useState({
    name: "",
    species: "DOG",
    breed: "",
    weight: "",
    note: "",
  });
  const [savingPet, setSavingPet] = useState(false);

  const [showQrModal, setShowQrModal] = useState(false);
  const [qrAmount, setQrAmount] = useState("200000");
  const [qrNote, setQrNote] = useState("Coc Spa / Hotel");
  const [qrResult, setQrResult] = useState<DepositQrResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await customersCrmApi.getSpaReminders({
          daysSince,
          upcomingDays: 7,
        });
        if (!cancelled) setReminders(res);
      } catch {
        if (!cancelled) toast.error("Không tải được danh sách nhắc lịch Spa");
      } finally {
        if (!cancelled) setLoadingReminders(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [daysSince, toast]);

  const openEditPet = (pet: PetWithServiceMeta) => {
    setEditingPet(pet);
    setEditPetForm({
      name: pet.name,
      species: pet.species || "DOG",
      breed: pet.breed ?? "",
      weight:
        pet.weight !== null && pet.weight !== undefined
          ? String(pet.weight)
          : "",
      note: pet.note ?? "",
    });
  };

  const handleUpdatePet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !editingPet) return;
    setSavingPet(true);
    try {
      await api.patch(`/customers/pets/${editingPet.id}`, {
        ...(editingPet.isInService ? {} : { name: editPetForm.name.trim() }),
        species: editPetForm.species,
        breed: editPetForm.breed.trim() || undefined,
        weight: editPetForm.weight ? Number(editPetForm.weight) : undefined,
        note: editPetForm.note.trim() || undefined,
      });
      toast.success(`Đã cập nhật hồ sơ bé ${editingPet.name}`);
      setEditingPet(null);
      fetchDetail(detail.id);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Không thể cập nhật hồ sơ thú cưng",
      );
    } finally {
      setSavingPet(false);
    }
  };

  const fetchList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await customersCrmApi.list({
        search: search || undefined,
        tag: filterTag || undefined,
        limit: 50,
      });
      setCustomers(res.items);
      if (res.items.length > 0) {
        setSelectedId((prev) => prev || res.items[0].id);
      }
    } catch {
      toast.error("Không tải được danh sách khách hàng");
    } finally {
      setLoadingList(false);
    }
  }, [search, filterTag, toast]);

  const fetchDetail = useCallback(
    async (id: string) => {
      setLoadingDetail(true);
      try {
        const res = await customersCrmApi.getDetail(id);
        setDetail(res);
        setNoteDraft(res.note ?? "");
      } catch {
        toast.error("Không tải được hồ sơ chi tiết");
      } finally {
        setLoadingDetail(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchList();
    }, 250);
    return () => window.clearTimeout(t);
  }, [fetchList]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await customersCrmApi.getDetail(selectedId);
        if (!cancelled) {
          setDetail(res);
          setNoteDraft(res.note ?? "");
        }
      } catch {
        if (!cancelled) toast.error("Không tải được hồ sơ chi tiết");
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId, toast]);

  const handleToggleTag = async (tag: string) => {
    if (!detail) return;
    const exists = detail.tags.includes(tag);
    const nextTags = exists
      ? detail.tags.filter((t) => t !== tag)
      : [...detail.tags, tag];
    try {
      await customersCrmApi.updateCustomer(detail.id, { tags: nextTags });
      setDetail({ ...detail, tags: nextTags });
      setCustomers((prev) =>
        prev.map((c) => (c.id === detail.id ? { ...c, tags: nextTags } : c)),
      );
    } catch {
      toast.error("Cập nhật nhãn thất bại");
    }
  };

  const handleAddCustomTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !customTag.trim()) return;
    const t = customTag.trim();
    if (!detail.tags.includes(t)) {
      await handleToggleTag(t);
    }
    setCustomTag("");
  };

  const handleSaveNote = async () => {
    if (!detail) return;
    try {
      await customersCrmApi.updateCustomer(detail.id, { note: noteDraft });
      setDetail({ ...detail, note: noteDraft });
      toast.success("Đã lưu ghi chú CSKH");
    } catch {
      toast.error("Lưu ghi chú thất bại");
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await customersCrmApi.createCustomer(newCustomer);
      toast.success("Đã thêm khách hàng mới");
      setShowAddCustomer(false);
      setNewCustomer({ phone: "", name: "", gender: "CHI" });
      await fetchList();
      setSelectedId(created.id);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          "Thêm khách thất bại (kiểm tra SĐT trùng)",
      );
    }
  };

  const handleAddPet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await customersCrmApi.addPet(detail.id, {
        name: newPet.name,
        species: newPet.species,
        breed: newPet.breed || undefined,
        weight: newPet.weight ? Number(newPet.weight) : undefined,
        note: newPet.note || undefined,
      });
      toast.success(`Đã thêm bé ${newPet.name}`);
      setShowAddPet(false);
      setNewPet({ name: "", species: "DOG", breed: "", weight: "", note: "" });
      fetchDetail(detail.id);
      fetchList();
    } catch {
      toast.error("Không thể thêm hồ sơ thú cưng");
    }
  };

  const handleDeletePet = async (petId: string, petName: string) => {
    if (!detail || !window.confirm(`Xóa hồ sơ bé ${petName}?`)) return;
    try {
      await customersCrmApi.deletePet(petId);
      toast.success(`Đã xóa bé ${petName}`);
      fetchDetail(detail.id);
      fetchList();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Không có quyền hoặc lỗi khi xóa",
      );
    }
  };

  const handleGenerateQr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      const res = await customersCrmApi.createDepositQr(detail.id, {
        amount: Number(qrAmount),
        note: qrNote,
      });
      setQrResult(res);
    } catch {
      toast.error("Số tiền cọc không hợp lệ");
    }
  };

  const handleExportCustomers = async () => {
    const headers = [
      "Xưng hô",
      "Tên khách hàng",
      "SĐT",
      "Điểm tích lũy",
      "Số thú cưng",
      "Số đơn",
      "Tổng chi tiêu",
      "Nhãn",
    ];
    const rows = customers.map((c) => [
      c.gender === "ANH" ? "Anh" : "Chị",
      c.name,
      c.phone,
      c.points,
      c.petsCount,
      c.ordersCount,
      c.totalSpent,
      c.tags.join(" | "),
    ]);
    const result = await exportToCsv(
      "GoldenPetshop_KhachHang_CRM.csv",
      headers,
      rows,
    );
    notifyCsvExportResult(toast, result, `${rows.length} khách hàng CRM`);
  };

  const reminderBadgeCount =
    (reminders?.overduePets.length ?? 0) +
    (reminders?.upcomingAppointments.length ?? 0);

  return (
    <div className="flex flex-col gap-3 h-full min-h-0 text-[#2C241B]">
      {/* Thanh chuyển Tab CRM 360 & Nhắc lịch Spa */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FFFDF9] p-2 rounded-2xl border border-[#EADBC8] shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode("CRM")}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
              viewMode === "CRM"
                ? "bg-[#D98218] text-white"
                : "bg-[#FBF7EE] text-[#7A6A58] hover:text-[#2C241B]"
            }`}
          >
            Hồ sơ Khách hàng (CRM 360°)
          </button>
          <button
            type="button"
            onClick={() => setViewMode("SPA_REMINDERS")}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition ${
              viewMode === "SPA_REMINDERS"
                ? "bg-[#D98218] text-white"
                : "bg-[#FBF7EE] text-[#7A6A58] hover:text-[#2C241B]"
            }`}
          >
            <BellRing className="w-3.5 h-3.5" />
            Nhắc lịch Spa
            {reminderBadgeCount > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  viewMode === "SPA_REMINDERS"
                    ? "bg-white/25 text-white"
                    : "bg-amber-100 text-[#B86B11]"
                }`}
              >
                {reminderBadgeCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* VIEW 1: CRM 360° */}
      {viewMode === "CRM" && (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-4">
          {/* CỘT TRÁI */}
          <div className="w-full lg:w-[380px] xl:w-[420px] shrink-0 bg-[#FFFDF9] rounded-2xl border border-[#EADBC8] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-[#EADBC8] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold text-base">
                  Khách hàng ({customers.length})
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportCustomers}
                    title="Xuất CSV"
                    className="p-2 rounded-xl border border-[#EADBC8] hover:bg-[#FBF7EE] text-[#7A6A58] cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddCustomer(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#D98218] hover:bg-[#C07112] text-white text-xs font-semibold cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Thêm khách
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[#9C8B7A] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm tên khách hoặc SĐT..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm focus:outline-none focus:border-[#D98218]"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterTag("")}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                    filterTag === ""
                      ? "bg-[#14532D] text-white"
                      : "bg-[#FBF7EE] text-[#7A6A58] border border-[#EADBC8]"
                  }`}
                >
                  Tất cả
                </button>
                {PRESET_TAGS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setFilterTag(filterTag === t ? "" : t)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                      filterTag === t
                        ? "bg-[#14532D] text-white"
                        : "bg-[#FBF7EE] text-[#7A6A58] border border-[#EADBC8] hover:border-[#D98218]"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#F3EAD8]">
              {loadingList && (
                <p className="p-6 text-center text-sm text-[#7A6A58]">
                  Đang tải...
                </p>
              )}
              {!loadingList && customers.length === 0 && (
                <p className="p-6 text-center text-sm text-[#7A6A58]">
                  Không tìm thấy khách hàng phù hợp.
                </p>
              )}
              {customers.map((c) => {
                const active = c.id === selectedId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full text-left p-3.5 transition cursor-pointer ${
                      active
                        ? "bg-[#FFF3DF] border-l-4 border-l-[#D98218]"
                        : "hover:bg-[#FBF7EE]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm">
                          <span className="text-xs font-medium text-[#7A6A58] mr-1">
                            {c.gender === "ANH" ? "Anh" : "Chị"}
                          </span>
                          {c.name}
                        </div>
                        <div className="text-xs font-mono text-[#7A6A58] mt-0.5">
                          {c.phone}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-bold text-[#D98218]">
                          {formatVnd(c.totalSpent)}
                        </div>
                        <div className="text-[11px] text-[#7A6A58]">
                          {c.points}đ • {c.petsCount} bé
                        </div>
                      </div>
                    </div>
                    {c.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {c.tags.map((tg) => (
                          <span
                            key={tg}
                            className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#14532D] border border-emerald-200 text-[10px] font-semibold"
                          >
                            {tg}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* CỘT PHẢI */}
          <div className="flex-1 bg-[#FFFDF9] rounded-2xl border border-[#EADBC8] overflow-y-auto p-5 space-y-6">
            {!detail ? (
              <div className="h-full flex flex-col items-center justify-center text-[#7A6A58]">
                <PawPrint className="w-10 h-10 mb-2 text-[#D98218]/60" />
                <p className="text-sm">
                  {loadingDetail
                    ? "Đang tải hồ sơ..."
                    : "Chọn một khách hàng để xem chi tiết"}
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-[#EADBC8]">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FFF3DF] text-[#D98218] text-xs font-bold">
                        {detail.gender === "ANH" ? "Anh" : "Chị"}
                      </span>
                      <h2 className="text-xl font-bold">{detail.name}</h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 mt-1.5 text-sm text-[#7A6A58]">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Phone className="w-3.5 h-3.5 text-[#D98218]" />{" "}
                        {detail.phone}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Award className="w-3.5 h-3.5 text-emerald-600" />{" "}
                        <strong className="text-[#2C241B]">
                          {detail.points}
                        </strong>{" "}
                        điểm tích lũy
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <ShoppingBag className="w-3.5 h-3.5 text-[#D98218]" />{" "}
                        Chi tiêu:{" "}
                        <strong className="text-[#D98218]">
                          {formatVnd(detail.totalSpent)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setQrResult(null);
                      setShowQrModal(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#14532D] hover:bg-[#0F3F22] text-white text-sm font-semibold cursor-pointer shrink-0"
                  >
                    <QrCode className="w-4 h-4" />
                    Tạo QR Cọc
                  </button>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#7A6A58]">
                      <Tag className="w-3.5 h-3.5 text-[#D98218]" /> Nhãn phân
                      loại (1 chạm)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_TAGS.map((tag) => {
                        const active = detail.tags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => handleToggleTag(tag)}
                            className={`px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer transition ${
                              active
                                ? "bg-[#14532D] text-white"
                                : "bg-[#FFFDF9] text-[#7A6A58] border border-[#EADBC8] hover:border-[#D98218]"
                            }`}
                          >
                            {active ? "✓ " : "+ "}
                            {tag}
                          </button>
                        );
                      })}
                      {detail.tags
                        .filter((t) => !PRESET_TAGS.includes(t))
                        .map((custom) => (
                          <button
                            key={custom}
                            type="button"
                            onClick={() => handleToggleTag(custom)}
                            className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#D98218] text-white cursor-pointer"
                          >
                            ✓ {custom} ×
                          </button>
                        ))}
                    </div>
                    <form
                      onSubmit={handleAddCustomTag}
                      className="flex gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={customTag}
                        onChange={(e) => setCustomTag(e.target.value)}
                        placeholder="Thêm nhãn riêng (Enter)..."
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[#FFFDF9] border border-[#EADBC8] text-xs focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-[#EADBC8]/70 hover:bg-[#EADBC8] text-xs font-semibold cursor-pointer"
                      >
                        Thêm
                      </button>
                    </form>
                  </div>

                  <div className="p-4 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] flex flex-col justify-between gap-2">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#7A6A58]">
                        <StickyNote className="w-3.5 h-3.5 text-[#D98218]" />{" "}
                        Ghi chú CSKH
                      </span>
                      <button
                        type="button"
                        onClick={handleSaveNote}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#D98218] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Save className="w-3 h-3" /> Lưu
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="VD: Khách thích ship buổi tối sau 18h, hay lấy pate vị cá ngừ..."
                      className="w-full p-2.5 rounded-lg bg-[#FFFDF9] border border-[#EADBC8] text-xs focus:outline-none resize-none"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold flex items-center gap-2">
                      <PawPrint className="w-4 h-4 text-[#D98218]" />
                      Hồ sơ các Bé Thú Cưng ({detail.pets.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowAddPet(true)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#FFF3DF] hover:bg-[#FCE6C2] text-[#D98218] text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Thêm bé
                    </button>
                  </div>

                  {detail.pets.length === 0 ? (
                    <p className="text-sm text-[#7A6A58] bg-[#FBF7EE] p-4 rounded-xl border border-dashed border-[#EADBC8]">
                      Chưa có hồ sơ thú cưng. Bấm "Thêm bé" để lưu giống, cân
                      nặng và lưu ý Spa/Dị ứng.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {detail.pets.map((rawPet) => {
                        const pet = rawPet as PetWithServiceMeta;
                        const deleteBlocked = Boolean(
                          pet.isInService || pet.hasServiceHistory,
                        );
                        return (
                          <div
                            key={pet.id}
                            className="p-3.5 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] flex items-start justify-between gap-3"
                          >
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-[#FFFDF9] border border-[#EADBC8] flex items-center justify-center text-[#D98218] shrink-0">
                                {pet.species === "CAT" ? (
                                  <Cat className="w-5 h-5" />
                                ) : (
                                  <Dog className="w-5 h-5" />
                                )}
                              </div>
                              <div>
                                <div className="font-bold text-sm flex flex-wrap items-center gap-1.5">
                                  <span>{pet.name}</span>
                                  {pet.weight && (
                                    <span className="px-2 py-0.5 rounded-md bg-[#FFFDF9] border border-[#EADBC8] text-[11px] font-semibold">
                                      {pet.weight} kg
                                    </span>
                                  )}
                                  {pet.isInService && (
                                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-[#B86B11] text-[10px] font-bold">
                                      {pet.inServiceLabel || "Đang gửi dịch vụ"}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-[#7A6A58]">
                                  {pet.species === "CAT"
                                    ? "Mèo"
                                    : pet.species === "DOG"
                                      ? "Chó"
                                      : "Khác"}
                                  {pet.breed ? ` • ${pet.breed}` : ""}
                                </div>
                                {pet.note && (
                                  <div className="mt-1.5 text-xs text-rose-700 bg-rose-50 px-2 py-1 rounded-md inline-block">
                                    Lưu ý: {pet.note}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => openEditPet(pet)}
                                title="Sửa hồ sơ / cân nặng / ghi chú"
                                className="p-1.5 rounded-lg text-[#7A6A58] hover:text-[#D98218] hover:bg-[#FFF3DF] cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>

                              {canDeletePet && (
                                <button
                                  type="button"
                                  disabled={deleteBlocked}
                                  onClick={() =>
                                    handleDeletePet(pet.id, pet.name)
                                  }
                                  title={
                                    deleteBlocked
                                      ? "Không thể xóa bé đang gửi hoặc đã có lịch sử Spa/Hotel"
                                      : "Xóa hồ sơ bé"
                                  }
                                  className={`p-1.5 rounded-lg ${
                                    deleteBlocked
                                      ? "text-[#9C8B7A]/40 cursor-not-allowed"
                                      : "text-[#9C8B7A] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  }`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="text-base font-bold">
                    Lịch sử Đơn hàng ({detail.orders.length})
                  </h3>
                  <div className="overflow-x-auto border border-[#EADBC8] rounded-xl">
                    <table className="w-full text-sm">
                      <thead className="bg-[#FBF7EE] text-[#7A6A58] text-left border-b border-[#EADBC8]">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Thời gian</th>
                          <th className="px-3 py-2 font-semibold">Chi nhánh</th>
                          <th className="px-3 py-2 font-semibold">Sản phẩm</th>
                          <th className="px-3 py-2 font-semibold">
                            Thanh toán
                          </th>
                          <th className="px-3 py-2 font-semibold text-right">
                            Tổng tiền
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3EAD8]">
                        {detail.orders.length === 0 && (
                          <tr>
                            <td
                              colSpan={5}
                              className="py-6 text-center text-[#7A6A58]"
                            >
                              Khách chưa phát sinh đơn hàng nào.
                            </td>
                          </tr>
                        )}
                        {detail.orders.map((o) => (
                          <tr key={o.id}>
                            <td className="px-3 py-2.5 text-xs">
                              {new Date(o.createdAt).toLocaleString("vi-VN")}
                            </td>
                            <td className="px-3 py-2.5 text-xs font-semibold">
                              {o.branch?.code ?? "—"}
                            </td>
                            <td className="px-3 py-2.5 text-xs">
                              {o.items
                                .map(
                                  (it) =>
                                    `${it.product?.name ?? "SP"} (x${it.quantity})`,
                                )
                                .join(", ")}
                            </td>
                            <td className="px-3 py-2.5 text-xs">
                              <span className="px-2 py-0.5 rounded bg-[#FBF7EE] border border-[#EADBC8]">
                                {o.paymentMethod} • {o.status}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold text-[#D98218]">
                              {formatVnd(Number(o.totalAmount))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: NHẮC LỊCH SPA */}
      {viewMode === "SPA_REMINDERS" && (
        <div className="flex-1 min-h-0 overflow-y-auto space-y-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#EADBC8] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-[#7A6A58]">
                Ngưỡng nhắc quay lại:
              </span>
              {[30, 45, 60].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDaysSince(d)}
                  className={`px-3 py-1.5 rounded-xl font-bold border cursor-pointer ${
                    daysSince === d
                      ? "bg-[#D98218] text-white border-[#D98218]"
                      : "bg-[#FBF7EE] text-[#7A6A58] border-[#EADBC8]"
                  }`}
                >
                  &gt; {d} ngày
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => navigate("/spa")}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14532D] text-white text-xs font-bold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" /> Mở lịch Spa để đặt hẹn
            </button>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="bg-[#FFFDF9] rounded-2xl border border-[#EADBC8] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#EADBC8] bg-[#FBF7EE] flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[#D98218]" />
                  Bé quá {daysSince} ngày chưa Spa lại (
                  {reminders?.overduePets.length ?? 0})
                </h3>
              </div>
              <div className="divide-y divide-[#F3EAD8]">
                {loadingReminders ? (
                  <p className="p-6 text-center text-xs text-[#7A6A58]">
                    Đang tải...
                  </p>
                ) : !reminders || reminders.overduePets.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#7A6A58]">
                    Không có bé nào quá {daysSince} ngày chưa quay lại.
                  </p>
                ) : (
                  reminders.overduePets.map((r) => (
                    <div
                      key={r.petId}
                      className="p-3.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-sm">
                          Bé {r.petName}{" "}
                          <span className="text-xs font-normal text-[#7A6A58]">
                            ({r.breed || r.species})
                          </span>
                        </p>
                        <p className="text-[#7A6A58]">
                          {r.customer.gender === "ANH" ? "Anh" : "Chị"}{" "}
                          <strong>{r.customer.name}</strong> •{" "}
                          <span className="font-mono">{r.customer.phone}</span>
                        </p>
                        <p className="text-[11px] text-[#7A6A58] mt-0.5">
                          Lần cuối: {r.lastServiceName} (
                          {new Date(r.lastVisitAt).toLocaleDateString("vi-VN")})
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-1.5">
                        <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-100 text-[#B86B11] font-bold">
                          {r.daysSinceLastVisit} ngày
                        </span>
                        <div>
                          <button
                            type="button"
                            onClick={() => navigate("/spa")}
                            className="text-[11px] font-bold text-[#14532D] hover:underline cursor-pointer"
                          >
                            Đặt lịch ngay →
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[#FFFDF9] rounded-2xl border border-[#EADBC8] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#EADBC8] bg-[#FBF7EE] flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-[#14532D]" />
                  Lịch hẹn Spa 7 ngày tới (
                  {reminders?.upcomingAppointments.length ?? 0})
                </h3>
              </div>
              <div className="divide-y divide-[#F3EAD8]">
                {loadingReminders ? (
                  <p className="p-6 text-center text-xs text-[#7A6A58]">
                    Đang tải...
                  </p>
                ) : !reminders ||
                  reminders.upcomingAppointments.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#7A6A58]">
                    Chưa có lịch hẹn Spa nào sắp tới trong 7 ngày.
                  </p>
                ) : (
                  reminders.upcomingAppointments.map((appt) => (
                    <div
                      key={appt.id}
                      className="p-3.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-sm">
                          {appt.code} • Bé {appt.pet.name}
                        </p>
                        <p className="text-[#7A6A58]">
                          {appt.customer.gender === "ANH" ? "Anh" : "Chị"}{" "}
                          <strong>{appt.customer.name}</strong> •{" "}
                          <span className="font-mono">
                            {appt.customer.phone}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#7A6A58] mt-0.5">
                          {appt.service.name} • {appt.branch.code}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[#14532D] font-bold shrink-0">
                        {new Date(appt.scheduledAt).toLocaleString("vi-VN", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Thêm Khách Hàng */}
      {showAddCustomer && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateCustomer}
            className="bg-[#FFFDF9] w-full max-w-md rounded-2xl border border-[#EADBC8] p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Thêm Khách Hàng Mới</h3>
              <button
                type="button"
                onClick={() => setShowAddCustomer(false)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[#7A6A58]">
                  Xưng hô
                </label>
                <div className="flex gap-2 mt-1">
                  {(["CHI", "ANH"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setNewCustomer({ ...newCustomer, gender: g })
                      }
                      className={`flex-1 py-2 rounded-xl text-sm font-semibold border cursor-pointer ${
                        newCustomer.gender === g
                          ? "bg-[#D98218] text-white border-[#D98218]"
                          : "bg-[#FBF7EE] border-[#EADBC8]"
                      }`}
                    >
                      {g === "ANH" ? "Anh" : "Chị"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#7A6A58]">
                  Số điện thoại *
                </label>
                <input
                  required
                  type="tel"
                  value={newCustomer.phone}
                  onChange={(e) =>
                    setNewCustomer({ ...newCustomer, phone: e.target.value })
                  }
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                  placeholder="090..."
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#7A6A58]">
                  Họ tên *
                </label>
                <input
                  required
                  type="text"
                  value={newCustomer.name}
                  onChange={(e) =>
                    setNewCustomer({ ...newCustomer, name: e.target.value })
                  }
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                  placeholder="Nguyễn Thị Lan"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#D98218] hover:bg-[#C07112] text-white font-semibold cursor-pointer"
            >
              Lưu Khách Hàng
            </button>
          </form>
        </div>
      )}

      {/* Modal Thêm Bé Thú Cưng */}
      {showAddPet && detail && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddPet}
            className="bg-[#FFFDF9] w-full max-w-md rounded-2xl border border-[#EADBC8] p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">
                Thêm Bé Thú Cưng — {detail.name}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddPet(false)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Tên bé *
                  </label>
                  <input
                    required
                    type="text"
                    value={newPet.name}
                    onChange={(e) =>
                      setNewPet({ ...newPet, name: e.target.value })
                    }
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                    placeholder="Bông, Mochi..."
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Loài
                  </label>
                  <select
                    value={newPet.species}
                    onChange={(e) =>
                      setNewPet({ ...newPet, species: e.target.value })
                    }
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                  >
                    <option value="DOG">Chó (Cún)</option>
                    <option value="CAT">Mèo (Hoàng thượng)</option>
                    <option value="OTHER">Khác</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Giống
                  </label>
                  <input
                    type="text"
                    value={newPet.breed}
                    onChange={(e) =>
                      setNewPet({ ...newPet, breed: e.target.value })
                    }
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                    placeholder="Poodle, ALN..."
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Cân nặng (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={newPet.weight}
                    onChange={(e) =>
                      setNewPet({ ...newPet, weight: e.target.value })
                    }
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                    placeholder="4.5"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-[#7A6A58]">
                  Lưu ý (Dị ứng / Spa)
                </label>
                <input
                  type="text"
                  value={newPet.note}
                  onChange={(e) =>
                    setNewPet({ ...newPet, note: e.target.value })
                  }
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                  placeholder="Bé nhát máy sấy, dị ứng gà..."
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#D98218] hover:bg-[#C07112] text-white font-semibold cursor-pointer"
            >
              Lưu Hồ Sơ Bé
            </button>
          </form>
        </div>
      )}

      {/* Modal Sửa Bé Thú Cưng */}
      {editingPet && detail && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleUpdatePet}
            className="bg-[#FFFDF9] w-full max-w-md rounded-2xl border border-[#EADBC8] p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">
                Cập nhật Bé {editingPet.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPet(null)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editingPet.isInService && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                <b>{editingPet.inServiceLabel}:</b> Chỉ được cập nhật cân nặng,
                giống và lưu ý. Tên bé chỉ được đổi sau khi đã trả khách.
              </div>
            )}

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Tên bé *
                  </label>
                  <input
                    required
                    disabled={Boolean(editingPet.isInService)}
                    type="text"
                    value={editPetForm.name}
                    onChange={(e) =>
                      setEditPetForm({ ...editPetForm, name: e.target.value })
                    }
                    className={`w-full mt-1 px-3 py-2 rounded-xl border border-[#EADBC8] text-sm ${
                      editingPet.isInService
                        ? "bg-gray-100 text-gray-500 cursor-not-allowed"
                        : "bg-[#FBF7EE]"
                    }`}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Loài
                  </label>
                  <select
                    value={editPetForm.species}
                    onChange={(e) =>
                      setEditPetForm({
                        ...editPetForm,
                        species: e.target.value,
                      })
                    }
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                  >
                    <option value="DOG">Chó (Cún)</option>
                    <option value="CAT">Mèo (Hoàng thượng)</option>
                    <option value="OTHER">Khác</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Giống
                  </label>
                  <input
                    type="text"
                    value={editPetForm.breed}
                    onChange={(e) =>
                      setEditPetForm({ ...editPetForm, breed: e.target.value })
                    }
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Cân nặng (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={editPetForm.weight}
                    onChange={(e) =>
                      setEditPetForm({ ...editPetForm, weight: e.target.value })
                    }
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                    placeholder="4.5"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#7A6A58]">
                  Lưu ý / Sở thích / Dị ứng
                </label>
                <input
                  type="text"
                  value={editPetForm.note}
                  onChange={(e) =>
                    setEditPetForm({ ...editPetForm, note: e.target.value })
                  }
                  className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                  placeholder="Thích ăn pate cá ngừ, nhát máy sấy..."
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingPet}
              className="w-full py-2.5 rounded-xl bg-[#D98218] hover:bg-[#C07112] text-white font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingPet ? "Đang lưu..." : "Lưu Thay Đổi"}
            </button>
          </form>
        </div>
      )}

      {/* Modal Tạo QR Cọc */}
      {showQrModal && detail && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] w-full max-w-md rounded-2xl border border-[#EADBC8] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Tạo VietQR Thu Cọc</h3>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!qrResult ? (
              <form onSubmit={handleGenerateQr} className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Số tiền cọc (VNĐ)
                  </label>
                  <input
                    required
                    type="number"
                    min={10000}
                    step={10000}
                    value={qrAmount}
                    onChange={(e) => setQrAmount(e.target.value)}
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-base font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#7A6A58]">
                    Nội dung cọc
                  </label>
                  <input
                    type="text"
                    value={qrNote}
                    onChange={(e) => setQrNote(e.target.value)}
                    className="w-full mt-1 px-3 py-2 rounded-xl bg-[#FBF7EE] border border-[#EADBC8] text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold cursor-pointer"
                >
                  Xuất Mã QR Cọc
                </button>
              </form>
            ) : (
              <div className="text-center space-y-3">
                <img
                  src={qrResult.vietQrUrl}
                  alt="VietQR Cọc"
                  className="w-64 mx-auto rounded-xl border border-[#EADBC8]"
                />
                <div className="text-sm font-bold text-[#D98218]">
                  {formatVnd(qrResult.amount)}
                </div>
                <div className="text-xs text-[#7A6A58] bg-[#FBF7EE] p-2 rounded-lg font-mono">
                  {qrResult.description}
                </div>
                <button
                  type="button"
                  onClick={() => setQrResult(null)}
                  className="text-xs text-[#14532D] font-semibold underline cursor-pointer"
                >
                  Tạo mã khác
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
