import crypto from "crypto";
import { env } from "../config/env";

const QR_TTL_SECONDS = 30;
const GRACE_WINDOW_SECONDS = 5; // +5s bù độ trễ mạng khi quét sát giây 30

const signPayload = (
  branchId: string,
  branchSecret: string,
  issuedAtSec: number,
): string => {
  return crypto
    .createHmac("sha256", `${env.ATTENDANCE_QR_SECRET}:${branchSecret}`)
    .update(`${branchId}:${issuedAtSec}`)
    .digest("hex")
    .slice(0, 16);
};

const safeCompare = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

export const generateBranchQrToken = (branch: {
  id: string;
  code: string;
  totpSecret: string;
}) => {
  const issuedAtSec = Math.floor(Date.now() / 1000);
  const expiresInSeconds = QR_TTL_SECONDS;
  const expiresAt = new Date(
    (issuedAtSec + QR_TTL_SECONDS) * 1000,
  ).toISOString();

  const signature = signPayload(branch.id, branch.totpSecret, issuedAtSec);
  const qrToken = `GPQR:${branch.code}:${issuedAtSec}:${signature}`;

  return {
    qrToken,
    expiresInSeconds,
    expiresAt,
  };
};

export const verifyBranchQrToken = (
  qrToken: string,
  branch: { id: string; code: string; totpSecret: string },
): { valid: boolean; reason?: string } => {
  const parts = qrToken.trim().split(":");
  if (parts.length !== 4 || parts[0] !== "GPQR") {
    return { valid: false, reason: "Định dạng mã QR chấm công không hợp lệ" };
  }

  const [, tokenBranchCode, issuedAtStr, signature] = parts;
  if (tokenBranchCode !== branch.code) {
    return {
      valid: false,
      reason: "Mã QR không thuộc chi nhánh bạn đang chấm công",
    };
  }

  const issuedAtSec = Number(issuedAtStr);
  if (!Number.isInteger(issuedAtSec) || issuedAtSec <= 0) {
    return { valid: false, reason: "Thời gian trên mã QR không hợp lệ" };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const ageSeconds = nowSec - issuedAtSec;

  if (ageSeconds < -2) {
    return { valid: false, reason: "Thời gian mã QR không hợp lệ" };
  }

  if (ageSeconds > QR_TTL_SECONDS + GRACE_WINDOW_SECONDS) {
    return {
      valid: false,
      reason: "Mã QR đã hết hạn (quá 30 giây), vui lòng quét mã mới tại quầy",
    };
  }

  const expectedSignature = signPayload(
    branch.id,
    branch.totpSecret,
    issuedAtSec,
  );
  if (!safeCompare(signature, expectedSignature)) {
    return {
      valid: false,
      reason: "Chữ ký mã QR không hợp lệ (nghi ngờ giả mạo)",
    };
  }

  return { valid: true };
};
