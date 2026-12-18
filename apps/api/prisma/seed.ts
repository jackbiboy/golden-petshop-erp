import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("Bắt đầu khởi tạo dữ liệu mẫu Golden Petshop...");

  // 1. Tạo 2 chi nhánh
  const branchQ1 = await prisma.branch.upsert({
    where: { code: "GP-Q1" },
    update: {},
    create: {
      code: "GP-Q1",
      name: "Golden Petshop - Quận 1",
      address: "123 Nguyễn Trãi, Quận 1, TP.HCM",
      allowedPublicIp: "127.0.0.1",
      totpSecret: "GOLDEN_Q1_SECRET_KEY",
    },
  });

  const branchQ7 = await prisma.branch.upsert({
    where: { code: "GP-Q7" },
    update: {},
    create: {
      code: "GP-Q7",
      name: "Golden Petshop - Quận 7",
      address: "456 Nguyễn Thị Thập, Quận 7, TP.HCM",
      allowedPublicIp: "127.0.0.1",
      totpSecret: "GOLDEN_Q7_SECRET_KEY",
    },
  });

  // 2. Tạo 3 tài khoản (mật khẩu chung: 123456)
  const passwordHash = await bcrypt.hash("123456", 10);

  await prisma.user.upsert({
    where: { username: "admin" },
    update: {},
    create: {
      username: "admin",
      passwordHash,
      fullName: "Nguyễn Minh Hoàng (Chủ shop)",
      phone: "0901000001",
      role: Role.ADMIN,
      baseSalary: 0,
      branchId: branchQ1.id,
    },
  });

  await prisma.user.upsert({
    where: { username: "manager_q1" },
    update: {},
    create: {
      username: "manager_q1",
      passwordHash,
      fullName: "Trần Thu Hà (Quản lý Q1)",
      phone: "0901000002",
      role: Role.MANAGER,
      baseSalary: 12000000,
      branchId: branchQ1.id,
    },
  });

  await prisma.user.upsert({
    where: { username: "staff_q1" },
    update: {},
    create: {
      username: "staff_q1",
      passwordHash,
      fullName: "Lê Bảo Ngọc (Thu ngân Q1)",
      phone: "0901000003",
      role: Role.STAFF,
      baseSalary: 7500000,
      branchId: branchQ1.id,
    },
  });

  // 3. Tạo sản phẩm Petshop (bao gồm bao 10kg & túi chiết 1kg)
  const rc10kg = await prisma.product.upsert({
    where: { sku: "RC-INDOOR-10KG" },
    update: {},
    create: {
      sku: "RC-INDOOR-10KG",
      barcode: "3182550706940",
      name: "Hạt Royal Canin Indoor 27 (Bao 10kg)",
      searchKeywords: "hat royal canin indoor 27 bao 10kg meo",
      category: "Thức ăn khô",
      unit: "Bao 10kg",
      costPrice: 1450000,
      sellPrice: 1790000,
    },
  });

  const rc1kg = await prisma.product.upsert({
    where: { sku: "RC-INDOOR-1KG" },
    update: {},
    create: {
      sku: "RC-INDOOR-1KG",
      barcode: "8936000001001",
      name: "Hạt Royal Canin Indoor 27 (Chiết 1kg)",
      searchKeywords: "hat royal canin indoor 27 chiet 1kg meo le",
      category: "Thức ăn khô",
      unit: "Túi 1kg",
      costPrice: 145000,
      sellPrice: 195000,
      parentId: rc10kg.id,
      conversionRate: 10,
    },
  });

  const pateCiao = await prisma.product.upsert({
    where: { sku: "PATE-CIAO-80G" },
    update: {},
    create: {
      sku: "PATE-CIAO-80G",
      barcode: "4901133062001",
      name: "Pate Ciao Chu Ru Cá Ngừ (Gói 4 thanh)",
      searchKeywords: "pate ciao chu ru ca ngu meo sup thuong",
      category: "Pate & Súp thưởng",
      unit: "Gói",
      costPrice: 32000,
      sellPrice: 48000,
    },
  });

  const catVeSinh = await prisma.product.upsert({
    where: { sku: "CAT-DAUNANH-6L" },
    update: {},
    create: {
      sku: "CAT-DAUNANH-6L",
      barcode: "8936000002002",
      name: "Cát đậu nành Cature hương sữa (Túi 6L)",
      searchKeywords: "cat dau nanh cature huong sua 6l ve sinh meo",
      category: "Cát & Vệ sinh",
      unit: "Túi 6L",
      costPrice: 78000,
      sellPrice: 115000,
    },
  });

  const nhoGay = await prisma.product.upsert({
    where: { sku: "MED-FRONTLINE-M" },
    update: {},
    create: {
      sku: "MED-FRONTLINE-M",
      barcode: "8936000003003",
      name: "Nhỏ gáy trị ve rận Frontline Plus (Chó 10-20kg)",
      searchKeywords: "nho gay tri ve ran frontline plus cho thuoc",
      category: "Thuốc & Chăm sóc",
      unit: "Tuýp",
      costPrice: 140000,
      sellPrice: 210000,
    },
  });

  // 4. Tạo Lô hàng & Tồn kho ở 2 chi nhánh
  const batchesData = [
    {
      productId: rc10kg.id,
      batchCode: "LOT-RC10-2027",
      expiryDate: new Date("2027-08-15"),
      qtyQ1: 8,
      qtyQ7: 5,
    },
    {
      productId: rc1kg.id,
      batchCode: "LOT-RC01-2027",
      expiryDate: new Date("2027-08-15"),
      qtyQ1: 20,
      qtyQ7: 12,
    },
    {
      productId: pateCiao.id,
      batchCode: "LOT-CIAO-2027",
      expiryDate: new Date("2027-03-01"),
      qtyQ1: 45,
      qtyQ7: 30,
    },
    {
      productId: catVeSinh.id,
      batchCode: "LOT-CAT-NONE",
      expiryDate: null,
      qtyQ1: 30,
      qtyQ7: 25,
    },
    {
      productId: nhoGay.id,
      batchCode: "LOT-MED-CAN-DATE",
      expiryDate: new Date("2027-01-20"),
      qtyQ1: 15,
      qtyQ7: 8,
    },
  ];

  for (const item of batchesData) {
    const batch = await prisma.productBatch.upsert({
      where: { batchCode: item.batchCode },
      update: {},
      create: {
        productId: item.productId,
        batchCode: item.batchCode,
        expiryDate: item.expiryDate,
      },
    });

    await prisma.branchInventory.upsert({
      where: { branchId_batchId: { branchId: branchQ1.id, batchId: batch.id } },
      update: {},
      create: {
        branchId: branchQ1.id,
        batchId: batch.id,
        quantity: item.qtyQ1,
      },
    });

    await prisma.branchInventory.upsert({
      where: { branchId_batchId: { branchId: branchQ7.id, batchId: batch.id } },
      update: {},
      create: {
        branchId: branchQ7.id,
        batchId: batch.id,
        quantity: item.qtyQ7,
      },
    });
  }

  // 5. Tạo khách hàng & Hồ sơ thú cưng
  const existingCustomer = await prisma.customer.findUnique({
    where: { phone: "0909123456" },
  });
  if (!existingCustomer) {
    await prisma.customer.create({
      data: {
        name: "Chị Lan Anh",
        phone: "0909123456",
        gender: "CHI",
        points: 150,
        tags: ["VIP", "Spa định kỳ"],
        note: "Khách quen hay đặt lịch cuối tuần",
        pets: {
          create: [
            {
              name: "Milo",
              species: "DOG",
              breed: "Poodle",
              weight: 4.5,
              note: "Dị ứng thịt gà, thích vị cá hồi",
            },
            {
              name: "Mướp",
              species: "CAT",
              breed: "Anh Lông Ngắn",
              weight: 3.8,
              note: "Đang ăn hạt Royal Canin Indoor",
            },
          ],
        },
      },
    });
  }

  console.log("Hoàn tất Seed dữ liệu mẫu Golden Petshop!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
