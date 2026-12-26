import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Pencil,
  Play,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useSocket } from "@/contexts/socket-context";
import {
  ServicePrintModal,
  type ServiceTicketPrintData,
} from "@/components/services/ServicePrintModal";
import {
  SpaServiceAdminModal,
  type SpaServiceAdminData,
} from "@/components/services/SpaServiceAdminModal";
import { CustomerPetPicker } from "../components/CustomerPetPicker";
import { api, unwrap } from "../lib/api";
import type {
  CustomerSummary,
  PaymentMethod,
  PetSummary,
  SpaAppointmentItem,
  SpaAvailabilityResponse,
  SpaMetaResponse,
  SpaStatus,
} from "../types/services";

const formatVnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")}đ`;

const getVnToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
    new Date(),
  );

const formatTimeVn = (iso: string) =>
  new Date(iso).toLocaleTimeString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
  });

const STATUS_COLUMNS: {
  key: SpaStatus;
  title: string;
  badgeClass: string;
}[] = [
  {
    key: "BOOKED",
    title: "Đã đặt lịch",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-300",
  },
  {
    key: "CHECKED_IN",
    title: "Đã nhận bé",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-300",
  },
  {
    key: "IN_PROGRESS",
    title: "Đang làm Spa",
    badgeClass: "bg-orange-100 text-orange-800 border-orange-300",
  },
  {
    key: "COMPLETED",
    title: "Xong · Chờ thu tiền",
    badgeClass: "bg-emerald-100 text-[#14532D] border-emerald-300",
  },
];

export default function SpaPage() {
  const { socket } = useSocket();
  const { user } = useAuth();
  const canManageCatalog = user?.role === "ADMIN" || user?.role === "MANAGER";

  const [meta, setMeta] = useState<SpaMetaResponse>({
    services: [],
    branches: [],
    groomers: [],
  });
  const [appointments, setAppointments] = useState<SpaAppointmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyApptId, setBusyApptId] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<string>("ALL");
  const [date, setDate] = useState<string>(getVnToday());
  const [search, setSearch] = useState<string>("");
  const [showPaid, setShowPaid] = useState(false);
  const [toast, setToast] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Modal Quản trị Dịch vụ Spa & In 80mm
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] =
    useState<SpaServiceAdminData | null>(null);
  const [printData, setPrintData] = useState<ServiceTicketPrintData | null>(
    null,
  );

  // Modal Tạo lịch hẹn
  const [openCreate, setOpenCreate] = useState(false);
  const [pickerKey, setPickerKey] = useState(0);
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerSummary | null>(null);
  const [selectedPet, setSelectedPet] = useState<PetSummary | null>(null);
  const [formBranchId, setFormBranchId] = useState("");
  const [formServiceId, setFormServiceId] = useState("");
  const [formGroomerId, setFormGroomerId] = useState("");
  const [formScheduledAt, setFormScheduledAt] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() + 30);
    const pad = (v: number) => String(v).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  });
  const [formWeight, setFormWeight] = useState("");
  const [formExtraFee, setFormExtraFee] = useState("0");
  const [formDeposit, setFormDeposit] = useState("0");
  const [formNote, setFormNote] = useState("");
  const [availability, setAvailability] =
    useState<SpaAvailabilityResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modal QR Cọc
  const [qrModal, setQrModal] = useState<{
    appointmentId: string;
    code: string;
    amount: number;
    content: string;
    qrUrl: string;
  } | null>(null);

  // Modal Thanh toán & Đẩy POS
  const [checkoutTarget, setCheckoutTarget] =
    useState<SpaAppointmentItem | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>("CASH");
  const [payExtraFee, setPayExtraFee] = useState("0");
  const [payDiscount, setPayDiscount] = useState("0");
  const [payPointsToUse, setPayPointsToUse] = useState("0");
  const [checkoutQr, setCheckoutQr] = useState<{
    qrUrl: string;
    amountToPay: number;
  } | null>(null);

  const notify = (type: "ok" | "err", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  // Tách loadMeta: chỉ gọi 1 lần khi mở trang hoặc khi Admin sửa bảng giá
  const loadMeta = useCallback(async () => {
    try {
      const metaRes = await api.get("/spa/meta");
      const metaData = unwrap<SpaMetaResponse>(metaRes.data);
      setMeta(metaData);
      setFormBranchId((prev) => prev || metaData.branches[0]?.id || "");
      setFormServiceId((prev) => prev || metaData.services[0]?.id || "");
    } catch {
      notify("err", "Không thể tải cấu hình dịch vụ Spa.");
    }
  }, []);

  // Tách loadAppointments: chỉ gọi danh sách lịch hẹn, hỗ trợ silent mode không bật spinner
  const loadAppointments = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const apptRes = await api.get("/spa/appointments", {
          params: {
            branchId: branchId === "ALL" ? undefined : branchId,
            date: date || undefined,
            search: search.trim() || undefined,
          },
        });
        setAppointments(unwrap<SpaAppointmentItem[]>(apptRes.data));
      } catch {
        if (!silent) notify("err", "Không thể tải danh sách lịch hẹn Spa.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [branchId, date, search],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const metaRes = await api.get("/spa/meta");
        if (cancelled) return;
        const metaData = unwrap<SpaMetaResponse>(metaRes.data);
        setMeta(metaData);
        setFormBranchId((prev) => prev || metaData.branches[0]?.id || "");
        setFormServiceId((prev) => prev || metaData.services[0]?.id || "");
      } catch {
        if (!cancelled) {
          setToast({
            type: "err",
            text: "Không thể tải cấu hình dịch vụ Spa.",
          });
          window.setTimeout(() => setToast(null), 3500);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const apptRes = await api.get("/spa/appointments", {
          params: {
            branchId: branchId === "ALL" ? undefined : branchId,
            date: date || undefined,
            search: search.trim() || undefined,
          },
        });
        if (!cancelled) {
          setAppointments(unwrap<SpaAppointmentItem[]>(apptRes.data));
        }
      } catch {
        if (!cancelled) {
          setToast({
            type: "err",
            text: "Không thể tải danh sách lịch hẹn Spa.",
          });
          window.setTimeout(() => setToast(null), 3500);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [branchId, date, search]);

  useEffect(() => {
    if (!socket) return;
    const onSpaUpdated = (payload?: {
      action?: string;
      appointment?: SpaAppointmentItem;
    }) => {
      // Nếu socket mang theo object appointment mới -> cập nhật thẳng vào RAM, không cần refetch API
      if (payload?.appointment?.id && payload.action !== "CREATED") {
        const incoming = payload.appointment;
        setAppointments((prev) =>
          prev.some((a) => a.id === incoming.id)
            ? prev.map((a) => (a.id === incoming.id ? incoming : a))
            : prev,
        );
        return;
      }
      void loadAppointments(true);
    };
    socket.on("spa:updated", onSpaUpdated);
    return () => {
      socket.off("spa:updated", onSpaUpdated);
    };
  }, [socket, loadAppointments]);

  useEffect(() => {
    if (!openCreate || !formBranchId || !formScheduledAt || !formServiceId)
      return;
    const weight = Number(formWeight || selectedPet?.weight || 5);
    const species = selectedPet?.species || "ALL";

    const timer = setTimeout(async () => {
      try {
        const res = await api.get("/spa/availability", {
          params: {
            branchId: formBranchId,
            scheduledAt: new Date(formScheduledAt).toISOString(),
            serviceId: formServiceId,
            petWeight: weight,
            species,
          },
        });
        setAvailability(unwrap<SpaAvailabilityResponse>(res.data));
      } catch {
        setAvailability(null);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [
    openCreate,
    formBranchId,
    formScheduledAt,
    formServiceId,
    formWeight,
    selectedPet,
  ]);

  const openCreateModal = () => {
    setSelectedCustomer(null);
    setSelectedPet(null);
    setFormWeight("");
    setPickerKey((k) => k + 1);
    setOpenCreate(true);
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !selectedPet) {
      notify("err", "Vui lòng chọn Khách hàng và Thú cưng.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post("/spa/appointments", {
        branchId: formBranchId,
        customerId: selectedCustomer.id,
        petId: selectedPet.id,
        serviceId: formServiceId,
        groomerId: formGroomerId || null,
        scheduledAt: new Date(formScheduledAt).toISOString(),
        petWeight: Number(formWeight) || undefined,
        extraFee: Number(formExtraFee) || 0,
        depositAmount: Number(formDeposit) || 0,
        note: formNote.trim() || null,
      });
      const created = unwrap<SpaAppointmentItem>(res.data);
      notify("ok", "Đã đặt lịch Spa thành công!");
      setOpenCreate(false);
      setSelectedCustomer(null);
      setSelectedPet(null);
      setFormNote("");
      // Cập nhật lạc quan nếu cùng ngày lọc, rồi sync ngầm
      if (!date && (branchId === "ALL" || branchId === created.branchId)) {
        setAppointments((prev) => [created, ...prev]);
      }
      void loadAppointments(true);
    } catch {
      notify("err", "Không thể tạo lịch hẹn Spa.");
    } finally {
      setSubmitting(false);
    }
  };

  // OPTIMISTIC UI: Card nhảy cột ngay trong 0ms, lỗi thì rollback
  const handleTransition = async (id: string, nextStatus: SpaStatus) => {
    if (busyApptId === id) return;
    const snapshot = appointments;

    setBusyApptId(id);
    setAppointments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: nextStatus } : a)),
    );

    try {
      const res = await api.patch(`/spa/appointments/${id}/status`, {
        status: nextStatus,
      });
      const updated = unwrap<SpaAppointmentItem>(res.data);
      setAppointments((prev) => prev.map((a) => (a.id === id ? updated : a)));
      notify("ok", "Đã cập nhật tiến trình Spa.");
    } catch {
      setAppointments(snapshot);
      notify("err", "Cập nhật trạng thái thất bại.");
    } finally {
      setBusyApptId(null);
    }
  };

  const handleOpenDepositQr = async (appt: SpaAppointmentItem) => {
    try {
      const res = await api.post(`/spa/appointments/${appt.id}/deposit-qr`, {
        amount:
          appt.depositAmount > 0
            ? appt.depositAmount
            : Math.round(appt.totalAmount * 0.3),
      });
      setQrModal(
        unwrap<{
          appointmentId: string;
          code: string;
          amount: number;
          content: string;
          qrUrl: string;
        }>(res.data),
      );
    } catch {
      notify("err", "Không thể tạo mã VietQR thu cọc.");
    }
  };

  const handleConfirmDeposit = async (appointmentId: string) => {
    const snapshot = appointments;
    setAppointments((prev) =>
      prev.map((a) =>
        a.id === appointmentId ? { ...a, depositPaid: true } : a,
      ),
    );
    setQrModal(null);

    try {
      const res = await api.post(
        `/spa/appointments/${appointmentId}/confirm-deposit`,
      );
      const updated = unwrap<SpaAppointmentItem>(res.data);
      setAppointments((prev) =>
        prev.map((a) => (a.id === appointmentId ? updated : a)),
      );
      notify("ok", "Đã xác nhận thu cọc!");
    } catch {
      setAppointments(snapshot);
      notify("err", "Lỗi xác nhận tiền cọc.");
    }
  };

  const openCheckout = (appt: SpaAppointmentItem) => {
    setCheckoutTarget(appt);
    setPayMethod("CASH");
    setPayExtraFee(String(appt.extraFee));
    setPayDiscount(String(appt.discountAmount));
    setPayPointsToUse("0");
    setCheckoutQr(null);
  };

  const spaBaseRemaining = checkoutTarget
    ? Math.max(
        0,
        checkoutTarget.servicePrice +
          (Number(payExtraFee) || 0) -
          (Number(payDiscount) || 0) -
          (checkoutTarget.depositPaid ? checkoutTarget.depositAmount : 0),
      )
    : 0;
  const spaMaxPoints = checkoutTarget
    ? Math.min(
        checkoutTarget.customer.points ?? 0,
        Math.floor(spaBaseRemaining / 1000),
      )
    : 0;
  const spaPointsNum = Math.min(
    spaMaxPoints,
    Math.max(0, Math.floor(Number(payPointsToUse) || 0)),
  );
  const spaLoyaltyDiscount = spaPointsNum * 1000;
  const spaFinalToPay = Math.max(0, spaBaseRemaining - spaLoyaltyDiscount);

  const handleCheckoutSubmit = async () => {
    if (!checkoutTarget) return;
    const targetId = checkoutTarget.id;
    setSubmitting(true);
    try {
      const res = await api.post(`/spa/appointments/${targetId}/checkout`, {
        paymentMethod: payMethod,
        extraFee: Number(payExtraFee) || 0,
        discountAmount: Number(payDiscount) || 0,
        pointsToUse: spaPointsNum,
      });
      const data = unwrap<{
        qrUrl: string | null;
        amountToPay: number;
        appointment?: SpaAppointmentItem;
      }>(res.data);

      if (data.appointment) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === targetId ? data.appointment! : a)),
        );
      }

      if (data.qrUrl) {
        setCheckoutQr({ qrUrl: data.qrUrl, amountToPay: data.amountToPay });
        notify("ok", "Đã đẩy hóa đơn sang POS. Quét VietQR để hoàn tất!");
      } else {
        setCheckoutTarget(null);
        notify("ok", "Đã thanh toán Spa & xuất hóa đơn POS!");
      }
      void loadAppointments(true);
    } catch (err: any) {
      notify(
        "err",
        err?.response?.data?.message || "Lỗi thanh toán hóa đơn Spa.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmFinalPayment = async () => {
    if (!checkoutTarget) return;
    const targetId = checkoutTarget.id;
    const snapshot = appointments;

    setAppointments((prev) =>
      prev.map((a) => (a.id === targetId ? { ...a, status: "PAID" } : a)),
    );
    setCheckoutTarget(null);
    setCheckoutQr(null);

    try {
      const res = await api.post(
        `/spa/appointments/${targetId}/confirm-payment`,
      );
      const updated = unwrap<SpaAppointmentItem>(res.data);
      setAppointments((prev) =>
        prev.map((a) => (a.id === targetId ? updated : a)),
      );
      notify("ok", "Đã xác nhận thanh toán thành công!");
    } catch {
      setAppointments(snapshot);
      notify("err", "Không thể xác nhận thanh toán.");
    }
  };

  const openSpaPrint = (
    item: SpaAppointmentItem,
    mode: "CHECKIN_SLIP" | "INVOICE",
  ) => {
    const depositUsed = item.depositPaid ? item.depositAmount : 0;
    setPrintData({
      mode,
      category: "SPA",
      ticketCode: item.order?.orderCode || item.code,
      branchName: `Golden Petshop - ${item.branch.code}`,
      createdAt: item.scheduledAt,
      customerName: item.customer.name,
      customerPhone: item.customer.phone,
      petName: item.pet.name,
      petBreedOrSpecies: item.pet.species === "CAT" ? "Mèo" : "Chó",
      petWeight: item.petWeightSnapshot,
      petNote: item.note,
      itemTitle: item.service.name,
      itemSubtitle:
        item.extraFee > 0 ? `Phụ phí: ${formatVnd(item.extraFee)}` : undefined,
      unitPrice: item.totalAmount,
      quantityOrNights: 1,
      subtotal: item.totalAmount,
      depositPaidAmount: depositUsed,
      finalAmount: item.totalAmount - depositUsed,
      paymentStatusLabel:
        item.status === "PAID"
          ? "ĐÃ THANH TOÁN"
          : item.depositPaid
            ? "ĐÃ CỌC"
            : "CHƯA THU TIỀN",
      staffName: item.groomer?.fullName ?? undefined,
    });
  };

  const paidAppointments = useMemo(
    () => appointments.filter((a) => a.status === "PAID"),
    [appointments],
  );

  return (
    <div className="text-[#2C241B] space-y-5">
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium ${
            toast.type === "ok"
              ? "bg-[#14532D] text-white border-[#14532D]"
              : "bg-red-600 text-white border-red-700"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-[#FFFDF9] p-5 rounded-2xl border border-[#E6DEC8] shadow-sm">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-[#D98218]/15 text-[#D98218]">
              <Scissors className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-[#2C241B]">
                Spa & Grooming — Chăm sóc Thú cưng
              </h1>
              <p className="text-sm text-[#7A6A58]">
                Đặt lịch tính giá tự động theo cân nặng · Theo dõi tiến trình
                real-time · Thu QR cọc & đẩy POS
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => void loadAppointments()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] hover:bg-[#F5EEDB] text-sm font-medium transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </button>

          {canManageCatalog && (
            <button
              type="button"
              onClick={() => {
                setEditingService(null);
                setServiceModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#14532D] text-[#14532D] hover:bg-[#14532D]/10 text-sm font-semibold transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Thêm dịch vụ Spa
            </button>
          )}

          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D98218] hover:bg-[#B86B11] text-white text-sm font-semibold shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Đặt lịch Spa
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-[#FFFDF9] p-4 rounded-2xl border border-[#E6DEC8]">
        <div className="relative">
          <Search className="w-4 h-4 text-[#7A6A58] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã lịch, SĐT, tên khách, tên bé..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] text-sm focus:outline-none focus:border-[#D98218]"
          />
        </div>

        <select
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] text-sm"
        >
          <option value="ALL">Tất cả chi nhánh</option>
          {meta.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code} — {b.name}
            </option>
          ))}
        </select>

        <div className="relative">
          <Calendar className="w-4 h-4 text-[#7A6A58] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] text-sm"
          />
        </div>

        <button
          onClick={() => setShowPaid((v) => !v)}
          className={`px-3 py-2 rounded-xl border text-sm font-medium transition cursor-pointer ${
            showPaid
              ? "bg-[#14532D] text-white border-[#14532D]"
              : "bg-[#FBF7EE] text-[#2C241B] border-[#E6DEC8]"
          }`}
        >
          {showPaid
            ? `Ẩn đơn đã thu tiền (${paidAppointments.length})`
            : `Xem đơn đã thu tiền (${paidAppointments.length})`}
        </button>
      </div>

      {/* Thanh Quản trị Bảng giá Spa */}
      {canManageCatalog && meta.services.length > 0 && (
        <div className="bg-[#FFFDF9] p-3.5 rounded-2xl border border-[#E6DEC8] flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-[#7A6A58] mr-1">
            Bảng giá Spa ({meta.services.length}):
          </span>
          {meta.services.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setEditingService(s as unknown as SpaServiceAdminData);
                setServiceModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#FBF7EE] border border-[#E6DEC8] hover:border-[#D98218] text-xs font-medium cursor-pointer"
            >
              <span>
                {s.name} ({s.durationMinutes}p)
              </span>
              <Pencil className="w-3 h-3 text-[#D98218]" />
            </button>
          ))}
        </div>
      )}

      {/* Kanban 4 Bước Tiến trình */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {STATUS_COLUMNS.map((col) => {
          const items = appointments.filter((a) => a.status === col.key);
          return (
            <div
              key={col.key}
              className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] flex flex-col min-h-[420px]"
            >
              <div className="p-3.5 border-b border-[#E6DEC8] flex items-center justify-between">
                <span
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${col.badgeClass}`}
                >
                  {col.title}
                </span>
                <span className="text-xs font-semibold text-[#7A6A58]">
                  {items.length} bé
                </span>
              </div>

              <div className="p-3 space-y-3 flex-1 overflow-y-auto">
                {items.length === 0 ? (
                  <div className="text-center py-10 text-xs text-[#7A6A58]">
                    Chưa có lịch hẹn ở bước này
                  </div>
                ) : (
                  items.map((item) => {
                    const isBusy = busyApptId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-xl bg-[#FBF7EE] border border-[#E6DEC8] space-y-2.5 hover:border-[#D98218] transition"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#D98218]">
                            {item.code}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[#2C241B]">
                            <Clock className="w-3.5 h-3.5 text-[#7A6A58]" />
                            {formatTimeVn(item.scheduledAt)}
                          </span>
                        </div>

                        <div>
                          <div className="font-bold text-sm text-[#2C241B] flex items-center justify-between">
                            <span>
                              {item.pet.name} (
                              {item.pet.species === "CAT" ? "Mèo" : "Chó"} ·{" "}
                              {item.petWeightSnapshot}kg)
                            </span>
                            <span className="text-xs font-normal text-[#7A6A58]">
                              {item.branch.code}
                            </span>
                          </div>
                          <div className="text-xs text-[#7A6A58]">
                            Chủ: {item.customer.name} — {item.customer.phone}
                          </div>
                        </div>

                        <div className="text-xs bg-[#FFFDF9] p-2 rounded-lg border border-[#E6DEC8]/80 space-y-1">
                          <div className="font-semibold text-[#2C241B]">
                            {item.service.name}
                          </div>
                          <div className="flex items-center justify-between text-[#7A6A58]">
                            <span>
                              Groomer:{" "}
                              {item.groomer?.fullName || "Chưa phân công"}
                            </span>
                            <span className="font-bold text-[#14532D]">
                              {formatVnd(item.totalAmount)}
                            </span>
                          </div>
                          {item.depositAmount > 0 && (
                            <div className="flex items-center justify-between pt-1 border-t border-dashed border-[#E6DEC8]">
                              <span>Cọc: {formatVnd(item.depositAmount)}</span>
                              <span
                                className={`font-semibold ${
                                  item.depositPaid
                                    ? "text-[#14532D]"
                                    : "text-[#D98218]"
                                }`}
                              >
                                {item.depositPaid
                                  ? "✓ Đã thu cọc"
                                  : "Chờ thu cọc"}
                              </span>
                            </div>
                          )}
                        </div>

                        {item.note && (
                          <p className="text-xs italic text-[#7A6A58] bg-amber-50/70 px-2 py-1 rounded">
                            “{item.note}”
                          </p>
                        )}

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {item.status === "BOOKED" && (
                            <>
                              <button
                                disabled={isBusy}
                                onClick={() =>
                                  void handleTransition(item.id, "CHECKED_IN")
                                }
                                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#14532D] hover:bg-[#0f3f22] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                Nhận bé
                              </button>
                              {!item.depositPaid && (
                                <button
                                  onClick={() => void handleOpenDepositQr(item)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D98218] text-[#D98218] hover:bg-[#D98218]/10 text-xs font-semibold cursor-pointer"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  QR Cọc
                                </button>
                              )}
                            </>
                          )}

                          {item.status === "CHECKED_IN" && (
                            <button
                              disabled={isBusy}
                              onClick={() =>
                                void handleTransition(item.id, "IN_PROGRESS")
                              }
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#D98218] hover:bg-[#B86B11] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Bắt đầu làm
                            </button>
                          )}

                          {item.status === "IN_PROGRESS" && (
                            <button
                              disabled={isBusy}
                              onClick={() =>
                                void handleTransition(item.id, "COMPLETED")
                              }
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#14532D] hover:bg-[#0f3f22] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Hoàn thành
                            </button>
                          )}

                          {item.status === "COMPLETED" && (
                            <button
                              onClick={() => openCheckout(item)}
                              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#D98218] hover:bg-[#B86B11] text-white text-xs font-semibold cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              Thanh toán POS
                            </button>
                          )}

                          {(item.status === "CHECKED_IN" ||
                            item.status === "IN_PROGRESS" ||
                            item.status === "COMPLETED") && (
                            <button
                              type="button"
                              onClick={() =>
                                openSpaPrint(
                                  item,
                                  item.status === "COMPLETED"
                                    ? "INVOICE"
                                    : "CHECKIN_SLIP",
                                )
                              }
                              title="In phiếu 80mm"
                              className="inline-flex items-center justify-center p-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9] text-[#2C241B] hover:bg-[#F5EEDB] cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bảng đơn đã thanh toán */}
      {showPaid && (
        <div className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] p-4">
          <h2 className="font-bold text-sm mb-3 text-[#14532D]">
            Đơn Spa đã thanh toán trong ngày
          </h2>
          {paidAppointments.length === 0 ? (
            <p className="text-xs text-[#7A6A58]">
              Chưa có đơn nào hoàn tất thanh toán.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {paidAppointments.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-xl bg-[#FBF7EE] border border-[#E6DEC8] text-xs space-y-1"
                >
                  <div className="flex justify-between items-center font-bold">
                    <span>{p.code}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[#14532D]">
                        {formatVnd(p.totalAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openSpaPrint(p, "INVOICE")}
                        title="In lại hóa đơn 80mm"
                        className="p-1 rounded border border-[#E6DEC8] bg-white hover:bg-[#F5EEDB] cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div>
                    Bé {p.pet.name} ({p.petWeightSnapshot}kg) · {p.service.name}
                  </div>
                  <div className="text-[#7A6A58]">
                    POS: {p.order?.orderCode || "Đã thanh toán"} ·{" "}
                    {p.customer.name}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Đặt lịch Spa */}
      {openCreate && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E6DEC8] pb-3">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#D98218]" />
                Đặt lịch Spa — Tính giá theo cân nặng
              </h2>
              <button
                onClick={() => setOpenCreate(false)}
                className="p-1 rounded-lg hover:bg-[#F5EEDB] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreateAppointment}
              className="space-y-3.5 text-sm"
            >
              <CustomerPetPicker
                key={pickerKey}
                onError={(msg) => notify("err", msg)}
                onSelect={(cust, pet) => {
                  setSelectedCustomer(cust);
                  setSelectedPet(pet);
                  if (pet?.weight) setFormWeight(String(pet.weight));
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Cân nặng thực tế (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.2"
                    value={formWeight}
                    onChange={(e) => setFormWeight(e.target.value)}
                    placeholder="VD: 5.5"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Chi nhánh
                  </label>
                  <select
                    value={formBranchId}
                    onChange={(e) => setFormBranchId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  >
                    {meta.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Dịch vụ Spa
                  </label>
                  <select
                    value={formServiceId}
                    onChange={(e) => setFormServiceId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  >
                    {meta.services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.durationMinutes}p)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Giờ hẹn
                  </label>
                  <input
                    type="datetime-local"
                    value={formScheduledAt}
                    onChange={(e) => setFormScheduledAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Groomer phụ trách
                </label>
                <select
                  value={formGroomerId}
                  onChange={(e) => setFormGroomerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                >
                  <option value="">-- Tự động / Chưa phân công --</option>
                  {meta.groomers.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.fullName}{" "}
                      {availability?.busyGroomerIds.includes(g.id)
                        ? "(Đang bận giờ này)"
                        : ""}
                    </option>
                  ))}
                </select>
              </div>

              {availability && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
                    availability.available
                      ? "bg-emerald-50 border-emerald-300 text-[#14532D]"
                      : "bg-red-50 border-red-300 text-red-700"
                  }`}
                >
                  <div>
                    <div className="font-bold">
                      {availability.available
                        ? `✓ Còn chỗ (${availability.overlappingCount}/${availability.maxSlots} bàn đang bận)`
                        : `⚠ Khung giờ này đã kín (${availability.overlappingCount}/${availability.maxSlots} bàn)`}
                    </div>
                  </div>
                  {availability.estimatedPrice !== null && (
                    <div className="text-right">
                      <span className="text-[#7A6A58]">
                        Giá theo cân nặng:{" "}
                      </span>
                      <span className="text-sm font-bold">
                        {formatVnd(availability.estimatedPrice)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Phụ phí (gỡ rối/ve...)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formExtraFee}
                    onChange={(e) => setFormExtraFee(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Tiền cọc dự kiến (VND)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formDeposit}
                    onChange={(e) => setFormDeposit(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Lưu ý tình trạng bé / Yêu cầu kiểu cắt
                </label>
                <textarea
                  rows={2}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  placeholder="VD: Bé hơi nhát máy sấy, cắt gọn chân..."
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOpenCreate(false)}
                  className="px-4 py-2 rounded-xl border border-[#E6DEC8] text-sm font-medium cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-[#D98218] hover:bg-[#B86B11] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {submitting ? "Đang lưu..." : "Tạo lịch hẹn"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal QR Cọc */}
      {qrModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] w-full max-w-sm p-5 text-center space-y-3">
            <h3 className="font-bold text-base">
              VietQR Thu Cọc · {qrModal.code}
            </h3>
            <img
              src={qrModal.qrUrl}
              alt="VietQR Deposit"
              className="w-56 h-56 mx-auto rounded-xl border border-[#E6DEC8]"
            />
            <div className="text-sm">
              Số tiền cọc:{" "}
              <span className="font-bold text-[#D98218]">
                {formatVnd(qrModal.amount)}
              </span>
            </div>
            <div className="text-xs text-[#7A6A58]">
              Nội dung: {qrModal.content}
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setQrModal(null)}
                className="flex-1 py-2 rounded-xl border border-[#E6DEC8] text-sm cursor-pointer"
              >
                Đóng
              </button>
              <button
                onClick={() => void handleConfirmDeposit(qrModal.appointmentId)}
                className="flex-1 py-2 rounded-xl bg-[#14532D] text-white text-sm font-semibold cursor-pointer"
              >
                Đã nhận cọc
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Thanh toán & Đẩy POS */}
      {checkoutTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E6DEC8] pb-2">
              <h3 className="font-bold text-base">
                Thanh toán Spa · {checkoutTarget.code}
              </h3>
              <button
                onClick={() => setCheckoutTarget(null)}
                className="p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!checkoutQr ? (
              <div className="space-y-3 text-sm">
                <div className="p-3 rounded-xl bg-[#FBF7EE] border border-[#E6DEC8] space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>
                      Giá dịch vụ ({checkoutTarget.petWeightSnapshot}kg):
                    </span>
                    <span className="font-semibold">
                      {formatVnd(checkoutTarget.servicePrice)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Đã cọc:</span>
                    <span className="font-semibold text-[#14532D]">
                      -
                      {formatVnd(
                        checkoutTarget.depositPaid
                          ? checkoutTarget.depositAmount
                          : 0,
                      )}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      Phụ phí phát sinh
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={payExtraFee}
                      onChange={(e) => setPayExtraFee(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      Giảm giá
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={payDiscount}
                      onChange={(e) => setPayDiscount(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Phương thức thanh toán
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(e.target.value as PaymentMethod)
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  >
                    <option value="CASH">Tiền mặt (CASH)</option>
                    <option value="VIETQR">Chuyển khoản VietQR</option>
                    <option value="BANK_TRANSFER">
                      Chuyển khoản ngân hàng
                    </option>
                    <option value="MPOS">Quẹt thẻ MPOS</option>
                  </select>
                </div>

                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#B86B11]">
                      Đổi điểm Loyalty (Có:{" "}
                      {checkoutTarget.customer.points ?? 0} điểm)
                    </span>
                    {spaMaxPoints > 0 && (
                      <button
                        type="button"
                        onClick={() => setPayPointsToUse(String(spaMaxPoints))}
                        className="font-bold text-[#D98218] underline cursor-pointer"
                      >
                        Dùng tối đa ({spaMaxPoints})
                      </button>
                    )}
                  </div>
                  {(checkoutTarget.customer.points ?? 0) > 0 ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={spaMaxPoints}
                        value={payPointsToUse}
                        onChange={(e) => setPayPointsToUse(e.target.value)}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-white font-bold tabular-nums"
                      />
                      <span className="font-bold text-[#14532D] shrink-0">
                        -{formatVnd(spaLoyaltyDiscount)}
                      </span>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#7A6A58]">
                      Khách chưa có điểm tích lũy khả dụng (1 điểm = 1.000đ).
                    </p>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-[#14532D]/10 border border-[#14532D]/20 flex items-center justify-between">
                  <span className="font-semibold text-[#14532D]">
                    Cần thu còn lại:
                  </span>
                  <span className="text-lg font-bold text-[#14532D]">
                    {formatVnd(spaFinalToPay)}
                  </span>
                </div>

                <button
                  onClick={() => void handleCheckoutSubmit()}
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-[#D98218] hover:bg-[#B86B11] text-white font-semibold cursor-pointer"
                >
                  {submitting ? "Đang xử lý..." : "Xác nhận & Đẩy hóa đơn POS"}
                </button>
              </div>
            ) : (
              <div className="text-center space-y-3">
                <img
                  src={checkoutQr.qrUrl}
                  alt="VietQR Checkout"
                  className="w-56 h-56 mx-auto rounded-xl border"
                />
                <div className="font-bold text-[#D98218] text-lg">
                  {formatVnd(checkoutQr.amountToPay)}
                </div>
                <button
                  onClick={() => void handleConfirmFinalPayment()}
                  className="w-full py-2.5 rounded-xl bg-[#14532D] text-white font-semibold cursor-pointer"
                >
                  Xác nhận đã nhận đủ tiền
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Quản trị Dịch vụ Spa & In Phiếu 80mm */}
      <SpaServiceAdminModal
        open={serviceModalOpen}
        editingService={editingService}
        onNotify={notify}
        onClose={() => setServiceModalOpen(false)}
        onSaved={() => {
          void loadMeta();
          void loadAppointments(true);
        }}
      />

      <ServicePrintModal data={printData} onClose={() => setPrintData(null)} />
    </div>
  );
}
