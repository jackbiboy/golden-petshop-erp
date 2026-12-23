import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import type { Socket } from "socket.io";
import { env } from "../config/env";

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
    branch: {
      findUnique: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    order: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    orderReturn: {
      findMany: vi.fn(),
    },
    cashShift: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    cashTransaction: {
      findMany: vi.fn().mockResolvedValue([]),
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
import { authenticateSocketHandshake, canAccessBranchRoom } from "../socket";

function signToken(sub: string, role: string) {
  return jwt.sign({ sub, role }, env.JWT_SECRET, { expiresIn: "1d" });
}

const ADMIN_USER = {
  id: "admin-1",
  username: "admin",
  fullName: "Quản trị viên",
  role: "ADMIN" as const,
  branchId: "branch-q1",
  branch: { id: "branch-q1", code: "GP-Q1", name: "Golden Petshop Q1" },
};

const STAFF_USER = {
  id: "staff-1",
  username: "staff_q1",
  fullName: "Thu ngân Q1",
  role: "STAFF" as const,
  branchId: "branch-q1",
  branch: { id: "branch-q1", code: "GP-Q1", name: "Golden Petshop Q1" },
};

const ACCOUNTANT_USER = {
  id: "acc-1",
  username: "accountant",
  fullName: "Kế toán trưởng",
  role: "ACCOUNTANT" as const,
  branchId: "branch-q1",
  branch: { id: "branch-q1", code: "GP-Q1", name: "Golden Petshop Q1" },
};

const BRANCH_Q1_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_Q7_ID = "22222222-2222-4222-8222-222222222222";
const SHIFT_ID = "33333333-3333-4333-8333-333333333333";

function createFakeSocket(overrides?: {
  auth?: Record<string, unknown>;
  headers?: Record<string, string>;
}): Socket {
  return {
    id: "socket-test-1",
    data: {},
    handshake: {
      auth: overrides?.auth ?? {},
      headers: overrides?.headers ?? {},
    },
  } as unknown as Socket;
}

describe("Phase 5 Integration Tests: Socket JWT, Đổi mật khẩu & Chốt ca Thu ngân", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // 1. Socket.io JWT Handshake
  describe("Socket.io JWT Handshake & Branch Room Isolation", () => {
    it("từ chối kết nối Socket không có token", async () => {
      const socket = createFakeSocket();
      await expect(authenticateSocketHandshake(socket)).rejects.toThrow(
        "UNAUTHORIZED",
      );
    });

    it("từ chối kết nối Socket khi token giả mạo / sai chữ ký", async () => {
      const socket = createFakeSocket({
        auth: { token: "invalid.jwt.token" },
      });
      await expect(authenticateSocketHandshake(socket)).rejects.toThrow(
        "UNAUTHORIZED",
      );
    });

    it("cho phép kết nối qua handshake.auth.token (iOS PWA) và cookie gp_access_token", async () => {
      const staffToken = signToken(STAFF_USER.id, STAFF_USER.role);
      mockPrisma.user.findUnique.mockResolvedValue(STAFF_USER);

      const pwaSocket = createFakeSocket({ auth: { token: staffToken } });
      const userFromAuth = await authenticateSocketHandshake(pwaSocket);
      expect(userFromAuth.username).toBe("staff_q1");
      expect(pwaSocket.data.user.branch.code).toBe("GP-Q1");

      const webSocket = createFakeSocket({
        headers: { cookie: `foo=1; gp_access_token=${staffToken}` },
      });
      const userFromCookie = await authenticateSocketHandshake(webSocket);
      expect(userFromCookie.id).toBe(STAFF_USER.id);
    });

    it("chặn STAFF join chéo room chi nhánh khác nhưng cho phép ADMIN giám sát", () => {
      expect(canAccessBranchRoom(STAFF_USER, "GP-Q1")).toBe(true);
      expect(canAccessBranchRoom(STAFF_USER, "GP-Q7")).toBe(false);
      expect(canAccessBranchRoom(ADMIN_USER, "GP-Q7")).toBe(true);
      expect(canAccessBranchRoom(ACCOUNTANT_USER, "GP-Q7")).toBe(true);
    });
  });

  // 2. Đổi mật khẩu cá nhân
  describe("POST /api/auth/change-password", () => {
    it("từ chối nếu nhập sai mật khẩu hiện tại (400)", async () => {
      const token = signToken(STAFF_USER.id, STAFF_USER.role);
      const oldHash = await bcrypt.hash("oldpass123", 10);

      mockPrisma.user.findUnique
        .mockResolvedValueOnce(STAFF_USER) // requireAuth
        .mockResolvedValueOnce({
          id: STAFF_USER.id,
          username: STAFF_USER.username,
          fullName: STAFF_USER.fullName,
          passwordHash: oldHash,
        });

      const res = await request(app)
        .post("/api/auth/change-password")
        .set("Authorization", `Bearer ${token}`)
        .send({
          currentPassword: "wrong-password",
          newPassword: "newpass123",
          confirmPassword: "newpass123",
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("INVALID_CURRENT_PASSWORD");
      expect(mockTx.user.update).not.toHaveBeenCalled();
    });

    it("đổi mật khẩu thành công và ghi AuditLog CHANGE_OWN_PASSWORD (không lộ password)", async () => {
      const token = signToken(STAFF_USER.id, STAFF_USER.role);
      const oldHash = await bcrypt.hash("oldpass123", 10);

      mockPrisma.user.findUnique
        .mockResolvedValueOnce(STAFF_USER) // requireAuth
        .mockResolvedValueOnce({
          id: STAFF_USER.id,
          username: STAFF_USER.username,
          fullName: STAFF_USER.fullName,
          passwordHash: oldHash,
        });

      mockTx.user.update.mockResolvedValue({ id: STAFF_USER.id });
      mockTx.auditLog.create.mockResolvedValue({ id: "audit-pwd-1" });

      const res = await request(app)
        .post("/api/auth/change-password")
        .set("Authorization", `Bearer ${token}`)
        .send({
          currentPassword: "oldpass123",
          newPassword: "newpass456",
          confirmPassword: "newpass456",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const updateCall = mockTx.user.update.mock.calls[0][0];
      expect(
        await bcrypt.compare("newpass456", updateCall.data.passwordHash),
      ).toBe(true);

      expect(mockTx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: STAFF_USER.id,
            action: "CHANGE_OWN_PASSWORD",
            entity: "User",
          }),
        }),
      );
      const auditPayloadStr = JSON.stringify(
        mockTx.auditLog.create.mock.calls[0][0].data.details,
      );
      expect(auditPayloadStr).not.toContain("newpass456");
      expect(auditPayloadStr).not.toContain("oldpass123");
    });
  });

  // 3. Nghiệp vụ Chốt ca / Bàn giao ca Thu ngân
  describe("CashShift API (/api/shifts)", () => {
    const staffWithUuidBranch = {
      ...STAFF_USER,
      branchId: BRANCH_Q1_ID,
      branch: { id: BRANCH_Q1_ID, code: "GP-Q1", name: "Golden Petshop Q1" },
    };

    it("chặn ACCOUNTANT mở ca (403) và chặn mở ca trùng khi chi nhánh đang có ca OPEN (409)", async () => {
      const accToken = signToken(ACCOUNTANT_USER.id, ACCOUNTANT_USER.role);
      mockPrisma.user.findUnique.mockResolvedValueOnce(ACCOUNTANT_USER);

      const forbiddenRes = await request(app)
        .post("/api/shifts/open")
        .set("Authorization", `Bearer ${accToken}`)
        .send({ openingCash: 1000000 });
      expect(forbiddenRes.status).toBe(403);

      const staffToken = signToken(
        staffWithUuidBranch.id,
        staffWithUuidBranch.role,
      );
      mockPrisma.user.findUnique.mockResolvedValueOnce(staffWithUuidBranch);
      mockTx.branch.findUnique.mockResolvedValueOnce(
        staffWithUuidBranch.branch,
      );
      mockTx.cashShift.findFirst.mockResolvedValueOnce({
        id: SHIFT_ID,
        code: "CA-GP-Q1-20261222-AAAA",
      });

      const conflictRes = await request(app)
        .post("/api/shifts/open")
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ openingCash: 1000000 });
      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.code).toBe("SHIFT_ALREADY_OPEN");
    });

    it("mở ca thành công (201) và ghi AuditLog SHIFT_OPEN", async () => {
      const staffToken = signToken(
        staffWithUuidBranch.id,
        staffWithUuidBranch.role,
      );
      mockPrisma.user.findUnique.mockResolvedValueOnce(staffWithUuidBranch);
      mockTx.branch.findUnique.mockResolvedValueOnce(
        staffWithUuidBranch.branch,
      );
      mockTx.cashShift.findFirst.mockResolvedValueOnce(null);

      const now = new Date();
      mockTx.cashShift.create.mockResolvedValueOnce({
        id: SHIFT_ID,
        code: "CA-GP-Q1-20261222-NEW1",
        branchId: BRANCH_Q1_ID,
        openedById: staffWithUuidBranch.id,
        closedById: null,
        status: "OPEN",
        openedAt: now,
        closedAt: null,
        openingCash: 1500000,
        cashSales: 0,
        vietqrSales: 0,
        bankTransferSales: 0,
        mposSales: 0,
        cashRefunds: 0,
        nonCashRefunds: 0,
        expectedCash: 1500000,
        actualCash: null,
        discrepancy: null,
        ordersCount: 0,
        returnsCount: 0,
        note: "Tiền lẻ đầu ca sáng",
        closingNote: null,
        createdAt: now,
        updatedAt: now,
        branch: staffWithUuidBranch.branch,
        openedBy: {
          id: staffWithUuidBranch.id,
          username: staffWithUuidBranch.username,
          fullName: staffWithUuidBranch.fullName,
          role: staffWithUuidBranch.role,
        },
        closedBy: null,
      });
      mockTx.auditLog.create.mockResolvedValueOnce({ id: "audit-shift-open" });

      const res = await request(app)
        .post("/api/shifts/open")
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ openingCash: 1500000, note: "Tiền lẻ đầu ca sáng" });

      expect(res.status).toBe(201);
      expect(res.body.data.shift.openingCash).toBe(1500000);
      expect(mockTx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "SHIFT_OPEN",
            entity: "CashShift",
          }),
        }),
      );
    });

    it("chốt ca tính đúng expectedCash, chênh lệch discrepancy và chặn chốt chéo chi nhánh", async () => {
      const staffToken = signToken(
        staffWithUuidBranch.id,
        staffWithUuidBranch.role,
      );
      const openedAt = new Date("2026-12-22T00:00:00.000Z");

      // Test 1: STAFF Q1 không thể chốt ca của Q7
      mockPrisma.user.findUnique.mockResolvedValueOnce(staffWithUuidBranch);
      mockTx.cashShift.findUnique.mockResolvedValueOnce({
        id: SHIFT_ID,
        code: "CA-GP-Q7-20261222-XXXX",
        branchId: BRANCH_Q7_ID,
        status: "OPEN",
        openedAt,
        openingCash: 1000000,
        branch: { id: BRANCH_Q7_ID, code: "GP-Q7", name: "Golden Petshop Q7" },
      });

      const crossRes = await request(app)
        .post(`/api/shifts/${SHIFT_ID}/close`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ actualCash: 1000000 });
      expect(crossRes.status).toBe(403);

      // Test 2: Chốt ca chuẩn tại Q1:
      // openingCash = 1.000.000
      // + cashSales = 800.000 (500k RETAIL + 300k SPA)
      // + vietqrSales = 450.000 (HOTEL)
      // - cashRefunds = 100.000
      // => expectedCash = 1.000.000 + 800.000 - 100.000 = 1.700.000
      // actualCash = 1.680.000 => discrepancy = -20.000
      mockPrisma.user.findUnique.mockResolvedValueOnce(staffWithUuidBranch);
      mockTx.cashShift.findUnique
        .mockResolvedValueOnce({
          id: SHIFT_ID,
          code: "CA-GP-Q1-20261222-OK01",
          branchId: BRANCH_Q1_ID,
          status: "OPEN",
          openedAt,
          openingCash: 1000000,
          branch: staffWithUuidBranch.branch,
        })
        .mockResolvedValueOnce({
          id: SHIFT_ID,
          code: "CA-GP-Q1-20261222-OK01",
          branchId: BRANCH_Q1_ID,
          openedById: staffWithUuidBranch.id,
          closedById: staffWithUuidBranch.id,
          status: "CLOSED",
          openedAt,
          closedAt: new Date(),
          openingCash: 1000000,
          cashSales: 800000,
          vietqrSales: 450000,
          bankTransferSales: 0,
          mposSales: 0,
          cashRefunds: 100000,
          nonCashRefunds: 0,
          expectedCash: 1700000,
          actualCash: 1680000,
          discrepancy: -20000,
          ordersCount: 3,
          returnsCount: 1,
          note: null,
          closingNote: "Thiếu 20k tiền thối nhầm",
          createdAt: openedAt,
          updatedAt: new Date(),
          branch: staffWithUuidBranch.branch,
          openedBy: staffWithUuidBranch,
          closedBy: staffWithUuidBranch,
        });

      mockTx.order.findMany.mockResolvedValueOnce([
        {
          id: "o1",
          totalAmount: 500000,
          paymentMethod: "CASH",
          orderType: "RETAIL",
        },
        {
          id: "o2",
          totalAmount: 300000,
          paymentMethod: "CASH",
          orderType: "SPA",
        },
        {
          id: "o3",
          totalAmount: 450000,
          paymentMethod: "VIETQR",
          orderType: "HOTEL",
        },
      ]);
      mockTx.order.count.mockResolvedValueOnce(0);
      mockTx.orderReturn.findMany.mockResolvedValueOnce([
        { id: "r1", refundAmount: 100000, refundMethod: "CASH" },
      ]);
      mockTx.cashShift.updateMany.mockResolvedValueOnce({ count: 1 });
      mockTx.auditLog.create.mockResolvedValueOnce({ id: "audit-shift-close" });

      const closeRes = await request(app)
        .post(`/api/shifts/${SHIFT_ID}/close`)
        .set("Authorization", `Bearer ${staffToken}`)
        .send({
          actualCash: 1680000,
          closingNote: "Thiếu 20k tiền thối nhầm",
        });

      expect(closeRes.status).toBe(200);
      expect(closeRes.body.data.shift.expectedCash).toBe(1700000);
      expect(closeRes.body.data.shift.discrepancy).toBe(-20000);
      expect(closeRes.body.data.shift.retailSales).toBe(500000);
      expect(closeRes.body.data.shift.spaSales).toBe(300000);
      expect(closeRes.body.data.shift.hotelSales).toBe(450000);
      expect(mockTx.cashShift.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: SHIFT_ID, status: "OPEN" },
          data: expect.objectContaining({
            expectedCash: 1700000,
            actualCash: 1680000,
            discrepancy: -20000,
          }),
        }),
      );
      expect(mockTx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "SHIFT_CLOSE",
            entity: "CashShift",
          }),
        }),
      );
    });
  });
});
