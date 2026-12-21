import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import type { ListAuditLogsQuery } from "./audit-log.schema";

export const auditLogService = {
  async listAuditLogs(query: ListAuditLogsQuery) {
    const whereConditions: Prisma.AuditLogWhereInput[] = [];

    if (query.action) {
      whereConditions.push({ action: query.action });
    }

    if (query.entity) {
      whereConditions.push({ entity: query.entity });
    }

    if (query.userId) {
      whereConditions.push({ userId: query.userId });
    }

    if (query.from || query.to) {
      const createdAtFilter: Prisma.DateTimeFilter = {};
      if (query.from) {
        createdAtFilter.gte = new Date(`${query.from}T00:00:00.000+07:00`);
      }
      if (query.to) {
        createdAtFilter.lte = new Date(`${query.to}T23:59:59.999+07:00`);
      }
      whereConditions.push({ createdAt: createdAtFilter });
    }

    if (query.search) {
      const kw = query.search.trim();
      const kwUpper = kw.toUpperCase();
      whereConditions.push({
        OR: [
          { action: { contains: kw, mode: "insensitive" } },
          { entity: { contains: kw, mode: "insensitive" } },
          { ipAddress: { contains: kw, mode: "insensitive" } },
          { user: { fullName: { contains: kw, mode: "insensitive" } } },
          { user: { username: { contains: kw, mode: "insensitive" } } },
          { details: { path: ["orderCode"], string_contains: kwUpper } },
          { details: { path: ["code"], string_contains: kwUpper } },
          { details: { path: ["sku"], string_contains: kwUpper } },
        ],
      });
    }

    const where: Prisma.AuditLogWhereInput =
      whereConditions.length > 0 ? { AND: whereConditions } : {};

    const skip = (query.page - 1) * query.limit;

    const [total, items, distinctActions, distinctEntities, users] =
      await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
          where,
          include: {
            user: {
              select: {
                id: true,
                username: true,
                fullName: true,
                role: true,
                branch: { select: { code: true, name: true } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
          skip,
          take: query.limit,
        }),
        prisma.auditLog.findMany({
          distinct: ["action"],
          select: { action: true },
          orderBy: { action: "asc" },
        }),
        prisma.auditLog.findMany({
          distinct: ["entity"],
          select: { entity: true },
          orderBy: { entity: "asc" },
        }),
        prisma.user.findMany({
          select: { id: true, username: true, fullName: true, role: true },
          orderBy: { fullName: "asc" },
        }),
      ]);

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
      filters: {
        actions: distinctActions.map((a) => a.action),
        entities: distinctEntities.map((e) => e.entity),
        users,
      },
    };
  },
};
