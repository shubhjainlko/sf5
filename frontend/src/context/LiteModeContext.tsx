import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

const LITE_MODE_STORAGE_KEY = "orbitguard-lite-mode";

interface LiteModeContextValue {
  liteMode: boolean;
  setLiteMode: (next: boolean) => void;
  toggleLiteMode: () => void;
  prefersReducedMotion: boolean;
  webglSupported: boolean;
  /** True only when 3D WebGL is supported AND user has not enabled Lite mode. */
  render3D: boolean;
  /** True when non-essential ambient motion (parallax, pulse, camera drift) should run. */
  allowAmbientMotion: boolean;
  /** True when heavy transitions collapse to clean fades. */
  motionReduced: boolean;
}

const LiteModeContext = createContext<LiteModeContextValue | null>(null);

function readInitialLiteMode(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(LITE_MODE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function detectWebGLSupport(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    return gl !== null;
  } catch {
    return false;
  }
}

function readReducedMotionPreference(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function LiteModeProvider({ children }: { children: ReactNode }) {
  const [liteMode, setLiteModeState] = useState<boolean>(readInitialLiteMode);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    readReducedMotionPreference
  );
  const [webglSupported] = useState<boolean>(detectWebGLSupport);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    setPrefersReducedMotion(mq.matches);
    mq.addEventListener("change", handleChange);
    return () => {
      mq.removeEventListener("change", handleChange);
    };
  }, []);

  const persistLiteMode = useCallback((next: boolean) => {
    setLiteModeState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(LITE_MODE_STORAGE_KEY, String(next));
      } catch {
        // Ignore restricted storage mode errors
      }
    }
  }, []);

  const toggleLiteMode = useCallback(() => {
    setLiteModeState((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(LITE_MODE_STORAGE_KEY, String(next));
        } catch {
          // Ignore storage error
        }
      }
      return next;
    });
  }, []);

  const motionReduced = liteMode || prefersReducedMotion;
  const allowAmbientMotion = !motionReduced;
  const render3D = !liteMode && webglSupported;

  return (
    <LiteModeContext.Provider
      value={{
        liteMode,
        setLiteMode: persistLiteMode,
        toggleLiteMode,
        prefersReducedMotion,
        webglSupported,
        render3D,
        allowAmbientMotion,
        motionReduced,
      }}
    >
      {children}
    </LiteModeContext.Provider>
  );
}

export function useLiteMode(): LiteModeContextValue {
  const ctx = useContext(LiteModeContext);
  if (ctx === null) {
    throw new Error("useLiteMode must be used within a LiteModeProvider.");
  }
  return ctx;
}
