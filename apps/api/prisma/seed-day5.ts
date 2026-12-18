import {
  PrismaClient,
  HotelRoomType,
  SpaStatus,
  HotelBookingStatus,
  HotelCareLogType,
} from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("🐾 Bắt đầu seed dữ liệu Ngày 5 (Spa & Pet Hotel)...");

  // 1. Lấy chi nhánh, nhân sự và khách hàng/thú cưng hiện có
  const branchQ1 = await prisma.branch.findUnique({ where: { code: "GP-Q1" } });
  const branchQ7 = await prisma.branch.findUnique({ where: { code: "GP-Q7" } });

  if (!branchQ1) {
    throw new Error("Không tìm thấy chi nhánh GP-Q1. Hãy chạy seed gốc trước!");
  }

  const staffQ1 = await prisma.user.findFirst({
    where: { username: "staff_q1" },
  });
  const managerQ1 = await prisma.user.findFirst({
    where: { username: "manager_q1" },
  });
  const groomer = staffQ1 ?? managerQ1;

  // Lấy tối đa 3 bé thú cưng đầu tiên trong DB (nếu chưa có thì tạo mẫu 1 khách + 2 bé)
  let pets = await prisma.pet.findMany({
    take: 3,
    include: { customer: true },
  });

  if (pets.length === 0) {
    const sampleCustomer = await prisma.customer.upsert({
      where: { phone: "0909123456" },
      update: {},
      create: {
        phone: "0909123456",
        name: "Minh Anh",
        gender: "CHI",
        points: 120,
        tags: ["VIP", "SPA_THUONG_XUYEN"],
        note: "Khách quen thích mùi sữa tắm dịu nhẹ",
      },
    });

    const corgi = await prisma.pet.create({
      data: {
        customerId: sampleCustomer.id,
        name: "Bơ",
        species: "DOG",
        breed: "Corgi",
        weight: 11.5,
        note: "Hơi nhát máy sấy",
      },
      include: { customer: true },
    });

    const britishCat = await prisma.pet.create({
      data: {
        customerId: sampleCustomer.id,
        name: "Mochi",
        species: "CAT",
        breed: "Anh Lông Ngắn",
        weight: 4.2,
        note: "Rất ngoan khi cắt móng",
      },
      include: { customer: true },
    });

    pets = [corgi, britishCat];
  }

  // 2. Seed Danh mục Dịch vụ Spa + Bảng giá theo cân nặng
  const spaServicesData = [
    {
      code: "SPA-BATH",
      name: "Tắm vệ sinh & Sấy chải bung lông",
      description:
        "Tắm sữa tắm thảo dược, vắt tuyến hôi, sấy khô, chải lông rụng & xịt thơm.",
      durationMinutes: 45,
      tiers: [
        { species: "ALL", minWeight: 0, maxWeight: 5, price: 150000 },
        { species: "ALL", minWeight: 5.01, maxWeight: 12, price: 220000 },
        { species: "ALL", minWeight: 12.01, maxWeight: 25, price: 320000 },
        { species: "ALL", minWeight: 25.01, maxWeight: 999, price: 450000 },
      ],
    },
    {
      code: "SPA-GROOM",
      name: "Combo Tắm & Cắt tỉa tạo kiểu",
      description:
        "Trọn gói tắm vệ sinh, cắt móng, ngoáy tai và cắt tỉa tạo kiểu theo giống.",
      durationMinutes: 90,
      tiers: [
        { species: "ALL", minWeight: 0, maxWeight: 5, price: 320000 },
        { species: "ALL", minWeight: 5.01, maxWeight: 12, price: 420000 },
        { species: "ALL", minWeight: 12.01, maxWeight: 25, price: 580000 },
        { species: "ALL", minWeight: 25.01, maxWeight: 999, price: 750000 },
      ],
    },
    {
      code: "SPA-SHAVE",
      name: "Tắm & Cạo lông vệ sinh / Mùa hè",
      description: "Phù hợp bé bị rối lông nặng hoặc giải nhiệt mùa hè.",
      durationMinutes: 60,
      tiers: [
        { species: "ALL", minWeight: 0, maxWeight: 5, price: 250000 },
        { species: "ALL", minWeight: 5.01, maxWeight: 12, price: 340000 },
        { species: "ALL", minWeight: 12.01, maxWeight: 999, price: 480000 },
      ],
    },
    {
      code: "SPA-CARE",
      name: "Chăm sóc cơ bản (Móng - Tai - Gỡ rối)",
      description: "Cắt dũa móng, vệ sinh lỗ tai, cạo lông bàn chân & bụng.",
      durationMinutes: 30,
      tiers: [
        { species: "ALL", minWeight: 0, maxWeight: 10, price: 90000 },
        { species: "ALL", minWeight: 10.01, maxWeight: 999, price: 140000 },
      ],
    },
  ];

  const createdServices: Record<
    string,
    {
      id: string;
      tiers: { minWeight: number; maxWeight: number; price: number }[];
    }
  > = {};

  for (const svc of spaServicesData) {
    const upserted = await prisma.spaService.upsert({
      where: { code: svc.code },
      update: {
        name: svc.name,
        description: svc.description,
        durationMinutes: svc.durationMinutes,
        isActive: true,
      },
      create: {
        code: svc.code,
        name: svc.name,
        description: svc.description,
        durationMinutes: svc.durationMinutes,
        tiers: {
          create: svc.tiers,
        },
      },
      include: { tiers: true },
    });

    // Nếu service đã tồn tại từ trước mà chưa có tier thì bổ sung
    if (upserted.tiers.length === 0) {
      await prisma.spaServiceTier.createMany({
        data: svc.tiers.map((t) => ({ ...t, serviceId: upserted.id })),
      });
    }

    const refreshed = await prisma.spaService.findUniqueOrThrow({
      where: { id: upserted.id },
      include: { tiers: true },
    });
    createdServices[svc.code] = refreshed;
  }

  // 3. Seed Phòng Pet Hotel cho GP-Q1 (và GP-Q7 nếu có)
  const roomsQ1 = [
    {
      code: "STD-DOG-01",
      name: "Chuồng Chó Tiêu Chuẩn 01",
      roomType: HotelRoomType.STANDARD_DOG,
      species: "DOG",
      maxWeight: 12,
      pricePerNight: 180000,
    },
    {
      code: "STD-DOG-02",
      name: "Chuồng Chó Tiêu Chuẩn 02",
      roomType: HotelRoomType.STANDARD_DOG,
      species: "DOG",
      maxWeight: 15,
      pricePerNight: 180000,
    },
    {
      code: "VIP-DOG-01",
      name: "Phòng VIP Chó 01 (Camera + Điều hòa)",
      roomType: HotelRoomType.VIP_DOG,
      species: "DOG",
      maxWeight: 30,
      pricePerNight: 350000,
    },
    {
      code: "VIP-DOG-02",
      name: "Phòng VIP Chó 02 (Camera + Sân chơi)",
      roomType: HotelRoomType.VIP_DOG,
      species: "DOG",
      maxWeight: 35,
      pricePerNight: 380000,
    },
    {
      code: "STD-CAT-01",
      name: "Cat Condo Tiêu Chuẩn 01",
      roomType: HotelRoomType.STANDARD_CAT,
      species: "CAT",
      maxWeight: 8,
      pricePerNight: 150000,
    },
    {
      code: "VIP-CAT-01",
      name: "Cat Villa VIP 01 (2 tầng + Camera)",
      roomType: HotelRoomType.VIP_CAT,
      species: "CAT",
      maxWeight: 10,
      pricePerNight: 280000,
    },
  ];

  for (const room of roomsQ1) {
    await prisma.hotelRoom.upsert({
      where: { branchId_code: { branchId: branchQ1.id, code: room.code } },
      update: { ...room },
      create: { ...room, branchId: branchQ1.id },
    });
  }

  if (branchQ7) {
    const roomsQ7 = [
      {
        code: "STD-DOG-01",
        name: "Q7 - Chuồng Chó Tiêu Chuẩn 01",
        roomType: HotelRoomType.STANDARD_DOG,
        species: "DOG",
        maxWeight: 15,
        pricePerNight: 180000,
      },
      {
        code: "VIP-CAT-01",
        name: "Q7 - Cat Villa VIP 01",
        roomType: HotelRoomType.VIP_CAT,
        species: "CAT",
        maxWeight: 10,
        pricePerNight: 280000,
      },
    ];
    for (const room of roomsQ7) {
      await prisma.hotelRoom.upsert({
        where: { branchId_code: { branchId: branchQ7.id, code: room.code } },
        update: { ...room },
        create: { ...room, branchId: branchQ7.id },
      });
    }
  }

  // 4. Seed 3 Lịch hẹn Spa trong ngày hôm nay để test Kanban & Stepper ngay
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10).replace(/-/g, "");
  const pet1 = pets[0];
  const pet2 = pets[1] ?? pets[0];

  const calcPrice = (serviceCode: string, weight: number) => {
    const tiers = createdServices[serviceCode].tiers;
    const matched = tiers.find(
      (t) => weight >= t.minWeight && weight <= t.maxWeight,
    );
    return matched ? matched.price : tiers[tiers.length - 1].price;
  };

  const p1Price = calcPrice("SPA-GROOM", pet1.weight ?? 5);
  const p2Price = calcPrice("SPA-BATH", pet2.weight ?? 4);

  const hourAt = (h: number, m = 0) => {
    const d = new Date(now);
    d.setHours(h, m, 0, 0);
    return d;
  };

  await prisma.spaAppointment.upsert({
    where: { code: `SPA-${todayStr}-001` },
    update: {},
    create: {
      code: `SPA-${todayStr}-001`,
      branchId: branchQ1.id,
      customerId: pet1.customerId,
      petId: pet1.id,
      serviceId: createdServices["SPA-GROOM"].id,
      groomerId: groomer?.id,
      scheduledAt: hourAt(9, 30),
      checkedInAt: hourAt(9, 35),
      startedAt: hourAt(9, 40),
      petWeightSnapshot: pet1.weight ?? 5,
      servicePrice: p1Price,
      depositAmount: 100000,
      depositPaid: true,
      totalAmount: p1Price,
      status: SpaStatus.IN_PROGRESS,
      note: "Cắt gọn phần chân, để lông đuôi xù tự nhiên.",
    },
  });

  await prisma.spaAppointment.upsert({
    where: { code: `SPA-${todayStr}-002` },
    update: {},
    create: {
      code: `SPA-${todayStr}-002`,
      branchId: branchQ1.id,
      customerId: pet2.customerId,
      petId: pet2.id,
      serviceId: createdServices["SPA-BATH"].id,
      groomerId: groomer?.id,
      scheduledAt: hourAt(14, 0),
      petWeightSnapshot: pet2.weight ?? 4,
      servicePrice: p2Price,
      depositAmount: 50000,
      depositPaid: false,
      totalAmount: p2Price,
      status: SpaStatus.BOOKED,
      note: "Khách hẹn cọc qua VietQR trước khi đến.",
    },
  });

  await prisma.spaAppointment.upsert({
    where: { code: `SPA-${todayStr}-003` },
    update: {},
    create: {
      code: `SPA-${todayStr}-003`,
      branchId: branchQ1.id,
      customerId: pet1.customerId,
      petId: pet1.id,
      serviceId: createdServices["SPA-CARE"].id,
      groomerId: groomer?.id,
      scheduledAt: hourAt(8, 30),
      checkedInAt: hourAt(8, 32),
      startedAt: hourAt(8, 35),
      completedAt: hourAt(9, 5),
      petWeightSnapshot: pet1.weight ?? 5,
      servicePrice: calcPrice("SPA-CARE", pet1.weight ?? 5),
      depositAmount: 0,
      depositPaid: false,
      totalAmount: calcPrice("SPA-CARE", pet1.weight ?? 5),
      status: SpaStatus.COMPLETED,
      note: "Đã xong, chờ chủ bé qua đón & thanh toán.",
    },
  });

  // 5. Seed 2 Booking Pet Hotel (1 đang ở + CareLog, 1 đặt trước sắp Check-in)
  const vipDogRoom = await prisma.hotelRoom.findUniqueOrThrow({
    where: { branchId_code: { branchId: branchQ1.id, code: "VIP-DOG-01" } },
  });
  const vipCatRoom = await prisma.hotelRoom.findUniqueOrThrow({
    where: { branchId_code: { branchId: branchQ1.id, code: "VIP-CAT-01" } },
  });

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const twoDaysLater = new Date(now);
  twoDaysLater.setDate(twoDaysLater.getDate() + 2);

  const activeBooking = await prisma.hotelBooking.upsert({
    where: { code: `HTL-${todayStr}-001` },
    update: {},
    create: {
      code: `HTL-${todayStr}-001`,
      branchId: branchQ1.id,
      roomId: vipDogRoom.id,
      customerId: pet1.customerId,
      petId: pet1.id,
      staffId: groomer?.id,
      checkInDate: yesterday,
      expectedCheckOutDate: tomorrow,
      pricePerNightSnapshot: vipDogRoom.pricePerNight,
      depositAmount: 300000,
      depositPaid: true,
      totalAmount: vipDogRoom.pricePerNight * 2,
      status: HotelBookingStatus.CHECKED_IN,
      feedingInstruction: "Sáng 100g hạt Royal Canin, tối ăn kèm 1/2 gói pate.",
      belongings: "1 dây dắt màu xanh + 1 áo thun nhỏ",
      note: "Tối nhớ mở điều hòa 26 độ.",
    },
  });

  const existingLogsCount = await prisma.hotelCareLog.count({
    where: { bookingId: activeBooking.id },
  });

  if (existingLogsCount === 0 && groomer) {
    await prisma.hotelCareLog.createMany({
      data: [
        {
          bookingId: activeBooking.id,
          staffId: groomer.id,
          logType: HotelCareLogType.FEEDING,
          content: "Bé ăn hết 100% khẩu phần hạt sáng, uống nước bình thường.",
          loggedAt: hourAt(8, 15),
        },
        {
          bookingId: activeBooking.id,
          staffId: groomer.id,
          logType: HotelCareLogType.POTTY,
          content: "Đi vệ sinh phân khuôn tốt, vui vẻ chạy nhảy ở sân.",
          loggedAt: hourAt(10, 0),
        },
      ],
    });
  }

  await prisma.hotelBooking.upsert({
    where: { code: `HTL-${todayStr}-002` },
    update: {},
    create: {
      code: `HTL-${todayStr}-002`,
      branchId: branchQ1.id,
      roomId: vipCatRoom.id,
      customerId: pet2.customerId,
      petId: pet2.id,
      staffId: groomer?.id,
      checkInDate: now,
      expectedCheckOutDate: twoDaysLater,
      pricePerNightSnapshot: vipCatRoom.pricePerNight,
      depositAmount: 200000,
      depositPaid: false,
      totalAmount: vipCatRoom.pricePerNight * 2,
      status: HotelBookingStatus.RESERVED,
      feedingInstruction: "Ăn hạt mèo trong nhà 2 bữa/ngày.",
      belongings: "1 hộp cát vệ sinh nhỏ quen mùi",
      note: "Khách dự kiến check-in lúc 15:00 chiều nay.",
    },
  });

  console.log("✅ Seed Ngày 5 hoàn tất!");
}

main()
  .catch((e) => {
    console.error("❌ Lỗi seed Ngày 5:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
