import { Suspense, lazy, useCallback, useMemo, useState } from "react";
import { Boxes, RotateCcw, Sparkles } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import type { EventDetailResponse, EventSummary } from "../../types/api";
import {
  buildEncounterTelemetrySnapshot,
  type EncounterTelemetrySnapshot,
} from "../../utils/orbitalGeometry";
import { WebGLBoundary } from "./WebGLBoundary";

const OrbitSceneCanvas = lazy(() => import("./OrbitSceneCanvas"));

export interface OrbitCanvasProps {
  mode: "hero" | "encounter";
  selectedEvent?: EventSummary | null;
  selectedDetail?: EventDetailResponse | null;
  heightClassName?: string;
}

function StaticOrbitalFallback({
  mode,
  theme,
  snapshot,
}: {
  mode: "hero" | "encounter";
  theme: "dark" | "light";
  snapshot: EncounterTelemetrySnapshot | null;
}) {
  const isDark = theme === "dark";
  const accent = snapshot?.visualState.colorHex ?? "#5CC2F2";
  return (
    <div className="flex h-full w-full items-center justify-center p-4">
      <svg
        viewBox="0 0 420 340"
        className="h-full max-h-[380px] w-full max-w-[440px]"
        role="img"
        aria-label={
          mode === "hero"
            ? "Schematic revolving Earth and modular satellites"
            : "Schematic orbital conjunction encounter"
        }
      >
        <defs>
          <radialGradient id="og-fallback-earth" cx="40%" cy="35%" r="65%">
            <stop offset="0%" stopColor={isDark ? "#1D4ED8" : "#38BDF8"} stopOpacity="0.92" />
            <stop offset="60%" stopColor={isDark ? "#0D2448" : "#1E40AF"} stopOpacity="0.96" />
            <stop offset="100%" stopColor={isDark ? "#050914" : "#0F172A"} stopOpacity="1" />
          </radialGradient>
        </defs>
        <ellipse
          cx="210"
          cy="170"
          rx="168"
          ry="58"
          transform="rotate(-18 210 170)"
          fill="none"
          stroke="#5CC2F2"
          strokeOpacity="0.45"
          strokeWidth="1.4"
          strokeDasharray="5 5"
        />
        <ellipse
          cx="210"
          cy="170"
          rx="154"
          ry="66"
          transform="rotate(22 210 170)"
          fill="none"
          stroke="#F2A93B"
          strokeOpacity="0.42"
          strokeWidth="1.4"
        />
        <circle
          cx="210"
          cy="170"
          r="98"
          fill="url(#og-fallback-earth)"
          stroke="#5CC2F2"
          strokeOpacity="0.5"
          strokeWidth="1.5"
        />
        {mode === "encounter" && snapshot ? (
          <>
            <circle cx="294" cy="116" r="24" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.8" />
            <circle cx="294" cy="116" r="5" fill="#FFFFFF" />
          </>
        ) : (
          <>
            <rect x="86" y="138" width="22" height="10" rx="2" fill="#0EA5E9" />
            <rect x="112" y="136" width="12" height="14" rx="2" fill="#CBD5E1" />
            <rect x="128" y="138" width="22" height="10" rx="2" fill="#0EA5E9" />
          </>
        )}
      </svg>
    </div>
  );
}

export function OrbitCanvas({
  mode,
  selectedEvent = null,
  selectedDetail = null,
  heightClassName,
}: OrbitCanvasProps) {
  const { theme } = useTheme();
  const { render3D, motionReduced, liteMode } = useLiteMode();
  const [webglFailed, setWebglFailed] = useState(false);
  const [showAssemblyOverlay, setShowAssemblyOverlay] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);

  const snapshot = useMemo(
    () =>
      mode === "encounter"
        ? buildEncounterTelemetrySnapshot(selectedEvent, selectedDetail)
        : null,
    [mode, selectedEvent, selectedDetail]
  );

  const handleWebGLError = useCallback(() => {
    setWebglFailed(true);
  }, []);

  const defaultHeight =
    heightClassName ??
    (mode === "hero" ? "h-[380px] sm:h-[460px] lg:h-[540px]" : "h-[340px] sm:h-[400px]");

  const useFallback = !render3D || webglFailed;

  return (
    <div
      data-testid={mode === "hero" ? "orbital-globe-hero" : "orbital-globe-encounter"}
      className={`relative w-full overflow-hidden ${
        mode === "encounter"
          ? "rounded-2xl border border-subtle bg-[#060B16] text-slate-100"
          : ""
      } ${defaultHeight}`}
    >
      {mode === "hero" && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-6 rounded-full bg-[radial-gradient(circle_at_center,rgba(92,194,242,0.22),rgba(242,169,59,0.06)_54%,transparent_72%)] blur-2xl"
        />
      )}

      {useFallback ? (
        <StaticOrbitalFallback mode={mode} theme={theme} snapshot={snapshot} />
      ) : (
        <WebGLBoundary
          fallback={<StaticOrbitalFallback mode={mode} theme={theme} snapshot={snapshot} />}
        >
          <Suspense
            fallback={<StaticOrbitalFallback mode={mode} theme={theme} snapshot={snapshot} />}
          >
            <OrbitSceneCanvas
              mode={mode}
              theme={theme}
              motionReduced={motionReduced}
              showAssemblyOverlay={showAssemblyOverlay}
              resetSignal={resetSignal}
              snapshot={snapshot}
              onWebGLError={handleWebGLError}
            />
          </Suspense>
        </WebGLBoundary>
      )}

      {mode === "hero" && (
        <div className="pointer-events-none absolute bottom-3 right-3 rounded-full border border-white/10 bg-[#0B1324]/75 px-3 py-1 font-mono text-[10px] tracking-wide text-slate-300 backdrop-blur-md">
          {liteMode ? "Schematic · Lite mode" : "Procedural 3D Orbit · Drag to rotate"}
        </div>
      )}

      {mode === "encounter" && (
        <>
          {/* Top-Left Telemetry & Advisory Verdict Badge */}
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2 sm:left-4 sm:top-4">
            <div className="rounded-xl border border-white/15 bg-[#081020]/80 px-3 py-1.5 backdrop-blur-md">
              <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
                Conjunction Event
              </span>
              <span className="font-mono text-sm font-bold text-slate-100">
                {snapshot?.eventId ?? "No Event"}
              </span>
            </div>

            {snapshot && (
              <div
                data-testid="encounter-verdict-badge"
                className="flex items-center gap-2 rounded-xl border border-white/15 bg-[#081020]/80 px-3 py-1.5 backdrop-blur-md"
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: snapshot.visualState.colorHex }}
                  aria-hidden="true"
                />
                <div>
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    Advisory Action
                  </span>
                  <span
                    className="font-mono text-xs font-bold"
                    style={{ color: snapshot.visualState.secondaryHex }}
                  >
                    {snapshot.visualState.badgeLabel} ({(snapshot.manoeuvreProbability * 100).toFixed(1)}%)
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Top-Right Controls */}
          <div className="absolute right-3 top-3 flex items-center gap-2 sm:right-4 sm:top-4">
            <button
              type="button"
              onClick={() => setShowAssemblyOverlay((prev) => !prev)}
              aria-pressed={showAssemblyOverlay}
              aria-label={showAssemblyOverlay ? "Hide Satellite Assembly View" : "Show Satellite Assembly View"}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-[#081020]/80 px-3 text-xs font-medium text-slate-100 backdrop-blur-md transition hover:border-[#5CC2F2]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5CC2F2]"
            >
              <Boxes className="h-3.5 w-3.5 text-[#5CC2F2]" aria-hidden="true" />
              <span className="sr-only 2xl:not-sr-only">
                {showAssemblyOverlay ? "Hide Assembly" : "Satellite Assembly View"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setResetSignal((prev) => prev + 1)}
              aria-label="Reset 3D encounter camera"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/15 bg-[#081020]/80 px-3 text-xs font-medium text-slate-100 backdrop-blur-md transition hover:border-[#5CC2F2]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5CC2F2]"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#5CC2F2]" aria-hidden="true" />
              <span className="sr-only 2xl:not-sr-only">Reset Camera</span>
            </button>
          </div>

          {/* Bottom Telemetry & Honest-Scope Disclosure */}
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-end justify-between gap-2 sm:inset-x-4 sm:bottom-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="rounded-xl border border-white/15 bg-[#081020]/80 px-3 py-1.5 font-mono backdrop-blur-md">
                <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                  Miss Distance
                </span>
                <span className="text-xs font-semibold tabular-nums text-slate-100">
                  {snapshot?.missDistanceMeters !== null && snapshot?.missDistanceMeters !== undefined
                    ? `${Math.round(snapshot.missDistanceMeters).toLocaleString()} m`
                    : "Pending CDM"}
                </span>
              </div>
              <div className="rounded-xl border border-white/15 bg-[#081020]/80 px-3 py-1.5 font-mono backdrop-blur-md">
                <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                  Rel. Speed
                </span>
                <span className="text-xs font-semibold tabular-nums text-slate-100">
                  {snapshot?.relativeSpeedMps !== null && snapshot?.relativeSpeedMps !== undefined
                    ? `${Math.round(snapshot.relativeSpeedMps).toLocaleString()} m/s`
                    : "Pending CDM"}
                </span>
              </div>
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#081020]/80 px-3 py-1 font-mono text-[10px] tracking-wide text-slate-300 backdrop-blur-md">
              <Sparkles className="h-3 w-3 text-[#F2A93B]" aria-hidden="true" />
              <span>Illustrative Encounter Geometry (scaled from CDM telemetry)</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
