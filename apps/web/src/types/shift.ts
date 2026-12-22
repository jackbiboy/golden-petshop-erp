import type { Role } from "@/types";

export type CashShiftStatus = "OPEN" | "CLOSED";

export interface CashShiftUserRef {
  id: string;
  username: string;
  fullName: string;
  role: Role;
}

export interface CashShiftBranchRef {
  id: string;
  code: string;
  name: string;
}

export interface CashShiftRecord {
  id: string;
  code: string;
  branchId: string;
  openedById: string;
  closedById: string | null;
  status: CashShiftStatus;
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  cashSales: number;
  vietqrSales: number;
  bankTransferSales: number;
  mposSales: number;
  cashRefunds: number;
  nonCashRefunds: number;
  totalSales: number;
  totalRefunds: number;
  netRevenue: number;
  expectedCash: number;
  actualCash: number | null;
  discrepancy: number | null;
  ordersCount: number;
  returnsCount: number;
  note: string | null;
  closingNote: string | null;
  retailSales?: number;
  spaSales?: number;
  hotelSales?: number;
  pendingVietQrCount?: number;
  branch?: CashShiftBranchRef;
  openedBy?: CashShiftUserRef;
  closedBy?: CashShiftUserRef | null;
}

export interface LastClosedShiftSummary {
  id: string;
  code: string;
  closedAt: string | null;
  expectedCash: number;
  actualCash: number | null;
  closedBy: { id: string; fullName: string } | null;
}

export interface CurrentShiftResponse {
  currentShift: CashShiftRecord | null;
  lastClosedShift: LastClosedShiftSummary | null;
}
