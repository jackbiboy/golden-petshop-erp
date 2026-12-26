import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BedDouble,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Home,
  LogIn,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Utensils,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useSocket } from "@/contexts/socket-context";
import {
  HotelRoomAdminModal,
  type HotelRoomFormData,
} from "@/components/services/HotelRoomAdminModal";
import {
  ServicePrintModal,
  type ServiceTicketPrintData,
} from "@/components/services/ServicePrintModal";
import { CustomerPetPicker } from "../components/CustomerPetPicker";
import { api, getErrorMessage, unwrap } from "../lib/api";
import type {
  BranchItem,
  CustomerSummary,
  HotelAvailabilityItem,
  HotelBookingItem,
  HotelCareLogType,
  HotelRoomItem,
  PaymentMethod,
  PetSummary,
} from "../types/services";

const formatVnd = (n: number) => `${Math.round(n).toLocaleString("vi-VN")}đ`;
const formatDateVn = (iso: string) =>
  new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const formatDateTimeVn = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const LOG_TYPE_LABEL: Record<HotelCareLogType, string> = {
  FEEDING: "Ăn uống",
  POTTY: "Đi vệ sinh",
  PLAY: "Vận động / Chơi",
  HEALTH_CHECK: "Kiểm tra sức khỏe",
  MEDICATION: "Uống thuốc",
};

const CARE_QUICK_CHIPS = [
  "Ăn hết 100% khẩu phần, uống nước tốt",
  "Đi vệ sinh bình thường, phân khuôn",
  "Bé vui vẻ, vận động khỏe mạnh",
  "Đã vệ sinh chuồng & thay nước sạch",
];

export default function HotelPage() {
  const { socket } = useSocket();
  const { user } = useAuth();
  const canManageCatalog = user?.role === "ADMIN" || user?.role === "MANAGER";

  const [rooms, setRooms] = useState<HotelRoomItem[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [branchId, setBranchId] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Modal Quản trị Phòng Hotel & In 80mm
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<HotelRoomFormData | null>(
    null,
  );
  const [printData, setPrintData] = useState<ServiceTicketPrintData | null>(
    null,
  );

  // Modal Đặt phòng / Check-in
  const [openCreate, setOpenCreate] = useState(false);
  const [pickerKey, setPickerKey] = useState(0);
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerSummary | null>(null);
  const [selectedPet, setSelectedPet] = useState<PetSummary | null>(null);
  const [formBranchId, setFormBranchId] = useState("");
  const [checkInDate, setCheckInDate] = useState(() =>
    new Date().toISOString().slice(0, 16),
  );
  const [expectedCheckOutDate, setExpectedCheckOutDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().slice(0, 16);
  });
  const [availableRooms, setAvailableRooms] = useState<HotelAvailabilityItem[]>(
    [],
  );
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const [depositAmount, setDepositAmount] = useState("200000");
  const [feedingInstruction, setFeedingInstruction] = useState("");
  const [belongings, setBelongings] = useState("");
  const [checkInImmediately, setCheckInImmediately] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Modal Nhật ký chăm sóc
  const [careBookingId, setCareBookingId] = useState<string | null>(null);
  const [logType, setLogType] = useState<HotelCareLogType>("FEEDING");
  const [logContent, setLogContent] = useState("");

  // Modal QR Cọc
  const [qrModal, setQrModal] = useState<{
    bookingId: string;
    code: string;
    amount: number;
    content: string;
    qrUrl: string;
  } | null>(null);

  // Modal Check-out
  const [checkoutBooking, setCheckoutBooking] =
    useState<HotelBookingItem | null>(null);
  const [checkoutExtraFee, setCheckoutExtraFee] = useState("0");
  const [checkoutMethod, setCheckoutMethod] = useState<PaymentMethod>("CASH");
  const [checkoutPointsToUse, setCheckoutPointsToUse] = useState("0");
  const [checkoutQr, setCheckoutQr] = useState<{
    qrUrl: string;
    amountToPay: number;
    actualNights: number;
  } | null>(null);

  const notify = (type: "ok" | "err", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.get("/hotel/rooms", {
          params: { branchId: branchId === "ALL" ? undefined : branchId },
        });
        const data = unwrap<{ rooms: HotelRoomItem[]; branches: BranchItem[] }>(
          res.data,
        );
        setRooms(data.rooms);
        setBranches(data.branches);
        setFormBranchId((prev) => prev || data.branches[0]?.id || "");
      } catch {
        if (!silent) notify("err", "Không thể tải sơ đồ phòng Pet Hotel.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [branchId],
  );

  const careBooking = useMemo(
    () =>
      rooms.find((r) => r.activeBooking?.id === careBookingId)?.activeBooking ??
      null,
    [rooms, careBookingId],
  );

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get("/hotel/rooms", {
          params: { branchId: branchId === "ALL" ? undefined : branchId },
        });
        if (cancelled) return;
        const data = unwrap<{ rooms: HotelRoomItem[]; branches: BranchItem[] }>(
          res.data,
        );
        setRooms(data.rooms);
        setBranches(data.branches);
        setFormBranchId((prev) => prev || data.branches[0]?.id || "");
      } catch {
        if (!cancelled) {
          setToast({
            type: "err",
            text: "Không thể tải sơ đồ phòng Pet Hotel.",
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
  }, [branchId]);

  useEffect(() => {
    if (!socket) return;
    const onHotelUpdated = () => {
      void loadOverview(true);
    };
    socket.on("hotel:updated", onHotelUpdated);
    socket.on("hotel:care_log_added", onHotelUpdated);
    return () => {
      socket.off("hotel:updated", onHotelUpdated);
      socket.off("hotel:care_log_added", onHotelUpdated);
    };
  }, [socket, loadOverview]);

  useEffect(() => {
    if (!openCreate || !formBranchId || !checkInDate || !expectedCheckOutDate)
      return;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get("/hotel/availability", {
          params: {
            branchId: formBranchId,
            checkInDate: new Date(checkInDate).toISOString(),
            expectedCheckOutDate: new Date(expectedCheckOutDate).toISOString(),
            species: selectedPet?.species || undefined,
            petWeight: selectedPet?.weight || undefined,
          },
        });
        const list = unwrap<HotelAvailabilityItem[]>(res.data);
        setAvailableRooms(list);
        if (!selectedRoomId) {
          const firstOpen = list.find((r) => r.isAvailable);
          if (firstOpen) setSelectedRoomId(firstOpen.id);
        }
      } catch {
        setAvailableRooms([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [
    openCreate,
    formBranchId,
    checkInDate,
    expectedCheckOutDate,
    selectedPet,
    selectedRoomId,
  ]);

  const openCreateModal = (room?: HotelRoomItem) => {
    if (room) {
      setFormBranchId(room.branchId);
      setSelectedRoomId(room.id);
    } else {
      setSelectedRoomId("");
    }
    setSelectedCustomer(null);
    setSelectedPet(null);
    setPickerKey((k) => k + 1);
    setOpenCreate(true);
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !selectedPet || !selectedRoomId) {
      notify("err", "Vui lòng chọn Khách hàng, Thú cưng và Phòng trống.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/hotel/bookings", {
        branchId: formBranchId,
        roomId: selectedRoomId,
        customerId: selectedCustomer.id,
        petId: selectedPet.id,
        checkInDate: new Date(checkInDate).toISOString(),
        expectedCheckOutDate: new Date(expectedCheckOutDate).toISOString(),
        depositAmount: Number(depositAmount) || 0,
        feedingInstruction: feedingInstruction.trim() || null,
        belongings: belongings.trim() || null,
        checkInImmediately,
      });
      notify(
        "ok",
        checkInImmediately
          ? "Đã Check-in nhận bé vào phòng!"
          : "Đã đặt giữ phòng thành công!",
      );
      setOpenCreate(false);
      setSelectedCustomer(null);
      setSelectedPet(null);
      setFeedingInstruction("");
      setBelongings("");
      void loadOverview(true);
    } catch (err) {
      notify("err", getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  // OPTIMISTIC UI: Chuyển phòng RESERVED -> OCCUPIED tức thì
  const handleCheckInReserved = async (bookingId: string) => {
    if (busyBookingId === bookingId) return;
    const snapshot = rooms;
    setBusyBookingId(bookingId);
    setRooms((prev) =>
      prev.map((r) =>
        r.activeBooking?.id === bookingId
          ? {
              ...r,
              occupancyState: "OCCUPIED",
              activeBooking: { ...r.activeBooking, status: "CHECKED_IN" },
            }
          : r,
      ),
    );

    try {
      await api.post(`/hotel/bookings/${bookingId}/check-in`);
      notify("ok", "Đã Check-in nhận bé!");
      void loadOverview(true);
    } catch (err) {
      setRooms(snapshot);
      notify("err", getErrorMessage(err));
    } finally {
      setBusyBookingId(null);
    }
  };

  // OPTIMISTIC UI: Hiện nhật ký chăm sóc tức thì
  const handleAddCareLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!careBooking || !logContent.trim()) return;
    const content = logContent.trim();
    const bookingId = careBooking.id;
    const snapshot = rooms;
    const tempLog = {
      id: `temp-${Date.now()}`,
      bookingId,
      logType,
      content,
      loggedAt: new Date().toISOString(),
      staff: {
        id: user?.id ?? "me",
        fullName: user?.fullName ?? "Nhân viên",
      },
    };

    setLogContent("");
    setRooms((prev) =>
      prev.map((r) =>
        r.activeBooking?.id === bookingId
          ? {
              ...r,
              activeBooking: {
                ...r.activeBooking,
                careLogs: [tempLog, ...r.activeBooking.careLogs],
              },
            }
          : r,
      ),
    );

    try {
      await api.post(`/hotel/bookings/${bookingId}/care-logs`, {
        logType,
        content,
      });
      notify("ok", "Đã lưu nhật ký chăm sóc.");
      void loadOverview(true);
    } catch (err) {
      setRooms(snapshot);
      setLogContent(content);
      notify("err", getErrorMessage(err));
    }
  };

  const handleOpenDepositQr = async (booking: HotelBookingItem) => {
    try {
      const res = await api.post(`/hotel/bookings/${booking.id}/deposit-qr`, {
        amount:
          booking.depositAmount > 0
            ? booking.depositAmount
            : Math.round(booking.totalAmount * 0.5),
      });
      setQrModal(
        unwrap<{
          bookingId: string;
          code: string;
          amount: number;
          content: string;
          qrUrl: string;
        }>(res.data),
      );
    } catch {
      notify("err", "Không thể tạo QR cọc.");
    }
  };

  const handleConfirmDeposit = async (bookingId: string) => {
    const snapshot = rooms;
    setQrModal(null);
    setRooms((prev) =>
      prev.map((r) =>
        r.activeBooking?.id === bookingId
          ? {
              ...r,
              activeBooking: { ...r.activeBooking, depositPaid: true },
            }
          : r,
      ),
    );

    try {
      await api.post(`/hotel/bookings/${bookingId}/confirm-deposit`);
      notify("ok", "Đã xác nhận tiền cọc!");
      void loadOverview(true);
    } catch (err) {
      setRooms(snapshot);
      notify("err", getErrorMessage(err));
    }
  };

  const hotelEstimatedNights = checkoutBooking
    ? Math.max(
        1,
        Math.ceil(
          Math.max(1, nowMs - new Date(checkoutBooking.checkInDate).getTime()) /
            (1000 * 60 * 60 * 24),
        ),
      )
    : 1;
  const hotelBaseRemaining = checkoutBooking
    ? Math.max(
        0,
        hotelEstimatedNights * checkoutBooking.pricePerNightSnapshot +
          (Number(checkoutExtraFee) || 0) -
          (checkoutBooking.depositPaid ? checkoutBooking.depositAmount : 0),
      )
    : 0;
  const hotelMaxPoints = checkoutBooking
    ? Math.min(
        checkoutBooking.customer.points ?? 0,
        Math.floor(hotelBaseRemaining / 1000),
      )
    : 0;
  const hotelPointsNum = Math.min(
    hotelMaxPoints,
    Math.max(0, Math.floor(Number(checkoutPointsToUse) || 0)),
  );
  const hotelLoyaltyDiscount = hotelPointsNum * 1000;
  const hotelFinalToPay = Math.max(
    0,
    hotelBaseRemaining - hotelLoyaltyDiscount,
  );

  const handleCheckoutSubmit = async () => {
    if (!checkoutBooking) return;
    const targetBookingId = checkoutBooking.id;
    setSubmitting(true);
    try {
      const res = await api.post(
        `/hotel/bookings/${targetBookingId}/check-out`,
        {
          paymentMethod: checkoutMethod,
          extraFee: Number(checkoutExtraFee) || 0,
          pointsToUse: hotelPointsNum,
        },
      );
      const data = unwrap<{
        qrUrl: string | null;
        amountToPay: number;
        actualNights: number;
      }>(res.data);

      if (data.qrUrl) {
        setCheckoutQr({
          qrUrl: data.qrUrl,
          amountToPay: data.amountToPay,
          actualNights: data.actualNights,
        });
        notify("ok", "Đã Check-out, vui lòng quét VietQR phần còn lại.");
      } else {
        setRooms((prev) =>
          prev.map((r) =>
            r.activeBooking?.id === targetBookingId
              ? { ...r, occupancyState: "AVAILABLE", activeBooking: null }
              : r,
          ),
        );
        setCheckoutBooking(null);
        notify(
          "ok",
          `Check-out thành công (${data.actualNights} đêm) & đã xuất hóa đơn POS!`,
        );
      }
      void loadOverview(true);
    } catch (err) {
      notify("err", getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmHotelPayment = async () => {
    if (!checkoutBooking) return;
    const targetBookingId = checkoutBooking.id;
    const snapshot = rooms;

    setRooms((prev) =>
      prev.map((r) =>
        r.activeBooking?.id === targetBookingId
          ? { ...r, occupancyState: "AVAILABLE", activeBooking: null }
          : r,
      ),
    );
    setCheckoutBooking(null);
    setCheckoutQr(null);

    try {
      await api.post(`/hotel/bookings/${targetBookingId}/confirm-payment`);
      notify("ok", "Đã xác nhận thanh toán hóa đơn Pet Hotel!");
      void loadOverview(true);
    } catch (err) {
      setRooms(snapshot);
      notify("err", getErrorMessage(err));
    }
  };

  const openHotelPrint = (
    room: HotelRoomItem,
    booking: HotelBookingItem,
    mode: "CHECKIN_SLIP" | "INVOICE",
  ) => {
    const nights = Math.max(
      1,
      Math.ceil(
        (new Date(booking.expectedCheckOutDate).getTime() -
          new Date(booking.checkInDate).getTime()) /
          (1000 * 60 * 60 * 24),
      ),
    );
    const subtotal = nights * booking.pricePerNightSnapshot + booking.extraFee;
    const depositUsed = booking.depositPaid ? booking.depositAmount : 0;

    setPrintData({
      mode,
      category: "HOTEL",
      ticketCode: booking.code,
      branchName: `Golden Petshop - ${room.branch.code}`,
      createdAt: booking.checkInDate,
      customerName: booking.customer.name,
      customerPhone: booking.customer.phone,
      petName: booking.pet.name,
      petBreedOrSpecies: booking.pet.breed || booking.pet.species,
      petNote: booking.feedingInstruction,
      itemTitle: `Phòng ${room.code} — ${room.name}`,
      itemSubtitle: `Nhận: ${formatDateVn(booking.checkInDate)} · Trả DK: ${formatDateVn(booking.expectedCheckOutDate)}`,
      unitPrice: booking.pricePerNightSnapshot,
      quantityOrNights: nights,
      subtotal,
      depositPaidAmount: depositUsed,
      finalAmount: subtotal - depositUsed,
      paymentStatusLabel: booking.depositPaid ? "ĐÃ CỌC" : "CHƯA CỌC",
    });
  };

  const stats = useMemo(() => {
    const total = rooms.length;
    const available = rooms.filter(
      (r) => r.occupancyState === "AVAILABLE",
    ).length;
    const occupied = rooms.filter(
      (r) => r.occupancyState === "OCCUPIED",
    ).length;
    const dueSoon = rooms.filter(
      (r) => r.occupancyState === "DUE_CHECKOUT",
    ).length;
    return { total, available, occupied, dueSoon };
  }, [rooms]);

  return (
    <div className="text-[#2C241B] space-y-5">
      {toast && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-medium ${
            toast.type === "ok"
              ? "bg-[#14532D] text-white"
              : "bg-red-600 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-[#FFFDF9] p-5 rounded-2xl border border-[#E6DEC8] shadow-sm">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-[#14532D]/10 text-[#14532D]">
            <BedDouble className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-bold">
              Pet Hotel — Quản lý Chuồng & Lưu trú
            </h1>
            <p className="text-sm text-[#7A6A58]">
              Sơ đồ phòng trực quan · Kiểm tra trùng lịch · Nhật ký chăm sóc ·
              Check-out tự động trừ cọc
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] text-sm"
          >
            <option value="ALL">Tất cả chi nhánh</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] hover:bg-[#F5EEDB] text-sm font-medium cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Làm mới
          </button>

          {canManageCatalog && (
            <button
              type="button"
              onClick={() => {
                setEditingRoom(null);
                setRoomModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#14532D] text-[#14532D] hover:bg-[#14532D]/10 text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Thêm phòng
            </button>
          )}

          <button
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D98218] hover:bg-[#B86B11] text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Đặt phòng / Check-in
          </button>
        </div>
      </div>

      {/* KPI Trạng thái Chuồng */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-[#E6DEC8]">
          <div className="text-xs text-[#7A6A58]">Tổng chuồng / phòng</div>
          <div className="text-2xl font-bold mt-1">{stats.total}</div>
        </div>
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-emerald-300">
          <div className="text-xs text-[#14532D] font-medium">
            Đang trống (Sẵn sàng)
          </div>
          <div className="text-2xl font-bold text-[#14532D] mt-1">
            {stats.available}
          </div>
        </div>
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-[#D98218]/60">
          <div className="text-xs text-[#D98218] font-medium">Đang có bé ở</div>
          <div className="text-2xl font-bold text-[#D98218] mt-1">
            {stats.occupied}
          </div>
        </div>
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-red-300">
          <div className="text-xs text-red-700 font-medium">
            Sắp Check-out hôm nay
          </div>
          <div className="text-2xl font-bold text-red-700 mt-1">
            {stats.dueSoon}
          </div>
        </div>
      </div>

      {/* Grid Sơ đồ Chuồng / Phòng */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {rooms.map((room) => {
          const booking = room.activeBooking;
          const isBusy = Boolean(booking && busyBookingId === booking.id);
          const cardStyle =
            room.occupancyState === "AVAILABLE"
              ? "bg-[#FFFDF9] border-emerald-300"
              : room.occupancyState === "DUE_CHECKOUT"
                ? "bg-red-50/50 border-red-400"
                : room.occupancyState === "RESERVED"
                  ? "bg-sky-50/50 border-sky-300"
                  : "bg-amber-50/40 border-[#D98218]";

          const badge =
            room.occupancyState === "AVAILABLE"
              ? { text: "TRỐNG", cls: "bg-emerald-100 text-[#14532D]" }
              : room.occupancyState === "DUE_CHECKOUT"
                ? { text: "SẮP CHECK-OUT", cls: "bg-red-100 text-red-700" }
                : room.occupancyState === "RESERVED"
                  ? { text: "ĐÃ ĐẶT TRƯỚC", cls: "bg-sky-100 text-sky-800" }
                  : {
                      text: "ĐANG LƯU TRÚ",
                      cls: "bg-amber-100 text-[#B86B11]",
                    };

          return (
            <div
              key={room.id}
              className={`rounded-2xl border-2 p-4 flex flex-col justify-between space-y-3 ${cardStyle}`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#2C241B]">
                        {room.code}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-[#F5EEDB] text-[#7A6A58]">
                        {room.branch.code}
                      </span>
                    </div>
                    <div className="text-xs text-[#7A6A58] mt-0.5">
                      {room.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {canManageCatalog && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRoom(room as unknown as HotelRoomFormData);
                          setRoomModalOpen(true);
                        }}
                        title="Chỉnh sửa phòng"
                        className="p-1.5 rounded-lg border border-[#E6DEC8] bg-[#FFFDF9] hover:bg-[#F5EEDB] text-[#7A6A58] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${badge.cls}`}
                    >
                      {badge.text}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs border-y border-[#E6DEC8] py-2">
                  <span>
                    Loài: <b>{room.species}</b> · Tối đa{" "}
                    <b>{room.maxWeight}kg</b>
                  </span>
                  <span className="font-bold text-[#14532D]">
                    {formatVnd(room.pricePerNight)} / đêm
                  </span>
                </div>

                {booking ? (
                  <div className="bg-[#FFFDF9] p-3 rounded-xl border border-[#E6DEC8] space-y-1.5 text-xs">
                    <div className="flex justify-between font-bold">
                      <span>
                        🐾 {booking.pet.name} (
                        {booking.pet.breed || booking.pet.species})
                      </span>
                      <span className="text-[#D98218]">{booking.code}</span>
                    </div>
                    <div className="text-[#7A6A58]">
                      Chủ: {booking.customer.name} — {booking.customer.phone}
                    </div>
                    <div className="flex justify-between text-[#2C241B]">
                      <span>Nhận: {formatDateVn(booking.checkInDate)}</span>
                      <span>
                        Trả DK: {formatDateVn(booking.expectedCheckOutDate)}
                      </span>
                    </div>
                    {booking.feedingInstruction && (
                      <div className="flex items-start gap-1.5 text-[#7A6A58] bg-[#FBF7EE] p-2 rounded-lg">
                        <Utensils className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#D98218]" />
                        <span>{booking.feedingInstruction}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1">
                      <span>
                        Cọc: <b>{formatVnd(booking.depositAmount)}</b>
                      </span>
                      <span
                        className={
                          booking.depositPaid
                            ? "text-[#14532D] font-bold"
                            : "text-[#D98218] font-semibold"
                        }
                      >
                        {booking.depositPaid ? "✓ Đã thu cọc" : "Chưa thu cọc"}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="py-6 text-center text-xs text-[#7A6A58] flex flex-col items-center gap-1">
                    <Home className="w-6 h-6 text-emerald-600/60" />
                    Phòng sạch sẽ, sẵn sàng đón bé mới
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {!booking && (
                  <button
                    onClick={() => openCreateModal(room)}
                    className="w-full py-2 rounded-xl bg-[#14532D] hover:bg-[#0f3f22] text-white text-xs font-semibold cursor-pointer"
                  >
                    + Nhận bé vào phòng này
                  </button>
                )}

                {booking && booking.status === "RESERVED" && (
                  <>
                    <button
                      disabled={isBusy}
                      onClick={() => void handleCheckInReserved(booking.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl bg-[#14532D] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Check-in nhận bé
                    </button>
                    {!booking.depositPaid && (
                      <button
                        onClick={() => void handleOpenDepositQr(booking)}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#D98218] text-[#D98218] text-xs font-semibold cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        QR Cọc
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        openHotelPrint(room, booking, "CHECKIN_SLIP")
                      }
                      title="In phiếu nhận bé 80mm"
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] hover:bg-[#F5EEDB] text-[#2C241B] text-xs font-semibold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}

                {booking && booking.status === "CHECKED_IN" && (
                  <>
                    <button
                      onClick={() => setCareBookingId(booking.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl border border-[#14532D] text-[#14532D] hover:bg-[#14532D]/10 text-xs font-semibold cursor-pointer"
                    >
                      <ClipboardList className="w-3.5 h-3.5" />
                      Nhật ký ({booking.careLogs.length})
                    </button>
                    {!booking.depositPaid && (
                      <button
                        onClick={() => void handleOpenDepositQr(booking)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#D98218] text-[#D98218] text-xs font-semibold cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        openHotelPrint(room, booking, "CHECKIN_SLIP")
                      }
                      title="In phiếu nhận bé 80mm"
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#E6DEC8] bg-[#FFFDF9] hover:bg-[#F5EEDB] text-[#2C241B] text-xs font-semibold cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        setCheckoutBooking(booking);
                        setCheckoutExtraFee(String(booking.extraFee));
                        setCheckoutMethod("CASH");
                        setCheckoutPointsToUse("0");
                        setCheckoutQr(null);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl bg-[#D98218] hover:bg-[#B86B11] text-white text-xs font-semibold cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      Check-out
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Đặt phòng / Check-in */}
      {openCreate && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E6DEC8] pb-3">
              <h2 className="text-lg font-bold">
                Đặt phòng / Check-in Pet Hotel
              </h2>
              <button
                onClick={() => setOpenCreate(false)}
                className="p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreateBooking}
              className="space-y-3.5 text-sm"
            >
              <CustomerPetPicker
                key={pickerKey}
                onError={(msg) => notify("err", msg)}
                onSelect={(cust, pet) => {
                  setSelectedCustomer(cust);
                  setSelectedPet(pet);
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Chi nhánh
                  </label>
                  <select
                    value={formBranchId}
                    onChange={(e) => setFormBranchId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Ngày giờ nhận bé
                  </label>
                  <input
                    type="datetime-local"
                    value={checkInDate}
                    onChange={(e) => setCheckInDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Ngày giờ trả dự kiến
                  </label>
                  <input
                    type="datetime-local"
                    value={expectedCheckOutDate}
                    onChange={(e) => setExpectedCheckOutDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  3. Chọn Phòng trống (Còn chỗ?)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto p-1">
                  {availableRooms.map((r) => (
                    <button
                      type="button"
                      key={r.id}
                      disabled={!r.isAvailable}
                      onClick={() => setSelectedRoomId(r.id)}
                      className={`p-2.5 rounded-xl border text-left text-xs transition cursor-pointer ${
                        !r.isAvailable
                          ? "bg-gray-100 border-gray-200 opacity-55 cursor-not-allowed"
                          : selectedRoomId === r.id
                            ? "bg-[#14532D]/10 border-[#14532D] ring-1 ring-[#14532D]"
                            : "bg-[#FBF7EE] border-[#E6DEC8] hover:border-[#D98218]"
                      }`}
                    >
                      <div className="flex justify-between font-bold">
                        <span>{r.code}</span>
                        <span
                          className={
                            r.isAvailable ? "text-[#14532D]" : "text-red-600"
                          }
                        >
                          {r.isAvailable
                            ? `Còn trống · ${formatVnd(r.estimatedTotal)}`
                            : "Trùng lịch"}
                        </span>
                      </div>
                      <div className="text-[#7A6A58]">
                        {r.name} ({r.estimatedNights} đêm ×{" "}
                        {formatVnd(r.pricePerNight)})
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Dặn dò khẩu phần ăn
                  </label>
                  <input
                    value={feedingInstruction}
                    onChange={(e) => setFeedingInstruction(e.target.value)}
                    placeholder="VD: Sáng 100g hạt, tối thêm pate..."
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Đồ đạc gửi kèm
                  </label>
                  <input
                    value={belongings}
                    onChange={(e) => setBelongings(e.target.value)}
                    placeholder="VD: 1 dây dắt + 1 túi hạt riêng..."
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Tiền cọc (VND)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checkInImmediately}
                    onChange={(e) => setCheckInImmediately(e.target.checked)}
                    className="w-4 h-4 accent-[#14532D]"
                  />
                  Check-in nhận bé vào chuồng ngay lúc này
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOpenCreate(false)}
                  className="px-4 py-2 rounded-xl border border-[#E6DEC8] text-sm cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-[#D98218] hover:bg-[#B86B11] text-white text-sm font-semibold cursor-pointer"
                >
                  {submitting
                    ? "Đang lưu..."
                    : checkInImmediately
                      ? "Xác nhận Check-in"
                      : "Đặt giữ chỗ"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nhật ký chăm sóc hằng ngày */}
      {careBooking && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E6DEC8] pb-3">
              <div>
                <h3 className="font-bold text-base">
                  Nhật ký chăm sóc · Bé {careBooking.pet.name} (
                  {careBooking.code})
                </h3>
                {careBooking.belongings && (
                  <p className="text-xs text-[#7A6A58]">
                    Đồ gửi kèm: {careBooking.belongings}
                  </p>
                )}
              </div>
              <button
                onClick={() => setCareBookingId(null)}
                className="p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddCareLog} className="space-y-2.5 text-sm">
              <div className="flex flex-wrap gap-1.5">
                {CARE_QUICK_CHIPS.map((chip) => (
                  <button
                    type="button"
                    key={chip}
                    onClick={() => setLogContent(chip)}
                    className="text-[11px] px-2.5 py-1 rounded-full bg-[#FBF7EE] border border-[#E6DEC8] hover:border-[#D98218] cursor-pointer"
                  >
                    + {chip}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <select
                  value={logType}
                  onChange={(e) =>
                    setLogType(e.target.value as HotelCareLogType)
                  }
                  className="px-2.5 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] text-xs"
                >
                  {(Object.keys(LOG_TYPE_LABEL) as HotelCareLogType[]).map(
                    (k) => (
                      <option key={k} value={k}>
                        {LOG_TYPE_LABEL[k]}
                      </option>
                    ),
                  )}
                </select>
                <input
                  value={logContent}
                  onChange={(e) => setLogContent(e.target.value)}
                  placeholder="Nhập tình trạng bé..."
                  className="col-span-2 px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE] text-xs"
                  required
                />
              </div>

              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-[#14532D] hover:bg-[#0f3f22] text-white text-xs font-semibold cursor-pointer"
              >
                Ghi nhật ký mới
              </button>
            </form>

            <div className="space-y-2 max-h-64 overflow-y-auto pt-2 border-t border-[#E6DEC8]">
              {careBooking.careLogs.length === 0 ? (
                <p className="text-xs text-[#7A6A58] text-center py-4">
                  Chưa có nhật ký nào.
                </p>
              ) : (
                careBooking.careLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 rounded-xl bg-[#FBF7EE] border border-[#E6DEC8] text-xs space-y-1"
                  >
                    <div className="flex justify-between">
                      <span className="font-bold text-[#14532D]">
                        {LOG_TYPE_LABEL[log.logType]}
                      </span>
                      <span className="text-[#7A6A58]">
                        {formatDateTimeVn(log.loggedAt)}
                      </span>
                    </div>
                    <div>{log.content}</div>
                    <div className="text-[11px] text-[#7A6A58]">
                      Nhân viên: {log.staff.fullName}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal QR Cọc */}
      {qrModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] w-full max-w-sm p-5 text-center space-y-3">
            <h3 className="font-bold text-base">
              VietQR Cọc Pet Hotel · {qrModal.code}
            </h3>
            <img
              src={qrModal.qrUrl}
              alt="VietQR Hotel Deposit"
              className="w-56 h-56 mx-auto rounded-xl border"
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
            <div className="flex gap-2">
              <button
                onClick={() => setQrModal(null)}
                className="flex-1 py-2 rounded-xl border border-[#E6DEC8] text-sm cursor-pointer"
              >
                Đóng
              </button>
              <button
                onClick={() => void handleConfirmDeposit(qrModal.bookingId)}
                className="flex-1 py-2 rounded-xl bg-[#14532D] text-white text-sm font-semibold cursor-pointer"
              >
                Đã nhận cọc
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Check-out & Tính tiền trừ cọc */}
      {checkoutBooking && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#E6DEC8] w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E6DEC8] pb-2">
              <h3 className="font-bold text-base">
                Check-out & Thanh toán · {checkoutBooking.code}
              </h3>
              <button
                onClick={() => setCheckoutBooking(null)}
                className="p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!checkoutQr ? (
              <div className="space-y-3 text-sm">
                <div className="p-3 rounded-xl bg-[#FBF7EE] border border-[#E6DEC8] text-xs space-y-1">
                  <div className="flex justify-between">
                    <span>Đơn giá phòng / đêm:</span>
                    <b>{formatVnd(checkoutBooking.pricePerNightSnapshot)}</b>
                  </div>
                  <div className="flex justify-between">
                    <span>Ngày nhận bé:</span>
                    <span>{formatDateVn(checkoutBooking.checkInDate)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Đã cọc trước:</span>
                    <b className="text-[#14532D]">
                      -
                      {formatVnd(
                        checkoutBooking.depositPaid
                          ? checkoutBooking.depositAmount
                          : 0,
                      )}
                    </b>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Phụ phí phát sinh (tắm về, hạt riêng...)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={checkoutExtraFee}
                    onChange={(e) => setCheckoutExtraFee(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Phương thức thanh toán
                  </label>
                  <select
                    value={checkoutMethod}
                    onChange={(e) =>
                      setCheckoutMethod(e.target.value as PaymentMethod)
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DEC8] bg-[#FBF7EE]"
                  >
                    <option value="CASH">Tiền mặt (CASH)</option>
                    <option value="VIETQR">
                      VietQR (Quét mã phần còn lại)
                    </option>
                    <option value="BANK_TRANSFER">Chuyển khoản</option>
                    <option value="MPOS">Quẹt thẻ MPOS</option>
                  </select>
                </div>

                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#B86B11]">
                      Đổi điểm Loyalty (Có:{" "}
                      {checkoutBooking.customer.points ?? 0} điểm)
                    </span>
                    {hotelMaxPoints > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setCheckoutPointsToUse(String(hotelMaxPoints))
                        }
                        className="font-bold text-[#D98218] underline cursor-pointer"
                      >
                        Dùng tối đa ({hotelMaxPoints})
                      </button>
                    )}
                  </div>
                  {(checkoutBooking.customer.points ?? 0) > 0 ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={hotelMaxPoints}
                        value={checkoutPointsToUse}
                        onChange={(e) => setCheckoutPointsToUse(e.target.value)}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-white font-bold tabular-nums"
                      />
                      <span className="font-bold text-[#14532D] shrink-0">
                        -{formatVnd(hotelLoyaltyDiscount)}
                      </span>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#7A6A58]">
                      Khách chưa có điểm tích lũy khả dụng (1 điểm = 1.000đ).
                    </p>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-[#14532D]/10 border border-[#14532D]/20 flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#14532D]">
                    Tạm tính cần thu ({hotelEstimatedNights} đêm):
                  </span>
                  <span className="text-base font-bold text-[#14532D]">
                    {formatVnd(hotelFinalToPay)}
                  </span>
                </div>

                <button
                  onClick={() => void handleCheckoutSubmit()}
                  disabled={submitting}
                  className="w-full py-2.5 rounded-xl bg-[#D98218] hover:bg-[#B86B11] text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting
                    ? "Đang tính tiền..."
                    : "Xác nhận Check-out & Xuất hóa đơn POS"}
                </button>
              </div>
            ) : (
              <div className="text-center space-y-3">
                <div className="text-xs text-[#7A6A58]">
                  Số đêm thực tế: {checkoutQr.actualNights} đêm
                </div>
                <img
                  src={checkoutQr.qrUrl}
                  alt="VietQR Hotel Checkout"
                  className="w-56 h-56 mx-auto rounded-xl border"
                />
                <div className="font-bold text-lg text-[#D98218]">
                  {formatVnd(checkoutQr.amountToPay)}
                </div>
                <button
                  onClick={() => void handleConfirmHotelPayment()}
                  className="w-full py-2.5 rounded-xl bg-[#14532D] text-white font-semibold cursor-pointer"
                >
                  Xác nhận đã nhận đủ tiền
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Quản trị Phòng Hotel & In Phiếu 80mm */}
      <HotelRoomAdminModal
        open={roomModalOpen}
        branches={branches}
        defaultBranchId={branchId}
        editingRoom={editingRoom}
        onNotify={notify}
        onClose={() => setRoomModalOpen(false)}
        onSaved={() => void loadOverview(true)}
      />

      <ServicePrintModal data={printData} onClose={() => setPrintData(null)} />
    </div>
  );
}
