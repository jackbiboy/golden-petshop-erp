import type { Server as HttpServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import { env } from "./config/env";
import { getAllowedOrigins } from "./config/security";

let io: SocketIOServer | null = null;

export const initSocket = (httpServer: HttpServer): SocketIOServer => {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: getAllowedOrigins(),
      credentials: true,
      methods: ["GET", "POST"],
    },
  });

  io.on("connection", (socket) => {
    console.log(`🔌 Socket connected: ${socket.id}`);

    // Client POS gửi branchCode để vào room riêng của chi nhánh (VD: GP-Q1, GP-Q7)
    socket.on("join:branch", (branchCode: string) => {
      if (typeof branchCode === "string" && branchCode.trim()) {
        const room = `branch:${branchCode.trim()}`;
        socket.join(room);
        console.log(`🏪 Socket ${socket.id} joined ${room}`);
      }
    });

    socket.on("disconnect", () => {
      console.log(`🔌 Socket disconnected: ${socket.id}`);
    });
  });

  return io;
};

export const getIO = (): SocketIOServer => {
  if (!io) {
    throw new Error("Socket.io chưa được khởi tạo!");
  }
  return io;
};
