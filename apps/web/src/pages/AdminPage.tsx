import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Building2,
  Check,
  Edit3,
  KeyRound,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  Unlock,
  UserCog,
  Users,
  Wifi,
  X,
} from "lucide-react";
import { api, getErrorMessage, unwrap, type ApiEnvelope } from "@/lib/api";
import { formatDateTime, formatVnd } from "@/lib/format";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/components/ui/toast-context";
import type { AdminBranch, AdminUser, Role } from "@/types";

type AdminTab = "USERS" | "BRANCHES";

const ROLE_OPTIONS: Array<{ value: Role; label: string }> = [
  { value: "ADMIN", label: "Quản trị viên (ADMIN)" },
  { value: "MANAGER", label: "Quản lý cửa hàng (MANAGER)" },
  { value: "ACCOUNTANT", label: "Kế toán (ACCOUNTANT)" },
  { value: "STAFF", label: "Nhân viên / Thu ngân (STAFF)" },
];

const ROLE_BADGE_MAP: Record<Role, string> = {
  ADMIN: "bg-amber-100 text-amber-800 border-amber-300",
  MANAGER: "bg-sage-50 text-sage-700 border-sage-600/20",
  ACCOUNTANT: "bg-cream-100 text-espresso-700 border-cream-300",
  STAFF: "bg-cream-50 text-espresso-700 border-cream-200",
};

export function AdminPage() {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const isAdmin = currentUser?.role === "ADMIN";

  const [activeTab, setActiveTab] = useState<AdminTab>("USERS");
  const [branches, setBranches] = useState<AdminBranch[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [myIp, setMyIp] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Bộ lọc nhân sự
  const [searchQ, setSearchQ] = useState("");
  const [filterBranchId, setFilterBranchId] = useState("");
  const [filterRole, setFilterRole] = useState<"" | Role>("");

  // Modal Nhân sự (Tạo / Sửa)
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [uUsername, setUUsername] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uFullName, setUFullName] = useState("");
  const [uPhone, setUPhone] = useState("");
  const [uRole, setURole] = useState<Role>("STAFF");
  const [uBaseSalary, setUBaseSalary] = useState("6000000");
  const [uBranchId, setUBranchId] = useState("");
  const [savingUser, setSavingUser] = useState(false);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);

  // Modal Chi nhánh
  const [editingBranch, setEditingBranch] = useState<AdminBranch | null>(null);
  const [bName, setBName] = useState("");
  const [bAddress, setBAddress] = useState("");
  const [bAllowedIp, setBAllowedIp] = useState("");
  const [savingBranch, setSavingBranch] = useState(false);

  const loadData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [branchRes, userRes, ipRes] = await Promise.all([
        api.get<ApiEnvelope<AdminBranch[]>>("/admin/branches"),
        api.get<ApiEnvelope<AdminUser[]>>("/admin/users", {
          params: {
            ...(searchQ.trim() ? { q: searchQ.trim() } : {}),
            ...(filterBranchId ? { branchId: filterBranchId } : {}),
            ...(filterRole ? { role: filterRole } : {}),
          },
        }),
        api.get<ApiEnvelope<{ ip: string | null }>>("/admin/my-ip"),
      ]);
      setBranches(unwrap(branchRes.data));
      setUsers(unwrap(userRes.data));
      setMyIp(unwrap(ipRes.data).ip);
    } catch (err) {
      toastRef.current.error(
        "Không tải được dữ liệu quản trị",
        getErrorMessage(err),
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin, searchQ, filterBranchId, filterRole]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const [branchRes, userRes, ipRes] = await Promise.all([
          api.get<ApiEnvelope<AdminBranch[]>>("/admin/branches"),
          api.get<ApiEnvelope<AdminUser[]>>("/admin/users", {
            params: {
              ...(searchQ.trim() ? { q: searchQ.trim() } : {}),
              ...(filterBranchId ? { branchId: filterBranchId } : {}),
              ...(filterRole ? { role: filterRole } : {}),
            },
          }),
          api.get<ApiEnvelope<{ ip: string | null }>>("/admin/my-ip"),
        ]);
        if (cancelled) return;
        setBranches(unwrap(branchRes.data));
        setUsers(unwrap(userRes.data));
        setMyIp(unwrap(ipRes.data).ip);
      } catch (err) {
        if (!cancelled) {
          toastRef.current.error(
            "Không tải được dữ liệu quản trị",
            getErrorMessage(err),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, searchQ, filterBranchId, filterRole]);

  const openCreateUser = () => {
    setEditingUser(null);
    setUUsername("");
    setUPassword("");
    setUFullName("");
    setUPhone("");
    setURole("STAFF");
    setUBaseSalary("6000000");
    setUBranchId(branches[0]?.id ?? currentUser?.branchId ?? "");
    setUserModalOpen(true);
  };

  const openEditUser = (target: AdminUser) => {
    setEditingUser(target);
    setUUsername(target.username);
    setUPassword("");
    setUFullName(target.fullName);
    setUPhone(target.phone ?? "");
    setURole(target.role);
    setUBaseSalary(String(target.baseSalary));
    setUBranchId(target.branchId ?? branches[0]?.id ?? "");
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    const salaryNum = Number(uBaseSalary);
    if (!Number.isFinite(salaryNum) || salaryNum < 0) {
      toast.warning("Lương cơ bản phải là số không âm");
      return;
    }

    setSavingUser(true);
    try {
      if (editingUser) {
        await api.patch(`/admin/users/${editingUser.id}`, {
          fullName: uFullName.trim(),
          phone: uPhone.trim() || null,
          role: uRole,
          baseSalary: salaryNum,
          branchId: uBranchId,
          ...(uPassword.trim() ? { newPassword: uPassword } : {}),
        });
        toast.success(`Đã cập nhật nhân viên ${uFullName.trim()}`);
      } else {
        await api.post("/admin/users", {
          username: uUsername.trim(),
          password: uPassword,
          fullName: uFullName.trim(),
          phone: uPhone.trim() || null,
          role: uRole,
          baseSalary: salaryNum,
          branchId: uBranchId,
        });
        toast.success(`Đã tạo tài khoản @${uUsername.trim().toLowerCase()}`);
      }
      setUserModalOpen(false);
      void loadData();
    } catch (err) {
      toast.error("Lưu tài khoản thất bại", getErrorMessage(err));
    } finally {
      setSavingUser(false);
    }
  };

  const handleResetDevice = async (target: AdminUser) => {
    setResettingUserId(target.id);
    try {
      await api.post(`/admin/users/${target.id}/reset-device`);
      toast.success(
        `Đã gỡ khóa thiết bị của ${target.fullName}`,
        "Nhân viên có thể chấm công trên thiết bị mới ở lần bấm tiếp theo",
      );
      void loadData();
    } catch (err) {
      toast.error("Reset thiết bị thất bại", getErrorMessage(err));
    } finally {
      setResettingUserId(null);
    }
  };

  const openEditBranch = (branch: AdminBranch) => {
    setEditingBranch(branch);
    setBName(branch.name);
    setBAddress(branch.address);
    setBAllowedIp(branch.allowedPublicIp ?? "");
  };

  const handleAppendMyIp = () => {
    if (!myIp) return;
    const currentTokens = bAllowedIp
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!currentTokens.includes(myIp)) {
      setBAllowedIp([...currentTokens, myIp].join(", "));
    }
  };

  const handleSaveBranch = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingBranch) return;
    setSavingBranch(true);
    try {
      await api.patch(`/admin/branches/${editingBranch.id}`, {
        name: bName.trim(),
        address: bAddress.trim(),
        allowedPublicIp: bAllowedIp.trim() || null,
      });
      toast.success(`Đã cập nhật chi nhánh ${editingBranch.code}`);
      setEditingBranch(null);
      void loadData();
    } catch (err) {
      toast.error("Cập nhật chi nhánh thất bại", getErrorMessage(err));
    } finally {
      setSavingBranch(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="bg-surface border border-cream-200 rounded-2xl p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-terracotta-600 mx-auto" />
        <h2 className="text-base font-bold text-espresso-900">
          Không có quyền truy cập
        </h2>
        <p className="text-xs text-espresso-500">
          Phân hệ Quản trị Nhân sự & Chi nhánh chỉ dành riêng cho tài khoản{" "}
          <strong>ADMIN</strong>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Tabs */}
      <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <UserCog className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-espresso-900">
              Quản trị Nhân sự & Chi nhánh
            </h2>
            <p className="text-xs text-espresso-500">
              Cấp tài khoản, phân quyền RBAC, lương cơ bản & cấu hình IP Wi-Fi
              chấm công
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-cream-100 p-1 border border-cream-200">
            <button
              type="button"
              onClick={() => setActiveTab("USERS")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "USERS"
                  ? "bg-amber-500 text-white"
                  : "text-espresso-700 hover:bg-cream-200/70"
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Nhân sự ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("BRANCHES")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "BRANCHES"
                  ? "bg-amber-500 text-white"
                  : "text-espresso-700 hover:bg-cream-200/70"
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Chi nhánh ({branches.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            className="p-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 cursor-pointer"
            title="Làm mới dữ liệu"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {activeTab === "USERS" ? (
        <div className="space-y-4">
          {/* Thanh lọc + Thêm nhân sự */}
          <div className="bg-surface border border-cream-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-1 flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-espresso-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Tìm tên nhân viên, @username, SĐT..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs focus:outline-none focus:border-amber-500"
                />
              </div>

              <select
                value={filterBranchId}
                onChange={(e) => setFilterBranchId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-semibold text-espresso-800 focus:outline-none focus:border-amber-500"
              >
                <option value="">Tất cả chi nhánh</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>

              <select
                value={filterRole}
                onChange={(e) => setFilterRole(e.target.value as "" | Role)}
                className="px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-semibold text-espresso-800 focus:outline-none focus:border-amber-500"
              >
                <option value="">Tất cả vai trò</option>
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.value}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={openCreateUser}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              Thêm nhân viên
            </button>
          </div>

          {/* Bảng danh sách nhân sự */}
          <div className="bg-surface border border-cream-200 rounded-2xl overflow-hidden">
            {loading && users.length === 0 ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
              </div>
            ) : users.length === 0 ? (
              <div className="py-12 text-center text-xs text-espresso-500">
                Không có nhân sự nào phù hợp bộ lọc.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-cream-100/70 border-b border-cream-200 text-[11px] uppercase text-espresso-500">
                      <th className="py-3 px-4 font-semibold">Nhân viên</th>
                      <th className="py-3 px-4 font-semibold">Vai trò</th>
                      <th className="py-3 px-4 font-semibold">Chi nhánh</th>
                      <th className="py-3 px-4 font-semibold text-right">
                        Lương cơ bản
                      </th>
                      <th className="py-3 px-4 font-semibold">
                        Thiết bị chấm công
                      </th>
                      <th className="py-3 px-4 font-semibold text-right">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-100">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-cream-50/70">
                        <td className="py-3 px-4">
                          <p className="font-bold text-espresso-900">
                            {u.fullName}
                          </p>
                          <p className="text-[11px] font-mono text-espresso-500">
                            @{u.username}
                            {u.phone ? ` • ${u.phone}` : ""}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${ROLE_BADGE_MAP[u.role]}`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {u.branch ? (
                            <span className="font-semibold text-espresso-800">
                              <span className="font-mono text-amber-700">
                                {u.branch.code}
                              </span>{" "}
                              — {u.branch.name}
                            </span>
                          ) : (
                            <span className="text-terracotta-600">
                              Chưa gán chi nhánh
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-bold tabular-nums text-espresso-900">
                          {formatVnd(u.baseSalary)}
                        </td>
                        <td className="py-3 px-4">
                          {u.trustedDeviceId ? (
                            <div className="flex items-center gap-1.5 text-espresso-700">
                              <Smartphone className="w-3.5 h-3.5 text-sage-600 shrink-0" />
                              <span className="truncate max-w-[180px]">
                                {u.trustedDeviceName || "Thiết bị đã khóa"}
                              </span>
                            </div>
                          ) : (
                            <span className="text-espresso-400">
                              Chưa khóa thiết bị
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {u.trustedDeviceId && (
                              <button
                                type="button"
                                disabled={resettingUserId === u.id}
                                onClick={() => void handleResetDevice(u)}
                                className="px-2.5 py-1.5 rounded-lg bg-terracotta-50 hover:bg-terracotta-100 border border-terracotta-600/20 text-terracotta-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                title="Gỡ khóa thiết bị để nhân viên đổi điện thoại chấm công"
                              >
                                {resettingUserId === u.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Unlock className="w-3 h-3" />
                                )}
                                Reset máy
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditUser(u)}
                              className="px-2.5 py-1.5 rounded-lg bg-cream-100 hover:bg-cream-200 text-espresso-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              Sửa
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TAB CHI NHÁNH */
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-800">
              <Wifi className="w-4 h-4 shrink-0" />
              <span>
                IP Public hiện tại của bạn được hệ thống ghi nhận là:{" "}
                <strong className="font-mono text-sm">
                  {myIp || "Không xác định"}
                </strong>
              </span>
            </div>
            <span className="text-[11px] text-amber-700">
              Có thể cấu hình nhiều IP cho 1 chi nhánh, ngăn cách bằng dấu phẩy
              (<code>,</code>).
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {branches.map((branch) => {
              const ips = (branch.allowedPublicIp ?? "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);

              return (
                <div
                  key={branch.id}
                  className="bg-surface border border-cream-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-block px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-800 font-mono text-xs font-bold">
                          {branch.code}
                        </span>
                        <h3 className="text-base font-bold text-espresso-900 mt-1.5">
                          {branch.name}
                        </h3>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-cream-100 border border-cream-200 text-[11px] font-semibold text-espresso-700">
                        {branch._count.users} nhân sự
                      </span>
                    </div>

                    <p className="text-xs text-espresso-600 flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-espresso-400 shrink-0 mt-0.5" />
                      <span>{branch.address}</span>
                    </p>

                    <div className="pt-2 border-t border-cream-100 space-y-1.5">
                      <p className="text-[11px] font-semibold text-espresso-500 uppercase">
                        IP Wi-Fi cho phép chấm công
                      </p>
                      {ips.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {ips.map((ip) => (
                            <span
                              key={ip}
                              className="px-2 py-0.5 rounded-md bg-sage-50 border border-sage-600/20 text-sage-700 font-mono text-[11px] font-semibold"
                            >
                              {ip}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-terracotta-600">
                          Chưa cấu hình IP Wi-Fi cửa hàng
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-cream-100 text-[11px] text-espresso-400">
                    <span>Tạo lúc: {formatDateTime(branch.createdAt)}</span>
                    <button
                      type="button"
                      onClick={() => openEditBranch(branch)}
                      className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Cấu hình
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal Tạo / Sửa Nhân sự */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/45 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveUser}
            className="w-full max-w-lg bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-espresso-900">
                {editingUser
                  ? `Cập nhật nhân viên @${editingUser.username}`
                  : "Tạo tài khoản nhân viên mới"}
              </h3>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-espresso-700 mb-1">
                  Username (*)
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingUser)}
                  value={uUsername}
                  onChange={(e) => setUUsername(e.target.value)}
                  placeholder="VD: staff_q7"
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-mono disabled:opacity-60 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-espresso-700 mb-1 flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  {editingUser
                    ? "Mật khẩu mới (bỏ trống nếu giữ)"
                    : "Mật khẩu (*)"}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  minLength={6}
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  placeholder={editingUser ? "••••••••" : "Tối thiểu 6 ký tự"}
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-espresso-700 mb-1">
                  Họ và tên (*)
                </label>
                <input
                  type="text"
                  required
                  value={uFullName}
                  onChange={(e) => setUFullName(e.target.value)}
                  placeholder="VD: Nguyễn Minh Anh"
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-espresso-700 mb-1">
                  Số điện thoại
                </label>
                <input
                  type="text"
                  value={uPhone}
                  onChange={(e) => setUPhone(e.target.value)}
                  placeholder="VD: 0909123456"
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-mono focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-espresso-700 mb-1">
                  Vai trò (RBAC) (*)
                </label>
                <select
                  value={uRole}
                  disabled={editingUser?.id === currentUser?.id}
                  onChange={(e) => setURole(e.target.value as Role)}
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-semibold disabled:opacity-60 focus:outline-none focus:border-amber-500"
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-espresso-700 mb-1">
                  Chi nhánh trực (*)
                </label>
                <select
                  required
                  value={uBranchId}
                  onChange={(e) => setUBranchId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-semibold focus:outline-none focus:border-amber-500"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-espresso-700 mb-1">
                  Lương cơ bản tháng (VNĐ) (*)
                </label>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  required
                  value={uBaseSalary}
                  onChange={(e) => setUBaseSalary(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-bold tabular-nums focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold text-xs cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                {savingUser ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                {editingUser ? "Lưu thay đổi" : "Tạo tài khoản"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Cấu hình Chi nhánh */}
      {editingBranch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-900/45 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveBranch}
            className="w-full max-w-md bg-surface border border-cream-200 rounded-3xl p-6 shadow-xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-espresso-900">
                Cấu hình Chi nhánh {editingBranch.code}
              </h3>
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="p-1.5 rounded-xl bg-cream-100 text-espresso-500 hover:text-espresso-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-espresso-700 mb-1">
                  Tên chi nhánh (*)
                </label>
                <input
                  type="text"
                  required
                  value={bName}
                  onChange={(e) => setBName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-espresso-700 mb-1">
                  Địa chỉ (*)
                </label>
                <input
                  type="text"
                  required
                  value={bAddress}
                  onChange={(e) => setBAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-espresso-700">
                    IP Wi-Fi cho phép (phân cách dấu phẩy)
                  </label>
                  {myIp && (
                    <button
                      type="button"
                      onClick={handleAppendMyIp}
                      className="text-[11px] font-bold text-amber-700 hover:underline cursor-pointer"
                    >
                      + Chèn IP hiện tại ({myIp})
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={bAllowedIp}
                  onChange={(e) => setBAllowedIp(e.target.value)}
                  placeholder="VD: 14.161.22.10, 113.161.10.5"
                  className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 font-mono focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="px-4 py-2 rounded-xl bg-cream-100 hover:bg-cream-200 text-espresso-700 font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingBranch}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {savingBranch ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                Lưu cấu hình
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
