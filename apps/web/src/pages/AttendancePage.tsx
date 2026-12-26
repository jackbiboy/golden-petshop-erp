import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  Wifi,
  Smartphone,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  Loader2,
  Radio,
  CheckCircle2,
  Unlock,
  Clock,
  Fingerprint,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { useSocket } from "@/contexts/socket-context";
import { useToast } from "@/components/ui/toast-context";
import type { AttendanceLog } from "@/types";

interface CheckedInSocketEvent {
  logId: string;
  userId: string;
  fullName: string;
  branchCode: string;
  checkInTime: string;
}

const DEVICE_STORAGE_KEY = "gp_trusted_device_id";

// Cấu hình Ca làm việc chuẩn: 07:00 - 16:00, ân hạn ±15 phút
const SHIFT_START_MIN = 7 * 60; // 07:00 (420)
const SHIFT_EARLY_GRACE_MIN = 15; // 06:45 (405)
const SHIFT_END_MIN = 16 * 60; // 16:00 (960)
const SHIFT_LATE_GRACE_MIN = 15; // 16:15 (975)

function getOrCreateDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!id) {
      id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(DEVICE_STORAGE_KEY, id);
    }
    return id;
  } catch {
    return `dev-fallback-${Date.now()}`;
  }
}

function detectDeviceName(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/i.test(ua)
    ? "iOS"
    : /Android/i.test(ua)
      ? "Android"
      : /Windows/i.test(ua)
        ? "Windows"
        : /Mac/i.test(ua)
          ? "macOS"
          : "Thiết bị";

  const browser = /Edg/i.test(ua)
    ? "Edge"
    : /Chrome/i.test(ua)
      ? "Chrome"
      : /Safari/i.test(ua)
        ? "Safari"
        : /Firefox/i.test(ua)
          ? "Firefox"
          : "Browser";

  return `${browser} trên ${os}`;
}

function formatTimeOnly(dateInput: string | Date): string {
  return new Date(dateInput).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function evaluateFirstIn(dateInput: string) {
  const d = new Date(dateInput);
  const mins = d.getHours() * 60 + d.getMinutes();
  const earlyBound = SHIFT_START_MIN - SHIFT_EARLY_GRACE_MIN; // 06:45

  if (mins < earlyBound) {
    return {
      label: "Đến sớm trước ca",
      badgeClass: "bg-sage-50 text-sage-700 border-sage-600/20",
    };
  }
  if (mins <= SHIFT_START_MIN) {
    return {
      label: "Đúng giờ (06:45–07:00)",
      badgeClass: "bg-sage-50 text-sage-700 border-sage-600/20",
    };
  }
  return {
    label: `Đi trễ ${mins - SHIFT_START_MIN} phút`,
    badgeClass: "bg-amber-100 text-amber-800 border-amber-300",
  };
}

function evaluateLastOut(dateInput: string) {
  const d = new Date(dateInput);
  const mins = d.getHours() * 60 + d.getMinutes();
  const lateBound = SHIFT_END_MIN + SHIFT_LATE_GRACE_MIN; // 16:15

  if (mins < SHIFT_END_MIN) {
    return {
      label: `Sớm ${SHIFT_END_MIN - mins}p (chờ 16:00 bấm lại được)`,
      badgeClass: "bg-amber-100 text-amber-800 border-amber-300",
    };
  }
  if (mins <= lateBound) {
    return {
      label: "Đúng giờ (16:00–16:15)",
      badgeClass: "bg-sage-50 text-sage-700 border-sage-600/20",
    };
  }
  return {
    label: `Tăng ca +${mins - SHIFT_END_MIN} phút`,
    badgeClass: "bg-sage-50 text-sage-700 border-sage-600/20",
  };
}

export function AttendancePage() {
  const { user } = useAuth();
  const { socket, isConnected } = useSocket();
  const toast = useToast();

  const deviceId = useMemo(() => getOrCreateDeviceId(), []);
  const deviceName = useMemo(() => detectDeviceName(), []);

  // Đồng hồ thời gian thực
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Form chấm công 1 chạm
  const [noteInput, setNoteInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Lịch sử chấm công & Live feed
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [liveFeed, setLiveFeed] = useState<CheckedInSocketEvent[]>([]);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const { data } =
        await api.get<ApiEnvelope<AttendanceLog[]>>("/attendance/logs");
      setLogs(unwrap(data));
    } catch (err) {
      toast.error("Không tải được lịch sử chấm công", getErrorMessage(err));
    } finally {
      setLoadingLogs(false);
    }
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } =
          await api.get<ApiEnvelope<AttendanceLog[]>>("/attendance/logs");
        if (!cancelled) setLogs(unwrap(data));
      } catch (err) {
        if (!cancelled) {
          toast.error("Không tải được lịch sử chấm công", getErrorMessage(err));
        }
      } finally {
        if (!cancelled) setLoadingLogs(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast]);

  // Socket Real-time Feed
  useEffect(() => {
    if (!socket) return;
    const onCheckedIn = (payload: CheckedInSocketEvent) => {
      setLiveFeed((prev) => [payload, ...prev].slice(0, 5));
      void fetchLogs();
    };
    socket.on("attendance:checked_in", onCheckedIn);
    return () => {
      socket.off("attendance:checked_in", onCheckedIn);
    };
  }, [socket, fetchLogs]);

  const handleOneTapPunch = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);

    try {
      const { data } = await api.post<
        ApiEnvelope<AttendanceLog> & { message?: string }
      >("/attendance/check-in", {
        deviceId,
        deviceName,
        ...(noteInput.trim() ? { note: noteInput.trim() } : {}),
      });

      const log = unwrap(data);
      const msg =
        (data as { message?: string })?.message ||
        `Đã chấm công thành công lúc ${formatTimeOnly(log.checkInTime)}`;

      setFeedback({ type: "success", message: msg });
      setNoteInput("");
      await fetchLogs();
    } catch (err) {
      setFeedback({
        type: "error",
        message: getErrorMessage(err, "Chấm công thất bại"),
      });
      await fetchLogs();
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetDevice = async (targetUserId: string, fullName: string) => {
    setResettingUserId(targetUserId);
    try {
      await api.post(`/attendance/reset-device/${targetUserId}`);
      toast.success(
        "Đã mở khóa thiết bị",
        `${fullName} có thể chấm công bằng điện thoại mới từ lần tới`,
      );
      await fetchLogs();
    } catch (err) {
      toast.error("Mở khóa thất bại", getErrorMessage(err));
    } finally {
      setResettingUserId(null);
    }
  };

  // Tổng hợp First-In (sớm nhất) & Last-Out (cuối cùng) hôm nay của user hiện tại
  const myTodaySummary = useMemo(() => {
    if (!user) return null;
    const todayStr = now.toDateString();
    const myValidToday = logs
      .filter(
        (l) =>
          l.userId === user.id &&
          l.isValidIp &&
          new Date(l.checkInTime).toDateString() === todayStr,
      )
      .sort(
        (a, b) =>
          new Date(a.checkInTime).getTime() - new Date(b.checkInTime).getTime(),
      );

    if (myValidToday.length === 0) {
      return { count: 0, firstIn: null, lastOut: null };
    }

    const firstIn = myValidToday[0];
    const lastOut =
      myValidToday.length >= 2 ? myValidToday[myValidToday.length - 1] : null;

    return { count: myValidToday.length, firstIn, lastOut };
  }, [logs, user, now]);

  const canManageDevices = user?.role === "ADMIN" || user?.role === "MANAGER";

  const stats = useMemo(() => {
    const validCount = logs.filter((l) => l.isValidIp).length;
    const invalidCount = logs.filter((l) => !l.isValidIp).length;
    return { validCount, invalidCount };
  }, [logs]);

  const timeString = now.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const dateString = now.toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  return (
    <div className="space-y-6">
      {/* Hàng trên: Chấm công 1 chạm (Trái) + Tổng kết công hôm nay & Live Feed (Phải) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Trái: Card Chấm công 1 chạm */}
        <div className="lg:col-span-6 bg-surface border border-cream-200 rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-700 text-[11px] font-bold">
                <Wifi className="w-3.5 h-3.5" />
                Chấm công 1 chạm • Ca 07:00 – 16:00 (±15p)
              </span>
              <h2 className="text-3xl font-bold text-espresso-900 font-mono tabular-nums mt-2.5">
                {timeString}
              </h2>
              <p className="text-xs text-espresso-500 capitalize mt-0.5">
                {dateString}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-cream-50 border border-cream-200 text-right space-y-0.5">
              <div className="flex items-center justify-end gap-1.5 text-xs font-bold text-espresso-900">
                <Smartphone className="w-3.5 h-3.5 text-amber-600" />
                {deviceName}
              </div>
              <p className="text-[11px] font-mono text-espresso-500">
                ID: {deviceId.slice(0, 8)}... • CN {user?.branch.code}
              </p>
            </div>
          </div>

          {feedback && (
            <div
              className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs font-medium ${
                feedback.type === "success"
                  ? "bg-sage-50 border-sage-600/25 text-sage-700"
                  : "bg-terracotta-50 border-terracotta-600/25 text-terracotta-700"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          <form onSubmit={handleOneTapPunch} className="space-y-3.5">
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Ghi chú nếu cần (VD: Tới mở cửa sớm, Tăng ca...)"
              className="w-full px-4 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-14 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white font-bold text-base shadow-sm transition flex items-center justify-center gap-2.5 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Fingerprint className="w-5 h-5" />
              )}
              Bấm chấm công ngay
            </button>
          </form>

          <p className="text-[11px] text-espresso-500 leading-relaxed bg-cream-50 p-3 rounded-xl border border-cream-200">
            <strong>Quy tắc linh hoạt:</strong> Đầu ca (06:45–07:00) lấy lần bấm{" "}
            <strong>sớm nhất</strong>. Tan ca (16:00–16:15) lấy lần bấm{" "}
            <strong>cuối cùng</strong> — nếu lỡ bấm sớm lúc 15:50, tới 16:00 bấm
            lại vẫn ghi nhận 16:00.
          </p>
        </div>

        {/* Phải: Tổng kết công hôm nay (First-In / Last-Out) + Live Feed */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          {/* Card Kết quả công hôm nay của bản thân */}
          <div className="bg-surface border border-cream-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-espresso-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600" />
                Tổng kết công hôm nay ({user?.fullName})
              </h3>
              <span className="text-xs font-semibold text-espresso-500 tabular-nums">
                {myTodaySummary?.count ?? 0} lượt hợp lệ
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Ô Giờ vào (First-In) */}
              <div className="p-3.5 rounded-2xl bg-cream-50 border border-cream-200 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-espresso-500">
                  <ArrowDownLeft className="w-4 h-4 text-sage-600" />
                  Giờ vào (Lấy sớm nhất)
                </div>
                <p className="text-xl font-bold font-mono text-espresso-900 tabular-nums">
                  {myTodaySummary?.firstIn
                    ? formatTimeOnly(myTodaySummary.firstIn.checkInTime)
                    : "— : — : —"}
                </p>
                {myTodaySummary?.firstIn && (
                  <span
                    className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                      evaluateFirstIn(myTodaySummary.firstIn.checkInTime)
                        .badgeClass
                    }`}
                  >
                    {evaluateFirstIn(myTodaySummary.firstIn.checkInTime).label}
                  </span>
                )}
              </div>

              {/* Ô Giờ ra (Last-Out) */}
              <div className="p-3.5 rounded-2xl bg-cream-50 border border-cream-200 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-espresso-500">
                  <ArrowUpRight className="w-4 h-4 text-amber-600" />
                  Giờ ra (Lấy cuối cùng)
                </div>
                <p className="text-xl font-bold font-mono text-espresso-900 tabular-nums">
                  {myTodaySummary?.lastOut
                    ? formatTimeOnly(myTodaySummary.lastOut.checkInTime)
                    : "— : — : —"}
                </p>
                {myTodaySummary?.lastOut ? (
                  <span
                    className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                      evaluateLastOut(myTodaySummary.lastOut.checkInTime)
                        .badgeClass
                    }`}
                  >
                    {evaluateLastOut(myTodaySummary.lastOut.checkInTime).label}
                  </span>
                ) : (
                  <span className="inline-block text-[11px] text-espresso-400">
                    Chờ bấm lần tiếp theo lúc tan ca
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Card Live Feed */}
          <div className="flex-1 bg-surface border border-cream-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Radio
                  className={`w-4 h-4 ${
                    isConnected
                      ? "text-sage-600 animate-pulse"
                      : "text-espresso-400"
                  }`}
                />
                <h3 className="text-sm font-bold text-espresso-900">
                  Chấm công trực tiếp (Real-time)
                </h3>
              </div>
              <span className="text-[11px] font-mono text-espresso-500">
                branch:{user?.branch.code}
              </span>
            </div>

            {liveFeed.length === 0 ? (
              <div className="py-6 text-center text-xs text-espresso-400 bg-cream-50 rounded-xl border border-cream-200">
                Chờ lượt chấm công mới trong phiên...
              </div>
            ) : (
              <div className="space-y-2">
                {liveFeed.map((item) => (
                  <div
                    key={item.logId}
                    className="px-3.5 py-2.5 rounded-xl bg-sage-50 border border-sage-600/20 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-sage-600 shrink-0" />
                      <span className="font-bold text-espresso-900 truncate">
                        {item.fullName}
                      </span>
                      <span className="text-sage-700">vừa chấm công</span>
                    </div>
                    <span className="font-mono text-[11px] text-sage-700 shrink-0">
                      {formatTimeOnly(item.checkInTime)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bảng Lịch sử từng lần bấm */}
      <div className="bg-surface border border-cream-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-espresso-900">
              Nhật ký các lần bấm chấm công
            </h2>
            <p className="text-xs text-espresso-500">
              {user?.role === "STAFF"
                ? "Lịch sử cá nhân của bạn"
                : user?.role === "MANAGER"
                  ? `Toàn bộ nhân viên chi nhánh ${user.branch.code}`
                  : "Toàn bộ hệ thống"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-sage-50 text-sage-700 text-xs font-semibold border border-sage-600/20 tabular-nums">
              Hợp lệ: {stats.validCount}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-terracotta-50 text-terracotta-700 text-xs font-semibold border border-terracotta-600/20 tabular-nums">
              Cảnh báo: {stats.invalidCount}
            </span>
            <button
              type="button"
              onClick={() => void fetchLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cream-100 hover:bg-cream-200 border border-cream-200 text-xs font-semibold text-espresso-700 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingLogs ? "animate-spin" : ""}`}
              />
              Làm mới
            </button>
          </div>
        </div>

        {loadingLogs && logs.length === 0 ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
          </div>
        ) : logs.length === 0 ? (
          <div className="py-10 text-center text-xs text-espresso-500">
            Chưa có dữ liệu chấm công nào.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-cream-100/80 border-b border-cream-200 text-[11px] uppercase tracking-wider text-espresso-500">
                  <th className="py-2.5 pl-4 pr-3 font-semibold">Thời gian</th>
                  <th className="py-2.5 px-3 font-semibold">Nhân viên</th>
                  <th className="py-2.5 px-3 font-semibold">Thiết bị</th>
                  <th className="py-2.5 px-3 font-semibold">IP / Trạng thái</th>
                  <th className="py-2.5 px-3 font-semibold">Ghi chú</th>
                  {canManageDevices && (
                    <th className="py-2.5 pl-3 pr-4 font-semibold text-right">
                      Quản lý máy
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-cream-50/70">
                    <td className="py-3 pl-4 pr-3 font-mono text-espresso-700 whitespace-nowrap">
                      {formatDateTime(log.checkInTime)}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-bold text-espresso-900">
                        {log.user.fullName}
                      </p>
                      <p className="font-mono text-[11px] text-espresso-500">
                        @{log.user.username} • {log.branch.code}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-espresso-700">
                      {log.deviceName || log.user.trustedDeviceName || "—"}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {log.isValidIp ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sage-50 text-sage-700 font-semibold border border-sage-600/20">
                            <ShieldCheck className="w-3 h-3" /> Hợp lệ
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-terracotta-50 text-terracotta-700 font-semibold border border-terracotta-600/20">
                            <ShieldAlert className="w-3 h-3" /> Cảnh báo
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-espresso-500">
                          {log.ipAddress}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-espresso-600">
                      {log.note || "—"}
                    </td>
                    {canManageDevices && (
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        {log.user.trustedDeviceName && (
                          <button
                            type="button"
                            disabled={resettingUserId === log.userId}
                            onClick={() =>
                              handleResetDevice(log.userId, log.user.fullName)
                            }
                            title="Mở khóa để nhân viên đăng ký điện thoại mới"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cream-100 hover:bg-amber-100 text-espresso-700 hover:text-amber-800 font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Unlock className="w-3 h-3" />
                            Đổi máy
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
