import http from "http";
import app from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { initSocket } from "./socket";

const server = http.createServer(app);

// Khởi tạo Socket.io gắn vào HTTP Server
initSocket(server);

server.listen(env.PORT, () => {
  console.log("==============================================");
  console.log(`🐾 Golden Petshop API đang chạy tại port ${env.PORT}`);
  console.log(`🌐 CORS Origin: ${env.CLIENT_URL}`);
  console.log(`🚀 Health check: http://localhost:${env.PORT}/api/health`);
  console.log("==============================================");
});

// Graceful Shutdown (Đóng kết nối sạch sẽ khi tắt server)
const shutdown = async (signal: string) => {
  console.log(`\n🛑 Nhận tín hiệu ${signal}, đang đóng server...`);
  server.close(async () => {
    await prisma.$disconnect();
    console.log("✅ Đã ngắt kết nối Database & HTTP Server.");
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
