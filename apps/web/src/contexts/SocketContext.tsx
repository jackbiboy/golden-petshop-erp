import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { io, type Socket } from "socket.io-client";
import { API_ORIGIN, getStoredAccessToken } from "@/lib/api";
import { useAuth } from "./AuthContext";

interface SocketContextValue {
  socket: Socket | null;
  isConnected: boolean;
  joinedBranchCode: string | null;
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  isConnected: false,
  joinedBranchCode: null,
});

export function SocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [joinedBranchCode, setJoinedBranchCode] = useState<string | null>(null);

  useEffect(() => {
    // Chưa đăng nhập -> không mở socket
    if (!user?.branch?.code) {
      setSocket(null);
      setIsConnected(false);
      setJoinedBranchCode(null);
      return;
    }

    const branchCode = user.branch.code;
    const s = io(API_ORIGIN, {
      withCredentials: true,
      auth: (cb) => {
        cb({ token: getStoredAccessToken() ?? undefined });
      },
      transports: ["websocket", "polling"],
      autoConnect: true,
    });

    const handleConnect = () => {
      setIsConnected(true);
      s.emit("join:branch", branchCode);
      setJoinedBranchCode(branchCode);
    };

    const handleDisconnect = () => {
      setIsConnected(false);
      setJoinedBranchCode(null);
    };

    const handleConnectError = () => {
      setIsConnected(false);
      setJoinedBranchCode(null);
    };

    s.on("connect", handleConnect);
    s.on("disconnect", handleDisconnect);
    s.on("connect_error", handleConnectError);

    setSocket(s);

    return () => {
      s.off("connect", handleConnect);
      s.off("disconnect", handleDisconnect);
      s.off("connect_error", handleConnectError);
      s.disconnect();
    };
  }, [user?.id, user?.branch?.code]);

  return (
    <SocketContext.Provider value={{ socket, isConnected, joinedBranchCode }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
