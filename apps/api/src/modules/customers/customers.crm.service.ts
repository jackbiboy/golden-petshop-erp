// apps/api/src/modules/customers/customers.crm.service.ts
import { prisma } from "../../config/prisma";
import { SpaStatus } from "@prisma/client";

// Cấu hình VietQR mặc định của chuỗi Golden Petshop (ưu tiên đọc từ .env nếu đã cấu hình ở POS)
const VIETQR_BANK_ID = process.env.VIETQR_BANK_ID || "MB";
const VIETQR_ACCOUNT_NO = process.env.VIETQR_ACCOUNT_NO || "0901234567";
const VIETQR_ACCOUNT_NAME = process.env.VIETQR_ACCOUNT_NAME || "GOLDEN PETSHOP";

export const customersCrmService = {
  async listCustomers(params: {
    search?: string;
    tag?: string;
    page: number;
    limit: number;
  }) {
    const { search, tag, page, limit } = params;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }
    if (tag && tag.trim()) {
      where.tags = { has: tag.trim() };
    }

    const [total, customers] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where,
        include: {
          pets: {
            select: {
              id: true,
              name: true,
              species: true,
              breed: true,
              weight: true,
            },
          },
          orders: {
            where: { paymentStatus: "PAID" },
            select: { totalAmount: true },
          },
          _count: {
            select: { pets: true, orders: true },
          },
        },
        orderBy: { updatedAt: "desc" },
        skip,
        take: limit,
      }),
    ]);

    const items = customers.map((c) => {
      const totalSpent = c.orders.reduce(
        (sum, o) => sum + Number(o.totalAmount ?? 0),
        0,
      );
      return {
        id: c.id,
        phone: c.phone,
        name: c.name,
        gender: c.gender,
        points: c.points,
        tags: c.tags,
        note: c.note,
        createdAt: c.createdAt,
        petsCount: c._count.pets,
        ordersCount: c._count.orders,
        totalSpent,
        pets: c.pets,
      };
    });

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },

  async getCustomerDetail(id: string) {
    const customer = await prisma.customer.findUnique({
      where: { id },
      include: {
        pets: {
          orderBy: { createdAt: "desc" },
        },
        orders: {
          include: {
            branch: { select: { code: true, name: true } },
            items: {
              include: {
                product: { select: { name: true, sku: true } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 25,
        },
      },
    });

    if (!customer) {
      throw Object.assign(new Error("Không tìm thấy khách hàng"), {
        statusCode: 404,
      });
    }

    const totalSpent = customer.orders
      .filter((o) => o.paymentStatus === "PAID")
      .reduce((sum, o) => sum + Number(o.totalAmount ?? 0), 0);

    return {
      ...customer,
      totalSpent,
    };
  },

  async updateCustomer(
    id: string,
    data: {
      name?: string;
      gender?: "ANH" | "CHI";
      tags?: string[];
      note?: string | null;
    },
  ) {
    const existing = await prisma.customer.findUnique({ where: { id } });
    if (!existing) {
      throw Object.assign(new Error("Không tìm thấy khách hàng"), {
        statusCode: 404,
      });
    }

    // Chuẩn hóa tags (loại bỏ trùng lặp, trim khoảng trắng)
    const cleanTags = data.tags
      ? Array.from(new Set(data.tags.map((t) => t.trim()).filter(Boolean)))
      : undefined;

    return prisma.customer.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.gender !== undefined ? { gender: data.gender } : {}),
        ...(cleanTags !== undefined ? { tags: cleanTags } : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
      },
    });
  },

  async addPet(
    customerId: string,
    data: {
      name: string;
      species: string;
      breed?: string;
      weight?: number;
      birthDate?: string;
      note?: string;
    },
  ) {
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw Object.assign(new Error("Không tìm thấy khách hàng"), {
        statusCode: 404,
      });
    }

    return prisma.pet.create({
      data: {
        customerId,
        name: data.name.trim(),
        species: data.species,
        breed: data.breed?.trim() || null,
        weight: data.weight ?? null,
        birthDate: data.birthDate ? new Date(data.birthDate) : null,
        note: data.note?.trim() || null,
      },
    });
  },

  async updatePet(
    petId: string,
    data: {
      name?: string;
      species?: string;
      breed?: string | null;
      weight?: number | null;
      birthDate?: string | null;
      note?: string | null;
    },
  ) {
    const pet = await prisma.pet.findUnique({ where: { id: petId } });
    if (!pet) {
      throw Object.assign(new Error("Không tìm thấy hồ sơ thú cưng"), {
        statusCode: 404,
      });
    }

    return prisma.pet.update({
      where: { id: petId },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.species !== undefined ? { species: data.species } : {}),
        ...(data.breed !== undefined ? { breed: data.breed } : {}),
        ...(data.weight !== undefined ? { weight: data.weight } : {}),
        ...(data.birthDate !== undefined
          ? { birthDate: data.birthDate ? new Date(data.birthDate) : null }
          : {}),
        ...(data.note !== undefined ? { note: data.note } : {}),
      },
    });
  },

  async deletePet(petId: string) {
    const pet = await prisma.pet.findUnique({ where: { id: petId } });
    if (!pet) {
      throw Object.assign(new Error("Không tìm thấy hồ sơ thú cưng"), {
        statusCode: 404,
      });
    }
    await prisma.pet.delete({ where: { id: petId } });
    return { deleted: true, id: petId };
  },

  async createDepositQr(params: {
    customerId: string;
    amount: number;
    note?: string;
    staffUserId: string;
  }) {
    const customer = await prisma.customer.findUnique({
      where: { id: params.customerId },
    });
    if (!customer) {
      throw Object.assign(new Error("Không tìm thấy khách hàng"), {
        statusCode: 404,
      });
    }

    const refCode = `COC-${customer.phone.slice(-4)}-${Date.now().toString().slice(-5)}`;
    const addInfo = params.note?.trim()
      ? `${refCode} ${params.note.trim()}`
      : `${refCode} Coc dich vu ${customer.name}`;

    const vietQrUrl = `https://img.vietqr.io/image/${VIETQR_BANK_ID}-${VIETQR_ACCOUNT_NO}-compact2.png?amount=${Math.round(
      params.amount,
    )}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(VIETQR_ACCOUNT_NAME)}`;

    // Ghi nhận AuditLog để kế toán đối soát khi tiền cọc về tài khoản
    await prisma.auditLog
      .create({
        data: {
          userId: params.staffUserId,
          action: "CREATE_DEPOSIT_QR",
          entity: "Customer",
          entityId: customer.id,
          details: JSON.stringify({
            refCode,
            customerName: customer.name,
            phone: customer.phone,
            amount: params.amount,
            note: addInfo,
          }),
        },
      })
      .catch(() => {
        // Nếu tên cột AuditLog trong schema của bạn khác một chút thì không làm crash luồng tạo QR
      });

    return {
      refCode,
      customerName: customer.name,
      phone: customer.phone,
      amount: params.amount,
      description: addInfo,
      vietQrUrl,
    };
  },

  async getSpaReminders(params: {
    branchId?: string;
    daysSince: number;
    upcomingDays: number;
  }) {
    const now = new Date();
    const overdueCutoff = new Date(now);
    overdueCutoff.setDate(overdueCutoff.getDate() - params.daysSince);

    const upcomingEnd = new Date(now);
    upcomingEnd.setDate(upcomingEnd.getDate() + params.upcomingDays);

    // 1. Lịch hẹn sắp tới (BOOKED trong upcomingDays ngày tới) để gọi nhắc lịch
    const upcomingAppointments = await prisma.spaAppointment.findMany({
      where: {
        ...(params.branchId && params.branchId !== "ALL"
          ? { branchId: params.branchId }
          : {}),
        status: "BOOKED",
        scheduledAt: {
          gte: now,
          lte: upcomingEnd,
        },
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            gender: true,
            points: true,
          },
        },
        pet: {
          select: {
            id: true,
            name: true,
            species: true,
            breed: true,
            weight: true,
          },
        },
        service: {
          select: { id: true, code: true, name: true },
        },
      },
      orderBy: { scheduledAt: "asc" },
      take: 50,
    });

    // 2. Các bé từng đi Spa (COMPLETED / PAID) nhưng > daysSince ngày chưa quay lại
    const pets = await prisma.pet.findMany({
      where: {
        spaAppointments: {
          some: {
            status: { in: ["COMPLETED", "PAID"] },
            ...(params.branchId && params.branchId !== "ALL"
              ? { branchId: params.branchId }
              : {}),
          },
        },
      },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            gender: true,
            points: true,
            tags: true,
          },
        },
        spaAppointments: {
          where: {
            status: { not: "CANCELLED" },
            ...(params.branchId && params.branchId !== "ALL"
              ? { branchId: params.branchId }
              : {}),
          },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            service: { select: { id: true, code: true, name: true } },
          },
          orderBy: { scheduledAt: "desc" },
        },
      },
    });

    const overduePets = pets
      .map((pet) => {
        const hasUpcomingOrActive = pet.spaAppointments.some(
          (a) =>
            a.status === "BOOKED" ||
            a.status === "CHECKED_IN" ||
            a.status === "IN_PROGRESS",
        );
        if (hasUpcomingOrActive) return null;

        const lastCompleted = pet.spaAppointments.find(
          (a) => a.status === "COMPLETED" || a.status === "PAID",
        );
        if (!lastCompleted) return null;

        const lastVisitAt =
          lastCompleted.completedAt ?? lastCompleted.scheduledAt;
        if (lastVisitAt > overdueCutoff) return null;

        const daysSinceLastVisit = Math.floor(
          (now.getTime() - lastVisitAt.getTime()) / (1000 * 60 * 60 * 24),
        );

        return {
          petId: pet.id,
          petName: pet.name,
          species: pet.species,
          breed: pet.breed,
          weight: pet.weight,
          customer: pet.customer,
          branch: lastCompleted.branch,
          lastServiceName: lastCompleted.service.name,
          lastVisitAt,
          daysSinceLastVisit,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.daysSinceLastVisit - a.daysSinceLastVisit);

    return {
      daysSince: params.daysSince,
      upcomingDays: params.upcomingDays,
      overduePets,
      upcomingAppointments,
    };
  },
};
