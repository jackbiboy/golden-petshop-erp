import type { NextFunction, Request, Response } from "express";
import type { Server } from "socket.io";

export interface AuthUserPayload {
  userId?: string;
  id?: string;
  username?: string;
  role?: string;
  branchId?: string | null;
}

export function getAuthUserId(req: Request): string {
  const user = req.user as AuthUserPayload | undefined;
  const id = user?.userId ?? user?.id;
  if (!id) {
    throw new Error("Không xác định được thông tin người dùng đăng nhập.");
  }
  return id;
}

export function getAuthBranchId(req: Request): string | undefined {
  const user = req.user as AuthUserPayload | undefined;
  return user?.branchId ?? undefined;
}

export function getQueryString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

/**
 * Tạo URL ảnh VietQR thu cọc / thanh toán
 */
export function buildVietQrUrl(amount: number, description: string): string {
  const bankId = process.env.VIETQR_BANK_ID || "MB";
  const accountNo = process.env.VIETQR_ACCOUNT_NO || "0909123456";
  const accountName = encodeURIComponent(
    process.env.VIETQR_ACCOUNT_NAME || "GOLDEN PETSHOP",
  );
  const template = process.env.VIETQR_TEMPLATE || "compact2";
  const safeAmount = Math.max(0, Math.round(amount));
  const addInfo = encodeURIComponent(description);

  return `https://img.vietqr.io/image/${bankId}-${accountNo}-${template}.png?amount=${safeAmount}&addInfo=${addInfo}&accountName=${accountName}`;
}

/**
 * Bắn Socket.io tới room chi nhánh: branch:<branchCode>
 */
export function emitBranchSocket(
  req: Request,
  branchCode: string | undefined | null,
  event: string,
  payload: unknown,
): void {
  if (!branchCode) return;
  const io = req.app.get("io") as Server | undefined;
  if (io) {
    io.to(`branch:${branchCode}`).emit(event, payload);
  }
}

/**
 * Lấy khoảng đầu ngày - cuối ngày theo giờ Việt Nam (+07:00)
 */
export function getVnDayRange(dateStr?: string): {
  start: Date;
  end: Date;
  yyyymmdd: string;
} {
  const target = dateStr
    ? new Date(`${dateStr}T00:00:00+07:00`)
    : new Date(
        new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }),
      );

  const yyyy = target.getFullYear();
  const mm = String(target.getMonth() + 1).padStart(2, "0");
  const dd = String(target.getDate()).padStart(2, "0");

  const start = new Date(`${yyyy}-${mm}-${dd}T00:00:00.000+07:00`);
  const end = new Date(`${yyyy}-${mm}-${dd}T23:59:59.999+07:00`);
  return { start, end, yyyymmdd: `${yyyy}${mm}${dd}` };
}

/**
 * Tính số đêm lưu trú Hotel theo ngày lịch VN (tối thiểu 1 đêm)
 */
export function calculateHotelNights(checkIn: Date, checkOut: Date): number {
  const vnFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const inDateStr = vnFormatter.format(checkIn);
  const outDateStr = vnFormatter.format(checkOut);

  const inMidnight = new Date(`${inDateStr}T00:00:00+07:00`).getTime();
  const outMidnight = new Date(`${outDateStr}T00:00:00+07:00`).getTime();
  const diffDays = Math.round(
    (outMidnight - inMidnight) / (1000 * 60 * 60 * 24),
  );
  return Math.max(1, diffDays);
}

export function allowRoles(roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user as AuthUserPayload | undefined;
    if (!user?.role || !roles.includes(user.role)) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền thực hiện thao tác này.",
      });
    }
    return next();
  };
}
