import type { Role } from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { getIO } from "../../socket";
import { AppError } from "../../utils/appError";
import {
  generateBranchQrToken,
  verifyBranchQrToken,
} from "../../utils/qrCrypto";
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
   * Sinh mã QR động 30 giây cho màn hình quầy POS của chi nhánh
   */
  async getDynamicQr(auth: AttendanceAuthContext, requestedBranchId?: string) {
    const targetBranchId =
      auth.role === "ADMIN"
        ? (requestedBranchId ?? auth.userBranchId)
        : auth.userBranchId;

    if (!targetBranchId) {
      throw new AppError(
        "Không xác định được chi nhánh tạo mã QR",
        400,
        "BRANCH_REQUIRED",
      );
    }

    const branch = await prisma.branch.findUnique({
      where: { id: targetBranchId },
      select: { id: true, code: true, name: true, totpSecret: true },
    });

    if (!branch) {
      throw new AppError("Chi nhánh không tồn tại", 404, "BRANCH_NOT_FOUND");
    }

    const qrData = generateBranchQrToken(branch);

    return {
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      ...qrData,
    };
  },

  /**
   * Nhân viên Check-in: Xác thực QR 30s + Xác thực IP cửa hàng + Ghi AttendanceLog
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

    const branch = await prisma.branch.findUnique({
      where: { id: auth.userBranchId },
      select: {
        id: true,
        code: true,
        name: true,
        totpSecret: true,
        allowedPublicIp: true,
      },
    });

    if (!branch) {
      throw new AppError("Chi nhánh không tồn tại", 404, "BRANCH_NOT_FOUND");
    }

    const clientIp = normalizeIp(rawIp || "unknown");

    // 1. Kiểm tra mã QR động 30 giây
    const qrCheck = verifyBranchQrToken(input.qrToken, branch);
    if (!qrCheck.valid) {
      await prisma.auditLog.create({
        data: {
          userId: auth.userId,
          action: "ATTENDANCE_QR_REJECTED",
          entity: "AttendanceLog",
          details: {
            branchCode: branch.code,
            reason: qrCheck.reason,
          },
          ipAddress: clientIp,
        },
      });
      throw new AppError(
        qrCheck.reason ?? "Mã QR không hợp lệ",
        400,
        "INVALID_OR_EXPIRED_QR",
      );
    }

    // 2. Kiểm tra IP Wi-Fi cửa hàng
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
      // Ghi nhận nỗ lực chấm công sai IP vào AttendanceLog để quản lý kiểm soát gian lận
      await prisma.attendanceLog.create({
        data: {
          userId: auth.userId,
          branchId: branch.id,
          ipAddress: clientIp,
          isValidIp: false,
          note: `TỪ CHỐI: Sai IP cửa hàng (${clientIp})`,
        },
      });

      throw new AppError(
        `Chấm công thất bại! IP mạng hiện tại (${clientIp}) không thuộc Wi-Fi cửa hàng ${branch.code}`,
        403,
        "INVALID_STORE_IP",
      );
    }

    // 3. Chống bấm quét trùng liên tục trong 2 phút
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    const recentCheckIn = await prisma.attendanceLog.findFirst({
      where: {
        userId: auth.userId,
        branchId: branch.id,
        isValidIp: true,
        checkInTime: { gte: twoMinutesAgo },
      },
      orderBy: { checkInTime: "desc" },
    });

    if (recentCheckIn) {
      throw new AppError(
        "Bạn vừa chấm công thành công cách đây ít phút, không cần quét lại",
        409,
        "ALREADY_CHECKED_IN_RECENTLY",
      );
    }

    // 4. Lưu AttendanceLog hợp lệ
    const log = await prisma.attendanceLog.create({
      data: {
        userId: auth.userId,
        branchId: branch.id,
        ipAddress: clientIp,
        isValidIp: true,
        note: input.note ?? null,
      },
      include: {
        branch: { select: { code: true, name: true } },
        user: { select: { id: true, fullName: true, role: true } },
      },
    });

    // 5. Bắn Socket báo lên màn hình quầy POS của chi nhánh
    getIO().to(`branch:${branch.code}`).emit("attendance:checked_in", {
      logId: log.id,
      userId: log.user.id,
      fullName: log.user.fullName,
      branchCode: branch.code,
      checkInTime: log.checkInTime.toISOString(),
    });

    return log;
  },

  /**
   * Xem lịch sử chấm công (STAFF xem của mình, MANAGER xem chi nhánh, ADMIN/ACCOUNTANT xem tất cả)
   */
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
          select: { id: true, username: true, fullName: true, role: true },
        },
        branch: { select: { id: true, code: true, name: true } },
      },
      orderBy: { checkInTime: "desc" },
      take: 50,
    });
  },
};
