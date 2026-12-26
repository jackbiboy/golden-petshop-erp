// apps/web/src/pages/PayrollPage.tsx
import React, { useEffect, useState } from "react";
import {
  Users,
  Download,
  Clock,
  AlertCircle,
  Eye,
  X,
  CheckCircle2,
  WifiOff,
  Banknote,
} from "lucide-react";
import {
  exportToCsv,
  formatVnd,
  type PayrollResponse,
  type PayrollRow,
  reportsApi,
} from "../services/reports.api";
import { useAuth } from "../contexts/auth-context";
import { useToast } from "@/components/ui/toast-context";
import { notifyCsvExportResult } from "@/lib/csv";

export const PayrollPage: React.FC = () => {
  const toast = useToast();
  const { user } = useAuth();
  const canFilterBranch = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  const [month, setMonth] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [branchId, setBranchId] = useState("");
  const [data, setData] = useState<PayrollResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedRow, setSelectedRow] = useState<PayrollRow | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await reportsApi.getPayroll({
          month,
          branchId: branchId || undefined,
        });
        if (!cancelled) setData(res);
      } catch (err) {
        console.error("Lỗi tải bảng lương:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [month, branchId]);

  const handleExportPayroll = async () => {
    if (!data) return;
    const headers = [
      "Nhân viên",
      "Username",
      "Chi nhánh",
      "Chức vụ",
      "Lương cơ bản",
      "Ngày công",
      "Phút đi trễ",
      "Phút về sớm",
      "Phút tăng ca",
      "Lương theo công",
      "Tiền tăng ca (x1.5)",
      "Khấu trừ trễ/sớm",
      "Thực lĩnh tạm tính",
    ];
    const rows = data.rows.map((r) => [
      r.fullName,
      r.username,
      r.branchCode,
      r.role,
      r.baseSalary,
      r.workDays,
      r.lateMinutes,
      r.earlyMinutes,
      r.overtimeMinutes,
      r.workSalary,
      r.overtimePay,
      r.penaltyDeduction,
      r.estimatedSalary,
    ]);
    const result = await exportToCsv(
      `GoldenPetshop_BangLuong_${month}.csv`,
      headers,
      rows,
    );
    notifyCsvExportResult(
      toast,
      result,
      `Bảng lương tháng ${month} (${rows.length} nhân viên)`,
    );
  };

  return (
    <div className="min-h-screen bg-[#FBF7EE] text-[#2C241B] p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-[#FFFDF9] p-4 rounded-2xl border border-[#EADBC8] shadow-xs">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Bảng Công & Tính Lương Tự Động
          </h1>
          <p className="text-sm text-[#7A6A58]">
            Quy chuẩn: Ca {data?.ruleSummary.shift ?? "07:00 – 16:00 (±15p)"} •
            Công chuẩn {data?.ruleSummary.standardWorkDays ?? 26} ngày/tháng
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="bg-[#FBF7EE] px-3 py-2 rounded-xl border border-[#EADBC8] text-sm font-semibold focus:outline-none"
          />

          {canFilterBranch && (
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="bg-[#FBF7EE] px-3 py-2 rounded-xl border border-[#EADBC8] text-sm font-medium focus:outline-none"
            >
              <option value="">Tất cả chi nhánh</option>
              <option value="GP-Q1">Chi nhánh Quận 1</option>
              <option value="GP-Q7">Chi nhánh Quận 7</option>
            </select>
          )}

          <button
            onClick={handleExportPayroll}
            disabled={!data}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D98218] hover:bg-[#C07112] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Xuất Bảng lương CSV
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-[#EADBC8] flex items-center gap-4">
          <div className="p-3 rounded-xl bg-[#FFF3DF] text-[#D98218]">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-medium text-[#7A6A58]">
              Tổng nhân sự kỳ lương
            </div>
            <div className="text-xl font-bold">
              {data?.totalEmployees ?? 0} nhân viên
            </div>
          </div>
        </div>

        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-[#EADBC8] flex items-center gap-4">
          <div className="p-3 rounded-xl bg-emerald-50 text-emerald-600">
            <Banknote className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-medium text-[#7A6A58]">
              Tổng quỹ lương tạm tính
            </div>
            <div className="text-xl font-bold text-emerald-700">
              {formatVnd(data?.totalPayroll)}
            </div>
          </div>
        </div>

        <div className="bg-[#FFFDF9] p-4 rounded-2xl border border-[#EADBC8] flex items-center gap-4">
          <div className="p-3 rounded-xl bg-sky-50 text-sky-600">
            <Clock className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-medium text-[#7A6A58]">
              Kỳ đối soát công
            </div>
            <div className="text-sm font-bold">
              {data ? `${data.period.from} → ${data.period.to}` : "..."}
            </div>
          </div>
        </div>
      </div>

      {/* Bảng lương chi tiết */}
      <div className="bg-[#FFFDF9] rounded-2xl border border-[#EADBC8] shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#FBF7EE] border-b border-[#EADBC8] text-[#7A6A58] text-left">
              <tr>
                <th className="px-4 py-3 font-semibold">Nhân viên</th>
                <th className="px-4 py-3 font-semibold">Chi nhánh</th>
                <th className="px-4 py-3 font-semibold text-right">Lương CB</th>
                <th className="px-4 py-3 font-semibold text-center">
                  Ngày công
                </th>
                <th className="px-4 py-3 font-semibold text-center">
                  Trễ / Sớm
                </th>
                <th className="px-4 py-3 font-semibold text-center">
                  OT (x1.5)
                </th>
                <th className="px-4 py-3 font-semibold text-right">
                  Thực lĩnh tạm tính
                </th>
                <th className="px-4 py-3 font-semibold text-center">
                  Đối soát
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3EAD8]">
              {loading && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#7A6A58]">
                    Đang tổng hợp dữ liệu chấm công...
                  </td>
                </tr>
              )}
              {!loading &&
                data?.rows.map((row) => (
                  <tr
                    key={row.userId}
                    className="hover:bg-[#FBF7EE]/60 transition"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#2C241B]">
                        {row.fullName}
                      </div>
                      <div className="text-xs text-[#7A6A58]">
                        @{row.username} • {row.role}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-md bg-[#F3EAD8] text-xs font-semibold">
                        {row.branchCode}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium">
                      {formatVnd(row.baseSalary)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="font-bold text-[#2C241B]">
                        {row.workDays}
                      </span>
                      <span className="text-xs text-[#7A6A58]">
                        /{row.standardWorkDays}
                      </span>
                      {row.missingCheckoutCount > 0 && (
                        <div className="text-[11px] text-amber-700 font-medium">
                          {row.missingCheckoutCount} ngày thiếu Out
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {row.lateMinutes + row.earlyMinutes > 0 ? (
                        <span className="text-rose-600 font-medium">
                          {row.lateMinutes}p / {row.earlyMinutes}p
                        </span>
                      ) : (
                        <span className="text-emerald-600 text-xs font-medium">
                          Đúng giờ
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {row.overtimeMinutes > 0 ? (
                        <span className="text-sky-700 font-semibold">
                          +{row.overtimeMinutes}p ({formatVnd(row.overtimePay)})
                        </span>
                      ) : (
                        <span className="text-[#9C8B7A]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#D98218] text-base">
                      {formatVnd(row.estimatedSalary)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        onClick={() => setSelectedRow(row)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#EADBC8] hover:bg-[#FFF3DF] text-xs font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Chi tiết
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Chi tiết công theo ngày của 1 nhân viên */}
      {selectedRow && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] w-full max-w-2xl rounded-2xl border border-[#EADBC8] shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-[#FBF7EE] border-b border-[#EADBC8]">
              <div>
                <h3 className="text-lg font-bold">
                  Chi tiết công tháng {month} — {selectedRow.fullName}
                </h3>
                <p className="text-xs text-[#7A6A58]">
                  Công thực tế: {selectedRow.workDays} ngày • Lương công:{" "}
                  {formatVnd(selectedRow.workSalary)} • Trừ trễ/sớm: -
                  {formatVnd(selectedRow.penaltyDeduction)}
                </p>
              </div>
              <button
                onClick={() => setSelectedRow(null)}
                className="p-1.5 rounded-lg hover:bg-[#EADBC8]/50 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto p-5">
              {selectedRow.dailyDetails.length === 0 ? (
                <p className="text-center text-sm text-[#7A6A58] py-8">
                  Nhân viên chưa có log chấm công nào trong tháng {month}.
                </p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#EADBC8] text-[#7A6A58] text-left">
                      <th className="py-2">Ngày</th>
                      <th className="py-2">First-In</th>
                      <th className="py-2">Last-Out</th>
                      <th className="py-2 text-center">Công</th>
                      <th className="py-2 text-right">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3EAD8]">
                    {selectedRow.dailyDetails.map((d) => (
                      <tr key={d.date}>
                        <td className="py-2.5 font-medium">{d.date}</td>
                        <td className="py-2.5">{d.firstIn ?? "—"}</td>
                        <td className="py-2.5">{d.lastOut ?? "Thiếu Out"}</td>
                        <td className="py-2.5 text-center font-semibold">
                          {d.workUnit}
                        </td>
                        <td className="py-2.5 text-right">
                          {d.status === "NORMAL" && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Đạt chuẩn
                            </span>
                          )}
                          {d.status === "LATE" && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                              <AlertCircle className="w-3.5 h-3.5" /> Trễ{" "}
                              {d.lateMinutes}p
                            </span>
                          )}
                          {d.status === "MISSING_OUT" && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-600">
                              <AlertCircle className="w-3.5 h-3.5" /> Quên
                              Check-out
                            </span>
                          )}
                          {d.status === "OUTSIDE_WIFI" && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700">
                              <WifiOff className="w-3.5 h-3.5" /> Ngoài Wi-Fi
                              shop
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
