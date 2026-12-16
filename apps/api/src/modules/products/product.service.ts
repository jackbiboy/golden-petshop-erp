import { Prisma, type Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { removeVietnameseTones } from "../../utils/vietnamese";
import type { BreakBulkInput, SearchProductsQuery } from "./product.schema";

interface AuthContext {
  userId: string;
  role: Role;
  userBranchId: string | null;
  ipAddress?: string;
}

export const productService = {
  /**
   * Tìm kiếm sản phẩm (không dấu / barcode / SKU) + Tồn kho theo chi nhánh
   * Chặn tuyệt đối costPrice ở tầng Prisma select nếu role === 'STAFF'
   */
  async searchProducts(query: SearchProductsQuery, auth: AuthContext) {
    const canViewCostPrice = auth.role !== "STAFF";
    const targetBranchId = query.branchId ?? auth.userBranchId;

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

      // Hỗ trợ tìm nhiều từ khóa rời nhau trong searchKeywords (VD: "hat canin")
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
        costPrice: canViewCostPrice, // 👈 STAFF => false: DB không trả trường này
        sellPrice: true,
        parentId: true,
        conversionRate: true,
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

    // Làm phẳng tồn kho tổng và giữ chi tiết lô (để POS & Kho dễ hiển thị)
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
        totalStock,
        batches: batchDetails,
      };
    });
  },

  /**
   * Xả bao lớn (10kg) -> Túi chiết nhỏ (1kg) dùng Transaction FEFO + AuditLog
   */
  async breakBulk(input: BreakBulkInput, auth: AuthContext) {
    // Bảo mật chi nhánh: STAFF/MANAGER chỉ được xả kho tại chi nhánh mình làm việc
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

    // 1. Xác định cặp sản phẩm Cha (bao lớn) - Con (túi chiết)
    const clickedProduct = await prisma.product.findUnique({
      where: { id: input.productId },
    });

    if (!clickedProduct) {
      throw new AppError("Không tìm thấy sản phẩm", 404, "PRODUCT_NOT_FOUND");
    }

    let parentProduct = clickedProduct;
    let childProduct = null;

    if (clickedProduct.parentId) {
      // Truyền vào ID túi chiết 1kg -> tìm bao cha 10kg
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
      // Truyền vào ID bao lớn 10kg -> tìm túi chiết con 1kg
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

    // 2. Thực hiện Transaction trừ bao lớn (FEFO) & cộng túi nhỏ
    return prisma.$transaction(async (tx) => {
      // Lấy tất cả tồn kho của bao lớn tại chi nhánh, sắp xếp theo hạn sử dụng gần nhất (FEFO)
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

        // Chống Race Condition / Âm kho bằng điều kiện atomic quantity >= deductQty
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

        // Tạo/Tìm lô túi chiết kế thừa đúng expiryDate của bao lớn vừa mở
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

      // 3. Ghi AuditLog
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
};
