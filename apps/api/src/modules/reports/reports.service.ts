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

    const resolvedFilterBranchId = await resolveBranchId(params.branchId);
    const effectiveBranchId =
      isManager || isStaff
        ? params.userBranchId || undefined
        : resolvedFilterBranchId;

    const { start, end } = getVnDateRange(params.from, params.to);

    // 1. Lấy toàn bộ đơn hàng PAID và phiếu Đổi/Trả hàng trong khoảng thời gian
    const [orders, returns] = await Promise.all([
      prisma.order.findMany({
        where: {
          paymentStatus: "PAID",
          createdAt: { gte: start, lte: end },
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
    ]);

    // 2. Tính KPI tổng hợp, theo ngày, theo PTTT, theo chi nhánh, Top sản phẩm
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
      // order.totalAmount đã trừ discountAmount ở tầng tạo đơn
      const orderRevenue = Number(order.totalAmount ?? 0);
      const orderDiscount = Number(order.discountAmount ?? 0);
      grossOrderRevenue += orderRevenue;
      totalDiscount += orderDiscount;

      let orderCost = 0;
      for (const item of order.items) {
        const qty = Number(item.quantity ?? 0);
        const unitPrice = Number(item.unitPrice ?? 0);
        const unitCost = Number(item.costPrice ?? item.product?.costPrice ?? 0);
        orderCost += qty * unitCost;

        const pId = item.productId;
        const prevProd = topProductMap.get(pId) ?? {
          productId: pId,
          sku: item.product?.sku ?? "",
          name: item.product?.name ?? "Sản phẩm",
          quantity: 0,
          revenue: 0,
        };
        prevProd.quantity += qty;
        prevProd.revenue += qty * unitPrice;
        topProductMap.set(pId, prevProd);
      }
      totalCost += orderCost;

      const dateKey = toVnDateKey(order.createdAt);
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

    // 2b. Trừ hoàn trả hàng (OrderReturn) khỏi Doanh thu thuần, Giá vốn, Daily, Branch & TopProducts
    for (const ret of returns) {
      const refundAmount = Number(ret.refundAmount ?? 0);
      totalRefunds += refundAmount;

      let returnedCost = 0;
      for (const item of ret.items) {
        const qty = Number(item.quantity ?? 0);
        const unitPrice = Number(item.unitPrice ?? 0);
        const unitCost = Number(item.unitCost ?? 0);
        returnedCost += qty * unitCost;

        const existingProd = topProductMap.get(item.productId);
        if (existingProd) {
          existingProd.quantity = Math.max(0, existingProd.quantity - qty);
          existingProd.revenue = Math.max(
            0,
            existingProd.revenue - qty * unitPrice,
          );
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

      if (ret.branch) {
        const br = branchMap.get(ret.branch.id);
        if (br) {
          br.revenue -= refundAmount;
        }
      }
    }

    const totalRevenue = grossOrderRevenue - totalRefunds;

    // 3. Cảnh báo tồn kho cận date FEFO
    const alertDateLimit = new Date();
    alertDateLimit.setDate(alertDateLimit.getDate() + 45);

    const expiringInventories = await prisma.branchInventory.findMany({
      where: {
        quantity: { gt: 0 },
        ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
        batch: {
          expiryDate: { lte: alertDateLimit },
        },
      },
      include: {
        branch: { select: { code: true, name: true } },
        batch: {
          include: {
            product: { select: { id: true, sku: true, name: true } },
          },
        },
      },
      orderBy: {
        batch: { expiryDate: "asc" },
      },
      take: 15,
    });

    const now = new Date();
    const fefoAlerts = expiringInventories.map((inv) => {
      const exp = inv.batch.expiryDate;
      const diffMs = exp ? exp.getTime() - now.getTime() : 999999999;
      const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      return {
        batchId: inv.batch.id,
        batchCode: inv.batch.batchCode,
        productName: inv.batch.product.name,
        sku: inv.batch.product.sku,
        branchCode: inv.branch.code,
        quantity: Number(inv.quantity),
        expiryDate: exp,
        daysRemaining,
        severity:
          daysRemaining <= 0
            ? "EXPIRED"
            : daysRemaining <= 15
              ? "CRITICAL"
              : "WARNING",
      };
    });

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
      dailySeries: Array.from(dailyMap.values()).map((d) => ({
        date: d.date,
        revenue: d.revenue,
        orders: d.orders,
        ...(isStaff ? {} : { profit: d.profit }),
      })),
      paymentBreakdown: Array.from(paymentMap.values()).sort(
        (a, b) => b.amount - a.amount,
      ),
      branchBreakdown: Array.from(branchMap.values()).sort(
        (a, b) => b.revenue - a.revenue,
      ),
      topProducts: Array.from(topProductMap.values())
        .filter((p) => p.quantity > 0 || p.revenue > 0)
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 8),
      fefoAlerts,
    };
  },

  async getPayroll(params: PayrollQuery) {
    const isManager = params.userRole === "MANAGER";
    const resolvedFilterBranchId = await resolveBranchId(params.branchId);
    const effectiveBranchId = isManager
      ? params.userBranchId || undefined
      : resolvedFilterBranchId;

    const { fromStr, toStr, start, end } = getVnMonthRange(params.month);

    // 1. Lấy danh sách nhân sự
    const users = await prisma.user.findMany({
      where: {
        ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ branchId: "asc" }, { fullName: "asc" }],
    });

    // 2. Lấy toàn bộ AttendanceLog trong tháng (dùng checkInTime)
    const logs = await prisma.attendanceLog.findMany({
      where: {
        checkInTime: { gte: start, lte: end },
        ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
      },
      orderBy: { checkInTime: "asc" },
    });

    // Gom log theo userId -> dateKey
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

    // 3. Tính toán bảng công & lương cho từng nhân sự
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

        // First-In sớm nhất & Last-Out muộn nhất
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
          workUnit = 0.5; // Quên check-out tạm tính 0.5 công chờ giải trình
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
