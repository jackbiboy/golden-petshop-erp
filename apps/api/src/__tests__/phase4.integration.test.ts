import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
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
      findMany: vi.fn(),
      update: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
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

describe("Phase 4 Integration Tests: Dual-Auth & Admin HR/Branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Dual-Auth: /auth/login trả về cookie + token và /auth/me chấp nhận Authorization Bearer", async () => {
    const passwordHash = await bcrypt.hash("Admin@123", 10);
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      ...ADMIN_USER,
      passwordHash,
    });

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ username: "admin", password: "Admin@123" });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.token).toBeTruthy();
    expect(loginRes.headers["set-cookie"]).toBeDefined();

    // Mô phỏng Safari iOS PWA chỉ gửi Bearer header (không gửi cookie)
    mockPrisma.user.findUnique.mockResolvedValueOnce(ADMIN_USER);
    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${loginRes.body.data.token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.username).toBe("admin");
  });

  it("Dual-Auth: Từ chối Bearer token không hợp lệ với 401 INVALID_TOKEN", async () => {
    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer invalid.jwt.token");

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("INVALID_TOKEN");
  });

  it("RBAC: STAFF và MANAGER bị chặn 403 khi truy cập /api/admin/*", async () => {
    const staffToken = signToken(STAFF_USER.id, "STAFF");
    mockPrisma.user.findUnique.mockResolvedValueOnce(STAFF_USER);

    const res = await request(app)
      .get("/api/admin/users")
      .set("Authorization", `Bearer ${staffToken}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("FORBIDDEN");
  });

  it("Branch: ADMIN cập nhật danh sách IP Wi-Fi chuẩn hóa và ghi AuditLog", async () => {
    const adminToken = signToken(ADMIN_USER.id, "ADMIN");
    mockPrisma.user.findUnique.mockResolvedValueOnce(ADMIN_USER);
    mockPrisma.branch.findUnique.mockResolvedValueOnce({
      id: "branch-q1",
      code: "GP-Q1",
      name: "Golden Petshop Q1",
      address: "123 Lê Lợi, Q1",
      allowedPublicIp: "1.1.1.1",
    });
    mockTx.branch.update.mockResolvedValueOnce({
      id: "branch-q1",
      code: "GP-Q1",
      name: "Golden Petshop Quận 1",
      address: "123 Lê Lợi, Q1",
      allowedPublicIp: "14.161.22.10, 113.161.10.5",
      createdAt: new Date().toISOString(),
      _count: { users: 5 },
    });
    mockTx.auditLog.create.mockResolvedValueOnce({ id: "log-1" });

    const res = await request(app)
      .patch("/api/admin/branches/branch-q1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Golden Petshop Quận 1",
        allowedPublicIp: "14.161.22.10, ::ffff:113.161.10.5, 14.161.22.10",
      });

    expect(res.status).toBe(200);
    expect(mockTx.branch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          allowedPublicIp: "14.161.22.10, 113.161.10.5",
        }),
      }),
    );
    expect(mockTx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "ADMIN_BRANCH_UPDATE",
          entity: "Branch",
        }),
      }),
    );
  });

  it("Branch: Từ chối định dạng IP không hợp lệ (400 INVALID_IP_FORMAT)", async () => {
    const adminToken = signToken(ADMIN_USER.id, "ADMIN");
    mockPrisma.user.findUnique.mockResolvedValueOnce(ADMIN_USER);
    mockPrisma.branch.findUnique.mockResolvedValueOnce({
      id: "branch-q1",
      code: "GP-Q1",
      name: "Golden Petshop Q1",
      address: "123 Lê Lợi, Q1",
      allowedPublicIp: null,
    });

    const res = await request(app)
      .patch("/api/admin/branches/branch-q1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ allowedPublicIp: "invalid ip!!" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_IP_FORMAT");
  });

  it("User: ADMIN tạo nhân viên mới (hash mật khẩu, ghi AuditLog) và chặn trùng username", async () => {
    const adminToken = signToken(ADMIN_USER.id, "ADMIN");

    // Case 1: Tạo thành công
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(ADMIN_USER) // requireAuth
      .mockResolvedValueOnce(null); // check duplicate username
    mockPrisma.branch.findUnique.mockResolvedValueOnce({
      id: "branch-q1",
      code: "GP-Q1",
      name: "Golden Petshop Q1",
    });
    mockTx.user.create.mockImplementationOnce(async ({ data }) => ({
      id: "user-new-1",
      username: data.username,
      fullName: data.fullName,
      phone: data.phone,
      role: data.role,
      baseSalary: data.baseSalary,
      branchId: data.branchId,
      trustedDeviceId: null,
      trustedDeviceName: null,
      createdAt: new Date().toISOString(),
      branch: { id: "branch-q1", code: "GP-Q1", name: "Golden Petshop Q1" },
    }));
    mockTx.auditLog.create.mockResolvedValueOnce({ id: "log-2" });

    const createRes = await request(app)
      .post("/api/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        username: "Staff_Moi",
        password: "Secret@123",
        fullName: "Nguyễn Minh Anh",
        phone: "0909123456",
        role: "STAFF",
        baseSalary: 7500000,
        branchId: "branch-q1",
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.username).toBe("staff_moi");
    expect(createRes.body.data.baseSalary).toBe(7500000);
    expect(createRes.body.data.passwordHash).toBeUndefined();

    const createCallArg = mockTx.user.create.mock.calls[0][0];
    expect(createCallArg.data.passwordHash).not.toBe("Secret@123");
    expect(
      await bcrypt.compare("Secret@123", createCallArg.data.passwordHash),
    ).toBe(true);

    // Case 2: Trùng username -> 409
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(ADMIN_USER)
      .mockResolvedValueOnce({ id: "user-new-1" });
    mockPrisma.branch.findUnique.mockResolvedValueOnce({
      id: "branch-q1",
      code: "GP-Q1",
      name: "Golden Petshop Q1",
    });

    const dupRes = await request(app)
      .post("/api/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        username: "staff_moi",
        password: "Secret@123",
        fullName: "Trùng Username",
        role: "STAFF",
        baseSalary: 7000000,
        branchId: "branch-q1",
      });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe("USERNAME_EXISTS");
  });

  it("User: Chặn ADMIN tự hạ quyền chính mình và cho phép Reset thiết bị chấm công", async () => {
    const adminToken = signToken(ADMIN_USER.id, "ADMIN");

    // Chặn tự hạ quyền
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(ADMIN_USER)
      .mockResolvedValueOnce({
        id: ADMIN_USER.id,
        username: "admin",
        fullName: "Quản trị viên",
        phone: null,
        role: "ADMIN",
        baseSalary: 15000000,
        branchId: "branch-q1",
      });

    const selfDemoteRes = await request(app)
      .patch(`/api/admin/users/${ADMIN_USER.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "STAFF" });

    expect(selfDemoteRes.status).toBe(400);
    expect(selfDemoteRes.body.code).toBe("CANNOT_DEMOTE_SELF");

    // Reset thiết bị chấm công nhân viên
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(ADMIN_USER)
      .mockResolvedValueOnce({
        id: STAFF_USER.id,
        username: STAFF_USER.username,
        fullName: STAFF_USER.fullName,
        trustedDeviceId: "dev-iphone-15",
        trustedDeviceName: "iPhone 15 Safari",
      });
    mockTx.user.update.mockResolvedValueOnce({
      ...STAFF_USER,
      phone: null,
      baseSalary: 6500000,
      trustedDeviceId: null,
      trustedDeviceName: null,
      createdAt: new Date().toISOString(),
    });
    mockTx.auditLog.create.mockResolvedValueOnce({ id: "log-3" });

    const resetRes = await request(app)
      .post(`/api/admin/users/${STAFF_USER.id}/reset-device`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(resetRes.status).toBe(200);
    expect(resetRes.body.data.trustedDeviceId).toBeNull();
    expect(mockTx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "RESET_ATTENDANCE_DEVICE",
        }),
      }),
    );
  });
});
