import { Suspense, lazy, useEffect } from "react";
import { useLiteMode } from "../../context/LiteModeContext";
import type { EncounterFrameState } from "../../replay/geometry";
import { useReplayStore } from "../../replay/useReplayStore";
import { WebGLBoundary } from "../WebGLBoundary";

const ReplayCanvasStage = lazy(() => import("./ReplayCanvasStage"));

interface ReplayStageProps {
  frame: EncounterFrameState;
  compactHeightClass?: string;
}

function StaticReplayFallback({
  frame,
  riskAccent,
  celestialBody,
}: {
  frame: EncounterFrameState;
  riskAccent: string;
  celestialBody: "earth" | "moon";
}) {
  const [pr, pt] = frame.primaryEllipsoidRadii;
  const [sr, st] = frame.secondaryEllipsoidRadii;
  const isEncounter = frame.viewMode === "encounter";

  return (
    <div className="flex h-full w-full items-center justify-center bg-[#05080F] p-4">
      <svg
        viewBox="0 0 760 400"
        className="h-full max-h-[420px] w-full max-w-[760px]"
        role="img"
        aria-label="Schematic 2D orbital conjunction fallback"
      >
        <defs>
          <radialGradient id="og-fallback-planet" cx="40%" cy="35%" r="65%">
            <stop
              offset="0%"
              stopColor={celestialBody === "earth" ? "#2563EB" : "#94A3B8"}
              stopOpacity="0.92"
            />
            <stop
              offset="100%"
              stopColor={celestialBody === "earth" ? "#08142B" : "#1E293B"}
              stopOpacity="1"
            />
          </radialGradient>
        </defs>

        {!isEncounter ? (
          <g>
            <ellipse
              cx="380"
              cy="205"
              rx="250"
              ry="84"
              transform="rotate(-10 380 205)"
              fill="none"
              stroke="#22D3EE"
              strokeOpacity="0.45"
              strokeWidth="1.5"
            />
            {frame.burnActive && (
              <ellipse
                cx="380"
                cy="205"
                rx="274"
                ry="95"
                transform="rotate(-10 380 205)"
                fill="none"
                stroke="#2BB3A8"
                strokeWidth="1.6"
                strokeDasharray="6 4"
              />
            )}
            <circle cx="380" cy="205" r="78" fill="url(#og-fallback-planet)" />
            <line
              x1="315"
              y1="140"
              x2="465"
              y2="165"
              stroke={riskAccent}
              strokeDasharray="5 4"
              strokeWidth="1.6"
            />
            <circle cx="315" cy="140" r="7" fill="#22D3EE" />
            <circle cx="465" cy="165" r="6" fill={riskAccent} />
          </g>
        ) : (
          <g>
            {/* LVLH Encounter View Fallback */}
            <line x1="80" y1="205" x2="680" y2="205" stroke="#1B2A44" strokeWidth="1" />
            <line x1="380" y1="40" x2="380" y2="365" stroke="#1B2A44" strokeWidth="1" />

            {/* Shrinking covariance ellipses (scaled) */}
            <ellipse
              cx={380 + frame.encounterPrimaryPos[0] * 45}
              cy={205 - frame.encounterPrimaryPos[1] * 45}
              rx={Math.max(22, pt * 36)}
              ry={Math.max(16, pr * 36)}
              fill="#22D3EE"
              fillOpacity="0.16"
              stroke="#22D3EE"
              strokeWidth="1.4"
            />
            <circle
              cx={380 + frame.encounterPrimaryPos[0] * 45}
              cy={205 - frame.encounterPrimaryPos[1] * 45}
              r="7"
              fill="#22D3EE"
            />

            <ellipse
              cx={380 + frame.encounterSecondaryPos[0] * 45}
              cy={205 - frame.encounterSecondaryPos[1] * 45}
              rx={Math.max(20, st * 34)}
              ry={Math.max(14, sr * 34)}
              fill={riskAccent}
              fillOpacity="0.18"
              stroke={riskAccent}
              strokeWidth="1.4"
            />
            <circle
              cx={380 + frame.encounterSecondaryPos[0] * 45}
              cy={205 - frame.encounterSecondaryPos[1] * 45}
              r="6"
              fill={riskAccent}
            />

            {frame.burnActive && (
              <>
                <circle
                  cx={380}
                  cy={205}
                  r={frame.impactRiskActive ? 13 : 6}
                  fill="#E5533D"
                  fillOpacity={frame.impactRiskActive ? 0.55 : 0.25}
                  stroke="#E5533D"
                  strokeDasharray="3 3"
                />
                <text
                  x="395"
                  y="225"
                  fill="#F87171"
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  Without action
                </text>
              </>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}

const SHOT_LABEL: Record<string, string> = {
  establishing: "Establishing",
  tracking: "Tracking",
  freeze: "Freeze (T-48h)",
  encounter: "Encounter (Close-Up)",
  aftermath: "Aftermath",
};

export function ReplayStage({ frame, compactHeightClass = "h-[460px] lg:h-[540px]" }: ReplayStageProps) {
  const { render3D, liteMode, allowAmbientMotion, motionReduced } = useLiteMode();
  const payload = useReplayStore((s) => s.payload);
  const cameraShot = useReplayStore((s) => s.cameraShot);
  const freeOrbit = useReplayStore((s) => s.freeOrbit);
  const celestialBody = useReplayStore((s) => s.celestialBody);
  const burnSizeScale = useReplayStore((s) => s.burnSizeScale);
  const playing = useReplayStore((s) => s.playing);
  const stepPlayback = useReplayStore((s) => s.stepPlayback);

  // Unified simulation clock ticker driving both WebGL 3D and Lite 2D fallback identically
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTime = performance.now();

    function tick(now: number) {
      const dtSec = (now - lastTime) / 1000;
      lastTime = now;
      stepPlayback(dtSec);
      rafId = window.requestAnimationFrame(tick);
    }

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [playing, stepPlayback]);

  const riskAccent = !payload
    ? "#22D3EE"
    : payload.prediction.review_flag
      ? "#F2A93B"
      : payload.prediction.decision === "MANOEUVRE"
        ? "#E5533D"
        : "#2BB3A8";

  const showIllustrative = payload?.provenance.is_illustrative ?? false;
  const showSchematicRtn = payload?.provenance.rtn_mode === "reconstructed_from_miss_distance";

  return (
    <div
      data-testid="replay-stage-container"
      className={`relative w-full overflow-hidden rounded-2xl border border-[#1B2A44] bg-[#05080F] ${compactHeightClass}`}
    >
      {render3D ? (
        <WebGLBoundary
          fallback={
            <StaticReplayFallback
              frame={frame}
              riskAccent={riskAccent}
              celestialBody={celestialBody}
            />
          }
        >
          <Suspense
            fallback={
              <StaticReplayFallback
                frame={frame}
                riskAccent={riskAccent}
                celestialBody={celestialBody}
              />
            }
          >
            <ReplayCanvasStage
              frame={frame}
              celestialBody={celestialBody}
              cameraShot={cameraShot}
              freeOrbit={freeOrbit}
              riskAccent={riskAccent}
              burnSizeScale={burnSizeScale}
              liteMode={liteMode}
              allowAmbientMotion={allowAmbientMotion}
              motionReduced={motionReduced}
            />
          </Suspense>
        </WebGLBoundary>
      ) : (
        <StaticReplayFallback
          frame={frame}
          riskAccent={riskAccent}
          celestialBody={celestialBody}
        />
      )}

      {/* Top-Left Camera Shot + Top-Right Telemetry Readout (Zero Collision Flex Bar) */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
        <span className="glass-overlay rounded-full border border-[#1B2A44] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#22D3EE]">
          {frame.viewMode === "encounter" ? "Encounter View" : "Orbit View"} ·{" "}
          {freeOrbit ? "Free Orbit" : SHOT_LABEL[cameraShot] ?? cameraShot}
        </span>

        <div className="glass-overlay shrink-0 rounded-xl border border-[#1B2A44] px-3 py-1.5 text-right font-mono text-xs">
          <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
            Projected Miss ({celestialBody.toUpperCase()})
          </div>
          <div className="mt-0.5 text-sm font-bold tabular-nums text-[#F1F5F9]">
            {frame.currentMissDistanceMeters.toFixed(0)} m
          </div>
          <div className="text-[10px] tabular-nums text-[#22D3EE]">
            Primary sigma-T: {frame.currentSigmaPrimary[1].toFixed(0)} m
          </div>
        </div>
      </div>

      {/* Bottom-Left Honesty Provenance Chips */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-1.5">
        <span className="glass-overlay rounded-full border border-[#1B2A44] px-2.5 py-1 font-mono text-[10px] text-[#CBD5E1]">
          {frame.sigmaScaleNote}
        </span>

        {showSchematicRtn && (
          <span className="glass-overlay rounded-full border border-[#1B2A44] px-2.5 py-1 font-mono text-[10px] text-[#94A3B8]">
            Schematic RTN
          </span>
        )}

        {showIllustrative && (
          <span className="rounded-full border border-[#F2A93B]/60 bg-[#F2A93B]/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#F2A93B]">
            Illustrative
          </span>
        )}
      </div>
    </div>
  );
}
