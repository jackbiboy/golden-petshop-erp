import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import type { CreateCustomerInput } from "./customer.schema";

export const customerService = {
  async lookupByPhone(phone: string) {
    const cleanPhone = phone.trim();
    return prisma.customer.findMany({
      where: {
        phone: { contains: cleanPhone },
      },
      include: {
        pets: {
          select: {
            id: true,
            name: true,
            species: true,
            breed: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 8,
    });
  },

  async createCustomer(input: CreateCustomerInput) {
    const existing = await prisma.customer.findUnique({
      where: { phone: input.phone },
    });

    if (existing) {
      throw new AppError(
        `Số điện thoại ${input.phone} đã thuộc về khách hàng "${existing.name}"`,
        409,
        "CUSTOMER_ALREADY_EXISTS",
      );
    }

    return prisma.customer.create({
      data: {
        phone: input.phone,
        name: input.name,
        gender: input.gender,
      },
      include: {
        pets: {
          select: {
            id: true,
            name: true,
            species: true,
            breed: true,
          },
        },
      },
    });
  },
};
