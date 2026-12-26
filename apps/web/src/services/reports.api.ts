// apps/web/src/services/reports.api.ts
import { api, unwrap } from "../lib/api"; // Đổi đúng path axios instance của bạn

export interface DashboardResponse {
  filter: { from: string; to: string; branchId: string };
  availableBranches?: Array<{ id: string; code: string; name: string }>;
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
  cashFlowSummary?: {
    cashInAmount: number;
    cashInCount: number;
    cashOutAmount: number;
    cashOutCount: number;
    netCashFlow: number;
    closedShiftsCount: number;
    totalShiftDiscrepancy: number;
  };
  dailySeries: Array<{
    date: string;
    revenue: number;
    orders: number;
    profit?: number;
  }>;
  paymentBreakdown: Array<{ method: string; amount: number; count: number }>;
  orderTypeBreakdown?: Array<{
    orderType: "RETAIL" | "SPA" | "HOTEL";
    amount: number;
    count: number;
  }>;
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
    grossProfit?: number;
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
  slowMovingSummary?: {
    skuCount: number;
    totalUnits: number;
    totalRetailValue: number;
    totalCostValue?: number;
  };
  slowMovingProducts?: Array<{
    productId: string;
    sku: string;
    name: string;
    category: string;
    unit: string;
    stockQty: number;
    soldLast30Days: number;
    stockRetailValue: number;
    stockCostValue?: number;
    branches: string[];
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
export { exportToCsv } from "@/lib/csv";
