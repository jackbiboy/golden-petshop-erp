import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

// 1. Mock security config để test fail-closed webhook secret như Production
vi.mock("../config/security", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../config/security")>();
  return {
    ...actual,
    isProd: true,
    getWebhookSecret: () => "test-vietqr-secret-2026",
  };
});

// 2. Tạo Prisma mock dùng chung cho cả app & $transaction
const { mockTx, mockPrisma } = vi.hoisted(() => {
  const tx = {
    branch: { findUnique: vi.fn() },
    customer: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    product: { findMany: vi.fn() },
    branchInventory: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    order: {
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    spaAppointment: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    hotelBooking: {
      findFirst: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  };

  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
    user: { findUnique: vi.fn() },
    ...tx,
  };

  return { mockTx: tx, mockPrisma: prisma };
});

vi.mock("../config/prisma", () => ({
  prisma: mockPrisma,
}));

import app from "../app";
import { env } from "../config/env";
import { AUTH_COOKIE_NAME } from "../middlewares/auth.middleware";

const BRANCH_ID = "11111111-1111-4111-8111-111111111111";
const STAFF_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const CUSTOMER_ID = "cm_customer_test_001";

function createStaffCookie(): string {
  const token = jwt.sign({ sub: STAFF_ID, role: "STAFF" }, env.JWT_SECRET, {
    expiresIn: "1h",
  });
  return `${AUTH_COOKIE_NAME}=${token}`;
}

describe("Phase 2 Integration Tests (Vitest + Supertest)", () => {
  const emitSpy = vi.fn();
  const toSpy = vi.fn(() => ({ emit: emitSpy }));

  beforeEach(() => {
    vi.clearAllMocks();
    app.set("io", { to: toSpy });
  });

  // =========================================================================
  // TEST 1: POST /api/pos/vietqr-webhook (Auth Secret + Payment + Idempotency)
  // =========================================================================
  describe("POST /api/pos/vietqr-webhook", () => {
    it("trả về 401 nếu thiếu hoặc sai x-webhook-secret", async () => {
      const res = await request(app)
        .post("/api/pos/vietqr-webhook")
        .set("x-webhook-secret", "wrong-secret")
        .send({ orderCode: "POS-GP-Q1-20261219-ABCD", amount: 250000 });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("xác nhận thanh toán thành công, cộng điểm & bắn Socket đúng 1 lần, lần 2 idempotent", async () => {
      const pendingOrder = {
        id: "order-vqr-1",
        orderCode: "POS-GP-Q1-20261219-ABCD",
        branchId: BRANCH_ID,
        staffId: STAFF_ID,
        customerId: CUSTOMER_ID,
        totalAmount: 250000,
        paymentMethod: "VIETQR",
        paymentStatus: "PENDING",
        orderType: "RETAIL",
        branch: { code: "GP-Q1" },
      };

      // Lần 1: Đơn đang PENDING -> chuyển PAID & cộng 25 điểm
      mockTx.order.findFirst.mockResolvedValueOnce(pendingOrder);
      mockTx.order.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.customer.update.mockResolvedValueOnce({ id: CUSTOMER_ID });

      const firstRes = await request(app)
        .post("/api/pos/vietqr-webhook")
        .set("x-webhook-secret", "test-vietqr-secret-2026")
        .send({
          orderCode: pendingOrder.orderCode,
          amount: 250000,
          transactionId: "TXN-999001",
        });

      expect(firstRes.status).toBe(200);
      expect(firstRes.body.success).toBe(true);
      expect(firstRes.body.data.pointsEarned).toBe(25);
      expect(mockTx.customer.update).toHaveBeenCalledTimes(1);
      expect(mockTx.customer.update).toHaveBeenCalledWith({
        where: { id: CUSTOMER_ID },
        data: { points: { increment: 25 } },
      });
      expect(toSpy).toHaveBeenCalledWith("branch:GP-Q1");
      expect(emitSpy).toHaveBeenCalledWith(
        "pos:payment_success",
        expect.objectContaining({
          orderId: "order-vqr-1",
          orderCode: pendingOrder.orderCode,
          paymentStatus: "PAID",
          transactionId: "TXN-999001",
        }),
      );

      // Lần 2 (Webhook retry): Đơn đã PAID -> trả idempotent, KHÔNG cộng đúp điểm, KHÔNG bắn lại Socket
      vi.clearAllMocks();
      mockTx.order.findFirst.mockResolvedValueOnce({
        ...pendingOrder,
        paymentStatus: "PAID",
      });

      const secondRes = await request(app)
        .post("/api/pos/vietqr-webhook")
        .set("x-webhook-secret", "test-vietqr-secret-2026")
        .send({
          orderCode: pendingOrder.orderCode,
          amount: 250000,
          transactionId: "TXN-999001",
        });

      expect(secondRes.status).toBe(200);
      expect(secondRes.body.success).toBe(true);
      expect(secondRes.body.data.alreadyPaid).toBe(true);
      expect(mockTx.customer.update).not.toHaveBeenCalled();
      expect(mockTx.order.updateMany).not.toHaveBeenCalled();
      expect(emitSpy).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // TEST 2: Rate Limit Login (POST /api/auth/login -> 429 sau 15 lần sai)
  // =========================================================================
  describe("POST /api/auth/login Rate Limiting", () => {
    it("chặn trả về 429 Too Many Requests khi đăng nhập sai vượt quá 15 lần/15 phút", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      const testIp = "198.51.100.88";

      for (let i = 1; i <= 15; i += 1) {
        const res = await request(app)
          .post("/api/auth/login")
          .set("X-Forwarded-For", testIp)
          .send({ username: "unknown_user", password: "wrong_password" });

        expect(res.status).toBe(401);
      }

      const blockedRes = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", testIp)
        .send({ username: "unknown_user", password: "wrong_password" });

      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.success).toBe(false);
    });
  });

  // =========================================================================
  // TEST 3: Loyalty Points Redemption & Anti-Negative Points (POST /api/pos/orders)
  // =========================================================================
  describe("POST /api/pos/orders Loyalty Redemption", () => {
    const mockStaffUser = {
      id: STAFF_ID,
      username: "nhanvien_q1",
      fullName: "Nhân viên Q1",
      role: "STAFF" as const,
      branchId: BRANCH_ID,
      branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
    };

    function setupPosOrderBaseMocks(unitPrice = 150000) {
      mockPrisma.user.findUnique.mockResolvedValue(mockStaffUser);
      mockTx.branch.findUnique.mockResolvedValue({
        id: BRANCH_ID,
        code: "GP-Q1",
        name: "Chi nhánh Q1",
      });
      mockTx.customer.findUnique.mockResolvedValue({ id: CUSTOMER_ID });
      mockTx.product.findMany.mockResolvedValue([
        {
          id: PRODUCT_ID,
          sku: "HAT-RC-1KG",
          name: "Hạt Royal Canin 1kg",
          unit: "Túi",
          sellPrice: unitPrice,
        },
      ]);
      mockTx.branchInventory.findMany.mockResolvedValue([
        {
          id: "inv-1",
          quantity: 10,
          batch: {
            batchCode: "LOT-2026-01",
            expiryDate: new Date("2027-06-01"),
          },
        },
      ]);
      mockTx.branchInventory.updateMany.mockResolvedValue({ count: 1 });
    }

    it("quy đổi điểm Loyalty thành công, lưu discountAmount/pointsUsed và tính pointsEarned trên số tiền thực trả", async () => {
      setupPosOrderBaseMocks(150000);
      mockTx.customer.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.order.create.mockImplementationOnce(async ({ data }) => ({
        id: "order-pos-1",
        ...data,
        createdAt: new Date(),
        branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
        items: [
          {
            id: "item-1",
            productId: PRODUCT_ID,
            quantity: 1,
            unitPrice: 150000,
            product: {
              id: PRODUCT_ID,
              sku: "HAT-RC-1KG",
              name: "Hạt Royal Canin 1kg",
              unit: "Túi",
            },
          },
        ],
      }));
      mockTx.customer.update.mockResolvedValueOnce({ id: CUSTOMER_ID });
      mockTx.auditLog.create.mockResolvedValueOnce({ id: "audit-1" });

      const res = await request(app)
        .post("/api/pos/orders")
        .set("Cookie", [createStaffCookie()])
        .send({
          customerId: CUSTOMER_ID,
          paymentMethod: "CASH",
          pointsToUse: 50,
          items: [{ productId: PRODUCT_ID, quantity: 1 }],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.discountAmount).toBe(50000);
      expect(res.body.data.pointsUsed).toBe(50);
      expect(res.body.data.totalAmount).toBe(100000);
      expect(res.body.data.pointsEarned).toBe(10);

      // Xác minh guard atomic gte: 50
      expect(mockTx.customer.updateMany).toHaveBeenCalledWith({
        where: { id: CUSTOMER_ID, points: { gte: 50 } },
        data: { points: { decrement: 50 } },
      });
      // Cộng 10 điểm mới từ 100.000đ thực trả
      expect(mockTx.customer.update).toHaveBeenCalledWith({
        where: { id: CUSTOMER_ID },
        data: { points: { increment: 10 } },
      });
    });

    it("chặn âm điểm (400 INSUFFICIENT_POINTS) khi khách không đủ điểm hoặc bị race condition", async () => {
      setupPosOrderBaseMocks(150000);
      // Giả lập DB từ chối vì points < 80 (count = 0)
      mockTx.customer.updateMany.mockResolvedValueOnce({ count: 0 });

      const res = await request(app)
        .post("/api/pos/orders")
        .set("Cookie", [createStaffCookie()])
        .send({
          customerId: CUSTOMER_ID,
          paymentMethod: "CASH",
          pointsToUse: 80,
          items: [{ productId: PRODUCT_ID, quantity: 1 }],
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("INSUFFICIENT_POINTS");
      expect(mockTx.order.create).not.toHaveBeenCalled();
    });

    it("chặn quy đổi điểm vượt quá tổng tiền hàng (400 POINTS_EXCEED_ORDER_TOTAL)", async () => {
      setupPosOrderBaseMocks(30000);

      const res = await request(app)
        .post("/api/pos/orders")
        .set("Cookie", [createStaffCookie()])
        .send({
          customerId: CUSTOMER_ID,
          paymentMethod: "CASH",
          pointsToUse: 50,
          items: [{ productId: PRODUCT_ID, quantity: 1 }],
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("POINTS_EXCEED_ORDER_TOTAL");
      expect(mockTx.customer.updateMany).not.toHaveBeenCalled();
      expect(mockTx.order.create).not.toHaveBeenCalled();
    });
  });
});
