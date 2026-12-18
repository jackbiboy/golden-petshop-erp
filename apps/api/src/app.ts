import express, { type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { errorHandler } from "./middlewares/error.middleware";
import authRoutes from "./modules/auth/auth.routes";
import productRoutes from "./modules/products/product.routes";
import posRoutes from "./modules/pos/pos.routes";
import attendanceRoutes from "./modules/attendance/attendance.routes";
import customerRoutes from "./modules/customers/customer.routes";
import { reportsRouter } from "./modules/reports/reports.routes";
import spaRoutes from "./modules/spa/spa.routes";
import hotelRoutes from "./modules/hotel/hotel.routes";

const app = express();

// Tin tưởng reverse proxy (cần thiết khi lấy IP thật cho module chấm công sau này)
app.set("trust proxy", true);

// Security & Core Middlewares
app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true, // Bắt buộc để trình duyệt gửi/nhận HttpOnly Cookie
  }),
);
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/pos", posRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/reports", reportsRouter);
app.use("/api/spa", spaRoutes);
app.use("/api/hotel", hotelRoutes);

// Health Check Endpoint (Kiểm tra Server + Kết nối PostgreSQL)
app.get("/api/health", async (_req: Request, res: Response) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({
    success: true,
    service: "golden-petshop-api",
    environment: env.NODE_ENV,
    database: "connected",
    timestamp: new Date().toISOString(),
  });
});

// TODO (Bước 2-5): Mount các module routes tại đây
// app.use('/api/auth', authRoutes);
// app.use('/api/products', productRoutes);
// app.use('/api/pos', posRoutes);
// app.use('/api/attendance', attendanceRoutes);

// 404 Handler cho API không tồn tại
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    code: "NOT_FOUND",
    message: `Không tìm thấy đường dẫn ${req.method} ${req.originalUrl}`,
  });
});

// Global Error Handler (Luôn đặt cuối cùng)
app.use(errorHandler);

export default app;
