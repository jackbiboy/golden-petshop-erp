import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  X,
} from "lucide-react";

type ToastVariant = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastContextValue {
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

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const VARIANT_STYLES: Record<
  ToastVariant,
  { box: string; icon: typeof CheckCircle2; iconColor: string }
> = {
  success: {
    box: "bg-surface border-sage-600/30",
    icon: CheckCircle2,
    iconColor: "text-sage-600",
  },
  error: {
    box: "bg-surface border-terracotta-600/30",
    icon: AlertCircle,
    iconColor: "text-terracotta-600",
  },
  warning: {
    box: "bg-surface border-amber-500/40",
    icon: AlertTriangle,
    iconColor: "text-amber-600",
  },
  info: {
    box: "bg-surface border-cream-300",
    icon: Info,
    iconColor: "text-amber-600",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (variant: ToastVariant, title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [
        ...prev.slice(-4),
        { id, variant, title, description },
      ]);
      window.setTimeout(() => {
        removeToast(id);
      }, 4500);
    },
    [removeToast],
  );

  const value: ToastContextValue = {
    showToast,
    success: (title, desc) => showToast("success", title, desc),
    error: (title, desc) => showToast("error", title, desc),
    warning: (title, desc) => showToast("warning", title, desc),
    info: (title, desc) => showToast("info", title, desc),
  };

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => {
          const style = VARIANT_STYLES[t.variant];
          const Icon = style.icon;
          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-2xl border shadow-md transition-all ${style.box}`}
            >
              <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${style.iconColor}`} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-espresso-900">
                  {t.title}
                </p>
                {t.description && (
                  <p className="text-xs text-espresso-500 mt-0.5 break-words">
                    {t.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="text-espresso-400 hover:text-espresso-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast phải được dùng bên trong ToastProvider");
  }
  return ctx;
}
