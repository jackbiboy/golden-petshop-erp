import { createContext, useContext } from "react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastContextValue {
  showToast: (
    variant: ToastVariant,
    title: string,
    description?: string,
  ) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

export const ToastContext = createContext<ToastContextValue | undefined>(
  undefined,
);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast phải được dùng bên trong ToastProvider");
  }
  return ctx;
}
