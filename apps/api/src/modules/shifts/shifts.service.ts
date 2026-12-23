import type { CashTransactionType, Prisma, Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { toVnDateKey } from "../reports/reports.helpers";
import type {
  CloseShiftInput,
  CreateCashTransactionInput,
  ListShiftsQuery,
  OpenShiftInput,
} from "./shifts.schema";

export interface ShiftAuthContext {
  userId: string;
  role: Role;
  userBranchId: string | null;
  ipAddress?: string;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

function generateShiftCode(branchCode: string, date = new Date()): string {
  const ymd = toVnDateKey(date).replace(/-/g, "");
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `CA-${branchCode}-${ymd}-${rand}`;
}

function generateCashTxCode(
  type: CashTransactionType,
  branchCode: string,
  date = new Date(),
): string {
  const prefix = type === "CASH_IN" ? "PT" : "PC";
  const ymd = toVnDateKey(date).replace(/-/g, "");
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${branchCode}-${ymd}-${rand}`;
}

function resolveBranchForMutation(
  auth: ShiftAuthContext,
  requestedBranchId?: string,
): string {
  if (auth.role === "ADMIN") {
    const branchId = requestedBranchId ?? auth.userBranchId;
    if (!branchId) {
      throw new AppError(
        "Không xác định được chi nhánh thao tác ca",
        400,
        "BRANCH_REQUIRED",
      );
    }
    return branchId;
  }

  if (requestedBranchId && requestedBranchId !== auth.userBranchId) {
    throw new AppError(
      "Bạn không có quyền mở/chốt ca cho chi nhánh khác",
      403,
      "CROSS_BRANCH_FORBIDDEN",
    );
  }

  if (!auth.userBranchId) {
    throw new AppError(
      "Tài khoản chưa được gán chi nhánh trực",
      400,
      "BRANCH_REQUIRED",
    );
  }

  return auth.userBranchId;
}

function resolveBranchForRead(
  auth: ShiftAuthContext,
  requestedBranchId?: string,
): string | undefined {
  if (auth.role === "ADMIN" || auth.role === "ACCOUNTANT") {
    return requestedBranchId ?? auth.userBranchId ?? undefined;
  }

  if (requestedBranchId && requestedBranchId !== auth.userBranchId) {
    throw new AppError(
      "Bạn không có quyền xem ca của chi nhánh khác",
      403,
      "CROSS_BRANCH_FORBIDDEN",
    );
  }

  return auth.userBranchId ?? undefined;
}

function serializeCashTransaction(txRow: {
  id: string;
  code: string;
  shiftId: string;
  branchId: string;
  createdById: string;
  type: CashTransactionType;
  amount: unknown;
  reason: string;
  note: string | null;
  createdAt: Date;
  createdBy?: { id: string; username: string; fullName: string };
}) {
  return {
    id: txRow.id,
    code: txRow.code,
    shiftId: txRow.shiftId,
    branchId: txRow.branchId,
    createdById: txRow.createdById,
    type: txRow.type,
    amount: Number(txRow.amount ?? 0),
    reason: txRow.reason,
    note: txRow.note,
    createdAt: txRow.createdAt,
    createdBy: txRow.createdBy,
  };
}

async function aggregateShiftWindow(
  db: DbClient,
  branchId: string,
  openedAt: Date,
  cutoffAt: Date,
  shiftId?: string,
) {
  const [orders, pendingVietQrCount, returns, cashTransactions] =
    await Promise.all([
      db.order.findMany({
        where: {
          branchId,
          paymentStatus: "PAID",
          OR: [
            { paidAt: { gte: openedAt, lte: cutoffAt } },
            { paidAt: null, createdAt: { gte: openedAt, lte: cutoffAt } },
          ],
        },
        select: {
          id: true,
          totalAmount: true,
          paymentMethod: true,
          orderType: true,
        },
      }),
      db.order.count({
        where: {
          branchId,
          paymentMethod: "VIETQR",
          paymentStatus: "PENDING",
          createdAt: { gte: openedAt, lte: cutoffAt },
        },
      }),
      db.orderReturn.findMany({
        where: {
          branchId,
          createdAt: { gte: openedAt, lte: cutoffAt },
        },
        select: {
          id: true,
          refundAmount: true,
          refundMethod: true,
        },
      }),
      db.cashTransaction
        ? db.cashTransaction.findMany({
            where: shiftId
              ? { shiftId }
              : { branchId, createdAt: { gte: openedAt, lte: cutoffAt } },
            include: {
              createdBy: {
                select: { id: true, username: true, fullName: true },
              },
            },
            orderBy: { createdAt: "desc" },
          })
        : Promise.resolve([]),
    ]);

  let cashSales = 0;
  let vietqrSales = 0;
  let bankTransferSales = 0;
  let mposSales = 0;

  let retailSales = 0;
  let spaSales = 0;
  let hotelSales = 0;

  for (const order of orders) {
    const amount = Number(order.totalAmount ?? 0);
    switch (order.paymentMethod) {
      case "CASH":
        cashSales += amount;
        break;
      case "VIETQR":
        vietqrSales += amount;
        break;
      case "BANK_TRANSFER":
        bankTransferSales += amount;
        break;
      case "MPOS":
        mposSales += amount;
        break;
    }

    switch (order.orderType) {
      case "RETAIL":
        retailSales += amount;
        break;
      case "SPA":
        spaSales += amount;
        break;
      case "HOTEL":
        hotelSales += amount;
        break;
    }
  }

  let cashRefunds = 0;
  let nonCashRefunds = 0;

  for (const ret of returns) {
    const refund = Number(ret.refundAmount ?? 0);
    if (ret.refundMethod === "CASH") {
      cashRefunds += refund;
    } else {
      nonCashRefunds += refund;
    }
  }

  let cashIn = 0;
  let cashOut = 0;

  for (const tx of cashTransactions) {
    const amount = Number(tx.amount ?? 0);
    if (tx.type === "CASH_IN") {
      cashIn += amount;
    } else {
      cashOut += amount;
    }
  }

  const totalSales = cashSales + vietqrSales + bankTransferSales + mposSales;
  const totalRefunds = cashRefunds + nonCashRefunds;
  const netRevenue = totalSales - totalRefunds;

  return {
    cashSales,
    vietqrSales,
    bankTransferSales,
    mposSales,
    retailSales,
    spaSales,
    hotelSales,
    cashRefunds,
    nonCashRefunds,
    cashIn,
    cashOut,
    totalSales,
    totalRefunds,
    netRevenue,
    ordersCount: orders.length,
    returnsCount: returns.length,
    pendingVietQrCount,
    transactions: cashTransactions.map(serializeCashTransaction),
  };
}

function serializeShift(shift: {
  id: string;
  code: string;
  branchId: string;
  openedById: string;
  closedById: string | null;
  status: "OPEN" | "CLOSED";
  openedAt: Date;
  closedAt: Date | null;
  openingCash: unknown;
  cashSales: unknown;
  vietqrSales: unknown;
  bankTransferSales: unknown;
  mposSales: unknown;
  cashRefunds: unknown;
  nonCashRefunds: unknown;
  cashIn: unknown;
  cashOut: unknown;
  expectedCash: unknown;
  actualCash: unknown;
  discrepancy: unknown;
  ordersCount: number;
  returnsCount: number;
  note: string | null;
  closingNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  branch?: { id: string; code: string; name: string };
  openedBy?: { id: string; username: string; fullName: string; role: Role };
  closedBy?: {
    id: string;
    username: string;
    fullName: string;
    role: Role;
  } | null;
  transactions?: Array<{
    id: string;
    code: string;
    shiftId: string;
    branchId: string;
    createdById: string;
    type: CashTransactionType;
    amount: unknown;
    reason: string;
    note: string | null;
    createdAt: Date;
    createdBy?: { id: string; username: string; fullName: string };
  }>;
}) {
  const cashSales = Number(shift.cashSales ?? 0);
  const vietqrSales = Number(shift.vietqrSales ?? 0);
  const bankTransferSales = Number(shift.bankTransferSales ?? 0);
  const mposSales = Number(shift.mposSales ?? 0);
  const cashRefunds = Number(shift.cashRefunds ?? 0);
  const nonCashRefunds = Number(shift.nonCashRefunds ?? 0);
  const cashIn = Number(shift.cashIn ?? 0);
  const cashOut = Number(shift.cashOut ?? 0);
  const totalSales = cashSales + vietqrSales + bankTransferSales + mposSales;
  const totalRefunds = cashRefunds + nonCashRefunds;

  return {
    id: shift.id,
    code: shift.code,
    branchId: shift.branchId,
    openedById: shift.openedById,
    closedById: shift.closedById,
    status: shift.status,
    openedAt: shift.openedAt,
    closedAt: shift.closedAt,
    openingCash: Number(shift.openingCash ?? 0),
    cashSales,
    vietqrSales,
    bankTransferSales,
    mposSales,
    cashRefunds,
    nonCashRefunds,
    cashIn,
    cashOut,
    totalSales,
    totalRefunds,
    netRevenue: totalSales - totalRefunds,
    expectedCash: Number(shift.expectedCash ?? 0),
    actualCash: shift.actualCash !== null ? Number(shift.actualCash) : null,
    discrepancy: shift.discrepancy !== null ? Number(shift.discrepancy) : null,
    ordersCount: shift.ordersCount,
    returnsCount: shift.returnsCount,
    note: shift.note,
    closingNote: shift.closingNote,
    createdAt: shift.createdAt,
    updatedAt: shift.updatedAt,
    branch: shift.branch,
    openedBy: shift.openedBy,
    closedBy: shift.closedBy ?? null,
    transactions: shift.transactions
      ? shift.transactions.map(serializeCashTransaction)
      : [],
  };
}

export const shiftsService = {
  async getCurrentShift(auth: ShiftAuthContext, requestedBranchId?: string) {
    const branchId = resolveBranchForRead(auth, requestedBranchId);
    if (!branchId) {
      return { currentShift: null, lastClosedShift: null };
    }

    const [openShift, lastClosed] = await Promise.all([
      prisma.cashShift.findFirst({
        where: { branchId, status: "OPEN" },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          openedBy: {
            select: { id: true, username: true, fullName: true, role: true },
          },
          closedBy: {
            select: { id: true, username: true, fullName: true, role: true },
          },
        },
        orderBy: { openedAt: "desc" },
      }),
      prisma.cashShift.findFirst({
        where: { branchId, status: "CLOSED" },
        select: {
          id: true,
          code: true,
          closedAt: true,
          expectedCash: true,
          actualCash: true,
          closedBy: { select: { id: true, fullName: true } },
        },
        orderBy: { closedAt: "desc" },
      }),
    ]);

    const lastClosedShift = lastClosed
      ? {
          id: lastClosed.id,
          code: lastClosed.code,
          closedAt: lastClosed.closedAt,
          expectedCash: Number(lastClosed.expectedCash ?? 0),
          actualCash:
            lastClosed.actualCash !== null
              ? Number(lastClosed.actualCash)
              : null,
          closedBy: lastClosed.closedBy,
        }
      : null;

    if (!openShift) {
      return { currentShift: null, lastClosedShift };
    }

    const live = await aggregateShiftWindow(
      prisma,
      openShift.branchId,
      openShift.openedAt,
      new Date(),
      openShift.id,
    );
    const openingCash = Number(openShift.openingCash ?? 0);
    const expectedCash =
      openingCash +
      live.cashSales -
      live.cashRefunds +
      live.cashIn -
      live.cashOut;

    return {
      currentShift: {
        ...serializeShift(openShift),
        ...live,
        expectedCash,
      },
      lastClosedShift,
    };
  },

  async openShift(input: OpenShiftInput, auth: ShiftAuthContext) {
    const branchId = resolveBranchForMutation(auth, input.branchId);

    return prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findUnique({
        where: { id: branchId },
        select: { id: true, code: true, name: true },
      });

      if (!branch) {
        throw new AppError("Chi nhánh không tồn tại", 404, "BRANCH_NOT_FOUND");
      }

      const existingOpen = await tx.cashShift.findFirst({
        where: { branchId: branch.id, status: "OPEN" },
        select: { id: true, code: true },
      });

      if (existingOpen) {
        throw new AppError(
          `Chi nhánh ${branch.code} đang có ca ${existingOpen.code} chưa chốt. Vui lòng chốt ca hiện tại trước khi mở ca mới`,
          409,
          "SHIFT_ALREADY_OPEN",
        );
      }

      const now = new Date();
      const code = generateShiftCode(branch.code, now);

      const created = await tx.cashShift.create({
        data: {
          code,
          branchId: branch.id,
          openedById: auth.userId,
          status: "OPEN",
          openedAt: now,
          openingCash: input.openingCash,
          expectedCash: input.openingCash,
          note: input.note?.trim() || null,
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          openedBy: {
            select: { id: true, username: true, fullName: true, role: true },
          },
          closedBy: {
            select: { id: true, username: true, fullName: true, role: true },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "SHIFT_OPEN",
          entity: "CashShift",
          details: {
            shiftId: created.id,
            code: created.code,
            branchId: branch.id,
            branchCode: branch.code,
            openingCash: input.openingCash,
            note: created.note,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return {
        ...serializeShift(created),
        retailSales: 0,
        spaSales: 0,
        hotelSales: 0,
        pendingVietQrCount: 0,
      };
    });
  },

  async addCashTransaction(
    shiftId: string,
    input: CreateCashTransactionInput,
    auth: ShiftAuthContext,
  ) {
    return prisma.$transaction(async (tx) => {
      const shift = await tx.cashShift.findUnique({
        where: { id: shiftId },
        include: {
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      if (!shift) {
        throw new AppError(
          "Không tìm thấy ca làm việc",
          404,
          "SHIFT_NOT_FOUND",
        );
      }

      if (auth.role !== "ADMIN" && shift.branchId !== auth.userBranchId) {
        throw new AppError(
          `Ca ${shift.code} thuộc chi nhánh ${shift.branch.code}, bạn không có quyền tạo phiếu thu/chi`,
          403,
          "CROSS_BRANCH_FORBIDDEN",
        );
      }

      if (shift.status !== "OPEN") {
        throw new AppError(
          `Ca ${shift.code} đã chốt, không thể thêm phiếu thu/chi két`,
          409,
          "SHIFT_ALREADY_CLOSED",
        );
      }

      const now = new Date();
      const code = generateCashTxCode(input.type, shift.branch.code, now);

      const created = await tx.cashTransaction.create({
        data: {
          code,
          shiftId: shift.id,
          branchId: shift.branchId,
          createdById: auth.userId,
          type: input.type,
          amount: input.amount,
          reason: input.reason.trim(),
          note: input.note?.trim() || null,
        },
        include: {
          createdBy: {
            select: { id: true, username: true, fullName: true },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: input.type === "CASH_IN" ? "SHIFT_CASH_IN" : "SHIFT_CASH_OUT",
          entity: "CashTransaction",
          details: {
            transactionId: created.id,
            code: created.code,
            shiftId: shift.id,
            shiftCode: shift.code,
            branchId: shift.branch.id,
            branchCode: shift.branch.code,
            type: created.type,
            amount: Number(created.amount),
            reason: created.reason,
            note: created.note,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return serializeCashTransaction(created);
    });
  },

  async closeShift(
    shiftId: string,
    input: CloseShiftInput,
    auth: ShiftAuthContext,
  ) {
    return prisma.$transaction(async (tx) => {
      const shift = await tx.cashShift.findUnique({
        where: { id: shiftId },
        include: {
          branch: { select: { id: true, code: true, name: true } },
        },
      });

      if (!shift) {
        throw new AppError(
          "Không tìm thấy ca làm việc",
          404,
          "SHIFT_NOT_FOUND",
        );
      }

      if (auth.role !== "ADMIN" && shift.branchId !== auth.userBranchId) {
        throw new AppError(
          `Ca ${shift.code} thuộc chi nhánh ${shift.branch.code}, bạn không có quyền chốt ca`,
          403,
          "CROSS_BRANCH_FORBIDDEN",
        );
      }

      if (shift.status !== "OPEN") {
        throw new AppError(
          `Ca ${shift.code} đã được chốt trước đó`,
          409,
          "SHIFT_ALREADY_CLOSED",
        );
      }

      const closedAt = new Date();
      const summary = await aggregateShiftWindow(
        tx,
        shift.branchId,
        shift.openedAt,
        closedAt,
        shift.id,
      );

      const openingCash = Number(shift.openingCash ?? 0);
      const expectedCash =
        openingCash +
        summary.cashSales -
        summary.cashRefunds +
        summary.cashIn -
        summary.cashOut;
      const actualCash = Number(input.actualCash);
      const discrepancy = actualCash - expectedCash;

      const updatedResult = await tx.cashShift.updateMany({
        where: { id: shift.id, status: "OPEN" },
        data: {
          status: "CLOSED",
          closedById: auth.userId,
          closedAt,
          cashSales: summary.cashSales,
          vietqrSales: summary.vietqrSales,
          bankTransferSales: summary.bankTransferSales,
          mposSales: summary.mposSales,
          cashRefunds: summary.cashRefunds,
          nonCashRefunds: summary.nonCashRefunds,
          cashIn: summary.cashIn,
          cashOut: summary.cashOut,
          expectedCash,
          actualCash,
          discrepancy,
          ordersCount: summary.ordersCount,
          returnsCount: summary.returnsCount,
          closingNote: input.closingNote?.trim() || null,
        },
      });

      if (updatedResult.count === 0) {
        throw new AppError(
          `Ca ${shift.code} vừa được chốt từ thao tác khác`,
          409,
          "SHIFT_ALREADY_CLOSED",
        );
      }

      const closedShift = await tx.cashShift.findUnique({
        where: { id: shift.id },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          openedBy: {
            select: { id: true, username: true, fullName: true, role: true },
          },
          closedBy: {
            select: { id: true, username: true, fullName: true, role: true },
          },
          transactions: {
            include: {
              createdBy: {
                select: { id: true, username: true, fullName: true },
              },
            },
            orderBy: { createdAt: "desc" },
          },
        },
      });

      if (!closedShift) {
        throw new AppError(
          "Không tìm thấy ca sau khi chốt",
          404,
          "SHIFT_NOT_FOUND",
        );
      }

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "SHIFT_CLOSE",
          entity: "CashShift",
          details: {
            shiftId: closedShift.id,
            code: closedShift.code,
            branchId: shift.branch.id,
            branchCode: shift.branch.code,
            openingCash,
            cashSales: summary.cashSales,
            vietqrSales: summary.vietqrSales,
            bankTransferSales: summary.bankTransferSales,
            mposSales: summary.mposSales,
            cashRefunds: summary.cashRefunds,
            nonCashRefunds: summary.nonCashRefunds,
            cashIn: summary.cashIn,
            cashOut: summary.cashOut,
            expectedCash,
            actualCash,
            discrepancy,
            ordersCount: summary.ordersCount,
            returnsCount: summary.returnsCount,
            closingNote: closedShift.closingNote,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return {
        ...serializeShift(closedShift),
        retailSales: summary.retailSales,
        spaSales: summary.spaSales,
        hotelSales: summary.hotelSales,
        pendingVietQrCount: summary.pendingVietQrCount,
      };
    });
  },

  async listShifts(query: ListShiftsQuery, auth: ShiftAuthContext) {
    const branchId =
      auth.role === "ADMIN" || auth.role === "ACCOUNTANT"
        ? (query.branchId ?? undefined)
        : (auth.userBranchId ?? undefined);

    const rows = await prisma.cashShift.findMany({
      where: branchId ? { branchId } : undefined,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        openedBy: {
          select: { id: true, username: true, fullName: true, role: true },
        },
        closedBy: {
          select: { id: true, username: true, fullName: true, role: true },
        },
        transactions: {
          include: {
            createdBy: {
              select: { id: true, username: true, fullName: true },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { openedAt: "desc" },
      take: query.limit,
    });

    return rows.map((row) => serializeShift(row));
  },
};
