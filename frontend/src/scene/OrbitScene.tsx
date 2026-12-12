import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { combineSigmas } from "../replay/encounterMath";
import { DEFAULT_ORBIT_INCLINATION_RAD, orbitPosition } from "../replay/orbitMath";
import { SCENE_CONFIG } from "../replay/sceneConfig";
import { ENCOUNTER_START_DAYS } from "../replay/shots";
import type { ReplayCDM } from "../replay/types";
import { useReplayStore } from "../replay/useReplayStore";
import { DebrisField } from "./DebrisField";
import { OrbitRing } from "./OrbitRing";
import { Planet } from "./Planet";
import { SatelliteModel } from "./SatelliteModel";

export interface OrbitSceneProps {
  liteMode: boolean;
  allowAmbientMotion: boolean;
  motionReduced: boolean;
  opacity?: number;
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
  motionReduced: _motionReduced,
  opacity = 1,
}: OrbitSceneProps) {
  const payload = useReplayStore((s) => s.payload);
  const eventId = useReplayStore((s) => s.eventId);
  const tDays = useReplayStore((s) => s.tDays);
  const body = useReplayStore((s) => s.body);
  const liveRiskLog10 = useReplayStore((s) => s.liveRiskLog10);
  const freezeHoldActive = useReplayStore((s) => s.freezeHoldActive);
  const setLiveReadout = useReplayStore((s) => s.setLiveReadout);

  const clampedOpacity = Math.max(0, Math.min(1, opacity));
  const opacityRef = useRef(clampedOpacity);
  opacityRef.current = clampedOpacity;

  const orbitFadeGroupRef = useRef<THREE.Group>(null);
  const baseCyanColor = useMemo(() => new THREE.Color(SCENE_CONFIG.COLORS.cyan), []);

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

  // Update live telemetry in store ONLY when latest visible CDM changes while OrbitScene owns readout
  useEffect(() => {
    if (tDays <= ENCOUNTER_START_DAYS) return;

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
      const sigmaKm: [number, number, number] | null = latestCdm
        ? (() => {
            const sig = combineSigmas(latestCdm.sigma_primary, latestCdm.sigma_secondary);
            return [
              Number((sig[0] / 1000).toFixed(4)),
              Number((sig[1] / 1000).toFixed(4)),
              Number((sig[2] / 1000).toFixed(4)),
            ];
          })()
        : null;
      setLiveReadout(nextMissKm, nextRisk, cdmIndex, sigmaKm);
    }
  }, [eventId, latestCdm, cdmIndex, tDays, setLiveReadout]);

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

  // Smoothly fade Planet & OrbitRing materials across Orbit <-> Encounter blend without per-frame allocs
  useFrame(() => {
    const fadeGroup = orbitFadeGroupRef.current;
    if (!fadeGroup) return;

    const op = opacityRef.current;
    const isFading = op < 0.999;

    fadeGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mat = obj.material;
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.transparent !== isFading) {
            mat.transparent = isFading;
            mat.depthWrite = !isFading;
            mat.needsUpdate = true;
          }
          mat.opacity = op;
        } else if (mat instanceof THREE.ShaderMaterial) {
          const uColor = mat.uniforms.uColor;
          if (uColor && uColor.value instanceof THREE.Color) {
            uColor.value.copy(baseCyanColor).multiplyScalar(op);
          } else if (mat.uniforms.linewidth && mat.uniforms.opacity) {
            mat.opacity = 0.72 * op;
          }
        } else if (mat instanceof THREE.MeshBasicMaterial) {
          // OrbitRing updates glowMat/outerHaloMat in its child useFrame before this runs
          mat.opacity *= op;
        }
      } else if (obj instanceof THREE.Sprite) {
        obj.material.opacity = 0.85 * op;
      }
    });
  });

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
      userData={{ freezeHoldActive, desaturate: freezeDesaturate, opacity: clampedOpacity }}
    >
      <ambientLight
        intensity={(freezeHoldActive ? 0.44 : 0.58) * clampedOpacity}
        color={freezeHoldActive ? "#94A3B8" : "#B8D4F5"}
      />
      <directionalLight
        position={[18, 8, 14]}
        intensity={(freezeHoldActive ? 1.85 : 2.35) * clampedOpacity}
        color={freezeHoldActive ? "#E2E8F0" : "#F8FAFC"}
      />
      <pointLight
        position={[-14, -5, -12]}
        intensity={(freezeHoldActive ? 0.55 : 0.9) * clampedOpacity}
        color={SCENE_CONFIG.COLORS.cyan}
      />

      <group ref={orbitFadeGroupRef}>
        <Planet
          body={body}
          liteMode={liteMode}
          allowAmbientMotion={allowAmbientMotion}
        />

        <OrbitRing
          highRisk={highRisk}
          inclinationRad={DEFAULT_ORBIT_INCLINATION_RAD}
        />
      </group>

      <SatelliteModel
        tDays={tDays}
        allowAmbientMotion={allowAmbientMotion}
        opacity={clampedOpacity}
      />

      <DebrisField
        tDays={tDays}
        latestCdm={latestCdm}
        eventId={eventId}
        liveRiskLog10={liveRiskLog10}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
        satPosition={satPosRef.current}
        opacity={clampedOpacity}
      />
    </group>
  );
}
