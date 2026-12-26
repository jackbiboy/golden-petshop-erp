import { createContext, useContext } from "react";
import type { Socket } from "socket.io-client";

export interface SocketContextValue {
  socket: Socket | null;
  isConnected: boolean;
  joinedBranchCode: string | null;
}

export const SocketContext = createContext<SocketContextValue>({
  socket: null,
  isConnected: false,
  joinedBranchCode: null,
});

export function useSocket() {
  return useContext(SocketContext);
}
