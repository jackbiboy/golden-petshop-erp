import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

vi.mock("../config/security", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../config/security")>();
  return {
    ...actual,
    isProd: true,
    getWebhookSecret: () => "test-vietqr-secret-2026",
  };
});

const { mockTx, mockPrisma } = vi.hoisted(() => {
  const tx = {
    branch: { findUnique: vi.fn(), findFirst: vi.fn() },
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    customer: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    product: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    productBatch: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    branchInventory: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    stockReceipt: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
    order: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    orderReturn: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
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
import { env } from "../config/env";
import { AUTH_COOKIE_NAME } from "../middlewares/auth.middleware";

const BRANCH_ID = "11111111-1111-4111-8111-111111111111";
const STAFF_ID = "22222222-2222-4222-8222-222222222222";
const MANAGER_ID = "44444444-4444-4444-8444-444444444444";
const ACCOUNTANT_ID = "55555555-5555-4555-8555-555555555555";
const PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_PRODUCT_ID = "66666666-6666-4666-8666-666666666666";
const BATCH_ID = "77777777-7777-4777-8777-777777777777";
const ORDER_ID = "88888888-8888-4888-8888-888888888888";
const CUSTOMER_ID = "cm_customer_test_001";

function cookieFor(userId: string, role: string): string {
  const token = jwt.sign({ sub: userId, role }, env.JWT_SECRET, {
    expiresIn: "1h",
  });
  return `${AUTH_COOKIE_NAME}=${token}`;
}

const staffUser = {
  id: STAFF_ID,
  username: "nhanvien_q1",
  fullName: "Nhân viên Q1",
  role: "STAFF" as const,
  branchId: BRANCH_ID,
  branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
};

const managerUser = {
  id: MANAGER_ID,
  username: "quanly_q1",
  fullName: "Quản lý Q1",
  role: "MANAGER" as const,
  branchId: BRANCH_ID,
  branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
};

const accountantUser = {
  id: ACCOUNTANT_ID,
  username: "ketoan_hq",
  fullName: "Kế toán Tổng hợp",
  role: "ACCOUNTANT" as const,
  branchId: null,
  branch: null,
};

describe("Phase 3 Integration Tests (Stock-In FEFO, Order Return F8, AuditLog & Reports)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // =========================================================================
  // TEST 1: Tạo SKU & Nhập kho theo Lô FEFO
  // =========================================================================
  describe("Products CRUD & Stock-In FEFO (/api/products/stock-ins)", () => {
    it("chặn STAFF không được tạo SKU mới hoặc nhập kho (403)", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(staffUser);

      const res = await request(app)
        .post("/api/products/stock-ins")
        .set("Cookie", [cookieFor(STAFF_ID, "STAFF")])
        .send({
          items: [
            {
              productId: PRODUCT_ID,
              batchCode: "LOT-2026-09",
              quantity: 10,
              unitCost: 90000,
            },
          ],
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it("MANAGER nhập kho lô mới thành công, cộng BranchInventory, cập nhật costPrice & ghi AuditLog", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(managerUser);
      mockTx.branch.findUnique.mockResolvedValue({
        id: BRANCH_ID,
        code: "GP-Q1",
        name: "Chi nhánh Q1",
      });
      mockTx.product.findMany.mockResolvedValue([
        {
          id: PRODUCT_ID,
          sku: "HAT-RC-1KG",
          name: "Hạt Royal Canin 1kg",
          unit: "Túi",
          costPrice: 85000,
        },
      ]);
      mockTx.productBatch.findUnique.mockResolvedValue(null);
      mockTx.productBatch.create.mockResolvedValue({
        id: BATCH_ID,
        productId: PRODUCT_ID,
        batchCode: "LOT-RC-202612",
        expiryDate: new Date("2027-12-31T12:00:00.000Z"),
        costPrice: 95000,
      });
      mockTx.branchInventory.upsert.mockResolvedValue({
        id: "inv-1",
        quantity: 20,
      });
      mockTx.product.update.mockResolvedValue({ id: PRODUCT_ID });
      mockTx.stockReceipt.create.mockResolvedValue({
        id: "rec-1",
        code: "NK-GP-Q1-20261221-TEST",
        branchId: BRANCH_ID,
        staffId: MANAGER_ID,
        supplierName: "Royal Canin VN",
        note: "Nhập bổ sung cuối năm",
        totalCost: 1900000,
        createdAt: new Date(),
        branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
        staff: { id: MANAGER_ID, fullName: "Quản lý Q1", role: "MANAGER" },
        items: [
          {
            id: "rec-item-1",
            productId: PRODUCT_ID,
            batchId: BATCH_ID,
            batchCode: "LOT-RC-202612",
            expiryDate: new Date("2027-12-31T12:00:00.000Z"),
            quantity: 20,
            unitCost: 95000,
            product: {
              id: PRODUCT_ID,
              sku: "HAT-RC-1KG",
              name: "Hạt Royal Canin 1kg",
              unit: "Túi",
            },
            batch: {
              id: BATCH_ID,
              batchCode: "LOT-RC-202612",
              expiryDate: new Date("2027-12-31T12:00:00.000Z"),
            },
          },
        ],
      });
      mockTx.auditLog.create.mockResolvedValue({ id: "audit-stockin-1" });

      const res = await request(app)
        .post("/api/products/stock-ins")
        .set("Cookie", [cookieFor(MANAGER_ID, "MANAGER")])
        .send({
          supplierName: "Royal Canin VN",
          note: "Nhập bổ sung cuối năm",
          items: [
            {
              productId: PRODUCT_ID,
              batchCode: "LOT-RC-202612",
              expiryDate: "2027-12-31",
              quantity: 20,
              unitCost: 95000,
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.totalCost).toBe(1900000);
      expect(mockTx.branchInventory.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: { quantity: { increment: 20 } },
        }),
      );
      expect(mockTx.product.update).toHaveBeenCalledWith({
        where: { id: PRODUCT_ID },
        data: { costPrice: 95000 },
      });
      expect(mockTx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "STOCK_IN",
            entity: "StockReceipt",
          }),
        }),
      );
    });

    it("chặn nhập trùng mã lô của sản phẩm khác (400 BATCH_PRODUCT_MISMATCH)", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(managerUser);
      mockTx.branch.findUnique.mockResolvedValue({
        id: BRANCH_ID,
        code: "GP-Q1",
        name: "Chi nhánh Q1",
      });
      mockTx.product.findMany.mockResolvedValue([
        {
          id: PRODUCT_ID,
          sku: "HAT-RC-1KG",
          name: "Hạt Royal Canin 1kg",
          unit: "Túi",
          costPrice: 85000,
        },
      ]);
      mockTx.productBatch.findUnique.mockResolvedValue({
        id: BATCH_ID,
        productId: OTHER_PRODUCT_ID,
        batchCode: "LOT-SHARED",
        expiryDate: null,
      });

      const res = await request(app)
        .post("/api/products/stock-ins")
        .set("Cookie", [cookieFor(MANAGER_ID, "MANAGER")])
        .send({
          items: [
            {
              productId: PRODUCT_ID,
              batchCode: "LOT-SHARED",
              quantity: 5,
              unitCost: 90000,
            },
          ],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("BATCH_PRODUCT_MISMATCH");
    });
  });

  // =========================================================================
  // TEST 2: Đổi / Trả hàng POS (F8) — Hoàn kho FEFO, Loyalty & Duyệt Quản lý
  // =========================================================================
  describe("POS Order Return (/api/pos/returns)", () => {
    const mockOrder = {
      id: ORDER_ID,
      orderCode: "POS-GP-Q1-20261221-TEST",
      branchId: BRANCH_ID,
      staffId: STAFF_ID,
      customerId: CUSTOMER_ID,
      orderType: "RETAIL",
      paymentStatus: "PAID",
      paymentMethod: "CASH",
      totalAmount: 150000,
      discountAmount: 50000,
      shippingFee: 0,
      pointsUsed: 50,
      pointsEarned: 15,
      branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
      customer: {
        id: CUSTOMER_ID,
        name: "Nguyễn Văn A",
        phone: "0909123456",
        points: 100,
      },
      items: [
        {
          id: "order-item-1",
          productId: PRODUCT_ID,
          quantity: 2,
          unitPrice: 100000,
          costPrice: 60000,
          product: {
            id: PRODUCT_ID,
            sku: "HAT-RC-1KG",
            name: "Hạt Royal Canin 1kg",
            unit: "Túi",
            costPrice: 60000,
          },
        },
      ],
      returns: [],
    };

    it("chặn STAFF tự hoàn trả khi không có tài khoản Quản lý duyệt (403)", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(staffUser);

      const res = await request(app)
        .post("/api/pos/returns")
        .set("Cookie", [cookieFor(STAFF_ID, "STAFF")])
        .send({
          orderCode: mockOrder.orderCode,
          reason: "Khách đổi sang loại khác",
          refundMethod: "CASH",
          items: [{ productId: PRODUCT_ID, quantity: 1 }],
        });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("MANAGER_APPROVAL_REQUIRED");
    });

    it("hoàn trả 1 phần đơn có giảm giá Loyalty: tính đúng refundAmount, điều chỉnh điểm, hoàn lô FEFO & duyệt bởi MANAGER", async () => {
      const managerHash = bcrypt.hashSync("manager123", 4);
      // Lần gọi 1: authMiddleware load staffUser; Lần gọi 2: verify approverUsername
      mockPrisma.user.findUnique
        .mockResolvedValueOnce(staffUser)
        .mockResolvedValueOnce({
          id: MANAGER_ID,
          fullName: "Quản lý Q1",
          role: "MANAGER",
          passwordHash: managerHash,
          branchId: BRANCH_ID,
        });

      mockTx.order.findFirst.mockResolvedValueOnce(mockOrder);
      mockTx.productBatch.findUnique.mockResolvedValueOnce({
        id: BATCH_ID,
        productId: PRODUCT_ID,
        batchCode: "LOT-RC-202612",
        costPrice: 60000,
      });
      mockTx.branchInventory.upsert.mockResolvedValueOnce({ id: "inv-1" });
      mockTx.customer.update.mockResolvedValueOnce({ id: CUSTOMER_ID });
      mockTx.orderReturn.create.mockImplementationOnce(async ({ data }) => ({
        id: "ret-1",
        ...data,
        createdAt: new Date(),
        order: { id: ORDER_ID, orderCode: mockOrder.orderCode },
        branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
        staff: { id: STAFF_ID, fullName: "Nhân viên Q1", role: "STAFF" },
        approvedBy: { id: MANAGER_ID, fullName: "Quản lý Q1", role: "MANAGER" },
        items: [
          {
            id: "ret-item-1",
            productId: PRODUCT_ID,
            batchId: BATCH_ID,
            quantity: 1,
            unitPrice: 100000,
            unitCost: 60000,
            product: {
              id: PRODUCT_ID,
              sku: "HAT-RC-1KG",
              name: "Hạt Royal Canin 1kg",
              unit: "Túi",
            },
            batch: {
              id: BATCH_ID,
              batchCode: "LOT-RC-202612",
              expiryDate: null,
            },
          },
        ],
      }));
      mockTx.auditLog.create.mockResolvedValueOnce({ id: "audit-ret-1" });

      const res = await request(app)
        .post("/api/pos/returns")
        .set("Cookie", [cookieFor(STAFF_ID, "STAFF")])
        .send({
          orderCode: mockOrder.orderCode,
          reason: "Khách đổi lại 1 túi",
          refundMethod: "CASH",
          approverUsername: "quanly_q1",
          approverPassword: "manager123",
          items: [{ productId: PRODUCT_ID, quantity: 1, batchId: BATCH_ID }],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      // Mua 2 món = 200k, giảm 50k (thực trả 150k). Trả 1 món 100k -> phân bổ giảm 25k -> thực hoàn 75k
      expect(res.body.data.grossAmount).toBe(100000);
      expect(res.body.data.discountAllocated).toBe(25000);
      expect(res.body.data.refundAmount).toBe(75000);
      // Hoàn 25 điểm đã dùng, thu hồi 8 điểm đã tích (100 + 25 - 8 = 117)
      expect(res.body.data.pointsRefunded).toBe(25);
      expect(res.body.data.pointsDeducted).toBe(8);
      expect(mockTx.customer.update).toHaveBeenCalledWith({
        where: { id: CUSTOMER_ID },
        data: { points: 117 },
      });
      expect(mockTx.branchInventory.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            branchId_batchId: { branchId: BRANCH_ID, batchId: BATCH_ID },
          },
          update: { quantity: { increment: 1 } },
        }),
      );
      expect(mockTx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "ORDER_RETURN",
            entity: "OrderReturn",
          }),
        }),
      );
    });

    it("chặn trả vượt quá số lượng còn lại (400 RETURN_QTY_EXCEEDED)", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(managerUser);
      mockTx.order.findFirst.mockResolvedValueOnce({
        ...mockOrder,
        returns: [
          {
            id: "ret-prev",
            discountAllocated: 25000,
            pointsRefunded: 25,
            pointsDeducted: 8,
            items: [{ productId: PRODUCT_ID, quantity: 2 }],
          },
        ],
      });

      const res = await request(app)
        .post("/api/pos/returns")
        .set("Cookie", [cookieFor(MANAGER_ID, "MANAGER")])
        .send({
          orderCode: mockOrder.orderCode,
          reason: "Trả tiếp lần 2",
          refundMethod: "CASH",
          items: [{ productId: PRODUCT_ID, quantity: 1 }],
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("RETURN_QTY_EXCEEDED");
    });
  });

  // =========================================================================
  // TEST 3: AuditLog Viewer (RBAC) & Báo cáo Doanh thu thuần sau Hoàn trả
  // =========================================================================
  describe("AuditLog Viewer & Net Revenue Dashboard", () => {
    it("chặn MANAGER xem /api/audit-logs (403) và cho phép ACCOUNTANT truy cập (200)", async () => {
      mockPrisma.user.findUnique.mockResolvedValueOnce(managerUser);
      const deniedRes = await request(app)
        .get("/api/audit-logs")
        .set("Cookie", [cookieFor(MANAGER_ID, "MANAGER")]);
      expect(deniedRes.status).toBe(403);

      mockPrisma.user.findUnique.mockResolvedValueOnce(accountantUser);
      mockPrisma.auditLog.count.mockResolvedValueOnce(1);
      mockPrisma.auditLog.findMany
        .mockResolvedValueOnce([
          {
            id: "log-1",
            userId: MANAGER_ID,
            action: "STOCK_IN",
            entity: "StockReceipt",
            details: { code: "NK-GP-Q1-TEST" },
            ipAddress: "127.0.0.1",
            createdAt: new Date(),
            user: {
              id: MANAGER_ID,
              username: "quanly_q1",
              fullName: "Quản lý Q1",
              role: "MANAGER",
              branch: { code: "GP-Q1", name: "Chi nhánh Q1" },
            },
          },
        ])
        .mockResolvedValueOnce([{ action: "STOCK_IN" }])
        .mockResolvedValueOnce([{ entity: "StockReceipt" }]);
      mockPrisma.user.findMany.mockResolvedValueOnce([
        {
          id: MANAGER_ID,
          username: "quanly_q1",
          fullName: "Quản lý Q1",
          role: "MANAGER",
        },
      ]);

      const okRes = await request(app)
        .get("/api/audit-logs")
        .set("Cookie", [cookieFor(ACCOUNTANT_ID, "ACCOUNTANT")]);

      expect(okRes.status).toBe(200);
      expect(okRes.body.success).toBe(true);
      expect(okRes.body.data.items).toHaveLength(1);
    });

    it("GET /api/reports/dashboard tính đúng Doanh thu thuần & Lợi nhuận sau discountAmount và OrderReturn", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(accountantUser);
      mockPrisma.order.findMany.mockResolvedValueOnce([
        {
          id: ORDER_ID,
          orderCode: "POS-GP-Q1-20261221-TEST",
          totalAmount: 150000,
          discountAmount: 50000,
          paymentMethod: "CASH",
          paymentStatus: "PAID",
          createdAt: new Date("2026-12-21T03:00:00.000Z"),
          branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
          items: [
            {
              productId: PRODUCT_ID,
              quantity: 2,
              unitPrice: 100000,
              costPrice: 60000,
              product: {
                id: PRODUCT_ID,
                sku: "HAT-RC-1KG",
                name: "Hạt Royal Canin 1kg",
                costPrice: 60000,
              },
            },
          ],
        },
      ]);
      mockPrisma.orderReturn.findMany.mockResolvedValueOnce([
        {
          id: "ret-1",
          refundAmount: 75000,
          refundMethod: "CASH",
          createdAt: new Date("2026-12-21T04:00:00.000Z"),
          branch: { id: BRANCH_ID, code: "GP-Q1", name: "Chi nhánh Q1" },
          items: [
            {
              productId: PRODUCT_ID,
              quantity: 1,
              unitPrice: 100000,
              unitCost: 60000,
            },
          ],
        },
      ]);
      mockPrisma.branchInventory.findMany.mockResolvedValueOnce([]);

      const res = await request(app)
        .get("/api/reports/dashboard?from=2026-12-21&to=2026-12-21")
        .set("Cookie", [cookieFor(ACCOUNTANT_ID, "ACCOUNTANT")]);

      expect(res.status).toBe(200);
      expect(res.body.data.summary.grossOrderRevenue).toBe(150000);
      expect(res.body.data.summary.totalDiscount).toBe(50000);
      expect(res.body.data.summary.totalRefunds).toBe(75000);
      expect(res.body.data.summary.totalRevenue).toBe(75000);
      expect(res.body.data.summary.totalCost).toBe(60000);
      expect(res.body.data.summary.grossProfit).toBe(15000);
    });
  });
});
