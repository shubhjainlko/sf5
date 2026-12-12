import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useLiteMode } from "../../context/LiteModeContext";
import type { EncounterFrameState } from "../../replay/geometry";
import {
  DEFAULT_ORBIT_INCLINATION_RAD,
  heroDebrisOrbitPosition,
  orbitPosition,
} from "../../replay/orbitMath";
import { SCENE_CONFIG } from "../../replay/sceneConfig";
import type { CelestialBody, ReplayCDM } from "../../replay/types";
import { useReplayStore } from "../../replay/useReplayStore";
import { WebGLBoundary } from "../WebGLBoundary";

const ReplayCanvasStage = lazy(() => import("./ReplayCanvasStage"));

interface ReplayStageProps {
  frame?: EncounterFrameState;
  compactHeightClass?: string;
}

function resolveLatestVisibleCdm(
  cdms: ReadonlyArray<ReplayCDM>,
  tDays: number
): { latestCdm: ReplayCDM | null; cdmIndex: number } {
  const sorted = [...cdms].sort((a, b) => b.time_to_tca - a.time_to_tca);
  let cdmIndex = -1;
  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i];
    if (item && item.time_to_tca >= tDays - 1e-6) {
      cdmIndex = i;
    }
  }
  return {
    latestCdm: cdmIndex >= 0 ? (sorted[cdmIndex] ?? null) : null,
    cdmIndex,
  };
}

function projectOrbitPointToSvg(
  pt: readonly [number, number, number]
): [number, number] {
  const x = 380 + pt[0] * 12.6 - pt[2] * 2.1;
  const y = 200 - pt[1] * 12.6 + pt[2] * 4.2;
  return [x, y];
}

interface StaticReplayFallbackProps {
  tDays: number;
  eventId: string;
  latestCdm: ReplayCDM | null;
  liveRiskLog10: number | null;
  body: CelestialBody;
  allowAmbientMotion: boolean;
}

function StaticReplayFallback({
  tDays,
  eventId,
  latestCdm,
  liveRiskLog10,
  body,
  allowAmbientMotion,
}: StaticReplayFallbackProps) {
  const orbitRingPath = useMemo(() => {
    const pts: string[] = [];
    const steps = 72;
    for (let i = 0; i <= steps; i += 1) {
      const sampleT =
        SCENE_CONFIG.T0_DAYS - (i / steps) * (SCENE_CONFIG.T0_DAYS / SCENE_CONFIG.TOTAL_REVOLUTIONS);
      const pos = orbitPosition(
        sampleT,
        SCENE_CONFIG.ORBIT_RADIUS,
        DEFAULT_ORBIT_INCLINATION_RAD
      ).position;
      const [sx, sy] = projectOrbitPointToSvg(pos);
      pts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
    return pts.join(" ");
  }, []);

  const satState = orbitPosition(
    tDays,
    SCENE_CONFIG.ORBIT_RADIUS,
    DEFAULT_ORBIT_INCLINATION_RAD
  );
  const debrisPos = heroDebrisOrbitPosition(latestCdm, tDays, eventId);
  const [satX, satY] = projectOrbitPointToSvg(satState.position);
  const [debX, debY] = projectOrbitPointToSvg(debrisPos);

  const vMag =
    Math.hypot(satState.velocity[0], satState.velocity[1], satState.velocity[2]) || 1;
  const aheadPt = projectOrbitPointToSvg([
    satState.position[0] + (satState.velocity[0] / vMag) * 1.4,
    satState.position[1] + (satState.velocity[1] / vMag) * 1.4,
    satState.position[2] + (satState.velocity[2] / vMag) * 1.4,
  ]);

  const activeRisk = latestCdm ? latestCdm.risk_log10 : liveRiskLog10;
  const isHighRisk = activeRisk !== null && activeRisk >= -6;
  const connectorColor = isHighRisk ? SCENE_CONFIG.COLORS.red : SCENE_CONFIG.COLORS.amber;
  const planetRadiusPx = SCENE_CONFIG.PLANET_RADIUS * 12.6;

  return (
    <div
      data-testid="replay-2d-fallback"
      className="flex h-full w-full items-center justify-center bg-[#05080F] p-4"
    >
      <svg
        viewBox="0 0 760 400"
        className="h-full max-h-[420px] w-full max-w-[760px]"
        role="img"
        aria-label="Schematic 2D wide-orbit conjunction fallback"
      >
        <defs>
          <radialGradient id="og-fallback-planet" cx="38%" cy="35%" r="65%">
            <stop
              offset="0%"
              stopColor={body === "earth" ? "#2563EB" : "#94A3B8"}
              stopOpacity="0.95"
            />
            <stop
              offset="100%"
              stopColor={body === "earth" ? "#08142B" : "#1E293B"}
              stopOpacity="1"
            />
          </radialGradient>
        </defs>

        {/* Subtle starfield backdrop dots */}
        <g opacity="0.45">
          <circle cx="92" cy="58" r="1.3" fill="#E2E8F0" />
          <circle cx="170" cy="312" r="1.1" fill="#22D3EE" />
          <circle cx="242" cy="74" r="1.4" fill="#CBD5E1" />
          <circle cx="534" cy="62" r="1.3" fill="#CBD5E1" />
          <circle cx="645" cy="148" r="1.2" fill="#22D3EE" />
          <circle cx="612" cy="336" r="1.4" fill="#E2E8F0" />
          <circle cx="118" cy="195" r="1.0" fill="#94A3B8" />
        </g>

        {/* Orbital ring (R=10, dashed cyan) */}
        <polyline
          points={orbitRingPath}
          fill="none"
          stroke={SCENE_CONFIG.COLORS.cyan}
          strokeOpacity={isHighRisk ? "0.78" : "0.46"}
          strokeWidth={isHighRisk ? "2.1" : "1.5"}
          strokeDasharray="6 4"
        />

        {/* Earth atmosphere rim (Earth only; Moon has none) */}
        {body === "earth" && (
          <circle
            cx="380"
            cy="200"
            r={planetRadiusPx + 5}
            fill="none"
            stroke={SCENE_CONFIG.COLORS.cyan}
            strokeOpacity="0.42"
            strokeWidth="4"
          />
        )}

        {/* Central body (Earth or Moon) */}
        <circle cx="380" cy="200" r={planetRadiusPx} fill="url(#og-fallback-planet)" />

        {body === "moon" && (
          <g opacity="0.35" fill="#334155">
            <circle cx="356" cy="176" r="10" />
            <circle cx="404" cy="214" r="13" />
            <circle cx="368" cy="226" r="7" />
          </g>
        )}

        {/* Dashed connector line: satellite -> hero debris */}
        <line
          x1={satX}
          y1={satY}
          x2={debX}
          y2={debY}
          stroke={connectorColor}
          strokeDasharray="6 4"
          strokeWidth="1.8"
          strokeOpacity="0.9"
        />

        {/* Satellite velocity tangent indicator + spacecraft marker */}
        <line
          x1={satX}
          y1={satY}
          x2={aheadPt[0]}
          y2={aheadPt[1]}
          stroke={SCENE_CONFIG.COLORS.cyan}
          strokeWidth="1.4"
          strokeOpacity="0.7"
        />
        <circle cx={satX} cy={satY} r="7" fill={SCENE_CONFIG.COLORS.cyan} />

        {/* High-risk red ring around hero debris ONLY when risk_log10 >= -6 */}
        {isHighRisk && (
          <circle
            cx={debX}
            cy={debY}
            r="14"
            fill="none"
            stroke={SCENE_CONFIG.COLORS.red}
            strokeWidth="2"
            strokeOpacity="0.9"
            className={allowAmbientMotion ? "animate-pulse" : undefined}
          />
        )}

        {/* Hero debris fragment diamond */}
        <polygon
          points={`${debX},${debY - 7} ${debX + 7},${debY} ${debX},${debY + 7} ${debX - 7},${debY}`}
          fill={isHighRisk ? SCENE_CONFIG.COLORS.red : SCENE_CONFIG.COLORS.amber}
        />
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

export function ReplayStage({
  frame: _frame,
  compactHeightClass = "h-[460px] lg:h-[540px]",
}: ReplayStageProps) {
  const { render3D, liteMode, allowAmbientMotion, motionReduced } = useLiteMode();

  const payload = useReplayStore((s) => s.payload);
  const eventId = useReplayStore((s) => s.eventId);
  const tDays = useReplayStore((s) => s.tDays);
  const cameraShot = useReplayStore((s) => s.cameraShot);
  const freeOrbit = useReplayStore((s) => s.freeOrbit);
  const body = useReplayStore((s) => s.body);
  const playing = useReplayStore((s) => s.playing);
  const freezeHoldActive = useReplayStore((s) => s.freezeHoldActive);
  const liveMissKm = useReplayStore((s) => s.liveMissKm);
  const liveRiskLog10 = useReplayStore((s) => s.liveRiskLog10);
  const cdmIndex = useReplayStore((s) => s.cdmIndex);
  const stepClock = useReplayStore((s) => s.stepClock);
  const setLiveReadout = useReplayStore((s) => s.setLiveReadout);

  const [devFps, setDevFps] = useState<number>(60);

  // Unified simulation clock ticker bounded cleanly to [7, 2] via stepClock
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTime = performance.now();

    function tick(now: number) {
      const dtSec = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      stepClock(dtSec);
      rafId = window.requestAnimationFrame(tick);
    }

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [playing, stepClock]);

  // Dev-only FPS pill sampler
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let frames = 0;
    let lastSample = performance.now();
    let rafId = 0;

    function measure(now: number) {
      frames += 1;
      const elapsed = now - lastSample;
      if (elapsed >= 1000) {
        setDevFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        lastSample = now;
      }
      rafId = window.requestAnimationFrame(measure);
    }

    rafId = window.requestAnimationFrame(measure);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const visibleCdmInfo = useMemo(() => {
    if (!payload) return { latestCdm: null, cdmIndex: -1 };
    return resolveLatestVisibleCdm(payload.cdms, tDays);
  }, [payload, tDays]);

  const prevFallbackReadoutRef = useRef<{
    eventId: string;
    cdmIndex: number;
    missKm: number | null;
    risk: number | null;
  }>({
    eventId: "",
    cdmIndex: -1,
    missKm: null,
    risk: null,
  });

  // Ensure Lite 2D fallback updates store CDM telemetry identically when 3D OrbitScene is unmounted
  useEffect(() => {
    if (render3D) return;
    const latest = visibleCdmInfo.latestCdm;
    const nextMissKm = latest ? Number((latest.miss_distance / 1000).toFixed(4)) : null;
    const nextRisk = latest ? latest.risk_log10 : null;
    const prev = prevFallbackReadoutRef.current;

    if (
      prev.eventId !== eventId ||
      prev.cdmIndex !== visibleCdmInfo.cdmIndex ||
      prev.missKm !== nextMissKm ||
      prev.risk !== nextRisk
    ) {
      prevFallbackReadoutRef.current = {
        eventId,
        cdmIndex: visibleCdmInfo.cdmIndex,
        missKm: nextMissKm,
        risk: nextRisk,
      };
      setLiveReadout(nextMissKm, nextRisk, visibleCdmInfo.cdmIndex);
    }
  }, [render3D, eventId, visibleCdmInfo, setLiveReadout]);

  const showIllustrative = payload?.provenance.is_illustrative ?? false;
  const showSchematicRtn = payload?.provenance.rtn_mode === "reconstructed_from_miss_distance";

  const freezeDesaturate = freezeHoldActive
    ? 0.45
    : tDays <= 2.5
      ? 0.45 * Math.max(0, Math.min(1, (2.5 - tDays) / 0.5))
      : 0;
  const saturateLevel = Number((1 - freezeDesaturate).toFixed(3));

  const isHighRisk = liveRiskLog10 !== null && liveRiskLog10 >= -6;
  const missMetersText =
    liveMissKm !== null ? `${Math.round(liveMissKm * 1000)} m` : "Awaiting CDM";
  const missKmSubText =
    liveMissKm !== null
      ? `CDM #${Math.max(1, cdmIndex + 1)} · ${liveMissKm.toFixed(3)} km`
      : `Pre-arrival · T-${tDays.toFixed(1)} d`;
  const riskText =
    liveRiskLog10 !== null ? `${liveRiskLog10.toFixed(2)} log10` : "—";

  const fallbackNode = (
    <StaticReplayFallback
      tDays={tDays}
      eventId={eventId}
      latestCdm={visibleCdmInfo.latestCdm}
      liveRiskLog10={liveRiskLog10}
      body={body}
      allowAmbientMotion={allowAmbientMotion}
    />
  );

  return (
    <div
      data-testid="replay-stage-container"
      className={`relative w-full overflow-hidden rounded-2xl border border-[#1B2A44] bg-[#05080F] ${compactHeightClass}`}
    >
      {/* Visual 3D / 2D Stage Surface (desaturates slightly during T-48h Freeze) */}
      <div
        data-testid="replay-stage-surface"
        style={{
          filter: saturateLevel < 0.999 ? `saturate(${saturateLevel})` : undefined,
          transition: motionReduced ? "none" : "filter 220ms ease-out",
        }}
        className="h-full w-full"
      >
        {render3D ? (
          <WebGLBoundary fallback={fallbackNode}>
            <Suspense fallback={fallbackNode}>
              <ReplayCanvasStage
                liteMode={liteMode}
                allowAmbientMotion={allowAmbientMotion}
                motionReduced={motionReduced}
              />
            </Suspense>
          </WebGLBoundary>
        ) : (
          fallbackNode
        )}
      </div>

      {/* Top-Left Camera Shot + Top-Right Real CDM Telemetry & Dashed Vector Readout */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
        <span
          data-testid="replay-shot-badge"
          className="glass-overlay rounded-full border border-[#1B2A44] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#22D3EE]"
        >
          Orbit View · {freeOrbit ? "Free Orbit" : SHOT_LABEL[cameraShot] ?? cameraShot}
        </span>

        <div
          data-testid="replay-telemetry-badge"
          className="glass-overlay shrink-0 rounded-xl border border-[#1B2A44] px-3 py-1.5 text-right font-mono text-xs"
        >
          <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
            Real Miss Distance ({body.toUpperCase()})
          </div>
          <div className="mt-0.5 text-sm font-bold tabular-nums text-[#F1F5F9]">
            {missMetersText}
          </div>
          <div className="text-[10px] tabular-nums text-[#CBD5E1]">{missKmSubText}</div>
          <div
            className={`text-[10px] font-semibold tabular-nums ${
              isHighRisk ? "text-[#F87171]" : "text-[#22D3EE]"
            }`}
          >
            Risk: {riskText}
          </div>
          <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-[#94A3B8]">
            <span
              className="inline-block w-4 border-t-2 border-dashed"
              style={{
                borderColor: isHighRisk
                  ? SCENE_CONFIG.COLORS.red
                  : SCENE_CONFIG.COLORS.amber,
              }}
              aria-hidden="true"
            />
            <span>Dashed vector · Sat → Debris</span>
          </div>
        </div>
      </div>

      {/* Amber Freeze Hold Banner */}
      {freezeHoldActive && (
        <div
          data-testid="replay-freeze-banner"
          role="status"
          className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 rounded-full border border-[#F2A93B]/80 bg-[#05080F]/90 px-4 py-1.5 font-mono text-xs font-bold tracking-wider text-[#F2A93B] shadow-lg"
        >
          T-48 h · DATA FROZEN
        </div>
      )}

      {/* Bottom-Left Honesty Provenance Chips */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-1.5">
        <span className="glass-overlay rounded-full border border-[#1B2A44] px-2.5 py-1 font-mono text-[10px] text-[#CBD5E1]">
          Scaled for visibility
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

      {/* Bottom-Right Dev-Only FPS Pill */}
      {import.meta.env.DEV && (
        <div className="pointer-events-none absolute bottom-3 right-3">
          <span
            data-testid="replay-fps-pill"
            className="glass-overlay rounded-full border border-[#1B2A44] px-2.5 py-1 font-mono text-[10px] font-semibold tabular-nums text-[#94A3B8]"
          >
            {devFps} FPS
          </span>
        </div>
      )}
    </div>
  );
}
