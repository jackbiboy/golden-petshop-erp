// apps/api/src/modules/reports/reports.helpers.ts

const VN_TZ = "Asia/Ho_Chi_Minh";

/**
 * Chuyển Date sang chuỗi YYYY-MM-DD theo múi giờ Việt Nam (+07:00)
 */
export function toVnDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: VN_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Lấy giờ và phút (0..1439) trong ngày theo múi giờ Việt Nam (+07:00)
 */
export function getVnMinutesOfDay(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return (hour === 24 ? 0 : hour) * 60 + minute;
}

/**
 * Format HH:mm theo giờ VN
 */
export function formatVnTime(date: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * Tạo Date boundary (start & end) theo múi giờ +07:00 cho query Prisma
 */
export function getVnDateRange(fromStr: string, toStr: string) {
  const start = new Date(`${fromStr}T00:00:00.000+07:00`);
  const end = new Date(`${toStr}T23:59:59.999+07:00`);
  return { start, end };
}

export function getVnMonthRange(monthStr: string) {
  // monthStr format: YYYY-MM
  const [year, month] = monthStr.split("-").map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  const fromStr = `${year}-${String(month).padStart(2, "0")}-01`;
  const toStr = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return {
    fromStr,
    toStr,
    ...getVnDateRange(fromStr, toStr),
  };
}
