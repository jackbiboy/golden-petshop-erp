import http from "http";
import app from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { initSocket } from "./socket";

const server = http.createServer(app);

// Khởi tạo Socket.io gắn vào HTTP Server và lưu vào app cho các route sử dụng
const io = initSocket(server);
app.set("io", io);

server.listen(env.PORT, () => {
  console.log("==============================================");
  console.log(`🐾 Golden Petshop API đang chạy tại port ${env.PORT}`);
  console.log(`🌐 CORS Origin: ${env.CLIENT_URL}`);
  console.log(`🚀 Health check: http://localhost:${env.PORT}/api/health`);
  console.log("==============================================");
});

// Graceful Shutdown (Đóng kết nối sạch sẽ khi tắt server / deploy bản mới)
let isShuttingDown = false;

async function shutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n🛑 [SHUTDOWN] Nhận tín hiệu ${signal}, đang đóng kết nối...`);

  const forceTimer = setTimeout(() => {
    console.error("[SHUTDOWN] Quá thời gian chờ 10s, ép thoát tiến trình.");
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  try {
    const io = app.get("io") as { close?: () => void } | undefined;
    io?.close?.();

    await new Promise<void>((resolve, reject) => {
      server.close((err?: Error) => (err ? reject(err) : resolve()));
    });
    await prisma.$disconnect();
    console.log("✅ [SHUTDOWN] Đã đóng HTTP, Socket.io & Database an toàn.");
    process.exit(0);
  } catch (err) {
    console.error("[SHUTDOWN] Lỗi khi đóng server:", err);
    process.exit(1);
  }
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
