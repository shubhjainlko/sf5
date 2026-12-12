import { Suspense, lazy } from "react";
import type { MotionValue } from "framer-motion";
import { Cpu } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import { WebGLBoundary } from "./WebGLBoundary";

const HeroEarthCanvas = lazy(() => import("./HeroEarthCanvas"));

interface HeroEarthProps {
  scrollProgress: MotionValue<number>;
}

function StaticHeroEarthFallback({ theme }: { theme: "dark" | "light" }) {
  const isDark = theme === "dark";
  return (
    <div className="relative flex h-full w-full items-center justify-center p-4">
      <svg
        viewBox="0 0 360 360"
        className="h-full max-h-[390px] w-full max-w-[390px]"
        role="img"
        aria-label="Schematic orbital Earth view"
      >
        <defs>
          <radialGradient id="og-hero-planet" cx="38%" cy="35%" r="65%">
            <stop offset="0%" stopColor={isDark ? "#2563EB" : "#38BDF8"} stopOpacity="0.92" />
            <stop offset="55%" stopColor={isDark ? "#0F294E" : "#1D4ED8"} stopOpacity="0.96" />
            <stop offset="100%" stopColor={isDark ? "#050A14" : "#0F172A"} stopOpacity="1" />
          </radialGradient>
          <radialGradient id="og-hero-halo" cx="50%" cy="50%" r="50%">
            <stop offset="68%" stopColor="#22D3EE" stopOpacity="0" />
            <stop offset="86%" stopColor="#22D3EE" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#22D3EE" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="180" cy="180" r="154" fill="url(#og-hero-halo)" />
        <ellipse
          cx="180"
          cy="180"
          rx="148"
          ry="52"
          transform="rotate(-19 180 180)"
          fill="none"
          stroke="#22D3EE"
          strokeOpacity="0.35"
          strokeWidth="1.2"
          strokeDasharray="4 4"
        />
        <circle
          cx="180"
          cy="180"
          r="112"
          fill="url(#og-hero-planet)"
          stroke={isDark ? "#22D3EE" : "#0284C7"}
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        <path
          d="M 52 216 Q 130 130 232 118 T 308 138"
          fill="none"
          stroke="#22D3EE"
          strokeWidth="2.2"
        />
        <path
          d="M 294 240 Q 254 166 232 118 T 138 72"
          fill="none"
          stroke="#E5533D"
          strokeWidth="2.2"
        />
        <circle cx="232" cy="118" r="6" fill="#F2A93B" />
        <circle cx="118" cy="156" r="4.5" fill="#22D3EE" />
        <circle cx="264" cy="182" r="4.5" fill="#E5533D" />
      </svg>
    </div>
  );
}

export function HeroEarth({ scrollProgress }: HeroEarthProps) {
  const { theme } = useTheme();
  const { render3D, liteMode, toggleLiteMode, allowAmbientMotion } = useLiteMode();

  return (
    <div className="relative flex h-[360px] w-full items-center justify-center sm:h-[440px] lg:h-[520px]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-6 rounded-full bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.18),rgba(139,140,248,0.06)_52%,transparent_72%)] blur-2xl"
      />

      {render3D ? (
        <WebGLBoundary fallback={<StaticHeroEarthFallback theme={theme} />}>
          <Suspense fallback={<StaticHeroEarthFallback theme={theme} />}>
            <HeroEarthCanvas
              scrollProgress={scrollProgress}
              allowAmbientMotion={allowAmbientMotion}
              theme={theme}
            />
          </Suspense>
        </WebGLBoundary>
      ) : (
        <StaticHeroEarthFallback theme={theme} />
      )}

      <div className="pointer-events-auto absolute bottom-2 right-2 flex items-center gap-2">
        <span className="rounded-full border border-subtle bg-surface/85 px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-secondary backdrop-blur-md">
          Schematic, not to scale
        </span>
        <button
          type="button"
          onClick={toggleLiteMode}
          aria-pressed={liteMode}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-subtle bg-surface/85 px-3 text-xs font-medium text-ink backdrop-blur-md transition hover:border-accentCyan/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
        >
          <Cpu className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          {liteMode ? "3D Mode" : "Lite Mode"}
        </button>
      </div>
    </div>
  );
}
