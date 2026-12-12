import { Suspense, lazy } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import type { DecisionType } from "../types/api";
import { WebGLBoundary } from "./WebGLBoundary";

const ConjunctionGlobeCanvas = lazy(() => import("./ConjunctionGlobeCanvas"));

interface ConjunctionGlobeProps {
  eventId: string;
  decision: DecisionType;
  missDistanceMeters: number;
}

function GlobeFallback2D({
  eventId,
  decision,
  missDistanceMeters,
  badgeLabel,
}: ConjunctionGlobeProps & { badgeLabel: string }) {
  const isAlert = decision === "MANOEUVRE";
  const offset = Math.min(34, Math.max(4, Math.round(missDistanceMeters / 160)));
  const debrisStroke = isAlert ? "#C8412D" : "#F2A93B";
  const reticleStroke = isAlert ? "#F27D6D" : "#2BB3A8";

  return (
    <div className="relative flex h-full w-full items-center justify-center bg-[#0B1324]">
      <svg
        viewBox="0 0 560 400"
        className="h-full w-full max-w-[540px] select-none"
        role="img"
        aria-label={`Close approach geometry for ${eventId}`}
      >
        <defs>
          <radialGradient id="globe2DOcean" cx="44%" cy="38%" r="62%">
            <stop offset="0%" stopColor="#1B3E6F" />
            <stop offset="70%" stopColor="#0D2042" />
            <stop offset="100%" stopColor="#071126" />
          </radialGradient>
          <radialGradient id="globe2DRim" cx="50%" cy="50%" r="50%">
            <stop offset="72%" stopColor="#5CC2F2" stopOpacity="0" />
            <stop offset="92%" stopColor="#5CC2F2" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#5CC2F2" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="280" cy="205" r="158" fill="url(#globe2DRim)" />
        <circle
          cx="280"
          cy="205"
          r="122"
          fill="url(#globe2DOcean)"
          stroke="#5CC2F2"
          strokeOpacity="0.38"
          strokeWidth="1.5"
        />

        {/* Telemetry wireframe */}
        <ellipse
          cx="280"
          cy="205"
          rx="122"
          ry="40"
          fill="none"
          stroke="#5CC2F2"
          strokeOpacity="0.16"
          transform="rotate(-12 280 205)"
        />
        <ellipse
          cx="280"
          cy="205"
          rx="52"
          ry="122"
          fill="none"
          stroke="#5CC2F2"
          strokeOpacity="0.14"
          transform="rotate(-12 280 205)"
        />

        {/* Protected Spacecraft Trajectory (Teal) */}
        <path
          d="M 88 292 Q 248 188 468 122"
          fill="none"
          stroke="#2BB3A8"
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* Approaching Debris Trajectory */}
        <path
          d={`M 116 ${78 + offset * 0.4} Q 268 ${128 + offset * 0.5} 454 ${268 + offset * 0.7}`}
          fill="none"
          stroke={debrisStroke}
          strokeWidth="2.6"
          strokeDasharray="7 5"
          strokeLinecap="round"
        />

        {/* Satellite & Debris markers */}
        <circle cx="222" cy="212" r="6.5" fill="#5CC2F2" stroke="#070C16" strokeWidth="2" />
        <circle
          cx="248"
          cy={126 + offset * 0.5}
          r="6"
          fill={debrisStroke}
          stroke="#070C16"
          strokeWidth="1.8"
        />

        {/* Convergence Target Ring */}
        <g transform={`translate(342 ${168 + offset * 0.25})`}>
          <circle r="15" fill="none" stroke={reticleStroke} strokeWidth="2" />
          <circle r="4" fill={reticleStroke} />
        </g>
      </svg>

      <span className="pointer-events-none absolute right-3 top-3 rounded-md border border-[#243554] bg-[#111A2D]/85 px-2.5 py-1 font-mono text-xs font-semibold text-[#CBD5E1]">
        {badgeLabel}
      </span>
    </div>
  );
}

export function ConjunctionGlobe(props: ConjunctionGlobeProps) {
  const { render3D, allowAmbientMotion, liteMode, webglSupported } = useLiteMode();
  const fallbackBadge = liteMode
    ? "2D · Lite Mode"
    : !webglSupported
      ? "2D · Orbital View"
      : "2D Projection";

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl bg-[#0B1324]">
      {render3D ? (
        <WebGLBoundary fallback={<GlobeFallback2D {...props} badgeLabel="2D · WebGL Fallback" />}>
          <Suspense fallback={<GlobeFallback2D {...props} badgeLabel="Loading Globe..." />}>
            <ConjunctionGlobeCanvas
              decision={props.decision}
              missDistanceMeters={props.missDistanceMeters}
              allowAmbientMotion={allowAmbientMotion}
            />
            <span className="pointer-events-none absolute right-3 top-3 rounded-md border border-[#243554] bg-[#111A2D]/85 px-2.5 py-1 font-mono text-xs font-semibold text-[#5CC2F2]">
              3D
            </span>
          </Suspense>
        </WebGLBoundary>
      ) : (
        <GlobeFallback2D {...props} badgeLabel={fallbackBadge} />
      )}
    </div>
  );
}
