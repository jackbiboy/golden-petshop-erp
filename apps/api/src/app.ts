import express, { type Request, type Response } from "express";
import cors, { type CorsOptions } from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { prisma } from "./config/prisma";
import { assertProdEnv, getAllowedOrigins } from "./config/security";
import { errorHandler } from "./middlewares/error.middleware";
import authRoutes from "./modules/auth/auth.routes";
import productRoutes from "./modules/products/product.routes";
import posRoutes from "./modules/pos/pos.routes";
import attendanceRoutes from "./modules/attendance/attendance.routes";
import customerRoutes from "./modules/customers/customer.routes";
import { reportsRouter } from "./modules/reports/reports.routes";
import spaRoutes from "./modules/spa/spa.routes";
import hotelRoutes from "./modules/hotel/hotel.routes";
import auditLogRoutes from "./modules/audit-logs/audit-log.routes";
import adminRoutes from "./modules/admin/admin.routes";
import shiftRoutes from "./modules/shifts/shifts.routes";

const app = express();

assertProdEnv();

// Tin tưởng 1 lớp reverse proxy (Render / Railway / Nginx) để lấy IP thật & chạy rate-limit
app.set("trust proxy", 1);

const allowedOrigins = getAllowedOrigins();
const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Cho phép Postman / Healthcheck / Server-to-server không gửi Origin header
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error(`CORS blocked origin: ${origin}`));
  },
  credentials: true,
};

// Security & Core Middlewares (CORS phải đặt TRƯỚC toàn bộ routes)
app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

// Health Check Endpoint (Kiểm tra Server + Kết nối PostgreSQL thật)
app.get("/api/health", async (_req: Request, res: Response) => {
  const started = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({
      success: true,
      status: "ok",
      database: "connected",
      dbLatencyMs: Date.now() - started,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[HEALTHCHECK_ERROR]", err);
    return res.status(503).json({
      success: false,
      status: "degraded",
      database: "disconnected",
      timestamp: new Date().toISOString(),
    });
  }
});

// Mount các module routes
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/pos", posRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/reports", reportsRouter);
app.use("/api/audit-logs", auditLogRoutes);
app.use("/api/spa", spaRoutes);
app.use("/api/hotel", hotelRoutes);
app.use("/api/audit-logs", auditLogRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/shifts", shiftRoutes);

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
