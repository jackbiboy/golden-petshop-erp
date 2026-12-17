import type { Role } from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { getIO } from "../../socket";
import { AppError } from "../../utils/appError";
import type { CheckInInput } from "./attendance.schema";

interface AttendanceAuthContext {
  userId: string;
  fullName: string;
  role: Role;
  userBranchId: string | null;
}

const normalizeIp = (ip: string): string => {
  const cleaned = ip.split(",")[0].trim();
  if (cleaned.startsWith("::ffff:")) {
    return cleaned.replace("::ffff:", "");
  }
  return cleaned;
};

export const attendanceService = {
  /**
   * Chấm công 1 chạm: Wi-Fi + Khóa thiết bị + Cho phép bấm lại thoải mái (First-In / Last-Out)
   */
  async checkIn(
    input: CheckInInput,
    auth: AttendanceAuthContext,
    rawIp: string,
  ) {
    if (!auth.userBranchId) {
      throw new AppError(
        "Tài khoản của bạn chưa được gán vào chi nhánh nào để chấm công",
        400,
        "USER_BRANCH_NOT_ASSIGNED",
      );
    }

    const [branch, currentUser] = await Promise.all([
      prisma.branch.findUnique({
        where: { id: auth.userBranchId },
        select: {
          id: true,
          code: true,
          name: true,
          allowedPublicIp: true,
        },
      }),
      prisma.user.findUnique({
        where: { id: auth.userId },
        select: {
          id: true,
          trustedDeviceId: true,
          trustedDeviceName: true,
        },
      }),
    ]);

    if (!branch) {
      throw new AppError("Chi nhánh không tồn tại", 404, "BRANCH_NOT_FOUND");
    }
    if (!currentUser) {
      throw new AppError("Tài khoản không tồn tại", 404, "USER_NOT_FOUND");
    }

    const clientIp = normalizeIp(rawIp || "unknown");
    const deviceLabel = input.deviceName || "Thiết bị chưa rõ";

    // Xác định đầu ngày hôm nay để biết đây là lượt đầu (Vào ca) hay lượt cập nhật (Tan ca)
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const existingValidToday = await prisma.attendanceLog.findFirst({
      where: {
        userId: auth.userId,
        branchId: branch.id,
        isValidIp: true,
        checkInTime: { gte: startOfToday },
      },
      orderBy: { checkInTime: "asc" },
    });

    const resolvedType =
      input.type ?? (existingValidToday ? "CHECK_OUT" : "CHECK_IN");

    // 1. Kiểm tra IP Wi-Fi cửa hàng
    const branchAllowedIps = (branch.allowedPublicIp ?? "")
      .split(",")
      .map(normalizeIp)
      .filter(Boolean);

    const effectiveAllowedIps =
      env.NODE_ENV === "development"
        ? [
            ...new Set([
              ...branchAllowedIps,
              ...env.allowedIpsList.map(normalizeIp),
            ]),
          ]
        : branchAllowedIps;

    const isValidIp = effectiveAllowedIps.includes(clientIp);

    if (!isValidIp) {
      await prisma.attendanceLog.create({
        data: {
          userId: auth.userId,
          branchId: branch.id,
          type: resolvedType,
          ipAddress: clientIp,
          isValidIp: false,
          deviceName: deviceLabel,
          note: `TỪ CHỐI: Sai Wi-Fi cửa hàng (${clientIp})`,
        },
      });

      throw new AppError(
        `Chấm công thất bại! IP mạng hiện tại (${clientIp}) không thuộc Wi-Fi cửa hàng ${branch.code}`,
        403,
        "INVALID_STORE_IP",
      );
    }

    // 2. Kiểm tra Thiết bị tin cậy (Trusted Device Binding)
    if (!currentUser.trustedDeviceId) {
      await prisma.user.update({
        where: { id: auth.userId },
        data: {
          trustedDeviceId: input.deviceId,
          trustedDeviceName: deviceLabel,
        },
      });
    } else if (currentUser.trustedDeviceId !== input.deviceId) {
      await prisma.attendanceLog.create({
        data: {
          userId: auth.userId,
          branchId: branch.id,
          type: resolvedType,
          ipAddress: clientIp,
          isValidIp: false,
          deviceName: deviceLabel,
          note: `TỪ CHỐI: Thiết bị lạ (${deviceLabel}). Máy đã đăng ký: ${currentUser.trustedDeviceName ?? "Không rõ"}`,
        },
      });

      throw new AppError(
        `Tài khoản đã liên kết với thiết bị "${currentUser.trustedDeviceName ?? "khác"}". Không thể chấm công hộ từ máy lạ!`,
        403,
        "UNTRUSTED_DEVICE",
      );
    }

    // 3. Chỉ chống double-click spam trong 3 giây (cho phép bấm lại thoải mái khi lỡ tay bấm sớm)
    const threeSecondsAgo = new Date(Date.now() - 3 * 1000);
    const doubleClickLog = await prisma.attendanceLog.findFirst({
      where: {
        userId: auth.userId,
        branchId: branch.id,
        isValidIp: true,
        checkInTime: { gte: threeSecondsAgo },
      },
    });

    if (doubleClickLog) {
      throw new AppError(
        "Thao tác quá nhanh, vui lòng đợi vài giây",
        429,
        "TOO_FAST",
      );
    }

    // 4. Lưu AttendanceLog hợp lệ
    const log = await prisma.attendanceLog.create({
      data: {
        userId: auth.userId,
        branchId: branch.id,
        type: resolvedType,
        ipAddress: clientIp,
        isValidIp: true,
        deviceName: deviceLabel,
        note: input.note ?? null,
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            role: true,
            trustedDeviceName: true,
          },
        },
      },
    });

    // 5. Bắn Socket real-time về chi nhánh
    getIO().to(`branch:${branch.code}`).emit("attendance:checked_in", {
      logId: log.id,
      userId: log.user.id,
      fullName: log.user.fullName,
      type: log.type,
      branchCode: branch.code,
      checkInTime: log.checkInTime.toISOString(),
    });

    return log;
  },

  async listLogs(auth: AttendanceAuthContext, branchId?: string) {
    const where: { userId?: string; branchId?: string } = {};

    if (auth.role === "STAFF") {
      where.userId = auth.userId;
    } else if (auth.role === "MANAGER") {
      if (auth.userBranchId) where.branchId = auth.userBranchId;
    } else if (branchId) {
      where.branchId = branchId;
    }

    return prisma.attendanceLog.findMany({
      where,
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            role: true,
            trustedDeviceName: true,
          },
        },
        branch: { select: { id: true, code: true, name: true } },
      },
      orderBy: { checkInTime: "desc" },
      take: 100,
    });
  },

  async resetTrustedDevice(targetUserId: string, auth: AttendanceAuthContext) {
    if (auth.role !== "ADMIN" && auth.role !== "MANAGER") {
      throw new AppError(
        "Chỉ Quản lý hoặc Admin mới có quyền mở khóa thiết bị",
        403,
        "FORBIDDEN",
      );
    }

    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, fullName: true, branchId: true },
    });

    if (!target) {
      throw new AppError("Không tìm thấy nhân viên", 404, "USER_NOT_FOUND");
    }

    if (
      auth.role === "MANAGER" &&
      auth.userBranchId &&
      target.branchId !== auth.userBranchId
    ) {
      throw new AppError(
        "Bạn chỉ có quyền mở khóa thiết bị nhân viên thuộc chi nhánh mình",
        403,
        "FORBIDDEN",
      );
    }

    await prisma.user.update({
      where: { id: targetUserId },
      data: {
        trustedDeviceId: null,
        trustedDeviceName: null,
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: auth.userId,
        action: "RESET_ATTENDANCE_DEVICE",
        entity: "User",
        details: {
          targetUserId: target.id,
          targetFullName: target.fullName,
        },
      },
    });

    return { message: `Đã mở khóa thiết bị cho ${target.fullName}` };
  },
};
