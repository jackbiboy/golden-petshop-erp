import { Prisma, type Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { removeVietnameseTones } from "../../utils/vietnamese";
import {
  CreateProductInput,
  CreateStockReceiptInput,
  ListStockReceiptsQuery,
  UpdateProductInput,
} from "./product.schema";
import type {
  BreakBulkInput,
  CreateStocktakeInput,
  InventoryAlertsQuery,
  ListStocktakesQuery,
  SearchProductsQuery,
  StocktakeBatchesQuery,
} from "./product.schema";

interface AuthContext {
  userId: string;
  role: Role;
  userBranchId: string | null;
  ipAddress?: string;
}

const generateStocktakeCode = (branchCode: string): string => {
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `KK-${branchCode}-${ymd}-${random}`;
};

const generateStockReceiptCode = (branchCode: string): string => {
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `NK-${branchCode}-${ymd}-${random}`;
};

const parseExpiryDate = (raw?: string | null): Date | null => {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T12:00:00.000Z`)
    : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(
      `Hạn sử dụng không hợp lệ: "${raw}"`,
      400,
      "INVALID_EXPIRY_DATE",
    );
  }
  return parsed;
};
export const productService = {
  /**
   * Tìm kiếm sản phẩm + tồn kho theo chi nhánh
   * Chặn tuyệt đối costPrice ở tầng Prisma select nếu role === 'STAFF'
   */
  async searchProducts(query: SearchProductsQuery, auth: AuthContext) {
    const canViewCostPrice = auth.role !== "STAFF";
    const targetBranchId =
      auth.role === "ADMIN" || auth.role === "ACCOUNTANT"
        ? (query.branchId ?? auth.userBranchId)
        : auth.userBranchId;

    const rawKeyword = query.q.trim();
    const normalizedKeyword = removeVietnameseTones(rawKeyword);

    const whereConditions: Prisma.ProductWhereInput[] = [];

    if (query.category) {
      whereConditions.push({
        category: { equals: query.category, mode: "insensitive" },
      });
    }

    if (rawKeyword) {
      const orFilters: Prisma.ProductWhereInput[] = [
        { sku: { contains: rawKeyword, mode: "insensitive" } },
        { barcode: { contains: rawKeyword, mode: "insensitive" } },
        { name: { contains: rawKeyword, mode: "insensitive" } },
        {
          searchKeywords: { contains: normalizedKeyword, mode: "insensitive" },
        },
      ];

      const tokens = normalizedKeyword.split(" ").filter(Boolean);
      if (tokens.length > 1) {
        orFilters.push({
          AND: tokens.map((token) => ({
            searchKeywords: { contains: token, mode: "insensitive" },
          })),
        });
      }

      whereConditions.push({ OR: orFilters });
    }

    const products = await prisma.product.findMany({
      where: whereConditions.length > 0 ? { AND: whereConditions } : undefined,
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        searchKeywords: true,
        category: true,
        unit: true,
        costPrice: canViewCostPrice,
        sellPrice: true,
        parentId: true,
        conversionRate: true,
        minStock: true,
        createdAt: true,
        batches: {
          orderBy: { expiryDate: "asc" },
          select: {
            id: true,
            batchCode: true,
            expiryDate: true,
            inventories: {
              where: targetBranchId ? { branchId: targetBranchId } : undefined,
              select: {
                branchId: true,
                quantity: true,
                branch: {
                  select: { code: true, name: true },
                },
              },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });

    return products.map((p) => {
      const batchDetails = p.batches
        .map((b) => {
          const qty = b.inventories.reduce((sum, inv) => sum + inv.quantity, 0);
          return {
            batchId: b.id,
            batchCode: b.batchCode,
            expiryDate: b.expiryDate,
            quantity: qty,
          };
        })
        .filter((b) => b.quantity > 0);

      const totalStock = batchDetails.reduce((sum, b) => sum + b.quantity, 0);

      return {
        id: p.id,
        sku: p.sku,
        barcode: p.barcode,
        name: p.name,
        category: p.category,
        unit: p.unit,
        ...(canViewCostPrice && "costPrice" in p
          ? { costPrice: Number(p.costPrice) }
          : {}),
        sellPrice: Number(p.sellPrice),
        parentId: p.parentId,
        conversionRate: p.conversionRate,
        minStock: p.minStock,
        totalStock,
        batches: batchDetails,
      };
    });
  },

  /**
   * Cảnh báo Kho thông minh FEFO (30 / 60 ngày) + Low Stock
   */
  async getInventoryAlerts(query: InventoryAlertsQuery, auth: AuthContext) {
    const targetBranchId =
      auth.role === "ADMIN" || auth.role === "ACCOUNTANT"
        ? (query.branchId ?? auth.userBranchId)
        : auth.userBranchId;

    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const cutoffDate = new Date(startOfToday);
    cutoffDate.setDate(cutoffDate.getDate() + query.days);

    const inventories = await prisma.branchInventory.findMany({
      where: {
        ...(targetBranchId ? { branchId: targetBranchId } : {}),
        quantity: { gt: 0 },
        batch: {
          expiryDate: {
            not: null,
            lte: cutoffDate,
          },
        },
      },
      include: {
        branch: { select: { id: true, code: true, name: true } },
        batch: {
          include: {
            product: {
              select: {
                id: true,
                sku: true,
                name: true,
                category: true,
                unit: true,
              },
            },
          },
        },
      },
      orderBy: [{ batch: { expiryDate: "asc" } }, { quantity: "desc" }],
    });

    const expiryAlerts = inventories.map((inv) => {
      const exp = inv.batch.expiryDate!;
      const expStart = new Date(
        exp.getFullYear(),
        exp.getMonth(),
        exp.getDate(),
      );
      const daysRemaining = Math.ceil(
        (expStart.getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24),
      );

      let severity: "EXPIRED" | "CRITICAL_30" | "WARNING_60" = "WARNING_60";
      if (daysRemaining <= 0) {
        severity = "EXPIRED";
      } else if (daysRemaining <= 30) {
        severity = "CRITICAL_30";
      }

      return {
        inventoryId: inv.id,
        branchId: inv.branchId,
        branchCode: inv.branch.code,
        branchName: inv.branch.name,
        batchId: inv.batch.id,
        batchCode: inv.batch.batchCode,
        expiryDate: inv.batch.expiryDate,
        daysRemaining,
        severity,
        quantity: inv.quantity,
        productId: inv.batch.product.id,
        sku: inv.batch.product.sku,
        productName: inv.batch.product.name,
        category: inv.batch.product.category,
        unit: inv.batch.product.unit,
      };
    });

    const products = await prisma.product.findMany({
      select: {
        id: true,
        sku: true,
        name: true,
        category: true,
        unit: true,
        minStock: true,
        batches: {
          select: {
            inventories: {
              where: targetBranchId ? { branchId: targetBranchId } : undefined,
              select: { quantity: true },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });

    const lowStockAlerts = products
      .map((p) => {
        const totalStock = p.batches.reduce(
          (sum, b) =>
            sum + b.inventories.reduce((s, inv) => s + inv.quantity, 0),
          0,
        );
        return {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          unit: p.unit,
          totalStock,
          minStock: p.minStock,
          shortageQty: Math.max(0, p.minStock - totalStock),
          severity:
            totalStock <= 0
              ? ("OUT_OF_STOCK" as const)
              : ("LOW_STOCK" as const),
        };
      })
      .filter((p) => p.totalStock <= p.minStock)
      .sort((a, b) => a.totalStock - b.totalStock);

    return {
      branchId: targetBranchId,
      horizonDays: query.days,
      summary: {
        expiredCount: expiryAlerts.filter((a) => a.severity === "EXPIRED")
          .length,
        within30Count: expiryAlerts.filter((a) => a.severity === "CRITICAL_30")
          .length,
        within60Count: expiryAlerts.filter((a) => a.severity === "WARNING_60")
          .length,
        lowStockCount: lowStockAlerts.length,
        outOfStockCount: lowStockAlerts.filter(
          (a) => a.severity === "OUT_OF_STOCK",
        ).length,
      },
      expiryAlerts,
      lowStockAlerts,
    };
  },

  /**
   * Danh sách toàn bộ lô hàng tại chi nhánh để lập Phiếu Kiểm kho
   */
  async getStocktakeBatches(query: StocktakeBatchesQuery, auth: AuthContext) {
    const branches = await prisma.branch.findMany({
      where:
        auth.role === "ADMIN"
          ? undefined
          : auth.userBranchId
            ? { id: auth.userBranchId }
            : { id: "__none__" },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    });

    const targetBranchId =
      auth.role === "ADMIN"
        ? (query.branchId ?? auth.userBranchId ?? branches[0]?.id ?? null)
        : auth.userBranchId;

    if (!targetBranchId) {
      throw new AppError(
        "Không xác định được chi nhánh kiểm kho",
        400,
        "BRANCH_REQUIRED",
      );
    }

    const batches = await prisma.productBatch.findMany({
      include: {
        product: {
          select: {
            id: true,
            sku: true,
            name: true,
            category: true,
            unit: true,
          },
        },
        inventories: {
          where: { branchId: targetBranchId },
          select: { quantity: true },
        },
      },
      orderBy: [
        { product: { name: "asc" } },
        { expiryDate: "asc" },
        { batchCode: "asc" },
      ],
    });

    return {
      branchId: targetBranchId,
      branches,
      batches: batches.map((b) => ({
        batchId: b.id,
        batchCode: b.batchCode,
        expiryDate: b.expiryDate,
        systemQty: b.inventories[0]?.quantity ?? 0,
        product: b.product,
      })),
    };
  },

  /**
   * Tạo Phiếu Kiểm kho / Điều chỉnh tồn kho (ADMIN | MANAGER)
   */
  async createStocktake(input: CreateStocktakeInput, auth: AuthContext) {
    const targetBranchId =
      auth.role === "ADMIN"
        ? (input.branchId ?? auth.userBranchId)
        : auth.userBranchId;

    if (!targetBranchId) {
      throw new AppError(
        "Vui lòng chọn chi nhánh thực hiện kiểm kho",
        400,
        "BRANCH_REQUIRED",
      );
    }

    const uniqueBatchIds = new Set(input.items.map((i) => i.batchId));
    if (uniqueBatchIds.size !== input.items.length) {
      throw new AppError(
        "Không được chọn trùng cùng một lô hàng trong một phiếu kiểm kho",
        400,
        "DUPLICATE_BATCH_IN_STOCKTAKE",
      );
    }

    return prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findUnique({
        where: { id: targetBranchId },
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new AppError("Chi nhánh không tồn tại", 404, "BRANCH_NOT_FOUND");
      }

      const batches = await tx.productBatch.findMany({
        where: { id: { in: Array.from(uniqueBatchIds) } },
        include: {
          product: {
            select: { id: true, sku: true, name: true, unit: true },
          },
          inventories: {
            where: { branchId: branch.id },
            select: { id: true, quantity: true },
          },
        },
      });

      const batchMap = new Map(batches.map((b) => [b.id, b]));
      if (batchMap.size !== uniqueBatchIds.size) {
        throw new AppError(
          "Có lô hàng không tồn tại trong hệ thống",
          404,
          "BATCH_NOT_FOUND",
        );
      }

      const stocktakeItemsData: Array<{
        productId: string;
        batchId: string;
        systemQty: number;
        actualQty: number;
        diffQty: number;
        reason: string;
      }> = [];

      const auditItems: Array<{
        batchId: string;
        batchCode: string;
        sku: string;
        productName: string;
        systemQty: number;
        actualQty: number;
        diffQty: number;
        reason: string;
      }> = [];

      for (const item of input.items) {
        const batch = batchMap.get(item.batchId)!;
        const existingInv = batch.inventories[0];
        const systemQty = existingInv?.quantity ?? 0;
        const diffQty = item.actualQty - systemQty;

        if (existingInv) {
          const updated = await tx.branchInventory.updateMany({
            where: {
              id: existingInv.id,
              quantity: systemQty,
            },
            data: {
              quantity: item.actualQty,
            },
          });

          if (updated.count === 0) {
            throw new AppError(
              `Tồn kho lô "${batch.batchCode}" vừa có biến động từ giao dịch khác, vui lòng tải lại và kiểm lại`,
              409,
              "CONCURRENCY_CONFLICT",
            );
          }
        } else {
          await tx.branchInventory.create({
            data: {
              branchId: branch.id,
              batchId: batch.id,
              quantity: item.actualQty,
            },
          });
        }

        stocktakeItemsData.push({
          productId: batch.product.id,
          batchId: batch.id,
          systemQty,
          actualQty: item.actualQty,
          diffQty,
          reason: item.reason,
        });

        auditItems.push({
          batchId: batch.id,
          batchCode: batch.batchCode,
          sku: batch.product.sku,
          productName: batch.product.name,
          systemQty,
          actualQty: item.actualQty,
          diffQty,
          reason: item.reason,
        });
      }

      const code = generateStocktakeCode(branch.code);

      const stocktake = await tx.stocktake.create({
        data: {
          code,
          branchId: branch.id,
          staffId: auth.userId,
          note: input.note,
          items: {
            create: stocktakeItemsData,
          },
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          staff: { select: { id: true, fullName: true, role: true } },
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unit: true },
              },
              batch: {
                select: { id: true, batchCode: true, expiryDate: true },
              },
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "STOCKTAKE_ADJUSTMENT",
          entity: "Stocktake",
          details: {
            stocktakeId: stocktake.id,
            code: stocktake.code,
            branchId: branch.id,
            branchCode: branch.code,
            note: input.note,
            itemsCount: auditItems.length,
            items: auditItems,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return stocktake;
    });
  },

  /**
   * Lịch sử Phiếu Kiểm kho
   */
  async listStocktakes(query: ListStocktakesQuery, auth: AuthContext) {
    const targetBranchId =
      auth.role === "ADMIN" || auth.role === "ACCOUNTANT"
        ? (query.branchId ?? undefined)
        : (auth.userBranchId ?? undefined);

    return prisma.stocktake.findMany({
      where: targetBranchId ? { branchId: targetBranchId } : undefined,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        staff: { select: { id: true, fullName: true, role: true } },
        items: {
          include: {
            product: {
              select: { id: true, sku: true, name: true, unit: true },
            },
            batch: {
              select: { id: true, batchCode: true, expiryDate: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
    });
  },

  /**
   * Xả bao lớn (10kg) -> Túi chiết nhỏ (1kg) dùng Transaction FEFO + AuditLog
   */
  async breakBulk(input: BreakBulkInput, auth: AuthContext) {
    const targetBranchId =
      auth.role === "ADMIN"
        ? (input.branchId ?? auth.userBranchId)
        : auth.userBranchId;

    if (!targetBranchId) {
      throw new AppError(
        "Không xác định được chi nhánh thực hiện xả bao",
        400,
        "BRANCH_REQUIRED",
      );
    }

    const clickedProduct = await prisma.product.findUnique({
      where: { id: input.productId },
    });

    if (!clickedProduct) {
      throw new AppError("Không tìm thấy sản phẩm", 404, "PRODUCT_NOT_FOUND");
    }

    let parentProduct = clickedProduct;
    let childProduct = null;

    if (clickedProduct.parentId) {
      childProduct = clickedProduct;
      const foundParent = await prisma.product.findUnique({
        where: { id: clickedProduct.parentId },
      });
      if (!foundParent) {
        throw new AppError(
          "Không tìm thấy sản phẩm bao lớn liên kết",
          404,
          "PARENT_PRODUCT_NOT_FOUND",
        );
      }
      parentProduct = foundParent;
    } else {
      childProduct = await prisma.product.findFirst({
        where: { parentId: clickedProduct.id },
      });
      if (!childProduct) {
        throw new AppError(
          `Sản phẩm "${clickedProduct.name}" chưa liên kết túi chiết nhỏ nào`,
          400,
          "NO_CHILD_PRODUCT",
        );
      }
    }

    const conversionRate =
      childProduct.conversionRate > 1
        ? childProduct.conversionRate
        : parentProduct.conversionRate;

    if (conversionRate <= 1) {
      throw new AppError(
        "Tỷ lệ quy đổi xả bao (conversionRate) phải lớn hơn 1",
        400,
        "INVALID_CONVERSION_RATE",
      );
    }

    return prisma.$transaction(async (tx) => {
      const parentInventories = await tx.branchInventory.findMany({
        where: {
          branchId: targetBranchId,
          quantity: { gt: 0 },
          batch: { productId: parentProduct.id },
        },
        include: { batch: true },
        orderBy: [
          { batch: { expiryDate: "asc" } },
          { batch: { createdAt: "asc" } },
        ],
      });

      const totalAvailable = parentInventories.reduce(
        (sum, inv) => sum + inv.quantity,
        0,
      );
      if (totalAvailable < input.bulkQuantity) {
        throw new AppError(
          `Kho chi nhánh chỉ còn ${totalAvailable} ${parentProduct.unit} "${parentProduct.name}", không đủ để xả ${input.bulkQuantity}`,
          400,
          "INSUFFICIENT_STOCK",
        );
      }

      let remainingToBreak = input.bulkQuantity;
      const batchesAffected: Array<{
        parentBatchCode: string;
        childBatchCode: string;
        brokenBulkQty: number;
        addedRetailQty: number;
        expiryDate: Date | null;
      }> = [];

      for (const inv of parentInventories) {
        if (remainingToBreak <= 0) break;

        const deductQty = Math.min(inv.quantity, remainingToBreak);

        const updated = await tx.branchInventory.updateMany({
          where: {
            id: inv.id,
            quantity: { gte: deductQty },
          },
          data: {
            quantity: { decrement: deductQty },
          },
        });

        if (updated.count === 0) {
          throw new AppError(
            "Tồn kho vừa có biến động từ giao dịch khác, vui lòng thử lại",
            409,
            "CONCURRENCY_CONFLICT",
          );
        }

        const childBatchCode = `CHIET-${inv.batch.batchCode}`;
        const childBatch = await tx.productBatch.upsert({
          where: { batchCode: childBatchCode },
          update: {},
          create: {
            productId: childProduct.id,
            batchCode: childBatchCode,
            expiryDate: inv.batch.expiryDate,
          },
        });

        const retailQtyToAdd = deductQty * conversionRate;

        await tx.branchInventory.upsert({
          where: {
            branchId_batchId: {
              branchId: targetBranchId,
              batchId: childBatch.id,
            },
          },
          update: {
            quantity: { increment: retailQtyToAdd },
          },
          create: {
            branchId: targetBranchId,
            batchId: childBatch.id,
            quantity: retailQtyToAdd,
          },
        });

        batchesAffected.push({
          parentBatchCode: inv.batch.batchCode,
          childBatchCode: childBatch.batchCode,
          brokenBulkQty: deductQty,
          addedRetailQty: retailQtyToAdd,
          expiryDate: inv.batch.expiryDate,
        });

        remainingToBreak -= deductQty;
      }

      const totalRetailAdded = input.bulkQuantity * conversionRate;

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "BREAK_BULK",
          entity: "Product",
          details: {
            branchId: targetBranchId,
            parentProductId: parentProduct.id,
            parentSku: parentProduct.sku,
            childProductId: childProduct.id,
            childSku: childProduct.sku,
            bulkQuantityBroken: input.bulkQuantity,
            conversionRate,
            retailQuantityAdded: totalRetailAdded,
            batchesAffected,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return {
        message: `Đã xả ${input.bulkQuantity} ${parentProduct.unit} "${parentProduct.name}" thành ${totalRetailAdded} ${childProduct.unit} "${childProduct.name}"`,
        branchId: targetBranchId,
        parentProduct: {
          id: parentProduct.id,
          sku: parentProduct.sku,
          name: parentProduct.name,
        },
        childProduct: {
          id: childProduct.id,
          sku: childProduct.sku,
          name: childProduct.name,
        },
        bulkQuantityBroken: input.bulkQuantity,
        retailQuantityAdded: totalRetailAdded,
        batchesAffected,
      };
    });
  },
  /**
   * Tạo sản phẩm (SKU) mới (ADMIN | MANAGER)
   */
  async createProduct(input: CreateProductInput, auth: AuthContext) {
    const sku = input.sku.trim().toUpperCase();
    const barcode = input.barcode?.trim() ? input.barcode.trim() : null;

    const duplicate = await prisma.product.findFirst({
      where: {
        OR: [{ sku }, ...(barcode ? [{ barcode }] : [])],
      },
      select: { id: true, sku: true, barcode: true },
    });

    if (duplicate) {
      throw new AppError(
        duplicate.sku === sku
          ? `Mã SKU "${sku}" đã tồn tại trong hệ thống`
          : `Mã vạch "${barcode}" đã thuộc về sản phẩm khác`,
        409,
        "DUPLICATE_PRODUCT",
      );
    }

    if (input.parentId) {
      const parent = await prisma.product.findUnique({
        where: { id: input.parentId },
        select: { id: true },
      });
      if (!parent) {
        throw new AppError(
          "Sản phẩm bao lớn liên kết (parentId) không tồn tại",
          404,
          "PARENT_PRODUCT_NOT_FOUND",
        );
      }
    }

    const searchKeywords = removeVietnameseTones(
      `${input.name} ${sku} ${barcode ?? ""} ${input.category}`,
    );

    const created = await prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          sku,
          barcode,
          name: input.name.trim(),
          searchKeywords,
          category: input.category.trim(),
          unit: input.unit.trim(),
          costPrice: input.costPrice,
          sellPrice: input.sellPrice,
          minStock: input.minStock ?? 5,
          parentId: input.parentId ?? null,
          conversionRate: input.conversionRate ?? 1,
        },
      });

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "CREATE_PRODUCT",
          entity: "Product",
          details: {
            productId: product.id,
            sku: product.sku,
            name: product.name,
            costPrice: Number(product.costPrice),
            sellPrice: Number(product.sellPrice),
            minStock: product.minStock,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return product;
    });

    return {
      ...created,
      costPrice: Number(created.costPrice),
      sellPrice: Number(created.sellPrice),
      totalStock: 0,
      batches: [],
    };
  },

  /**
   * Cập nhật thông tin sản phẩm (ADMIN | MANAGER)
   */
  async updateProduct(
    productId: string,
    input: UpdateProductInput,
    auth: AuthContext,
  ) {
    const existing = await prisma.product.findUnique({
      where: { id: productId },
    });
    if (!existing) {
      throw new AppError("Không tìm thấy sản phẩm", 404, "PRODUCT_NOT_FOUND");
    }

    const nextSku = input.sku ? input.sku.trim().toUpperCase() : existing.sku;
    const nextBarcode =
      input.barcode !== undefined
        ? input.barcode?.trim()
          ? input.barcode.trim()
          : null
        : existing.barcode;

    if (
      nextSku !== existing.sku ||
      (nextBarcode && nextBarcode !== existing.barcode)
    ) {
      const conflict = await prisma.product.findFirst({
        where: {
          id: { not: productId },
          OR: [
            ...(nextSku !== existing.sku ? [{ sku: nextSku }] : []),
            ...(nextBarcode && nextBarcode !== existing.barcode
              ? [{ barcode: nextBarcode }]
              : []),
          ],
        },
        select: { sku: true, barcode: true },
      });

      if (conflict) {
        throw new AppError(
          conflict.sku === nextSku
            ? `Mã SKU "${nextSku}" đã tồn tại`
            : `Mã vạch "${nextBarcode}" đã thuộc về sản phẩm khác`,
          409,
          "DUPLICATE_PRODUCT",
        );
      }
    }

    if (input.parentId !== undefined && input.parentId !== null) {
      if (input.parentId === productId) {
        throw new AppError(
          "Sản phẩm không thể tự liên kết với chính nó",
          400,
          "INVALID_PARENT_PRODUCT",
        );
      }
      const parent = await prisma.product.findUnique({
        where: { id: input.parentId },
        select: { id: true },
      });
      if (!parent) {
        throw new AppError(
          "Sản phẩm bao lớn liên kết không tồn tại",
          404,
          "PARENT_PRODUCT_NOT_FOUND",
        );
      }
    }

    const nextName = input.name?.trim() ?? existing.name;
    const nextCategory = input.category?.trim() ?? existing.category;
    const searchKeywords = removeVietnameseTones(
      `${nextName} ${nextSku} ${nextBarcode ?? ""} ${nextCategory}`,
    );

    const updated = await prisma.$transaction(async (tx) => {
      const product = await tx.product.update({
        where: { id: productId },
        data: {
          sku: nextSku,
          barcode: nextBarcode,
          name: nextName,
          category: nextCategory,
          unit: input.unit?.trim() ?? existing.unit,
          searchKeywords,
          ...(input.costPrice !== undefined
            ? { costPrice: input.costPrice }
            : {}),
          ...(input.sellPrice !== undefined
            ? { sellPrice: input.sellPrice }
            : {}),
          ...(input.minStock !== undefined ? { minStock: input.minStock } : {}),
          ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
          ...(input.conversionRate !== undefined
            ? { conversionRate: input.conversionRate }
            : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "UPDATE_PRODUCT",
          entity: "Product",
          details: {
            productId: product.id,
            sku: product.sku,
            name: product.name,
            previous: {
              sellPrice: Number(existing.sellPrice),
              costPrice: Number(existing.costPrice),
              minStock: existing.minStock,
            },
            updated: {
              sellPrice: Number(product.sellPrice),
              costPrice: Number(product.costPrice),
              minStock: product.minStock,
            },
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return product;
    });

    return {
      ...updated,
      costPrice: Number(updated.costPrice),
      sellPrice: Number(updated.sellPrice),
    };
  },

  /**
   * Nhập kho theo Lô FEFO (StockReceipt) (ADMIN | MANAGER)
   */
  async createStockReceipt(input: CreateStockReceiptInput, auth: AuthContext) {
    const targetBranchId =
      auth.role === "ADMIN"
        ? (input.branchId ?? auth.userBranchId)
        : auth.userBranchId;

    if (!targetBranchId) {
      throw new AppError(
        "Vui lòng chọn chi nhánh nhập kho",
        400,
        "BRANCH_REQUIRED",
      );
    }

    const normalizedBatchCodes = input.items.map((i) =>
      i.batchCode.trim().toUpperCase(),
    );
    if (new Set(normalizedBatchCodes).size !== normalizedBatchCodes.length) {
      throw new AppError(
        "Không được nhập trùng cùng một mã lô trong một phiếu nhập kho",
        400,
        "DUPLICATE_BATCH_IN_RECEIPT",
      );
    }

    return prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findUnique({
        where: { id: targetBranchId },
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new AppError("Chi nhánh không tồn tại", 404, "BRANCH_NOT_FOUND");
      }

      const productIds = Array.from(
        new Set(input.items.map((i) => i.productId)),
      );
      const products = await tx.product.findMany({
        where: { id: { in: productIds } },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      if (productMap.size !== productIds.length) {
        throw new AppError(
          "Có sản phẩm trong phiếu nhập không tồn tại",
          404,
          "PRODUCT_NOT_FOUND",
        );
      }

      let totalCost = 0;
      const receiptItemsData: Array<{
        productId: string;
        batchId: string;
        batchCode: string;
        expiryDate: Date | null;
        quantity: number;
        unitCost: number;
      }> = [];
      const auditItems: Array<{
        productId: string;
        sku: string;
        productName: string;
        batchCode: string;
        expiryDate: string | null;
        quantity: number;
        unitCost: number;
      }> = [];

      for (const item of input.items) {
        const product = productMap.get(item.productId)!;
        const batchCode = item.batchCode.trim().toUpperCase();
        const expiryDate = parseExpiryDate(item.expiryDate);

        let batch = await tx.productBatch.findUnique({
          where: { batchCode },
        });

        if (batch) {
          if (batch.productId !== product.id) {
            throw new AppError(
              `Mã lô "${batchCode}" đã được gán cho sản phẩm khác, vui lòng đặt mã lô mới`,
              400,
              "BATCH_PRODUCT_MISMATCH",
            );
          }

          if (
            expiryDate &&
            batch.expiryDate &&
            batch.expiryDate.toISOString().slice(0, 10) !==
              expiryDate.toISOString().slice(0, 10)
          ) {
            throw new AppError(
              `Mã lô "${batchCode}" đang có HSD ${batch.expiryDate.toISOString().slice(0, 10)}, không khớp với HSD vừa nhập`,
              400,
              "BATCH_EXPIRY_MISMATCH",
            );
          }

          batch = await tx.productBatch.update({
            where: { id: batch.id },
            data: {
              costPrice: item.unitCost,
              ...(!batch.expiryDate && expiryDate ? { expiryDate } : {}),
            },
          });
        } else {
          batch = await tx.productBatch.create({
            data: {
              productId: product.id,
              batchCode,
              expiryDate,
              costPrice: item.unitCost,
            },
          });
        }

        await tx.branchInventory.upsert({
          where: {
            branchId_batchId: {
              branchId: branch.id,
              batchId: batch.id,
            },
          },
          update: {
            quantity: { increment: item.quantity },
          },
          create: {
            branchId: branch.id,
            batchId: batch.id,
            quantity: item.quantity,
          },
        });

        if (input.updateProductCostPrice !== false && item.unitCost > 0) {
          await tx.product.update({
            where: { id: product.id },
            data: { costPrice: item.unitCost },
          });
        }

        totalCost += item.quantity * item.unitCost;

        receiptItemsData.push({
          productId: product.id,
          batchId: batch.id,
          batchCode,
          expiryDate: batch.expiryDate,
          quantity: item.quantity,
          unitCost: item.unitCost,
        });

        auditItems.push({
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          batchCode,
          expiryDate: batch.expiryDate ? batch.expiryDate.toISOString() : null,
          quantity: item.quantity,
          unitCost: item.unitCost,
        });
      }

      const code = generateStockReceiptCode(branch.code);

      const receipt = await tx.stockReceipt.create({
        data: {
          code,
          branchId: branch.id,
          staffId: auth.userId,
          supplierName: input.supplierName?.trim() || null,
          note: input.note?.trim() || null,
          totalCost,
          items: {
            create: receiptItemsData,
          },
        },
        include: {
          branch: { select: { id: true, code: true, name: true } },
          staff: { select: { id: true, fullName: true, role: true } },
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unit: true },
              },
              batch: {
                select: { id: true, batchCode: true, expiryDate: true },
              },
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: auth.userId,
          action: "STOCK_IN",
          entity: "StockReceipt",
          details: {
            receiptId: receipt.id,
            code: receipt.code,
            branchId: branch.id,
            branchCode: branch.code,
            supplierName: receipt.supplierName,
            note: receipt.note,
            totalCost,
            items: auditItems,
          },
          ipAddress: auth.ipAddress ?? null,
        },
      });

      return {
        ...receipt,
        totalCost: Number(receipt.totalCost),
        items: receipt.items.map((it) => ({
          ...it,
          unitCost: Number(it.unitCost),
        })),
      };
    });
  },

  /**
   * Lịch sử Phiếu Nhập kho
   */
  async listStockReceipts(query: ListStockReceiptsQuery, auth: AuthContext) {
    const targetBranchId =
      auth.role === "ADMIN" || auth.role === "ACCOUNTANT"
        ? (query.branchId ?? undefined)
        : (auth.userBranchId ?? undefined);

    const receipts = await prisma.stockReceipt.findMany({
      where: targetBranchId ? { branchId: targetBranchId } : undefined,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        staff: { select: { id: true, fullName: true, role: true } },
        items: {
          include: {
            product: {
              select: { id: true, sku: true, name: true, unit: true },
            },
            batch: {
              select: { id: true, batchCode: true, expiryDate: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: query.limit,
    });

    return receipts.map((r) => ({
      ...r,
      totalCost: Number(r.totalCost),
      items: r.items.map((it) => ({
        ...it,
        unitCost: Number(it.unitCost),
      })),
    }));
  },
};
