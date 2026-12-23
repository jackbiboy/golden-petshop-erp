import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { calculateEarnedPoints } from "../utils/loyalty";

const { mockTx, mockPrisma } = vi.hoisted(() => {
  const tx = {
    branch: {
      findUnique: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    customer: {
      update: vi.fn(),
    },
    branchInventory: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    order: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
    },
    orderReturn: {
      findMany: vi.fn(),
    },
    spaAppointment: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    hotelBooking: {
      findFirst: vi.fn(),
    },
    cashShift: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    cashTransaction: {
      create: vi.fn(),
      findMany: vi.fn(async () => []),
    },
    auditLog: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  };

  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
    ...tx,
  };

  return { mockTx: tx, mockPrisma: prisma };
});

vi.mock("../config/prisma", () => ({
  prisma: mockPrisma,
}));

import app from "../app";

function signToken(sub: string, role: string) {
  return jwt.sign({ sub, role }, env.JWT_SECRET, { expiresIn: "1d" });
}

const BRANCH_Q1_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_Q7_ID = "22222222-2222-4222-8222-222222222222";
const ORDER_ID = "44444444-4444-4444-8444-444444444444";
const SHIFT_ID = "55555555-5555-4555-8555-555555555555";
const PRODUCT_ID = "66666666-6666-4666-8666-666666666666";
const CUSTOMER_ID = "77777777-7777-4777-8777-777777777777";

const STAFF_Q1 = {
  id: "staff-q1",
  username: "staff_q1",
  fullName: "Thu ngân Q1",
  role: "STAFF" as const,
  branchId: BRANCH_Q1_ID,
  isActive: true,
  branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
};

const STAFF_Q7 = {
  id: "staff-q7",
  username: "staff_q7",
  fullName: "Thu ngân Q7",
  role: "STAFF" as const,
  branchId: BRANCH_Q7_ID,
  isActive: true,
  branch: { id: BRANCH_Q7_ID, code: "GP-Q7", name: "Golden Petshop Q7" },
};

const ACCOUNTANT_USER = {
  id: "acc-1",
  username: "accountant",
  fullName: "Kế toán trưởng",
  role: "ACCOUNTANT" as const,
  branchId: BRANCH_Q1_ID,
  isActive: true,
  branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
};

describe("Phase 6 Integration Tests: Đơn PENDING / Hoàn FEFO, Thu-Chi két & Tra cứu Hóa đơn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("POST /api/pos/orders/:id/cancel", () => {
    it("hủy đơn VIETQR PENDING thành công, hoàn tồn đúng các lô FEFO + hoàn điểm Loyalty + ghi AuditLog", async () => {
      mockTx.user.findUnique.mockResolvedValue(STAFF_Q1);
      mockTx.order.findUnique.mockResolvedValue({
        id: ORDER_ID,
        orderCode: "POS-GP-Q1-20261223-ABCD",
        branchId: BRANCH_Q1_ID,
        staffId: STAFF_Q1.id,
        customerId: CUSTOMER_ID,
        orderType: "RETAIL",
        paymentMethod: "VIETQR",
        paymentStatus: "PENDING",
        totalAmount: 350000,
        discountAmount: 50000,
        pointsUsed: 50,
        pointsEarned: 0,
        shippingFee: 0,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
        items: [{ id: "oi-1", productId: PRODUCT_ID, quantity: 3 }],
      });
      mockTx.order.updateMany.mockResolvedValue({ count: 1 });
      mockTx.auditLog.findFirst.mockResolvedValue({
        id: "audit-create-1",
        details: {
          orderCode: "POS-GP-Q1-20261223-ABCD",
          batchDeductions: [
            {
              productId: PRODUCT_ID,
              branchInventoryId: "inv-lot-1",
              batchCode: "LOT-FEFO-1",
              deductedQty: 2,
            },
            {
              productId: PRODUCT_ID,
              branchInventoryId: "inv-lot-2",
              batchCode: "LOT-FEFO-2",
              deductedQty: 1,
            },
          ],
        },
      });
      mockTx.branchInventory.findUnique
        .mockResolvedValueOnce({
          id: "inv-lot-1",
          batch: { batchCode: "LOT-FEFO-1" },
        })
        .mockResolvedValueOnce({
          id: "inv-lot-2",
          batch: { batchCode: "LOT-FEFO-2" },
        });
      mockTx.branchInventory.update.mockResolvedValue({});
      mockTx.customer.update.mockResolvedValue({});
      mockTx.auditLog.create.mockResolvedValue({});
      mockTx.order.findUniqueOrThrow.mockResolvedValue({
        id: ORDER_ID,
        orderCode: "POS-GP-Q1-20261223-ABCD",
        branchId: BRANCH_Q1_ID,
        paymentMethod: "VIETQR",
        paymentStatus: "CANCELLED",
        cancelReason: "Khách đổi ý không quét QR",
        totalAmount: 350000,
        discountAmount: 50000,
        shippingFee: 0,
        pointsUsed: 50,
        pointsEarned: 0,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
        staff: { id: STAFF_Q1.id, fullName: STAFF_Q1.fullName },
        cancelledBy: { id: STAFF_Q1.id, fullName: STAFF_Q1.fullName },
        customer: { id: CUSTOMER_ID, name: "Chị Lan", phone: "0909123456" },
        items: [
          {
            id: "oi-1",
            productId: PRODUCT_ID,
            quantity: 3,
            unitPrice: 133333,
            costPrice: 90000,
            product: {
              id: PRODUCT_ID,
              sku: "P001",
              name: "Hạt Royal Canin",
              unit: "Túi",
            },
          },
        ],
      });

      const token = signToken(STAFF_Q1.id, "STAFF");
      const res = await request(app)
        .post(`/api/pos/orders/${ORDER_ID}/cancel`)
        .set("Authorization", `Bearer ${token}`)
        .send({ reason: "Khách đổi ý không quét QR" });

      expect(res.status).toBe(200);
      expect(res.body.data.paymentStatus).toBe("CANCELLED");

      // Kiểm tra hoàn tồn đúng 2 lô FEFO
      expect(mockTx.branchInventory.update).toHaveBeenCalledTimes(2);
      expect(mockTx.branchInventory.update).toHaveBeenNthCalledWith(1, {
        where: { id: "inv-lot-1" },
        data: { quantity: { increment: 2 } },
      });
      expect(mockTx.branchInventory.update).toHaveBeenNthCalledWith(2, {
        where: { id: "inv-lot-2" },
        data: { quantity: { increment: 1 } },
      });

      // Kiểm tra hoàn điểm Loyalty đã dùng
      expect(mockTx.customer.update).toHaveBeenCalledWith({
        where: { id: CUSTOMER_ID },
        data: { points: { increment: 50 } },
      });

      // Kiểm tra ghi AuditLog CANCEL_PENDING_ORDER
      expect(mockTx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "CANCEL_PENDING_ORDER",
            entity: "Order",
            details: expect.objectContaining({
              orderCode: "POS-GP-Q1-20261223-ABCD",
              pointsRefunded: 50,
            }),
          }),
        }),
      );
    });

    it("chặn hủy đơn đã PAID (409), đơn SPA (400) và hủy chéo chi nhánh (403)", async () => {
      const tokenQ7 = signToken(STAFF_Q7.id, "STAFF");
      mockTx.user.findUnique.mockResolvedValue(STAFF_Q7);
      mockTx.order.findUnique.mockResolvedValue({
        id: ORDER_ID,
        orderCode: "POS-GP-Q1-01",
        branchId: BRANCH_Q1_ID,
        orderType: "RETAIL",
        paymentStatus: "PENDING",
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
        items: [],
      });

      const crossRes = await request(app)
        .post(`/api/pos/orders/${ORDER_ID}/cancel`)
        .set("Authorization", `Bearer ${tokenQ7}`)
        .send({ reason: "Thử hủy chéo chi nhánh" });
      expect(crossRes.status).toBe(403);

      const tokenQ1 = signToken(STAFF_Q1.id, "STAFF");
      mockTx.user.findUnique.mockResolvedValue(STAFF_Q1);
      mockTx.order.findUnique.mockResolvedValue({
        id: ORDER_ID,
        orderCode: "SPA-GP-Q1-01",
        branchId: BRANCH_Q1_ID,
        orderType: "SPA",
        paymentStatus: "PENDING",
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
        items: [],
      });
      const spaRes = await request(app)
        .post(`/api/pos/orders/${ORDER_ID}/cancel`)
        .set("Authorization", `Bearer ${tokenQ1}`)
        .send({ reason: "Hủy nhầm đơn Spa" });
      expect(spaRes.status).toBe(400);

      mockTx.order.findUnique.mockResolvedValue({
        id: ORDER_ID,
        orderCode: "POS-GP-Q1-02",
        branchId: BRANCH_Q1_ID,
        orderType: "RETAIL",
        paymentStatus: "PAID",
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
        items: [],
      });
      const paidRes = await request(app)
        .post(`/api/pos/orders/${ORDER_ID}/cancel`)
        .set("Authorization", `Bearer ${tokenQ1}`)
        .send({ reason: "Đơn đã thu tiền" });
      expect(paidRes.status).toBe(409);
    });
  });

  describe("POST /api/pos/orders/:id/switch-payment", () => {
    it("chuyển VIETQR PENDING -> CASH PAID thành công, cộng điểm Loyalty + cập nhật SpaAppointment + AuditLog", async () => {
      const totalAmount = 400000;
      const expectedPoints = calculateEarnedPoints(totalAmount);

      mockTx.user.findUnique.mockResolvedValue(STAFF_Q1);
      mockTx.order.findUnique.mockResolvedValue({
        id: ORDER_ID,
        orderCode: "POS-GP-Q1-20261223-SPA1",
        branchId: BRANCH_Q1_ID,
        customerId: CUSTOMER_ID,
        orderType: "SPA",
        paymentMethod: "VIETQR",
        paymentStatus: "PENDING",
        totalAmount,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
      });
      mockTx.order.updateMany.mockResolvedValue({ count: 1 });
      mockTx.customer.update.mockResolvedValue({});
      mockTx.spaAppointment.findFirst.mockResolvedValue({
        id: "spa-1",
        status: "COMPLETED",
      });
      mockTx.spaAppointment.update.mockResolvedValue({});
      mockTx.auditLog.create.mockResolvedValue({});
      mockTx.order.findUniqueOrThrow.mockResolvedValue({
        id: ORDER_ID,
        orderCode: "POS-GP-Q1-20261223-SPA1",
        branchId: BRANCH_Q1_ID,
        orderType: "SPA",
        paymentMethod: "CASH",
        paymentStatus: "PAID",
        totalAmount,
        discountAmount: 0,
        shippingFee: 0,
        pointsEarned: expectedPoints,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
        staff: { id: STAFF_Q1.id, fullName: STAFF_Q1.fullName },
        customer: { id: CUSTOMER_ID, name: "Anh Minh", phone: "0908888999" },
        items: [],
      });

      const token = signToken(STAFF_Q1.id, "STAFF");
      const res = await request(app)
        .post(`/api/pos/orders/${ORDER_ID}/switch-payment`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          paymentMethod: "CASH",
          note: "Mạng ngân hàng lỗi, khách trả tiền mặt",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.paymentStatus).toBe("PAID");
      expect(res.body.data.paymentMethod).toBe("CASH");
      expect(res.body.data.pointsEarned).toBe(expectedPoints);

      expect(mockTx.spaAppointment.update).toHaveBeenCalledWith({
        where: { id: "spa-1" },
        data: { status: "PAID" },
      });
      expect(mockTx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "SWITCH_ORDER_PAYMENT",
            details: expect.objectContaining({
              fromMethod: "VIETQR",
              toMethod: "CASH",
            }),
          }),
        }),
      );
    });

    it("chống race condition nếu Webhook vừa thanh toán xong trước đó (409)", async () => {
      mockTx.user.findUnique.mockResolvedValue(STAFF_Q1);
      mockTx.order.findUnique.mockResolvedValue({
        id: ORDER_ID,
        orderCode: "POS-GP-Q1-RACE",
        branchId: BRANCH_Q1_ID,
        customerId: CUSTOMER_ID,
        orderType: "RETAIL",
        paymentMethod: "VIETQR",
        paymentStatus: "PENDING",
        totalAmount: 200000,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
      });
      mockTx.order.updateMany.mockResolvedValue({ count: 0 });

      const token = signToken(STAFF_Q1.id, "STAFF");
      const res = await request(app)
        .post(`/api/pos/orders/${ORDER_ID}/switch-payment`)
        .set("Authorization", `Bearer ${token}`)
        .send({ paymentMethod: "MPOS" });

      expect(res.status).toBe(409);
      expect(mockTx.customer.update).not.toHaveBeenCalled();
    });
  });

  describe("GET /api/pos/orders (Tra cứu Hóa đơn nâng cao)", () => {
    it("lọc đơn theo search, paymentStatus, khoảng ngày và trả về pagination meta", async () => {
      mockTx.user.findUnique.mockResolvedValue(STAFF_Q1);
      mockTx.order.count.mockResolvedValue(1);
      mockTx.order.findMany.mockResolvedValue([
        {
          id: ORDER_ID,
          orderCode: "POS-GP-Q1-20261223-X1",
          branchId: BRANCH_Q1_ID,
          orderType: "RETAIL",
          paymentMethod: "VIETQR",
          paymentStatus: "PENDING",
          totalAmount: 150000,
          discountAmount: 0,
          shippingFee: 0,
          branch: {
            id: BRANCH_Q1_ID,
            code: "GP-Q1",
            name: "Golden Petshop Q1",
          },
          staff: { id: STAFF_Q1.id, fullName: STAFF_Q1.fullName },
          cancelledBy: null,
          customer: { id: CUSTOMER_ID, name: "Chị Lan", phone: "0909123456" },
          items: [],
        },
      ]);

      const token = signToken(STAFF_Q1.id, "STAFF");
      const res = await request(app)
        .get("/api/pos/orders")
        .set("Authorization", `Bearer ${token}`)
        .query({
          search: "0909123456",
          paymentStatus: "PENDING",
          from: "2026-12-01",
          to: "2026-12-23",
          page: 1,
          limit: 20,
        });

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].vietQrUrl).toContain("img.vietqr.io");
      expect(res.body.meta).toEqual({
        total: 1,
        page: 1,
        limit: 20,
        totalPages: 1,
      });
      expect(mockTx.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            branchId: BRANCH_Q1_ID,
            paymentStatus: "PENDING",
          }),
        }),
      );
    });
  });

  describe("POST /api/shifts/:id/transactions & Chốt ca Thu-Chi két", () => {
    it("chặn ACCOUNTANT lập phiếu thu/chi (403) và chặn lập phiếu khi ca đã CLOSED (409)", async () => {
      const accToken = signToken(ACCOUNTANT_USER.id, "ACCOUNTANT");
      mockTx.user.findUnique.mockResolvedValue(ACCOUNTANT_USER);

      const forbiddenRes = await request(app)
        .post(`/api/shifts/${SHIFT_ID}/transactions`)
        .set("Authorization", `Bearer ${accToken}`)
        .send({ type: "CASH_OUT", amount: 50000, reason: "Trả tiền Grab" });
      expect(forbiddenRes.status).toBe(403);

      const staffToken = signToken(STAFF_Q1.id, "STAFF");
      mockTx.user.findUnique.mockResolvedValue(STAFF_Q1);
      mockTx.cashShift.findUnique.mockResolvedValue({
        id: SHIFT_ID,
        code: "CA-GP-Q1-CLOSED",
        branchId: BRANCH_Q1_ID,
        status: "CLOSED",
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
      });

      const closedRes = await request(app)
        .post(`/api/shifts/${SHIFT_ID}/transactions`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ type: "CASH_OUT", amount: 50000, reason: "Trả tiền Grab" });
      expect(closedRes.status).toBe(409);
    });

    it("tạo phiếu CASH_OUT thành công (201) và tính chuẩn expectedCash khi chốt ca có Thu/Chi két", async () => {
      const staffToken = signToken(STAFF_Q1.id, "STAFF");
      const now = new Date("2026-12-23T08:00:00.000Z");

      // 1. Tạo phiếu chi két 120.000đ
      mockTx.user.findUnique.mockResolvedValue(STAFF_Q1);
      mockTx.cashShift.findUnique.mockResolvedValue({
        id: SHIFT_ID,
        code: "CA-GP-Q1-20261223-S1",
        branchId: BRANCH_Q1_ID,
        status: "OPEN",
        openedAt: now,
        openingCash: 1000000,
        branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
      });
      mockTx.cashTransaction.create.mockResolvedValue({
        id: "ctx-1",
        code: "PC-GP-Q1-20261223-001",
        shiftId: SHIFT_ID,
        branchId: BRANCH_Q1_ID,
        createdById: STAFF_Q1.id,
        type: "CASH_OUT",
        amount: 120000,
        reason: "Chi tiền ship Grab giao hàng",
        note: null,
        createdAt: now,
        createdBy: {
          id: STAFF_Q1.id,
          username: STAFF_Q1.username,
          fullName: STAFF_Q1.fullName,
        },
      });
      mockTx.auditLog.create.mockResolvedValue({});

      const txRes = await request(app)
        .post(`/api/shifts/${SHIFT_ID}/transactions`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({
          type: "CASH_OUT",
          amount: 120000,
          reason: "Chi tiền ship Grab giao hàng",
        });

      expect(txRes.status).toBe(201);
      expect(txRes.body.data.transaction.type).toBe("CASH_OUT");
      expect(txRes.body.data.transaction.amount).toBe(120000);
      expect(mockTx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "SHIFT_CASH_OUT",
            entity: "CashTransaction",
          }),
        }),
      );

      // 2. Chốt ca: openingCash = 1.000.000 + cashSales = 500.000 - cashRefunds = 100.000 + cashIn = 300.000 - cashOut = 120.000 => expectedCash = 1.580.000
      mockTx.order.findMany.mockResolvedValue([
        {
          id: "o1",
          totalAmount: 500000,
          paymentMethod: "CASH",
          orderType: "RETAIL",
        },
        {
          id: "o2",
          totalAmount: 250000,
          paymentMethod: "VIETQR",
          orderType: "SPA",
        },
      ]);
      mockTx.order.count.mockResolvedValue(0);
      mockTx.orderReturn.findMany.mockResolvedValue([
        { id: "r1", refundAmount: 100000, refundMethod: "CASH" },
      ]);
      mockTx.cashTransaction.findMany.mockResolvedValue([
        {
          id: "ctx-0",
          code: "PT-GP-Q1-20261223-001",
          shiftId: SHIFT_ID,
          branchId: BRANCH_Q1_ID,
          createdById: STAFF_Q1.id,
          type: "CASH_IN",
          amount: 300000,
          reason: "Nộp thêm tiền lẻ đầu ca",
          note: null,
          createdAt: now,
        },
        {
          id: "ctx-1",
          code: "PC-GP-Q1-20261223-001",
          shiftId: SHIFT_ID,
          branchId: BRANCH_Q1_ID,
          createdById: STAFF_Q1.id,
          type: "CASH_OUT",
          amount: 120000,
          reason: "Chi tiền ship Grab giao hàng",
          note: null,
          createdAt: now,
        },
      ]);
      mockTx.cashShift.updateMany.mockResolvedValue({ count: 1 });
      mockTx.cashShift.findUnique
        .mockResolvedValueOnce({
          id: SHIFT_ID,
          code: "CA-GP-Q1-20261223-S1",
          branchId: BRANCH_Q1_ID,
          status: "OPEN",
          openedAt: now,
          openingCash: 1000000,
          branch: {
            id: BRANCH_Q1_ID,
            code: "GP-Q1",
            name: "Golden Petshop Q1",
          },
        })
        .mockResolvedValueOnce({
          id: SHIFT_ID,
          code: "CA-GP-Q1-20261223-S1",
          branchId: BRANCH_Q1_ID,
          openedById: STAFF_Q1.id,
          closedById: STAFF_Q1.id,
          status: "CLOSED",
          openedAt: now,
          closedAt: new Date("2026-12-23T14:00:00.000Z"),
          openingCash: 1000000,
          cashSales: 500000,
          vietqrSales: 250000,
          bankTransferSales: 0,
          mposSales: 0,
          cashRefunds: 100000,
          nonCashRefunds: 0,
          cashIn: 300000,
          cashOut: 120000,
          expectedCash: 1580000,
          actualCash: 1580000,
          discrepancy: 0,
          ordersCount: 2,
          returnsCount: 1,
          note: null,
          closingNote: "Khớp két",
          createdAt: now,
          updatedAt: now,
          branch: {
            id: BRANCH_Q1_ID,
            code: "GP-Q1",
            name: "Golden Petshop Q1",
          },
          openedBy: STAFF_Q1,
          closedBy: STAFF_Q1,
          transactions: [],
        });

      const closeRes = await request(app)
        .post(`/api/shifts/${SHIFT_ID}/close`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ actualCash: 1580000, closingNote: "Khớp két" });

      expect(closeRes.status).toBe(200);
      expect(closeRes.body.data.shift.cashIn).toBe(300000);
      expect(closeRes.body.data.shift.cashOut).toBe(120000);
      expect(closeRes.body.data.shift.expectedCash).toBe(1580000);
      expect(closeRes.body.data.shift.discrepancy).toBe(0);

      // Xác nhận query đơn hàng lọc theo paidAt (tương thích fallback createdAt)
      expect(mockTx.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            paymentStatus: "PAID",
            OR: expect.any(Array),
          }),
        }),
      );
    });
  });
});
