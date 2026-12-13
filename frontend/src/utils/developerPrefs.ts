import { useEffect, useState } from "react";

export const DEV_FPS_STORAGE_KEY = "orbitguard-dev-fps";
const DEV_FPS_EVENT = "orbitguard-dev-fps-changed";

export function readDevFpsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DEV_FPS_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeDevFpsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DEV_FPS_STORAGE_KEY, enabled ? "true" : "false");
    window.dispatchEvent(new CustomEvent<boolean>(DEV_FPS_EVENT, { detail: enabled }));
  } catch {
    // Ignore storage issues cleanly
  }
}

export function useDevFpsEnabled(): [boolean, (next: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(readDevFpsEnabled);

  useEffect(() => {
    function handleCustom(event: Event) {
      const detail = (event as CustomEvent<boolean>).detail;
      if (typeof detail === "boolean") {
        setEnabled(detail);
      } else {
        setEnabled(readDevFpsEnabled());
      }
    }
    window.addEventListener(DEV_FPS_EVENT, handleCustom);
    return () => {
      window.removeEventListener(DEV_FPS_EVENT, handleCustom);
    };
  }, []);

  const update = (next: boolean) => {
    setEnabled(next);
    writeDevFpsEnabled(next);
  };

  return [enabled, update];
}
