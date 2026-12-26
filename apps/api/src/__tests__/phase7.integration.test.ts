import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

const { mockPrisma } = vi.hoisted(() => {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    branch: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    order: {
      findMany: vi.fn(),
    },
    orderReturn: {
      findMany: vi.fn(),
    },
    orderItem: {
      groupBy: vi.fn(),
    },
    cashTransaction: {
      findMany: vi.fn(),
    },
    cashShift: {
      findMany: vi.fn(),
    },
    branchInventory: {
      findMany: vi.fn(),
    },
  };
  return { mockPrisma: prisma };
});

vi.mock("../config/prisma", () => ({
  prisma: mockPrisma,
}));

import app from "../app";

const BRANCH_Q1_ID = "11111111-1111-4111-8111-111111111111";
const ACCOUNTANT_ID = "22222222-2222-4222-8222-222222222222";
const STAFF_ID = "33333333-3333-4333-8333-333333333333";

function cookieFor(sub: string, role: string) {
  const token = jwt.sign({ sub, role }, env.JWT_SECRET, { expiresIn: "1h" });
  return `gp_access_token=${token}`;
}

describe("Phase 7 Integration Tests: Báo cáo Kế toán nâng cao, Thu/Chi két & Hàng tồn đọng vốn", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where?.id === ACCOUNTANT_ID) {
        return {
          id: ACCOUNTANT_ID,
          username: "ketoan",
          fullName: "Kế toán trưởng",
          role: "ACCOUNTANT",
          branchId: BRANCH_Q1_ID,
          branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Quận 1" },
        };
      }
      if (where?.id === STAFF_ID) {
        return {
          id: STAFF_ID,
          username: "staff_q1",
          fullName: "Nhân viên Q1",
          role: "STAFF",
          branchId: BRANCH_Q1_ID,
          branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Quận 1" },
        };
      }
      return null;
    });

    mockPrisma.branch.findMany.mockResolvedValue([
      { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Quận 1" },
      {
        id: "99999999-9999-4999-8999-999999999999",
        code: "GP-Q7",
        name: "Quận 7",
      },
    ]);

    const paidAtInPeriod = new Date("2026-12-26T04:00:00.000Z");

    mockPrisma.order.findMany.mockResolvedValue([
      {
        id: "ord-retail-1",
        orderType: "RETAIL",
        paymentMethod: "CASH",
        totalAmount: 300000,
        discountAmount: 0,
        createdAt: new Date("2026-12-25T10:00:00.000Z"),
        paidAt: paidAtInPeriod,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Quận 1" },
        items: [
          {
            productId: "prod-fast",
            quantity: 2,
            unitPrice: 150000,
            costPrice: 90000,
            product: {
              id: "prod-fast",
              sku: "SP-FAST",
              name: "Hạt Royal Canin",
              costPrice: 90000,
            },
          },
        ],
      },
      {
        id: "ord-spa-1",
        orderType: "SPA",
        paymentMethod: "VIETQR",
        totalAmount: 250000,
        discountAmount: 0,
        createdAt: paidAtInPeriod,
        paidAt: paidAtInPeriod,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Quận 1" },
        items: [],
      },
    ]);

    mockPrisma.orderReturn.findMany.mockResolvedValue([
      {
        id: "ret-1",
        refundMethod: "CASH",
        refundAmount: 150000,
        createdAt: paidAtInPeriod,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Quận 1" },
        order: { orderType: "RETAIL" },
        items: [
          {
            productId: "prod-fast",
            quantity: 1,
            unitPrice: 150000,
            unitCost: 90000,
          },
        ],
      },
    ]);

    mockPrisma.cashTransaction.findMany.mockResolvedValue([
      { type: "CASH_IN", amount: 500000 },
      { type: "CASH_OUT", amount: 120000 },
    ]);

    mockPrisma.cashShift.findMany.mockResolvedValue([
      { discrepancy: -10000 },
      { discrepancy: 5000 },
    ]);

    mockPrisma.branchInventory.findMany.mockResolvedValue([
      {
        quantity: 20,
        branch: { code: "GP-Q1", name: "Quận 1" },
        batch: {
          id: "batch-slow",
          batchCode: "LOT-SLOW-01",
          expiryDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
          costPrice: 100000,
          product: {
            id: "prod-slow",
            sku: "SP-SLOW",
            name: "Áo mưa thú cưng",
            category: "Phụ kiện",
            unit: "Cái",
            costPrice: 100000,
            sellPrice: 180000,
          },
        },
      },
      {
        quantity: 10,
        branch: { code: "GP-Q1", name: "Quận 1" },
        batch: {
          id: "batch-fast",
          batchCode: "LOT-FAST-01",
          expiryDate: new Date(Date.now() + 120 * 24 * 60 * 60 * 1000),
          costPrice: 90000,
          product: {
            id: "prod-fast",
            sku: "SP-FAST",
            name: "Hạt Royal Canin",
            category: "Thức ăn hạt",
            unit: "Túi",
            costPrice: 90000,
            sellPrice: 150000,
          },
        },
      },
    ]);

    mockPrisma.orderItem.groupBy.mockResolvedValue([
      { productId: "prod-fast", _sum: { quantity: 15 } },
    ]);
  });

  it("ACCOUNTANT nhận đủ phân tích Kênh bán, Thu/Chi két, Chênh lệch ca, Top SP kèm LN gộp & Hàng tồn đọng vốn", async () => {
    const res = await request(app)
      .get("/api/reports/dashboard?from=2026-12-26&to=2026-12-26")
      .set("Cookie", [cookieFor(ACCOUNTANT_ID, "ACCOUNTANT")]);

    expect(res.status).toBe(200);
    const d = res.body.data;

    expect(d.availableBranches).toHaveLength(2);

    // 300k RETAIL + 250k SPA - 150k Return = 400k
    expect(d.summary.totalRevenue).toBe(400000);
    expect(d.summary.totalCost).toBe(90000);
    expect(d.summary.grossProfit).toBe(310000);

    // Cơ cấu kênh bán
    const retailRow = d.orderTypeBreakdown.find(
      (x: any) => x.orderType === "RETAIL",
    );
    const spaRow = d.orderTypeBreakdown.find((x: any) => x.orderType === "SPA");
    expect(retailRow.amount).toBe(150000);
    expect(spaRow.amount).toBe(250000);

    // Thu/Chi két & Chênh lệch ca
    expect(d.cashFlowSummary).toEqual({
      cashInAmount: 500000,
      cashInCount: 1,
      cashOutAmount: 120000,
      cashOutCount: 1,
      netCashFlow: 380000,
      closedShiftsCount: 2,
      totalShiftDiscrepancy: -5000,
    });

    // Top sản phẩm có grossProfit (150k - 90k = 60k)
    expect(d.topProducts[0].sku).toBe("SP-FAST");
    expect(d.topProducts[0].quantity).toBe(1);
    expect(d.topProducts[0].grossProfit).toBe(60000);

    // Hàng tồn chậm luân chuyển (chỉ có SP-SLOW bán 0 trong 30 ngày; SP-FAST bán 15 nên loại)
    expect(d.slowMovingSummary.skuCount).toBe(1);
    expect(d.slowMovingSummary.totalCostValue).toBe(2000000);
    expect(d.slowMovingProducts[0].sku).toBe("SP-SLOW");
    expect(d.slowMovingProducts[0].stockCostValue).toBe(2000000);
  });

  it("RBAC: STAFF bị ẩn hoàn toàn Giá vốn, Lợi nhuận gộp, Vốn đọng & availableBranches", async () => {
    const res = await request(app)
      .get("/api/reports/dashboard?from=2026-12-26&to=2026-12-26")
      .set("Cookie", [cookieFor(STAFF_ID, "STAFF")]);

    expect(res.status).toBe(200);
    const d = res.body.data;

    expect(d.availableBranches).toEqual([]);
    expect(d.summary.totalRevenue).toBe(400000);
    expect(d.summary.totalCost).toBeUndefined();
    expect(d.summary.grossProfit).toBeUndefined();
    expect(d.summary.profitMargin).toBeUndefined();

    expect(d.topProducts[0].grossProfit).toBeUndefined();
    expect(d.slowMovingSummary.totalCostValue).toBeUndefined();
    expect(d.slowMovingProducts[0].stockCostValue).toBeUndefined();
    expect(d.slowMovingProducts[0].stockRetailValue).toBe(3600000);
  });

  it("chặn tham số ngày không đúng định dạng YYYY-MM-DD (400)", async () => {
    const res = await request(app)
      .get("/api/reports/dashboard?from=26-12-2026&to=2026-12-26")
      .set("Cookie", [cookieFor(ACCOUNTANT_ID, "ACCOUNTANT")]);

    expect(res.status).toBe(400);
  });
});
