import { useEffect, useMemo, useRef } from "react";
import { DEFAULT_ORBIT_INCLINATION_RAD, orbitPosition } from "../replay/orbitMath";
import { SCENE_CONFIG } from "../replay/sceneConfig";
import type { ReplayCDM } from "../replay/types";
import { useReplayStore } from "../replay/useReplayStore";
import { CameraDirector } from "./CameraDirector";
import { DebrisField } from "./DebrisField";
import { OrbitRing } from "./OrbitRing";
import { Planet } from "./Planet";
import { SatelliteModel } from "./SatelliteModel";
import { Starfield } from "./Starfield";

export interface OrbitSceneProps {
  liteMode: boolean;
  allowAmbientMotion: boolean;
  motionReduced: boolean;
}

export function findLatestVisibleCdm(
  sortedCdmsDesc: ReadonlyArray<ReplayCDM>,
  tDays: number
): { latestCdm: ReplayCDM | null; cdmIndex: number } {
  let cdmIndex = -1;
  for (let i = 0; i < sortedCdmsDesc.length; i += 1) {
    const item = sortedCdmsDesc[i];
    if (item && item.time_to_tca >= tDays - 1e-6) {
      cdmIndex = i;
    }
  }
  const latestCdm = cdmIndex >= 0 ? (sortedCdmsDesc[cdmIndex] ?? null) : null;
  return { latestCdm, cdmIndex };
}

export function OrbitScene({
  liteMode,
  allowAmbientMotion,
  motionReduced,
}: OrbitSceneProps) {
  const payload = useReplayStore((s) => s.payload);
  const eventId = useReplayStore((s) => s.eventId);
  const tDays = useReplayStore((s) => s.tDays);
  const body = useReplayStore((s) => s.body);
  const liveRiskLog10 = useReplayStore((s) => s.liveRiskLog10);
  const freezeHoldActive = useReplayStore((s) => s.freezeHoldActive);
  const setLiveReadout = useReplayStore((s) => s.setLiveReadout);

  const sortedCdms = useMemo<ReadonlyArray<ReplayCDM>>(() => {
    if (!payload) return [];
    return [...payload.cdms].sort((a, b) => b.time_to_tca - a.time_to_tca);
  }, [payload]);

  const { latestCdm, cdmIndex } = useMemo(
    () => findLatestVisibleCdm(sortedCdms, tDays),
    [sortedCdms, tDays]
  );

  const prevReadoutRef = useRef<{
    missKm: number | null;
    risk: number | null;
    cdmIndex: number;
    eventId: string;
  }>({
    missKm: null,
    risk: null,
    cdmIndex: -1,
    eventId: "",
  });

  // Update live telemetry in store ONLY when latest visible CDM changes
  useEffect(() => {
    const nextMissKm = latestCdm
      ? Number((latestCdm.miss_distance / 1000).toFixed(4))
      : null;
    const nextRisk = latestCdm ? latestCdm.risk_log10 : null;
    const prev = prevReadoutRef.current;

    if (
      prev.eventId !== eventId ||
      prev.cdmIndex !== cdmIndex ||
      prev.missKm !== nextMissKm ||
      prev.risk !== nextRisk
    ) {
      prevReadoutRef.current = {
        eventId,
        cdmIndex,
        missKm: nextMissKm,
        risk: nextRisk,
      };
      setLiveReadout(nextMissKm, nextRisk, cdmIndex);
    }
  }, [eventId, latestCdm, cdmIndex, setLiveReadout]);

  const satPosRef = useRef<[number, number, number]>([SCENE_CONFIG.ORBIT_RADIUS, 0, 0]);
  const satVelRef = useRef<[number, number, number]>([0, 0, 0]);

  useMemo(() => {
    orbitPosition(
      tDays,
      SCENE_CONFIG.ORBIT_RADIUS,
      DEFAULT_ORBIT_INCLINATION_RAD,
      0,
      satPosRef.current,
      satVelRef.current
    );
  }, [tDays]);

  const activeRisk = latestCdm ? latestCdm.risk_log10 : liveRiskLog10;
  const highRisk = activeRisk !== null && activeRisk >= -6;

  const freezeDesaturate = freezeHoldActive
    ? 0.45
    : tDays <= 2.5
      ? 0.45 * Math.max(0, Math.min(1, (2.5 - tDays) / 0.5))
      : 0;

  return (
    <group
      name="orbit-scene-root"
      userData={{ freezeHoldActive, desaturate: freezeDesaturate }}
    >
      <ambientLight
        intensity={freezeHoldActive ? 0.44 : 0.58}
        color={freezeHoldActive ? "#94A3B8" : "#B8D4F5"}
      />
      <directionalLight
        position={[18, 8, 14]}
        intensity={freezeHoldActive ? 1.85 : 2.35}
        color={freezeHoldActive ? "#E2E8F0" : "#F8FAFC"}
      />
      <pointLight
        position={[-14, -5, -12]}
        intensity={freezeHoldActive ? 0.55 : 0.9}
        color={SCENE_CONFIG.COLORS.cyan}
      />

      <Starfield liteMode={liteMode} allowAmbientMotion={allowAmbientMotion} />

      <Planet
        body={body}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
      />

      <OrbitRing
        highRisk={highRisk}
        inclinationRad={DEFAULT_ORBIT_INCLINATION_RAD}
      />

      <SatelliteModel
        tDays={tDays}
        allowAmbientMotion={allowAmbientMotion}
      />

      <DebrisField
        tDays={tDays}
        latestCdm={latestCdm}
        eventId={eventId}
        liveRiskLog10={liveRiskLog10}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
        satPosition={satPosRef.current}
      />

      <CameraDirector motionReduced={motionReduced} />
    </group>
  );
}
