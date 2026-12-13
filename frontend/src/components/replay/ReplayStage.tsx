import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiteMode } from "../../context/LiteModeContext";
import { isWebGLSupported } from "../../utils/webgl";
import { DEMO_CONFIG } from "../../replay/adapter";
import {
  applyBurn,
  combineSigmas,
  computeAutoScale,
  computeScaleBarSpec,
  extractTcaRelPosMeters,
  riskToColorHex,
  rtnToScene,
  secondaryPositionAtTau,
  type ScaleBarSpec,
} from "../../replay/encounterMath";
import type { EncounterFrameState } from "../../replay/geometry";
import {
  DEFAULT_ORBIT_INCLINATION_RAD,
  heroDebrisOrbitPosition,
  orbitPosition,
} from "../../replay/orbitMath";
import { SCENE_CONFIG } from "../../replay/sceneConfig";
import { ENCOUNTER_START_DAYS } from "../../replay/shots";
import type { CelestialBody, ReplayCDM, ReplayPayload } from "../../replay/types";
import { useReplayStore } from "../../replay/useReplayStore";
import { ScaleBar } from "../../scene/ScaleBar";
import { WebGLBoundary } from "../globe/WebGLBoundary";

const ReplayCanvasStage = lazy(() => import("./ReplayCanvasStage"));

interface ReplayStageProps {
  frame?: EncounterFrameState;
  compactHeightClass?: string;
}

const FALLBACK_CDM: ReplayCDM = {
  time_to_tca: 1.0,
  risk_log10: -10.0,
  miss_distance: 500,
  relative_speed: 12000,
  rel_pos: [420, 0, 270],
  rel_vel: [0, 12000, 0],
  sigma_primary: [20, 260, 35],
  sigma_secondary: [15, 200, 28],
  mahalanobis_distance: 3.0,
  max_risk_estimate: -9.5,
};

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

function projectEncounterPointToSvg(
  pt: readonly [number, number, number]
): [number, number] {
  // Map LVLH [X=R, Y=N, Z=T] onto 2D view centered at (380, 200)
  const pxPerUnit = 32;
  return [380 + pt[2] * pxPerUnit * 0.86 + pt[0] * pxPerUnit * 0.35, 200 - pt[0] * pxPerUnit * 0.78 - pt[1] * pxPerUnit * 0.42];
}

interface StaticReplayFallbackProps {
  payload: ReplayPayload | null;
  tDays: number;
  eventId: string;
  latestCdm: ReplayCDM | null;
  liveRiskLog10: number | null;
  body: CelestialBody;
  burnApproved: boolean;
  burnSizeScale: number;
  worldScale: number;
  allowAmbientMotion: boolean;
}

function StaticReplayFallback({
  payload,
  tDays,
  eventId,
  latestCdm,
  liveRiskLog10,
  body,
  burnApproved,
  burnSizeScale,
  worldScale,
  allowAmbientMotion,
}: StaticReplayFallbackProps) {
  const isEncounter = tDays <= ENCOUNTER_START_DAYS;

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

  if (isEncounter) {
    const activeCdm = latestCdm ?? payload?.cdms[payload.cdms.length - 1] ?? FALLBACK_CDM;
    const relPosTcaM = extractTcaRelPosMeters(activeCdm);
    const relPosRaw = rtnToScene(relPosTcaM);
    const relPosScene: [number, number, number] = [
      relPosRaw[0] * worldScale,
      relPosRaw[1] * worldScale,
      relPosRaw[2] * worldScale,
    ];
    const velRaw = rtnToScene(activeCdm.rel_vel);
    const vMag = Math.hypot(velRaw[0], velRaw[1], velRaw[2]) || 1;
    const velDir: [number, number, number] = [velRaw[0] / vMag, velRaw[1] / vMag, velRaw[2] / vMag];

    const pTauM = secondaryPositionAtTau(relPosTcaM, activeCdm.rel_vel, -tDays * 86400);
    const pTauRaw = rtnToScene(pTauM);
    const dX = (pTauRaw[0] - relPosRaw[0]) * worldScale;
    const dY = (pTauRaw[1] - relPosRaw[1]) * worldScale;
    const dZ = (pTauRaw[2] - relPosRaw[2]) * worldScale;
    const dMag = Math.hypot(dX, dY, dZ);
    const dirX = dMag > 1e-6 ? dX / dMag : -velDir[0];
    const dirY = dMag > 1e-6 ? dY / dMag : -velDir[1];
    const dirZ = dMag > 1e-6 ? dZ / dMag : -velDir[2];
    const signAlign = dirX * velDir[0] + dirY * velDir[1] + dirZ * velDir[2];
    const aX = signAlign >= 0 ? dirX : -dirX;
    const aY = signAlign >= 0 ? dirY : -dirY;
    const aZ = signAlign >= 0 ? dirZ : -dirZ;

    const approachScalar =
      tDays >= 0
        ? -5.4 * Math.pow(Math.min(1.4, tDays / ENCOUNTER_START_DAYS), 0.72)
        : 2.2 * Math.min(1, -tDays / 0.025);
    const secPosScene: [number, number, number] = [
      relPosScene[0] + aX * approachScalar,
      relPosScene[1] + aY * approachScalar,
      relPosScene[2] + aZ * approachScalar,
    ];

    const trackStart: [number, number, number] = [
      relPosScene[0] - velDir[0] * 5.2,
      relPosScene[1] - velDir[1] * 5.2,
      relPosScene[2] - velDir[2] * 5.2,
    ];
    const trackEnd: [number, number, number] = [
      relPosScene[0] + velDir[0] * 5.2,
      relPosScene[1] + velDir[1] * 5.2,
      relPosScene[2] + velDir[2] * 5.2,
    ];

    const isReviewPaused = Boolean(payload?.prediction.review_flag && !burnApproved);
    const ellipCdm =
      isReviewPaused && payload && payload.cdms[0] ? payload.cdms[0] : activeCdm;
    const sigM = combineSigmas(ellipCdm.sigma_primary, ellipCdm.sigma_secondary);
    const rxPx = Math.max(18, Math.min(160, 3 * sigM[1] * worldScale * 28));
    const ryPx = Math.max(14, Math.min(120, 3 * sigM[0] * worldScale * 28));

    const shouldBurn = Boolean(
      payload &&
        payload.prediction.decision === "MANOEUVRE" &&
        (!payload.prediction.review_flag || burnApproved)
    );
    const defaultOffsetKm = DEMO_CONFIG.default_burn_offset_km ?? 0.45;
    const burnRes = applyBurn(
      [relPosTcaM[0] / 1000, relPosTcaM[1] / 1000, relPosTcaM[2] / 1000],
      [activeCdm.rel_vel[0] / 1000, activeCdm.rel_vel[1] / 1000, activeCdm.rel_vel[2] / 1000],
      shouldBurn ? defaultOffsetKm * burnSizeScale : 0
    );
    const offRaw = rtnToScene(burnRes.primaryOffsetKm);
    const alteredEnd: [number, number, number] = [
      offRaw[0] * 1000 * worldScale,
      offRaw[1] * 1000 * worldScale,
      offRaw[2] * 1000 * worldScale,
    ];
    const cutoff = payload?.cutoff_days ?? 2.0;
    const burnP =
      shouldBurn && tDays < cutoff
        ? Math.max(0, Math.min(1, (cutoff - tDays) / Math.max(0.2, cutoff - 0.45)))
        : 0;
    const ramp = burnP * burnP * (3 - 2 * burnP);
    const primaryPos: [number, number, number] = [
      alteredEnd[0] * ramp,
      alteredEnd[1] * ramp,
      alteredEnd[2] * ramp,
    ];

    const [originX, originY] = projectEncounterPointToSvg([0, 0, 0]);
    const [primX, primY] = projectEncounterPointToSvg(primaryPos);
    const [tcaX, tcaY] = projectEncounterPointToSvg(relPosScene);
    const [secX, secY] = projectEncounterPointToSvg(secPosScene);
    const [t0X, t0Y] = projectEncounterPointToSvg(trackStart);
    const [t1X, t1Y] = projectEncounterPointToSvg(trackEnd);
    const [altX, altY] = projectEncounterPointToSvg(alteredEnd);

    const riskColor = isReviewPaused
      ? SCENE_CONFIG.COLORS.amber
      : riskToColorHex(activeCdm.risk_log10);
    const finalRisk = payload?.outcome?.final_log10 ?? payload?.prediction.final_log10 ?? -30;
    const impactBurstActive = tDays <= 0.08 && finalRisk >= -6;

    return (
      <div
        data-testid="replay-2d-fallback"
        className="flex h-full w-full items-center justify-center bg-[#05080F] p-4"
      >
        <svg
          viewBox="0 0 760 400"
          className="h-full max-h-[420px] w-full max-w-[760px]"
          role="img"
          aria-label="Schematic 2D LVLH encounter conjunction fallback"
        >
          {/* Faint LVLH grid crosshairs */}
          <line x1="60" y1="200" x2="700" y2="200" stroke="#1B2A44" strokeWidth="1" />
          <line x1="380" y1="30" x2="380" y2="370" stroke="#1B2A44" strokeWidth="1" />

          {/* Combined 3-sigma relative ellipsoid */}
          <ellipse
            cx={tcaX}
            cy={tcaY}
            rx={rxPx}
            ry={ryPx}
            fill={riskColor}
            fillOpacity="0.16"
            stroke={riskColor}
            strokeDasharray="6 4"
            strokeWidth="1.6"
            className={isReviewPaused && allowAmbientMotion ? "animate-pulse" : undefined}
          />

          {/* Straight secondary closing path p(tau) */}
          <line
            x1={t0X}
            y1={t0Y}
            x2={t1X}
            y2={t1Y}
            stroke={riskColor}
            strokeWidth="1.8"
            strokeOpacity="0.72"
          />

          {/* Dashed miss vector origin -> TCA relPos */}
          <line
            x1={originX}
            y1={originY}
            x2={tcaX}
            y2={tcaY}
            stroke={SCENE_CONFIG.COLORS.amber}
            strokeDasharray="5 4"
            strokeWidth="1.8"
          />

          {/* Burn ghost & evasive curve */}
          {shouldBurn && tDays <= cutoff && (
            <g>
              <line
                x1={originX - 42}
                y1={originY}
                x2={originX + 42}
                y2={originY}
                stroke={SCENE_CONFIG.COLORS.red}
                strokeDasharray="4 4"
                strokeWidth="1.4"
              />
              <line
                x1={originX}
                y1={originY}
                x2={altX}
                y2={altY}
                stroke={SCENE_CONFIG.COLORS.teal}
                strokeWidth="2"
              />
              <circle
                cx={originX}
                cy={originY}
                r="7"
                fill="none"
                stroke={SCENE_CONFIG.COLORS.red}
                strokeDasharray="2 2"
                strokeWidth="1.5"
              />
            </g>
          )}

          {/* High-risk impact burst at unburned origin near TCA */}
          {impactBurstActive && (
            <g>
              <circle
                cx={originX}
                cy={originY}
                r="16"
                fill={SCENE_CONFIG.COLORS.red}
                fillOpacity="0.45"
                stroke={SCENE_CONFIG.COLORS.amber}
                strokeWidth="1.8"
                className={allowAmbientMotion ? "animate-pulse" : undefined}
              />
            </g>
          )}

          {/* Primary spacecraft */}
          <circle cx={primX} cy={primY} r="7.5" fill={SCENE_CONFIG.COLORS.cyan} />

          {/* TCA ring + moving secondary dot */}
          <circle
            cx={tcaX}
            cy={tcaY}
            r="9"
            fill="none"
            stroke={SCENE_CONFIG.COLORS.amber}
            strokeWidth="1.5"
          />
          <circle cx={secX} cy={secY} r="6.5" fill={riskColor} />
        </svg>
      </div>
    );
  }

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

        <g opacity="0.45">
          <circle cx="92" cy="58" r="1.3" fill="#E2E8F0" />
          <circle cx="170" cy="312" r="1.1" fill="#22D3EE" />
          <circle cx="242" cy="74" r="1.4" fill="#CBD5E1" />
          <circle cx="534" cy="62" r="1.3" fill="#CBD5E1" />
          <circle cx="645" cy="148" r="1.2" fill="#22D3EE" />
          <circle cx="612" cy="336" r="1.4" fill="#E2E8F0" />
          <circle cx="118" cy="195" r="1.0" fill="#94A3B8" />
        </g>

        <polyline
          points={orbitRingPath}
          fill="none"
          stroke={SCENE_CONFIG.COLORS.cyan}
          strokeOpacity={isHighRisk ? "0.78" : "0.46"}
          strokeWidth={isHighRisk ? "2.1" : "1.5"}
          strokeDasharray="6 4"
        />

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

        <circle cx="380" cy="200" r={planetRadiusPx} fill="url(#og-fallback-planet)" />

        {body === "moon" && (
          <g opacity="0.35" fill="#334155">
            <circle cx="356" cy="176" r="10" />
            <circle cx="404" cy="214" r="13" />
            <circle cx="368" cy="226" r="7" />
          </g>
        )}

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
  const storeLoading = useReplayStore((s) => s.loading);
  const storeError = useReplayStore((s) => s.error);
  const eventId = useReplayStore((s) => s.eventId);
  const tDays = useReplayStore((s) => s.tDays);
  const mode = useReplayStore((s) => s.mode);
  const cameraShot = useReplayStore((s) => s.cameraShot);
  const freeOrbit = useReplayStore((s) => s.freeOrbit);
  const body = useReplayStore((s) => s.body);
  const playing = useReplayStore((s) => s.playing);
  const freezeHoldActive = useReplayStore((s) => s.freezeHoldActive);
  const tcaHoldActive = useReplayStore((s) => s.tcaHoldActive);
  const reviewHoldActive = useReplayStore((s) => s.reviewHoldActive);
  const liveMissKm = useReplayStore((s) => s.liveMissKm);
  const liveRiskLog10 = useReplayStore((s) => s.liveRiskLog10);
  const cdmIndex = useReplayStore((s) => s.cdmIndex);
  const burnApproved = useReplayStore((s) => s.burnApproved);
  const burnSizeScale = useReplayStore((s) => s.burnSizeScale);
  const burnState = useReplayStore((s) => s.burnState);
  const missBeforeKm = useReplayStore((s) => s.missBeforeKm);
  const missAfterKm = useReplayStore((s) => s.missAfterKm);
  const revealedOutcome = useReplayStore((s) => s.revealedOutcome);
  const stepClock = useReplayStore((s) => s.stepClock);
  const setLiveReadout = useReplayStore((s) => s.setLiveReadout);
  const revealFinalOutcome = useReplayStore((s) => s.revealFinalOutcome);

  const webglSupported = useMemo(() => isWebGLSupported(), []);
  const [webglLost, setWebglLost] = useState(false);
  const [preferSchematic, setPreferSchematic] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);
  const [tabHidden, setTabHidden] = useState(() =>
    typeof document !== "undefined" ? document.visibilityState === "hidden" : false
  );
  const [devFps, setDevFps] = useState<number>(60);
  const [sceneScaleBar, setSceneScaleBar] = useState<ScaleBarSpec | null>(null);

  const useWebGL3D = render3D && webglSupported && !webglLost && !preferSchematic;

  useEffect(() => {
    if (typeof document === "undefined") return;
    function onVisibilityChange() {
      setTabHidden(document.visibilityState === "hidden");
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const handleScaleBarChange = useCallback((spec: ScaleBarSpec) => {
    setSceneScaleBar(spec);
  }, []);

  // Reset cached 3D scale bar & WebGL readiness when switching events
  useEffect(() => {
    setSceneScaleBar(null);
  }, [eventId]);

  // Unified simulation clock ticker bounded cleanly to [7.0, MIN_TDAYS] via stepClock
  useEffect(() => {
    if (!playing || tabHidden) return;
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
  }, [playing, tabHidden, stepClock]);

  // Auto-reveal post-cutoff outcome when non-fragile playback reaches TCA (post-48h hidden pre-TCA)
  useEffect(() => {
    if (
      playing &&
      payload &&
      !revealedOutcome &&
      !payload.prediction.review_flag &&
      tDays <= 0.05
    ) {
      void revealFinalOutcome();
    }
  }, [playing, payload, revealedOutcome, tDays, revealFinalOutcome]);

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

  const includePostCdms = revealedOutcome || mode === "recording";

  const visibleCdmInfo = useMemo(() => {
    if (!payload) return { latestCdm: null, cdmIndex: -1 };
    const pool = includePostCdms
      ? [...payload.cdms, ...payload.post_cutoff_cdms]
      : payload.cdms;
    return resolveLatestVisibleCdm(pool, tDays);
  }, [payload, includePostCdms, tDays]);

  const fallbackScaleMetrics = useMemo(() => {
    if (!payload) {
      const ws = 0.003;
      return { worldScale: ws, spec: computeScaleBarSpec(ws) };
    }
    const defaultOffsetKm = DEMO_CONFIG.default_burn_offset_km ?? 0.45;
    const extraBurnMeters = defaultOffsetKm * burnSizeScale * 1000;
    const pool =
      payload.post_cutoff_cdms.length > 0
        ? [...payload.cdms, ...payload.post_cutoff_cdms]
        : payload.cdms;
    const ws = computeAutoScale(pool, extraBurnMeters);
    return { worldScale: ws, spec: computeScaleBarSpec(ws) };
  }, [payload, burnSizeScale]);

  const activeScaleBar = sceneScaleBar ?? fallbackScaleMetrics.spec;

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

  // Ensure 2D schematic fallback updates store CDM telemetry identically when 3D scenes are unmounted
  useEffect(() => {
    if (useWebGL3D) return;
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
      const sigmaKm: [number, number, number] | null = latest
        ? (() => {
            const sig = combineSigmas(latest.sigma_primary, latest.sigma_secondary);
            return [
              Number((sig[0] / 1000).toFixed(4)),
              Number((sig[1] / 1000).toFixed(4)),
              Number((sig[2] / 1000).toFixed(4)),
            ];
          })()
        : null;
      setLiveReadout(nextMissKm, nextRisk, visibleCdmInfo.cdmIndex, sigmaKm);
    }
  }, [useWebGL3D, eventId, visibleCdmInfo, setLiveReadout]);

  const showIllustrative = payload?.provenance.is_illustrative ?? false;
  const showSchematicRtn = payload?.provenance.rtn_mode === "reconstructed_from_miss_distance";

  const freezeDesaturate = freezeHoldActive
    ? 0.45
    : tDays <= 2.5 && tDays > ENCOUNTER_START_DAYS
      ? 0.45 * Math.max(0, Math.min(1, (2.5 - tDays) / 0.5))
      : 0;
  const saturateLevel = Number((1 - freezeDesaturate).toFixed(3));

  const isEncounterView = tDays <= ENCOUNTER_START_DAYS;
  const isHighRisk = liveRiskLog10 !== null && liveRiskLog10 >= -6;
  const missMetersText =
    liveMissKm !== null ? `${Math.round(liveMissKm * 1000)} m` : "Awaiting CDM";
  const missKmSubText =
    liveMissKm !== null
      ? `CDM #${Math.max(1, cdmIndex + 1)} · ${liveMissKm.toFixed(3)} km`
      : `Pre-arrival · T-${tDays.toFixed(1)} d`;
  const riskText =
    liveRiskLog10 !== null ? `${liveRiskLog10.toFixed(2)} log10` : "—";

  const finalRiskVal = payload?.outcome?.final_log10 ?? payload?.prediction.final_log10 ?? null;
  const impactBurstActive = tDays <= 0.08 && finalRiskVal !== null && finalRiskVal >= -6;
  const showBurnDeltaCallout =
    (burnState === "burning" || burnState === "completed") && missAfterKm !== null;
  const closestApproachMeters = Math.round(
    (showBurnDeltaCallout
      ? (missBeforeKm ?? liveMissKm ?? 0)
      : (liveMissKm ?? missBeforeKm ?? 0)) * 1000
  );

  const fallbackNode = (
    <StaticReplayFallback
      payload={payload}
      tDays={tDays}
      eventId={eventId}
      latestCdm={visibleCdmInfo.latestCdm}
      liveRiskLog10={liveRiskLog10}
      body={body}
      burnApproved={burnApproved}
      burnSizeScale={burnSizeScale}
      worldScale={fallbackScaleMetrics.worldScale}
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
        className="relative h-full w-full"
      >
        {(storeLoading || !payload) && !storeError && (
          <div
            data-testid="replay-loading-skeleton"
            role="status"
            aria-label="Loading orbital replay telemetry"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#05080F]/95 px-6 text-center"
          >
            <div className="h-14 w-14 animate-spin rounded-full border-2 border-[#1B2A44] border-t-[#22D3EE]" />
            <p className="font-sans text-sm font-semibold text-[#F1F5F9]">
              Loading conjunction geometry &amp; CDM sequence...
            </p>
            <p className="font-mono text-xs text-[#94A3B8]">
              Applying T-48h data firewall before initial orbital render
            </p>
          </div>
        )}

        {useWebGL3D ? (
          <WebGLBoundary fallback={fallbackNode}>
            <Suspense fallback={fallbackNode}>
              <ReplayCanvasStage
                liteMode={liteMode}
                allowAmbientMotion={allowAmbientMotion}
                motionReduced={motionReduced}
                paused={tabHidden}
                onScaleBarChange={handleScaleBarChange}
                onReady={() => setCanvasReady(true)}
                onContextLost={() => setWebglLost(true)}
              />
            </Suspense>
          </WebGLBoundary>
        ) : (
          fallbackNode
        )}

        {useWebGL3D && !canvasReady && !storeLoading && payload && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-end justify-center pb-14"
          >
            <span className="rounded-full border border-[#1B2A44] bg-[#0C1424]/90 px-3 py-1 font-mono text-xs text-[#22D3EE]">
              Initializing WebGL orbital viewport...
            </span>
          </div>
        )}
      </div>

      {/* Top-Left Camera Shot + Callouts Stack & Top-Right Real CDM Telemetry (Zero Collision Flex Bar) */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <span
              data-testid="replay-shot-badge"
              className="glass-overlay rounded-full border border-[#1B2A44] px-3 py-1 font-mono text-xs font-semibold uppercase tracking-wider text-[#22D3EE]"
            >
              {isEncounterView ? "Encounter View" : "Orbit View"} ·{" "}
              {freeOrbit ? "Free Orbit" : SHOT_LABEL[cameraShot] ?? cameraShot}
            </span>

            <button
              type="button"
              data-testid="replay-2d-toggle"
              onClick={() => setPreferSchematic((prev) => !prev)}
              className="glass-overlay min-h-[30px] rounded-full border border-[#1B2A44] px-2.5 py-1 text-xs font-medium text-[#CBD5E1] transition hover:border-[#22D3EE]/60 hover:text-white"
            >
              {useWebGL3D ? "2D Schematic" : webglSupported && !webglLost ? "3D View" : "2D Schematic Fallback"}
            </button>
          </div>

          {freezeHoldActive && (
            <div
              data-testid="replay-freeze-banner"
              role="status"
              className="rounded-full border border-[#F2A93B]/80 bg-[#05080F]/90 px-3.5 py-1 font-mono text-xs font-bold tracking-wider text-[#F2A93B] shadow-lg"
            >
              T-48 h · DATA FROZEN
            </div>
          )}

          {reviewHoldActive && (
            <div
              data-testid="replay-review-badge-stage"
              role="status"
              className={`rounded-full border border-[#F2A93B]/85 bg-[#05080F]/92 px-3.5 py-1 font-mono text-[11px] font-bold tracking-wider text-[#F2A93B] shadow-lg ${
                allowAmbientMotion ? "animate-pulse" : ""
              }`}
            >
              REVIEW · HUMAN VERIFICATION REQUIRED
            </div>
          )}

          {(tcaHoldActive || tDays <= 0.005) && (
            <div
              data-testid="replay-tca-callout"
              role="status"
              className="glass-overlay rounded-xl border border-[#22D3EE]/60 bg-[#05080F]/90 px-3.5 py-1.5 text-left font-mono text-xs shadow-xl"
            >
              <div className="font-bold text-[#F1F5F9]">
                Closest approach: {closestApproachMeters} m
              </div>
              {showBurnDeltaCallout && (
                <div className="mt-0.5 text-[11px] font-semibold text-[#2BB3A8]">
                  After burn (Illustrative): {Math.round(missAfterKm * 1000)} m
                </div>
              )}
            </div>
          )}

          {impactBurstActive && finalRiskVal !== null && (
            <div
              data-testid="replay-impact-badge"
              role="status"
              className="rounded-xl border border-[#E5533D]/85 bg-[#05080F]/92 px-3 py-1 font-mono text-[11px] font-bold text-[#F87171] shadow-lg"
            >
              Without action: high-risk conjunction (log10 risk {finalRiskVal.toFixed(2)})
            </div>
          )}
        </div>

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

      {/* Bottom-Left ScaleBar (Encounter) or Honesty Provenance Chips (Orbit) */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-end gap-2">
        {isEncounterView ? (
          <ScaleBar
            scaleBarLabel={activeScaleBar.label}
            scaleBarWidthPx={activeScaleBar.widthPx}
            isEncounter
          />
        ) : (
          <span className="glass-overlay rounded-full border border-[#1B2A44] px-2.5 py-1 font-mono text-[10px] text-[#CBD5E1]">
            Scaled for visibility
          </span>
        )}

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
