import { useSyncExternalStore } from "react";
import { Loader2, Server } from "lucide-react";
import { getServerStatus, subscribeServerStatus } from "@/lib/serverWakeup";

export function ServerWakeupOverlay() {
  const status = useSyncExternalStore(subscribeServerStatus, getServerStatus);

  if (!status.isWakingUp) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] max-w-sm rounded-2xl border border-amber-300 bg-surface/95 p-4 shadow-xl backdrop-blur-xs">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <Server className="h-5 w-5 animate-pulse" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-espresso-900">
              Đang đánh thức máy chủ Cloud...
            </p>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-800 tabular-nums">
              {status.elapsedSeconds}s
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-espresso-600">
            Server đang khởi động lại sau thời gian nghỉ (~30–50 giây). Hệ thống
            sẽ <strong>tự động kết nối lại</strong> ngay khi sẵn sàng.
          </p>
          <div className="flex items-center gap-1.5 pt-0.5 text-[11px] font-semibold text-amber-700">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Đang thử kết nối lần {status.attempt}...</span>
          </div>
        </div>
      </div>
    </div>
  );
}
