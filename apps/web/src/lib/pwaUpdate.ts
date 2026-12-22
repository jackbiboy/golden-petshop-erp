import { useSyncExternalStore } from "react";
import { registerSW } from "virtual:pwa-register";

export interface PwaUpdateState {
  needRefresh: boolean;
  isUpdating: boolean;
  isChecking: boolean;
}

let state: PwaUpdateState = {
  needRefresh: false,
  isUpdating: false,
  isChecking: false,
};

const listeners = new Set<() => void>();
let initialized = false;
let updateSwFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

function setState(partial: Partial<PwaUpdateState>) {
  state = { ...state, ...partial };
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PwaUpdateState {
  return state;
}

export function initPwaUpdater(): void {
  if (!import.meta.env.PROD || initialized || !("serviceWorker" in navigator)) {
    return;
  }
  initialized = true;

  updateSwFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      setState({ needRefresh: true, isUpdating: false, isChecking: false });
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      if (registration.waiting) {
        setState({ needRefresh: true });
      }

      const checkSilently = () => {
        if (!navigator.onLine) return;
        registration.update().catch(() => {
          // Bỏ qua khi mạng chập chờn
        });
      };

      window.addEventListener("focus", checkSilently);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
          checkSilently();
        }
      });
      window.setInterval(checkSilently, 5 * 60 * 1000);
    },
  });
}

export async function checkPwaUpdateNow(): Promise<
  "UPDATE_AVAILABLE" | "UP_TO_DATE" | "UNAVAILABLE"
> {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) {
    return "UNAVAILABLE";
  }

  try {
    setState({ isChecking: true });
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return "UNAVAILABLE";

    await reg.update();

    if (reg.waiting || reg.installing || state.needRefresh) {
      if (reg.waiting) {
        setState({ needRefresh: true });
      }
      return "UPDATE_AVAILABLE";
    }
    return "UP_TO_DATE";
  } catch {
    return "UNAVAILABLE";
  } finally {
    setState({ isChecking: false });
  }
}

export async function applyPwaUpdate(): Promise<void> {
  setState({ isUpdating: true });
  try {
    if (updateSwFn) {
      await updateSwFn(true);
    } else {
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
}

export function usePwaUpdate(): PwaUpdateState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
