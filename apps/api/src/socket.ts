import type { Server as HttpServer } from "http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { getAllowedOrigins } from "./config/security";
import { AUTH_COOKIE_NAME } from "./middlewares/auth.middleware";

interface SocketJwtPayload {
  sub?: string;
  role?: string;
}

interface SocketAuthUser {
  id: string;
  username: string;
  fullName: string;
  role: "ADMIN" | "ACCOUNTANT" | "MANAGER" | "STAFF";
  branchId: string | null;
  branch: {
    id: string;
    code: string;
    name: string;
  } | null;
}

let io: SocketIOServer | null = null;

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }
  return cookies;
}

function extractSocketToken(socket: Socket): string | undefined {
  // 1. handshake.auth.token (ưu tiên cho iOS Safari PWA / Bearer Dual-Auth)
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    const trimmed = authToken.trim();
    return trimmed.toLowerCase().startsWith("bearer ")
      ? trimmed.slice(7).trim()
      : trimmed;
  }

  // 2. Authorization header: Bearer <token>
  const authHeader = socket.handshake.headers.authorization;
  if (typeof authHeader === "string" && authHeader.trim()) {
    const [scheme, value] = authHeader.trim().split(" ");
    if (scheme?.toLowerCase() === "bearer" && value?.trim()) {
      return value.trim();
    }
  }

  // 3. httpOnly Cookie (gp_access_token)
  const cookies = parseCookieHeader(socket.handshake.headers.cookie);
  const cookieToken = cookies[AUTH_COOKIE_NAME];
  if (cookieToken && cookieToken.trim()) {
    return cookieToken.trim();
  }

  return undefined;
}

export const initSocket = (httpServer: HttpServer): SocketIOServer => {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: getAllowedOrigins(),
      credentials: true,
      methods: ["GET", "POST"],
    },
  });

  // Handshake Middleware: Bắt buộc xác thực JWT trước khi mở kết nối
  io.use(async (socket, next) => {
    try {
      await authenticateSocketHandshake(socket);
      return next();
    } catch (err) {
      return next(
        err instanceof Error
          ? err
          : new Error("UNAUTHORIZED: Không thể xác thực Socket"),
      );
    }
  });

  io.on("connection", (socket) => {
    const authUser = socket.data.user as SocketAuthUser | undefined;
    console.log(
      `🔌 Socket connected: ${socket.id} (${authUser?.username ?? "unknown"} / ${authUser?.role ?? "?"})`,
    );

    // Tự động join vào room chi nhánh của user ngay khi kết nối
    if (authUser?.branch?.code) {
      socket.join(`branch:${authUser.branch.code}`);
    }

    // Client POS gửi branchCode để vào room riêng của chi nhánh (VD: GP-Q1, GP-Q7)
    socket.on("join:branch", (branchCode: string) => {
      if (typeof branchCode !== "string" || !branchCode.trim() || !authUser) {
        return;
      }

      const requestedCode = branchCode.trim();
      if (!canAccessBranchRoom(authUser, requestedCode)) {
        console.warn(
          `🚫 Socket ${socket.id} (${authUser.username}) bị chặn join chéo room branch:${requestedCode}`,
        );
        socket.emit("socket:error", {
          code: "FORBIDDEN_BRANCH_ROOM",
          message: "Không có quyền theo dõi kênh chi nhánh khác",
        });
        return;
      }

      const room = `branch:${requestedCode}`;
      socket.join(room);
      console.log(`🏪 Socket ${socket.id} joined ${room}`);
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

export function canAccessBranchRoom(
  user: Pick<SocketAuthUser, "role" | "branch">,
  requestedBranchCode: string,
): boolean {
  const code = requestedBranchCode.trim();
  if (!code) return false;
  if (user.role === "ADMIN" || user.role === "ACCOUNTANT") return true;
  return user.branch?.code === code;
}

export async function authenticateSocketHandshake(
  socket: Socket,
): Promise<SocketAuthUser> {
  const token = extractSocketToken(socket);
  if (!token) {
    throw new Error("UNAUTHORIZED: Thiếu token xác thực Socket");
  }

  let decoded: SocketJwtPayload;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET) as SocketJwtPayload;
  } catch {
    throw new Error("UNAUTHORIZED: Token không hợp lệ hoặc đã hết hạn");
  }

  if (!decoded?.sub) {
    throw new Error("UNAUTHORIZED: Token không hợp lệ");
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.sub },
    select: {
      id: true,
      username: true,
      fullName: true,
      role: true,
      branchId: true,
      branch: {
        select: {
          id: true,
          code: true,
          name: true,
        },
      },
    },
  });

  if (!user) {
    throw new Error("UNAUTHORIZED: Tài khoản không tồn tại");
  }

  socket.data.user = user satisfies SocketAuthUser;
  return user;
}
