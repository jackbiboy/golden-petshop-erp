// apps/api/src/modules/reports/reports.service.ts
import { prisma } from "../../config/prisma";
import {
  formatVnTime,
  getVnDateRange,
  getVnMinutesOfDay,
  getVnMonthRange,
  toVnDateKey,
} from "./reports.helpers";

interface DashboardQuery {
  from: string;
  to: string;
  branchId?: string;
  userRole: string;
  userBranchId?: string | null;
}

interface PayrollQuery {
  month: string; // YYYY-MM
  branchId?: string;
  userRole: string;
  userBranchId?: string | null;
}

// Rule ca chuẩn: 07:00 (420p) -> 16:00 (960p), ân hạn ±15p
const SHIFT_START = 7 * 60; // 420
const SHIFT_GRACE_IN = 7 * 60 + 15; // 435 (07:15)
const SHIFT_GRACE_OUT = 15 * 60 + 45; // 945 (15:45)
const SHIFT_END = 16 * 60; // 960 (16:00)
const SHIFT_OT_START = 16 * 60 + 15; // 975 (16:15)
const STANDARD_WORK_DAYS = 26;

async function resolveBranchId(
  branchIdOrCode?: string,
): Promise<string | undefined> {
  if (!branchIdOrCode) return undefined;
  const branch = await prisma.branch.findFirst({
    where: {
      OR: [{ id: branchIdOrCode }, { code: branchIdOrCode }],
    },
    select: { id: true },
  });
  return branch?.id;
}

export const reportsService = {
  async getDashboard(params: DashboardQuery) {
    const isStaff = params.userRole === "STAFF";
    const isManager = params.userRole === "MANAGER";
    const canListBranches =
      params.userRole === "ADMIN" || params.userRole === "ACCOUNTANT";

    const resolvedFilterBranchId = await resolveBranchId(params.branchId);
    const effectiveBranchId =
      isManager || isStaff
        ? params.userBranchId || undefined
        : resolvedFilterBranchId;

    const { start, end } = getVnDateRange(params.from, params.to);
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    // 1. Query song song (gộp branchInventory thành 1 query cho cả FEFO & Slow-moving)
    const [
      ordersRaw,
      returnsRaw,
      cashTransactionsRaw,
      closedShiftsRaw,
      branchInventoriesRaw,
      recentSoldGroupsRaw,
      availableBranchesRaw,
    ] = await Promise.all([
      prisma.order.findMany({
        where: {
          paymentStatus: "PAID",
          OR: [
            { paidAt: { gte: start, lte: end } },
            { paidAt: null, createdAt: { gte: start, lte: end } },
          ],
          ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, costPrice: true },
              },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.orderReturn.findMany({
        where: {
          createdAt: { gte: start, lte: end },
          ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          order: { select: { orderType: true } },
          items: {
            select: {
              productId: true,
              quantity: true,
              unitPrice: true,
              unitCost: true,
            },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.cashTransaction?.findMany
        ? prisma.cashTransaction.findMany({
            where: {
              createdAt: { gte: start, lte: end },
              ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
            },
            select: { type: true, amount: true },
          })
        : Promise.resolve([]),
      prisma.cashShift?.findMany
        ? prisma.cashShift.findMany({
            where: {
              status: "CLOSED",
              closedAt: { gte: start, lte: end },
              ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
            },
            select: { discrepancy: true },
          })
        : Promise.resolve([]),
      prisma.branchInventory?.findMany
        ? prisma.branchInventory.findMany({
            where: {
              quantity: { gt: 0 },
              ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
            },
            include: {
              branch: { select: { code: true, name: true } },
              batch: {
                include: {
                  product: {
                    select: {
                      id: true,
                      sku: true,
                      name: true,
                      category: true,
                      unit: true,
                      costPrice: true,
                      sellPrice: true,
                    },
                  },
                },
              },
            },
            orderBy: {
              batch: { expiryDate: "asc" },
            },
          })
        : Promise.resolve([]),
      prisma.orderItem?.groupBy
        ? prisma.orderItem.groupBy({
            by: ["productId"],
            where: {
              order: {
                paymentStatus: "PAID",
                ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
                OR: [
                  { paidAt: { gte: thirtyDaysAgo, lte: now } },
                  { paidAt: null, createdAt: { gte: thirtyDaysAgo, lte: now } },
                ],
              },
            },
            _sum: { quantity: true },
          })
        : Promise.resolve([]),
      canListBranches && prisma.branch?.findMany
        ? prisma.branch.findMany({
            select: { id: true, code: true, name: true },
            orderBy: { code: "asc" },
          })
        : Promise.resolve([]),
    ]);

    const orders = Array.isArray(ordersRaw) ? ordersRaw : [];
    const returns = Array.isArray(returnsRaw) ? returnsRaw : [];
    const cashTransactions = Array.isArray(cashTransactionsRaw)
      ? cashTransactionsRaw
      : [];
    const closedShifts = Array.isArray(closedShiftsRaw) ? closedShiftsRaw : [];
    const branchInventories = Array.isArray(branchInventoriesRaw)
      ? branchInventoriesRaw
      : [];
    const recentSoldGroups = Array.isArray(recentSoldGroupsRaw)
      ? recentSoldGroupsRaw
      : [];
    const availableBranches = Array.isArray(availableBranchesRaw)
      ? availableBranchesRaw
      : [];

    // 2. Tính KPI tổng hợp, theo ngày, theo PTTT, theo kênh, theo chi nhánh, Top sản phẩm
    let grossOrderRevenue = 0;
    let totalDiscount = 0;
    let totalRefunds = 0;
    let totalCost = 0;
    const totalOrders = orders.length;
    const totalReturnsCount = returns.length;

    const dailyMap = new Map<
      string,
      { date: string; revenue: number; orders: number; profit: number }
    >();
    const paymentMap = new Map<
      string,
      { method: string; amount: number; count: number }
    >();
    const orderTypeMap = new Map<
      "RETAIL" | "SPA" | "HOTEL",
      { orderType: "RETAIL" | "SPA" | "HOTEL"; amount: number; count: number }
    >([
      ["RETAIL", { orderType: "RETAIL", amount: 0, count: 0 }],
      ["SPA", { orderType: "SPA", amount: 0, count: 0 }],
      ["HOTEL", { orderType: "HOTEL", amount: 0, count: 0 }],
    ]);
    const branchMap = new Map<
      string,
      {
        branchCode: string;
        branchName: string;
        revenue: number;
        orders: number;
      }
    >();
    const topProductMap = new Map<
      string,
      {
        productId: string;
        sku: string;
        name: string;
        quantity: number;
        revenue: number;
        cost: number;
      }
    >();

    const cursor = new Date(`${params.from}T00:00:00.000+07:00`);
    const endCursor = new Date(`${params.to}T00:00:00.000+07:00`);
    while (cursor <= endCursor) {
      const key = toVnDateKey(cursor);
      dailyMap.set(key, { date: key, revenue: 0, orders: 0, profit: 0 });
      cursor.setDate(cursor.getDate() + 1);
    }

    for (const order of orders) {
      const orderRevenue = Number(order.totalAmount ?? 0);
      const orderDiscount = Number(order.discountAmount ?? 0);
      grossOrderRevenue += orderRevenue;
      totalDiscount += orderDiscount;

      let orderCost = 0;
      for (const item of order.items) {
        const qty = Number(item.quantity ?? 0);
        const unitPrice = Number(item.unitPrice ?? 0);
        const unitCost = Number(item.costPrice ?? item.product?.costPrice ?? 0);
        const itemCost = qty * unitCost;
        orderCost += itemCost;

        const pId = item.productId;
        const prevProd = topProductMap.get(pId) ?? {
          productId: pId,
          sku: item.product?.sku ?? "",
          name: item.product?.name ?? "Sản phẩm",
          quantity: 0,
          revenue: 0,
          cost: 0,
        };
        prevProd.quantity += qty;
        prevProd.revenue += qty * unitPrice;
        prevProd.cost += itemCost;
        topProductMap.set(pId, prevProd);
      }
      totalCost += orderCost;

      const dateKey = toVnDateKey(order.paidAt ?? order.createdAt);
      const dayEntry = dailyMap.get(dateKey) ?? {
        date: dateKey,
        revenue: 0,
        orders: 0,
        profit: 0,
      };
      dayEntry.revenue += orderRevenue;
      dayEntry.orders += 1;
      dayEntry.profit += orderRevenue - orderCost;
      dailyMap.set(dateKey, dayEntry);

      const method = order.paymentMethod;
      const pm = paymentMap.get(method) ?? { method, amount: 0, count: 0 };
      pm.amount += orderRevenue;
      pm.count += 1;
      paymentMap.set(method, pm);

      const oType = order.orderType ?? "RETAIL";
      const ot = orderTypeMap.get(oType);
      if (ot) {
        ot.amount += orderRevenue;
        ot.count += 1;
      }

      if (order.branch) {
        const br = branchMap.get(order.branch.id) ?? {
          branchCode: order.branch.code,
          branchName: order.branch.name,
          revenue: 0,
          orders: 0,
        };
        br.revenue += orderRevenue;
        br.orders += 1;
        branchMap.set(order.branch.id, br);
      }
    }

    // 2b. Trừ hoàn trả hàng (OrderReturn)
    for (const ret of returns) {
      const refundAmount = Number(ret.refundAmount ?? 0);
      totalRefunds += refundAmount;

      let returnedCost = 0;
      for (const item of ret.items) {
        const qty = Number(item.quantity ?? 0);
        const unitPrice = Number(item.unitPrice ?? 0);
        const unitCost = Number(item.unitCost ?? 0);
        const itemReturnedCost = qty * unitCost;
        returnedCost += itemReturnedCost;

        const existingProd = topProductMap.get(item.productId);
        if (existingProd) {
          existingProd.quantity = Math.max(0, existingProd.quantity - qty);
          existingProd.revenue = Math.max(
            0,
            existingProd.revenue - qty * unitPrice,
          );
          existingProd.cost = Math.max(0, existingProd.cost - itemReturnedCost);
        }
      }
      totalCost = Math.max(0, totalCost - returnedCost);

      const dateKey = toVnDateKey(ret.createdAt);
      const dayEntry = dailyMap.get(dateKey);
      if (dayEntry) {
        dayEntry.revenue -= refundAmount;
        dayEntry.profit -= refundAmount - returnedCost;
      }

      const method = ret.refundMethod;
      const pm = paymentMap.get(method);
      if (pm) {
        pm.amount -= refundAmount;
      }

      const origType = ret.order?.orderType ?? "RETAIL";
      const ot = orderTypeMap.get(origType);
      if (ot) {
        ot.amount -= refundAmount;
      }

      if (ret.branch) {
        const br = branchMap.get(ret.branch.id);
        if (br) {
          br.revenue -= refundAmount;
        }
      }
    }

    const totalRevenue = grossOrderRevenue - totalRefunds;

    // 2c. Tổng hợp Thu / Chi két tiền mặt & Chênh lệch chốt ca trong kỳ
    let cashInAmount = 0;
    let cashInCount = 0;
    let cashOutAmount = 0;
    let cashOutCount = 0;

    for (const tx of cashTransactions) {
      const amt = Number(tx.amount ?? 0);
      if (tx.type === "CASH_IN") {
        cashInAmount += amt;
        cashInCount += 1;
      } else {
        cashOutAmount += amt;
        cashOutCount += 1;
      }
    }

    let totalShiftDiscrepancy = 0;
    for (const sh of closedShifts) {
      totalShiftDiscrepancy += Number(sh.discrepancy ?? 0);
    }

    // 3. Cảnh báo tồn kho cận date FEFO (từ 1 query branchInventories)
    const alertDateLimit = new Date();
    alertDateLimit.setDate(alertDateLimit.getDate() + 45);

    const fefoAlerts = branchInventories
      .filter((inv) => {
        const exp = inv.batch?.expiryDate
          ? new Date(inv.batch.expiryDate)
          : null;
        return exp !== null && exp <= alertDateLimit;
      })
      .sort((a, b) => {
        const ta = new Date(a.batch.expiryDate!).getTime();
        const tb = new Date(b.batch.expiryDate!).getTime();
        return ta - tb;
      })
      .slice(0, 15)
      .map((inv) => {
        const exp = inv.batch.expiryDate
          ? new Date(inv.batch.expiryDate)
          : null;
        const diffMs = exp ? exp.getTime() - now.getTime() : 999999999;
        const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        return {
          batchId: inv.batch.id,
          batchCode: inv.batch.batchCode,
          productName: inv.batch.product.name,
          sku: inv.batch.product.sku,
          branchCode: inv.branch?.code ?? "",
          quantity: Number(inv.quantity),
          expiryDate: inv.batch.expiryDate,
          daysRemaining,
          severity:
            daysRemaining <= 0
              ? "EXPIRED"
              : daysRemaining <= 15
                ? "CRITICAL"
                : "WARNING",
        };
      });

    // 4. Phân tích Tồn kho chậm luân chuyển / Đọng vốn (bán <= 2 trong 30 ngày qua)
    const soldQtyMap = new Map<string, number>();
    for (const g of recentSoldGroups) {
      soldQtyMap.set(g.productId, Number(g._sum?.quantity ?? 0));
    }

    const stockAggMap = new Map<
      string,
      {
        productId: string;
        sku: string;
        name: string;
        category: string;
        unit: string;
        stockQty: number;
        stockCostValue: number;
        stockRetailValue: number;
        soldLast30Days: number;
        branches: Set<string>;
      }
    >();

    for (const inv of branchInventories) {
      const p = inv.batch?.product;
      const qty = Number(inv.quantity ?? 0);
      if (!p || qty <= 0) continue;

      const unitCost = Number(inv.batch.costPrice ?? p.costPrice ?? 0);
      const unitSell = Number(p.sellPrice ?? 0);

      const entry = stockAggMap.get(p.id) ?? {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category ?? "Khác",
        unit: p.unit ?? "SP",
        stockQty: 0,
        stockCostValue: 0,
        stockRetailValue: 0,
        soldLast30Days: soldQtyMap.get(p.id) ?? 0,
        branches: new Set<string>(),
      };

      entry.stockQty += qty;
      entry.stockCostValue += qty * unitCost;
      entry.stockRetailValue += qty * unitSell;
      if (inv.branch?.code) {
        entry.branches.add(inv.branch.code);
      }
      stockAggMap.set(p.id, entry);
    }

    const allSlowMoving = Array.from(stockAggMap.values())
      .filter((item) => item.soldLast30Days <= 2)
      .sort((a, b) => {
        if (a.soldLast30Days === 0 && b.soldLast30Days > 0) return -1;
        if (b.soldLast30Days === 0 && a.soldLast30Days > 0) return 1;
        const valA = isStaff ? a.stockRetailValue : a.stockCostValue;
        const valB = isStaff ? b.stockRetailValue : b.stockCostValue;
        return valB - valA;
      });

    const slowMovingSummary = {
      skuCount: allSlowMoving.length,
      totalUnits: allSlowMoving.reduce((acc, i) => acc + i.stockQty, 0),
      totalRetailValue: allSlowMoving.reduce(
        (acc, i) => acc + i.stockRetailValue,
        0,
      ),
      ...(isStaff
        ? {}
        : {
            totalCostValue: allSlowMoving.reduce(
              (acc, i) => acc + i.stockCostValue,
              0,
            ),
          }),
    };

    const slowMovingProducts = allSlowMoving.slice(0, 12).map((item) => ({
      productId: item.productId,
      sku: item.sku,
      name: item.name,
      category: item.category,
      unit: item.unit,
      stockQty: item.stockQty,
      soldLast30Days: item.soldLast30Days,
      stockRetailValue: item.stockRetailValue,
      branches: Array.from(item.branches),
      ...(isStaff ? {} : { stockCostValue: item.stockCostValue }),
    }));

    const grossProfit = totalRevenue - totalCost;
    const profitMargin =
      totalRevenue > 0
        ? Number(((grossProfit / totalRevenue) * 100).toFixed(1))
        : 0;

    return {
      filter: {
        from: params.from,
        to: params.to,
        branchId: effectiveBranchId ?? "ALL",
      },
      availableBranches,
      summary: {
        totalRevenue,
        grossOrderRevenue,
        totalDiscount,
        totalRefunds,
        totalReturnsCount,
        totalOrders,
        averageOrderValue:
          totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0,
        ...(isStaff ? {} : { totalCost, grossProfit, profitMargin }),
      },
      cashFlowSummary: {
        cashInAmount,
        cashInCount,
        cashOutAmount,
        cashOutCount,
        netCashFlow: cashInAmount - cashOutAmount,
        closedShiftsCount: closedShifts.length,
        totalShiftDiscrepancy,
      },
      dailySeries: Array.from(dailyMap.values()).map((d) => ({
        date: d.date,
        revenue: d.revenue,
        orders: d.orders,
        ...(isStaff ? {} : { profit: d.profit }),
      })),
      paymentBreakdown: Array.from(paymentMap.values()).sort(
        (a, b) => b.amount - a.amount,
      ),
      orderTypeBreakdown: Array.from(orderTypeMap.values()),
      branchBreakdown: Array.from(branchMap.values()).sort(
        (a, b) => b.revenue - a.revenue,
      ),
      topProducts: Array.from(topProductMap.values())
        .filter((p) => p.quantity > 0 || p.revenue > 0)
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 10)
        .map((p) => ({
          productId: p.productId,
          sku: p.sku,
          name: p.name,
          quantity: p.quantity,
          revenue: p.revenue,
          ...(isStaff ? {} : { grossProfit: p.revenue - p.cost }),
        })),
      fefoAlerts,
      slowMovingSummary,
      slowMovingProducts,
    };
  },

  async getPayroll(params: PayrollQuery) {
    const isManager = params.userRole === "MANAGER";
    const resolvedFilterBranchId = await resolveBranchId(params.branchId);
    const effectiveBranchId = isManager
      ? params.userBranchId || undefined
      : resolvedFilterBranchId;

    const { fromStr, toStr, start, end } = getVnMonthRange(params.month);

    const users = await prisma.user.findMany({
      where: {
        ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ branchId: "asc" }, { fullName: "asc" }],
    });

    const logs = await prisma.attendanceLog.findMany({
      where: {
        checkInTime: { gte: start, lte: end },
        ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
      },
      orderBy: { checkInTime: "asc" },
    });

    const userLogsMap = new Map<string, Map<string, typeof logs>>();
    for (const log of logs) {
      const dateKey = toVnDateKey(log.checkInTime);
      if (!userLogsMap.has(log.userId)) {
        userLogsMap.set(log.userId, new Map());
      }
      const byDate = userLogsMap.get(log.userId)!;
      if (!byDate.has(dateKey)) {
        byDate.set(dateKey, []);
      }
      byDate.get(dateKey)!.push(log);
    }

    const rows = users.map((u) => {
      const baseSalary = Number(u.baseSalary ?? 0);
      const dailyRate = baseSalary / STANDARD_WORK_DAYS;
      const hourlyRate = dailyRate / 8;

      const byDate = userLogsMap.get(u.id) ?? new Map<string, typeof logs>();

      let workDays = 0;
      let lateMinutesTotal = 0;
      let earlyMinutesTotal = 0;
      let overtimeMinutesTotal = 0;
      let missingCheckoutCount = 0;
      let invalidIpDaysCount = 0;

      const dailyDetails: Array<{
        date: string;
        firstIn: string | null;
        lastOut: string | null;
        workUnit: number;
        lateMinutes: number;
        earlyMinutes: number;
        overtimeMinutes: number;
        isValidIp: boolean;
        status: "NORMAL" | "LATE" | "MISSING_OUT" | "OUTSIDE_WIFI";
      }> = [];

      const sortedDates = Array.from(byDate.keys()).sort();

      for (const dateKey of sortedDates) {
        const dayLogs = byDate.get(dateKey)!;
        const checkIns = dayLogs.filter((l) => l.type === "CHECK_IN");
        const checkOuts = dayLogs.filter((l) => l.type === "CHECK_OUT");

        if (checkIns.length === 0) continue;

        const firstInLog = checkIns[0];
        const lastOutLog =
          checkOuts.length > 0 ? checkOuts[checkOuts.length - 1] : null;

        const isValidIp =
          firstInLog.isValidIp && (lastOutLog ? lastOutLog.isValidIp : true);
        if (!isValidIp) invalidIpDaysCount += 1;

        const inMinutes = getVnMinutesOfDay(firstInLog.checkInTime);
        const lateMinutes =
          inMinutes > SHIFT_GRACE_IN ? inMinutes - SHIFT_START : 0;

        let earlyMinutes = 0;
        let overtimeMinutes = 0;
        let workUnit = 1;
        let status: "NORMAL" | "LATE" | "MISSING_OUT" | "OUTSIDE_WIFI" =
          "NORMAL";

        if (!lastOutLog) {
          workUnit = 0.5;
          missingCheckoutCount += 1;
          status = "MISSING_OUT";
        } else {
          const outMinutes = getVnMinutesOfDay(lastOutLog.checkInTime);
          if (outMinutes < SHIFT_GRACE_OUT) {
            earlyMinutes = SHIFT_END - outMinutes;
          }
          if (outMinutes > SHIFT_OT_START) {
            overtimeMinutes = outMinutes - SHIFT_END;
          }
        }

        if (lateMinutes > 0 && status === "NORMAL") status = "LATE";
        if (!isValidIp) status = "OUTSIDE_WIFI";

        workDays += workUnit;
        lateMinutesTotal += lateMinutes;
        earlyMinutesTotal += earlyMinutes;
        overtimeMinutesTotal += overtimeMinutes;

        dailyDetails.push({
          date: dateKey,
          firstIn: formatVnTime(firstInLog.checkInTime),
          lastOut: lastOutLog ? formatVnTime(lastOutLog.checkInTime) : null,
          workUnit,
          lateMinutes,
          earlyMinutes,
          overtimeMinutes,
          isValidIp,
          status,
        });
      }

      const workSalary = Math.round(workDays * dailyRate);
      const overtimePay = Math.round(
        (overtimeMinutesTotal / 60) * hourlyRate * 1.5,
      );
      const penaltyDeduction = Math.round(
        ((lateMinutesTotal + earlyMinutesTotal) / 60) * hourlyRate,
      );
      const estimatedSalary = Math.max(
        0,
        workSalary + overtimePay - penaltyDeduction,
      );

      return {
        userId: u.id,
        username: u.username,
        fullName: u.fullName,
        role: u.role,
        branchCode: u.branch?.code ?? "HQ",
        branchName: u.branch?.name ?? "Trụ sở chính",
        baseSalary,
        standardWorkDays: STANDARD_WORK_DAYS,
        workDays,
        lateMinutes: lateMinutesTotal,
        earlyMinutes: earlyMinutesTotal,
        overtimeMinutes: overtimeMinutesTotal,
        missingCheckoutCount,
        invalidIpDaysCount,
        workSalary,
        overtimePay,
        penaltyDeduction,
        estimatedSalary,
        dailyDetails,
      };
    });

    const totalPayroll = rows.reduce((acc, r) => acc + r.estimatedSalary, 0);

    return {
      month: params.month,
      period: { from: fromStr, to: toStr },
      ruleSummary: {
        shift: "07:00 – 16:00 (±15 phút ân hạn)",
        standardWorkDays: STANDARD_WORK_DAYS,
        overtimeMultiplier: 1.5,
      },
      totalEmployees: rows.length,
      totalPayroll,
      rows,
    };
  },
};
