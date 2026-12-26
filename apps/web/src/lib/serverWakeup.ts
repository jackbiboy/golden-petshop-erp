import axios from "axios";

export interface ServerWakeupStatus {
  isWakingUp: boolean;
  attempt: number;
  elapsedSeconds: number;
}

type StatusListener = () => void;

const listeners = new Set<StatusListener>();
let status: ServerWakeupStatus = {
  isWakingUp: false,
  attempt: 0,
  elapsedSeconds: 0,
};

let activeWakePromise: Promise<boolean> | null = null;
let lastHealthyAt = 0;

function emitStatus(next: ServerWakeupStatus) {
  status = next;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeServerStatus(listener: StatusListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getServerStatus(): ServerWakeupStatus {
  return status;
}

export function markServerHealthy() {
  lastHealthyAt = Date.now();
}

export function isServerColdStartError(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;

  // Nếu thiết bị đang mất mạng hoàn toàn thì không phải lỗi cold start
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }

  // Không có response (timeout, network error, proxy 502 thiếu CORS lúc server đang boot)
  if (!error.response) {
    return true;
  }

  const code = error.response.status;
  return code === 502 || code === 503 || code === 504;
}

async function pingHealth(
  apiBaseUrl: string,
  timeoutMs = 8000,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${apiBaseUrl}/health`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    if (res.ok) {
      markServerHealthy();
      return true;
    }
    return false;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Đánh thức server Render khi bị ngủ đông (Cold Start ~30–60s).
 * Dùng singleton promise để gom nhiều request lỗi đồng thời về 1 vòng lặp ping duy nhất.
 */
export function ensureServerAwake(apiBaseUrl: string): Promise<boolean> {
  if (activeWakePromise) return activeWakePromise;

  activeWakePromise = (async () => {
    const startedAt = Date.now();
    const maxWaitMs = 85_000;
    let attempt = 0;

    while (Date.now() - startedAt < maxWaitMs) {
      attempt += 1;
      emitStatus({
        isWakingUp: true,
        attempt,
        elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000),
      });

      const ok = await pingHealth(apiBaseUrl, 8000);
      if (ok) {
        emitStatus({ isWakingUp: false, attempt: 0, elapsedSeconds: 0 });
        return true;
      }

      // Chờ 3.5 giây trước lần ping kế tiếp (có cập nhật đồng hồ mỗi giây)
      const waitUntil = Date.now() + 3500;
      while (Date.now() < waitUntil && Date.now() - startedAt < maxWaitMs) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        emitStatus({
          isWakingUp: true,
          attempt,
          elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000),
        });
      }
    }

    emitStatus({ isWakingUp: false, attempt: 0, elapsedSeconds: 0 });
    return false;
  })().finally(() => {
    activeWakePromise = null;
  });

  return activeWakePromise;
}

/**
 * Giữ server luôn thức trong lúc nhân viên đang mở tab làm việc (12 phút/lần),
 * và tự ping lại ngay nếu quay lại tab sau khi ẩn > 12 phút.
 */
export function startKeepAliveHeartbeat(apiBaseUrl: string): () => void {
  const INTERVAL_MS = 12 * 60 * 1000;

  const checkAndPing = () => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState !== "visible"
    ) {
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return;
    }
    if (Date.now() - lastHealthyAt < INTERVAL_MS - 30_000) {
      return;
    }
    void pingHealth(apiBaseUrl, 10000);
  };

  const intervalId = window.setInterval(checkAndPing, 60_000);
  const onVisibilityOrFocus = () => {
    if (document.visibilityState === "visible") {
      checkAndPing();
    }
  };

  document.addEventListener("visibilitychange", onVisibilityOrFocus);
  window.addEventListener("focus", onVisibilityOrFocus);

  return () => {
    window.clearInterval(intervalId);
    document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    window.removeEventListener("focus", onVisibilityOrFocus);
  };
}
