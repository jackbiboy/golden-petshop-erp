import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import type {
  CreateUserInput,
  ListUsersQuery,
  UpdateBranchInput,
  UpdateUserInput,
} from "./admin.schema";

const USER_SAFE_SELECT = {
  id: true,
  username: true,
  fullName: true,
  phone: true,
  role: true,
  baseSalary: true,
  branchId: true,
  trustedDeviceId: true,
  trustedDeviceName: true,
  createdAt: true,
  branch: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
} satisfies Prisma.UserSelect;

const BRANCH_SAFE_SELECT = {
  id: true,
  code: true,
  name: true,
  address: true,
  allowedPublicIp: true,
  createdAt: true,
  _count: {
    select: {
      users: true,
    },
  },
} satisfies Prisma.BranchSelect;

function serializeUser<T extends { baseSalary: unknown }>(user: T) {
  return {
    ...user,
    baseSalary: Number(user.baseSalary ?? 0),
  };
}

function normalizeIpList(raw?: string | null): string | null {
  if (!raw) return null;
  const tokens = raw
    .split(",")
    .map((item) => item.trim().replace(/^::ffff:/, ""))
    .filter(Boolean);
  if (tokens.length === 0) return null;

  // Kiểm tra định dạng IP cơ bản (IPv4, IPv6 hoặc ::1)
  const ipRegex = /^[0-9a-fA-F.:]+$/;
  for (const ip of tokens) {
    if (!ipRegex.test(ip)) {
      throw new AppError(
        `Địa chỉ IP không hợp lệ: "${ip}"`,
        400,
        "INVALID_IP_FORMAT",
      );
    }
  }
  return [...new Set(tokens)].join(", ");
}

export const adminService = {
  async listBranches() {
    return prisma.branch.findMany({
      select: BRANCH_SAFE_SELECT,
      orderBy: { code: "asc" },
    });
  },

  async updateBranch(
    branchId: string,
    input: UpdateBranchInput,
    actorUserId: string,
    ipAddress: string | null,
  ) {
    const existing = await prisma.branch.findUnique({
      where: { id: branchId },
      select: {
        id: true,
        code: true,
        name: true,
        address: true,
        allowedPublicIp: true,
      },
    });

    if (!existing) {
      throw new AppError("Không tìm thấy chi nhánh", 404, "BRANCH_NOT_FOUND");
    }

    const data: Prisma.BranchUpdateInput = {};
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.address !== undefined) data.address = input.address.trim();
    if (input.allowedPublicIp !== undefined) {
      data.allowedPublicIp = normalizeIpList(input.allowedPublicIp);
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.branch.update({
        where: { id: branchId },
        data,
        select: BRANCH_SAFE_SELECT,
      });

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "ADMIN_BRANCH_UPDATE",
          entity: "Branch",
          ipAddress,
          details: {
            branchId: updated.id,
            branchCode: updated.code,
            previous: {
              name: existing.name,
              address: existing.address,
              allowedPublicIp: existing.allowedPublicIp,
            },
            updated: {
              name: updated.name,
              address: updated.address,
              allowedPublicIp: updated.allowedPublicIp,
            },
          },
        },
      });

      return updated;
    });
  },

  async listUsers(query: ListUsersQuery) {
    const where: Prisma.UserWhereInput = {};
    if (query.branchId) where.branchId = query.branchId;
    if (query.role) where.role = query.role;
    if (query.q?.trim()) {
      const kw = query.q.trim();
      where.OR = [
        { username: { contains: kw, mode: "insensitive" } },
        { fullName: { contains: kw, mode: "insensitive" } },
        { phone: { contains: kw, mode: "insensitive" } },
      ];
    }

    const users = await prisma.user.findMany({
      where,
      select: USER_SAFE_SELECT,
      orderBy: [{ createdAt: "desc" }, { fullName: "asc" }],
    });

    return users.map(serializeUser);
  },

  async createUser(
    input: CreateUserInput,
    actorUserId: string,
    ipAddress: string | null,
  ) {
    const normalizedUsername = input.username.trim().toLowerCase();

    const [existingUser, branch] = await Promise.all([
      prisma.user.findUnique({
        where: { username: normalizedUsername },
        select: { id: true },
      }),
      prisma.branch.findUnique({
        where: { id: input.branchId },
        select: { id: true, code: true, name: true },
      }),
    ]);

    if (existingUser) {
      throw new AppError(
        `Tên đăng nhập "${normalizedUsername}" đã tồn tại`,
        409,
        "USERNAME_EXISTS",
      );
    }
    if (!branch) {
      throw new AppError(
        "Chi nhánh được chọn không tồn tại",
        404,
        "BRANCH_NOT_FOUND",
      );
    }

    const passwordHash = await bcrypt.hash(input.password, 10);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          username: normalizedUsername,
          passwordHash,
          fullName: input.fullName.trim(),
          phone: input.phone?.trim() || null,
          role: input.role,
          baseSalary: input.baseSalary,
          branchId: branch.id,
        },
        select: USER_SAFE_SELECT,
      });

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "ADMIN_USER_CREATE",
          entity: "User",
          ipAddress,
          details: {
            targetUserId: user.id,
            username: user.username,
            fullName: user.fullName,
            role: user.role,
            branchCode: branch.code,
            baseSalary: Number(user.baseSalary),
          },
        },
      });

      return user;
    });

    return serializeUser(created);
  },

  async updateUser(
    targetUserId: string,
    input: UpdateUserInput,
    actorUserId: string,
    ipAddress: string | null,
  ) {
    const existing = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        username: true,
        fullName: true,
        phone: true,
        role: true,
        baseSalary: true,
        branchId: true,
      },
    });

    if (!existing) {
      throw new AppError("Không tìm thấy nhân viên", 404, "USER_NOT_FOUND");
    }

    if (
      targetUserId === actorUserId &&
      input.role !== undefined &&
      input.role !== "ADMIN"
    ) {
      throw new AppError(
        "Không thể tự hạ quyền Quản trị viên (ADMIN) của chính mình",
        400,
        "CANNOT_DEMOTE_SELF",
      );
    }

    if (input.branchId !== undefined) {
      const branch = await prisma.branch.findUnique({
        where: { id: input.branchId },
        select: { id: true },
      });
      if (!branch) {
        throw new AppError("Chi nhánh không tồn tại", 404, "BRANCH_NOT_FOUND");
      }
    }

    const data: Prisma.UserUpdateInput = {};
    if (input.fullName !== undefined) data.fullName = input.fullName.trim();
    if (input.phone !== undefined) data.phone = input.phone?.trim() || null;
    if (input.role !== undefined) data.role = input.role;
    if (input.baseSalary !== undefined) data.baseSalary = input.baseSalary;
    if (input.branchId !== undefined) {
      data.branch = { connect: { id: input.branchId } };
    }
    if (input.newPassword) {
      data.passwordHash = await bcrypt.hash(input.newPassword, 10);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetUserId },
        data,
        select: USER_SAFE_SELECT,
      });

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "ADMIN_USER_UPDATE",
          entity: "User",
          ipAddress,
          details: {
            targetUserId: user.id,
            username: user.username,
            fullName: user.fullName,
            role: user.role,
            branchCode: user.branch?.code ?? null,
            baseSalary: Number(user.baseSalary),
            passwordChanged: Boolean(input.newPassword),
          },
        },
      });

      return user;
    });

    return serializeUser(updated);
  },

  async resetUserDevice(
    targetUserId: string,
    actorUserId: string,
    ipAddress: string | null,
  ) {
    const existing = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        username: true,
        fullName: true,
        trustedDeviceId: true,
        trustedDeviceName: true,
      },
    });

    if (!existing) {
      throw new AppError("Không tìm thấy nhân viên", 404, "USER_NOT_FOUND");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetUserId },
        data: {
          trustedDeviceId: null,
          trustedDeviceName: null,
        },
        select: USER_SAFE_SELECT,
      });

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "RESET_ATTENDANCE_DEVICE",
          entity: "User",
          ipAddress,
          details: {
            targetUserId: user.id,
            username: user.username,
            fullName: user.fullName,
            previousDeviceName: existing.trustedDeviceName,
          },
        },
      });

      return user;
    });

    return serializeUser(updated);
  },
};
