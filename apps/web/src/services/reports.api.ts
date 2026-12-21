// apps/web/src/services/reports.api.ts
import { api, unwrap } from "../lib/api"; // Đổi đúng path axios instance của bạn

export interface DashboardResponse {
  filter: { from: string; to: string; branchId: string };
  summary: {
    totalRevenue: number;
    grossOrderRevenue?: number;
    totalDiscount?: number;
    totalRefunds?: number;
    totalReturnsCount?: number;
    totalOrders: number;
    averageOrderValue: number;
    totalCost?: number;
    grossProfit?: number;
    profitMargin?: number;
  };
  dailySeries: Array<{
    date: string;
    revenue: number;
    orders: number;
    profit?: number;
  }>;
  paymentBreakdown: Array<{ method: string; amount: number; count: number }>;
  branchBreakdown: Array<{
    branchCode: string;
    branchName: string;
    revenue: number;
    orders: number;
  }>;
  topProducts: Array<{
    productId: string;
    sku: string;
    name: string;
    quantity: number;
    revenue: number;
  }>;
  fefoAlerts: Array<{
    batchId: string;
    batchCode: string;
    productName: string;
    sku: string;
    branchCode: string;
    quantity: number;
    expiryDate: string;
    daysRemaining: number;
    severity: "EXPIRED" | "CRITICAL" | "WARNING";
  }>;
}

export interface PayrollRow {
  userId: string;
  username: string;
  fullName: string;
  role: string;
  branchCode: string;
  branchName: string;
  baseSalary: number;
  standardWorkDays: number;
  workDays: number;
  lateMinutes: number;
  earlyMinutes: number;
  overtimeMinutes: number;
  missingCheckoutCount: number;
  invalidIpDaysCount: number;
  workSalary: number;
  overtimePay: number;
  penaltyDeduction: number;
  estimatedSalary: number;
  dailyDetails: Array<{
    date: string;
    firstIn: string | null;
    lastOut: string | null;
    workUnit: number;
    lateMinutes: number;
    earlyMinutes: number;
    overtimeMinutes: number;
    isValidIp: boolean;
    status: "NORMAL" | "LATE" | "MISSING_OUT" | "OUTSIDE_WIFI";
  }>;
}

export interface PayrollResponse {
  month: string;
  period: { from: string; to: string };
  ruleSummary: {
    shift: string;
    standardWorkDays: number;
    overtimeMultiplier: number;
  };
  totalEmployees: number;
  totalPayroll: number;
  rows: PayrollRow[];
}

export const reportsApi = {
  getDashboard: async (params: {
    from?: string;
    to?: string;
    branchId?: string;
  }) => {
    const res = await api.get("/reports/dashboard", { params });
    return unwrap<DashboardResponse>(res.data);
  },

  getPayroll: async (params: { month?: string; branchId?: string }) => {
    const res = await api.get("/reports/payroll", { params });
    return unwrap<PayrollResponse>(res.data);
  },
};

export const formatVnd = (n?: number) =>
  new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(
    n ?? 0,
  );

/**
 * Xuất file CSV chuẩn UTF-8 BOM để mở bằng Microsoft Excel không lỗi tiếng Việt
 */
export function exportToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>,
) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? "");
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvContent = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ].join("\r\n");

  // \uFEFF là UTF-8 BOM bắt buộc cho Excel
  const blob = new Blob(["\uFEFF" + csvContent], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
