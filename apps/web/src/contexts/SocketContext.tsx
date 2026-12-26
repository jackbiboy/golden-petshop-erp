import { useEffect, useMemo, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import { API_ORIGIN, getStoredAccessToken } from "@/lib/api";
import { useAuth } from "./auth-context";
import { SocketContext } from "./socket-context";

interface SocketState {
  sessionKey: string;
  socket: Socket;
  isConnected: boolean;
  joinedBranchCode: string | null;
}

export function SocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const branchCode = user?.branch?.code ?? null;
  const sessionKey = user?.id && branchCode ? `${user.id}:${branchCode}` : null;

  const [socketState, setSocketState] = useState<SocketState | null>(null);

  useEffect(() => {
    if (!sessionKey || !branchCode) return;

    const s = io(API_ORIGIN, {
      withCredentials: true,
      auth: (cb) => {
        cb({ token: getStoredAccessToken() ?? undefined });
      },
      transports: ["websocket", "polling"],
      autoConnect: true,
    });

    const handleConnect = () => {
      s.emit("join:branch", branchCode);
      setSocketState({
        sessionKey,
        socket: s,
        isConnected: true,
        joinedBranchCode: branchCode,
      });
    };

    const handleDisconnect = () => {
      setSocketState({
        sessionKey,
        socket: s,
        isConnected: false,
        joinedBranchCode: null,
      });
    };

    const handleConnectError = () => {
      setSocketState({
        sessionKey,
        socket: s,
        isConnected: false,
        joinedBranchCode: null,
      });
    };

    s.on("connect", handleConnect);
    s.on("disconnect", handleDisconnect);
    s.on("connect_error", handleConnectError);

    return () => {
      s.off("connect", handleConnect);
      s.off("disconnect", handleDisconnect);
      s.off("connect_error", handleConnectError);
      s.disconnect();
    };
  }, [sessionKey, branchCode]);

  const value = useMemo(() => {
    if (!sessionKey || socketState?.sessionKey !== sessionKey) {
      return { socket: null, isConnected: false, joinedBranchCode: null };
    }
    return {
      socket: socketState.socket,
      isConnected: socketState.isConnected,
      joinedBranchCode: socketState.joinedBranchCode,
    };
  }, [sessionKey, socketState]);

  return (
    <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
  );
}
