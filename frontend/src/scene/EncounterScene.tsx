import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { DEMO_CONFIG } from "../replay/adapter";
import {
  applyBurn,
  combineSigmas,
  computeAutoScale,
  computeScaleBarSpec,
  ENCOUNTER_VIEW_RADIUS,
  extractTcaRelPosMeters,
  riskToColorHex,
  rtnToScene,
  secondaryPositionAtTau,
  type ScaleBarSpec,
} from "../replay/encounterMath";
import { SCENE_CONFIG } from "../replay/sceneConfig";
import { ENCOUNTER_START_DAYS } from "../replay/shots";
import type { ReplayCDM } from "../replay/types";
import { useReplayStore } from "../replay/useReplayStore";
import { BurnEffect } from "./BurnEffect";
import type { EncounterFramingState } from "./CameraDirector";
import { ClosingPath } from "./ClosingPath";
import { GhostPath } from "./GhostPath";
import { ImpactBurst } from "./ImpactBurst";
import { SatelliteModel } from "./SatelliteModel";
import { UncertaintyEllipsoid } from "./UncertaintyEllipsoid";

export interface EncounterSceneProps {
  opacity?: number;
  liteMode: boolean;
  allowAmbientMotion: boolean;
  motionReduced: boolean;
  framingRef?: React.RefObject<EncounterFramingState>;
  onScaleBarChange?: (spec: ScaleBarSpec) => void;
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

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function computePrimaryForwardDir(
  relVelDirScene: readonly [number, number, number]
): [number, number, number] {
  const rx = -relVelDirScene[2];
  const rz = relVelDirScene[0];
  const len = Math.hypot(rx, rz);
  if (len > 0.15) {
    return [rx / len, 0, rz / len];
  }
  return [1, 0, 0];
}

export function EncounterScene({
  opacity = 1,
  liteMode,
  allowAmbientMotion,
  motionReduced,
  framingRef,
  onScaleBarChange,
}: EncounterSceneProps) {
  const payload = useReplayStore((s) => s.payload);
  const eventId = useReplayStore((s) => s.eventId);
  const tDays = useReplayStore((s) => s.tDays);
  const mode = useReplayStore((s) => s.mode);
  const burnApproved = useReplayStore((s) => s.burnApproved);
  const burnSizeScale = useReplayStore((s) => s.burnSizeScale);
  const revealedOutcome = useReplayStore((s) => s.revealedOutcome);
  const setLiveReadout = useReplayStore((s) => s.setLiveReadout);

  const clampedOpacity = Math.max(0, Math.min(1, opacity));

  const sortedPreCdms = useMemo<ReadonlyArray<ReplayCDM>>(() => {
    if (!payload) return [];
    return [...payload.cdms].sort((a, b) => b.time_to_tca - a.time_to_tca);
  }, [payload]);

  const includePostCdms = revealedOutcome || mode === "recording";

  const availablePoolDesc = useMemo<ReadonlyArray<ReplayCDM>>(() => {
    if (!payload) return [];
    const pool = includePostCdms
      ? [...payload.cdms, ...payload.post_cutoff_cdms]
      : [...payload.cdms];
    return pool.sort((a, b) => b.time_to_tca - a.time_to_tca);
  }, [payload, includePostCdms]);

  const { activeCdm, cdmIndex } = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < availablePoolDesc.length; i += 1) {
      const c = availablePoolDesc[i];
      if (c && c.time_to_tca >= tDays - 1e-6) {
        idx = i;
      }
    }
    const fallback =
      sortedPreCdms[sortedPreCdms.length - 1] ?? availablePoolDesc[0] ?? FALLBACK_CDM;
    if (idx >= 0) {
      return {
        activeCdm: availablePoolDesc[idx] ?? fallback,
        cdmIndex: idx,
      };
    }
    return {
      activeCdm: fallback,
      cdmIndex: Math.max(0, sortedPreCdms.length - 1),
    };
  }, [availablePoolDesc, sortedPreCdms, tDays]);

  const prevReadoutRef = useRef<{
    eventId: string;
    cdmIndex: number;
    missKm: number;
    risk: number;
  }>({
    eventId: "",
    cdmIndex: -1,
    missKm: -1,
    risk: -999,
  });

  // Update live readout (missKm, riskLog10, cdmIndex, sigmaKm) ONLY when changed
  useEffect(() => {
    const missKm = Number((activeCdm.miss_distance / 1000).toFixed(4));
    const risk = activeCdm.risk_log10;
    const prev = prevReadoutRef.current;

    if (
      prev.eventId !== eventId ||
      prev.cdmIndex !== cdmIndex ||
      prev.missKm !== missKm ||
      prev.risk !== risk
    ) {
      prevReadoutRef.current = { eventId, cdmIndex, missKm, risk };
      const combinedM = combineSigmas(activeCdm.sigma_primary, activeCdm.sigma_secondary);
      const sigmaKm: [number, number, number] = [
        Number((combinedM[0] / 1000).toFixed(4)),
        Number((combinedM[1] / 1000).toFixed(4)),
        Number((combinedM[2] / 1000).toFixed(4)),
      ];
      setLiveReadout(missKm, risk, cdmIndex, sigmaKm);
    }
  }, [eventId, activeCdm, cdmIndex, setLiveReadout]);

  const defaultOffsetKm = DEMO_CONFIG.default_burn_offset_km ?? 0.45;
  const extraBurnMeters = defaultOffsetKm * burnSizeScale * 1000;

  const worldScale = useMemo(() => {
    if (!payload) return 0.003;
    const scalePool =
      payload.post_cutoff_cdms.length > 0
        ? [...payload.cdms, ...payload.post_cutoff_cdms]
        : payload.cdms;
    return computeAutoScale(scalePool, extraBurnMeters);
  }, [payload, extraBurnMeters]);

  const scaleBarSpec = useMemo(() => computeScaleBarSpec(worldScale), [worldScale]);
  const prevScaleRef = useRef<{ label: string; widthPx: number }>({
    label: "",
    widthPx: -1,
  });

  useEffect(() => {
    if (!onScaleBarChange) return;
    if (
      prevScaleRef.current.label !== scaleBarSpec.label ||
      prevScaleRef.current.widthPx !== scaleBarSpec.widthPx
    ) {
      prevScaleRef.current = {
        label: scaleBarSpec.label,
        widthPx: scaleBarSpec.widthPx,
      };
      onScaleBarChange(scaleBarSpec);
    }
  }, [scaleBarSpec, onScaleBarChange]);

  const isReviewPaused = Boolean(payload?.prediction.review_flag && !burnApproved);
  const ellipsoidCdm =
    isReviewPaused && sortedPreCdms.length > 0
      ? (sortedPreCdms[0] ?? activeCdm)
      : activeCdm;

  const ellipsoidRadii = useMemo<[number, number, number]>(() => {
    const combinedM = combineSigmas(
      ellipsoidCdm.sigma_primary,
      ellipsoidCdm.sigma_secondary
    );
    return [
      Math.max(0.08, 3 * combinedM[0] * worldScale),
      Math.max(0.08, 3 * combinedM[1] * worldScale),
      Math.max(0.08, 3 * combinedM[2] * worldScale),
    ];
  }, [ellipsoidCdm, worldScale]);

  const riskColor = riskToColorHex(activeCdm.risk_log10);

  const encounterGeometry = useMemo(() => {
    const relPosTcaM = extractTcaRelPosMeters(activeCdm);
    const relPosSceneRaw = rtnToScene(relPosTcaM);
    const relPosScene: [number, number, number] = [
      relPosSceneRaw[0] * worldScale,
      relPosSceneRaw[1] * worldScale,
      relPosSceneRaw[2] * worldScale,
    ];

    const velSceneRaw = rtnToScene(activeCdm.rel_vel);
    const vMag = Math.hypot(velSceneRaw[0], velSceneRaw[1], velSceneRaw[2]) || 1;
    const relVelDir: [number, number, number] = [
      velSceneRaw[0] / vMag,
      velSceneRaw[1] / vMag,
      velSceneRaw[2] / vMag,
    ];

    // Exact physical p(tau) = relPosTca + relVel * tauSec, clamped along p(tau) direction for LVLH readability
    const tauSec = -tDays * 86400;
    const pTauM = secondaryPositionAtTau(relPosTcaM, activeCdm.rel_vel, tauSec);
    const pTauSceneRaw = rtnToScene(pTauM);
    const deltaX = (pTauSceneRaw[0] - relPosSceneRaw[0]) * worldScale;
    const deltaY = (pTauSceneRaw[1] - relPosSceneRaw[1]) * worldScale;
    const deltaZ = (pTauSceneRaw[2] - relPosSceneRaw[2]) * worldScale;
    const deltaMag = Math.hypot(deltaX, deltaY, deltaZ);

    let approachScalar = 0;
    if (tDays >= 0) {
      approachScalar =
        -5.4 * Math.pow(Math.min(1.4, tDays / ENCOUNTER_START_DAYS), 0.72);
    } else {
      approachScalar = 2.2 * Math.min(1, -tDays / 0.025);
    }

    const dirX = deltaMag > 1e-6 ? deltaX / deltaMag : -relVelDir[0];
    const dirY = deltaMag > 1e-6 ? deltaY / deltaMag : -relVelDir[1];
    const dirZ = deltaMag > 1e-6 ? deltaZ / deltaMag : -relVelDir[2];
    const signedAlign =
      dirX * relVelDir[0] + dirY * relVelDir[1] + dirZ * relVelDir[2];
    const alignedX = signedAlign >= 0 ? dirX : -dirX;
    const alignedY = signedAlign >= 0 ? dirY : -dirY;
    const alignedZ = signedAlign >= 0 ? dirZ : -dirZ;

    const secondaryPos: [number, number, number] = [
      relPosScene[0] + alignedX * approachScalar,
      relPosScene[1] + alignedY * approachScalar,
      relPosScene[2] + alignedZ * approachScalar,
    ];

    // Data-driven burn trajectory computation
    const shouldBurn = Boolean(
      payload &&
        payload.prediction.decision === "MANOEUVRE" &&
        (!payload.prediction.review_flag || burnApproved)
    );

    const relPosKm: [number, number, number] = [
      relPosTcaM[0] / 1000,
      relPosTcaM[1] / 1000,
      relPosTcaM[2] / 1000,
    ];
    const relVelKmS: [number, number, number] = [
      activeCdm.rel_vel[0] / 1000,
      activeCdm.rel_vel[1] / 1000,
      activeCdm.rel_vel[2] / 1000,
    ];
    const burnOffsetKm = shouldBurn ? defaultOffsetKm * burnSizeScale : 0;
    const burnRes = applyBurn(relPosKm, relVelKmS, burnOffsetKm);
    const offsetSceneRaw = rtnToScene(burnRes.primaryOffsetKm);
    const alteredEndPos: [number, number, number] = [
      offsetSceneRaw[0] * 1000 * worldScale,
      offsetSceneRaw[1] * 1000 * worldScale,
      offsetSceneRaw[2] * 1000 * worldScale,
    ];

    const cutoff = payload?.cutoff_days ?? 2.0;
    const burnProgress =
      shouldBurn && tDays < cutoff
        ? clamp01((cutoff - tDays) / Math.max(0.2, cutoff - 0.45))
        : 0;
    const ramp = burnProgress * burnProgress * (3 - 2 * burnProgress);

    const primaryPos: [number, number, number] = [
      alteredEndPos[0] * ramp,
      alteredEndPos[1] * ramp,
      alteredEndPos[2] * ramp,
    ];

    const endMag = Math.hypot(alteredEndPos[0], alteredEndPos[1], alteredEndPos[2]);
    const burnDirScene: [number, number, number] =
      endMag > 1e-6
        ? [alteredEndPos[0] / endMag, alteredEndPos[1] / endMag, alteredEndPos[2] / endMag]
        : [1, 0, 0];

    const primaryForwardDir = computePrimaryForwardDir(relVelDir);

    return {
      relPosScene,
      relVelDir,
      secondaryPos,
      primaryPos,
      alteredEndPos,
      burnDirScene,
      primaryForwardDir,
      shouldBurn,
      cutoff,
    };
  }, [
    activeCdm,
    worldScale,
    tDays,
    payload,
    burnApproved,
    defaultOffsetKm,
    burnSizeScale,
  ]);

  // Share encounter framing vectors with CameraDirector without allocating
  useLayoutEffect(() => {
    const framing = framingRef?.current;
    if (!framing) return;
    framing.primaryPos[0] = encounterGeometry.primaryPos[0];
    framing.primaryPos[1] = encounterGeometry.primaryPos[1];
    framing.primaryPos[2] = encounterGeometry.primaryPos[2];

    framing.secondaryPos[0] = encounterGeometry.secondaryPos[0];
    framing.secondaryPos[1] = encounterGeometry.secondaryPos[1];
    framing.secondaryPos[2] = encounterGeometry.secondaryPos[2];

    framing.alteredEndPos[0] = encounterGeometry.alteredEndPos[0];
    framing.alteredEndPos[1] = encounterGeometry.alteredEndPos[1];
    framing.alteredEndPos[2] = encounterGeometry.alteredEndPos[2];

    framing.relVelDir[0] = encounterGeometry.relVelDir[0];
    framing.relVelDir[1] = encounterGeometry.relVelDir[1];
    framing.relVelDir[2] = encounterGeometry.relVelDir[2];
  }, [framingRef, encounterGeometry]);

  // Optional hard-body radius sphere (omitted completely when absent)
  const hbrRadius =
    payload && typeof payload.hard_body_radius === "number" && payload.hard_body_radius > 0
      ? Math.max(0.06, payload.hard_body_radius * worldScale)
      : null;

  const hbrGeo = useMemo(() => {
    if (hbrRadius === null) return null;
    return new THREE.SphereGeometry(hbrRadius, 16, 12);
  }, [hbrRadius]);

  const hbrMat = useMemo(() => {
    if (hbrRadius === null) return null;
    return new THREE.MeshBasicMaterial({
      color: SCENE_CONFIG.COLORS.cyan,
      wireframe: true,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
  }, [hbrRadius]);

  useEffect(() => {
    if (hbrMat) {
      hbrMat.opacity = 0.45 * clampedOpacity;
    }
  }, [hbrMat, clampedOpacity]);

  useEffect(() => {
    return () => {
      hbrGeo?.dispose();
    };
  }, [hbrGeo]);

  useEffect(() => {
    return () => {
      hbrMat?.dispose();
    };
  }, [hbrMat]);

  const gridObj = useMemo(() => {
    const grid = new THREE.GridHelper(ENCOUNTER_VIEW_RADIUS * 2, 18, "#1B2A44", "#0C182D");
    const mat = grid.material;
    if (!Array.isArray(mat)) {
      mat.transparent = true;
      mat.opacity = 0.45;
    }
    return grid;
  }, []);

  useEffect(() => {
    const mat = gridObj.material;
    if (!Array.isArray(mat)) {
      mat.opacity = 0.45 * clampedOpacity;
    }
  }, [gridObj, clampedOpacity]);

  useEffect(() => {
    return () => {
      gridObj.dispose();
    };
  }, [gridObj]);

  const burnActive =
    encounterGeometry.shouldBurn &&
    tDays <= encounterGeometry.cutoff &&
    tDays >= 0.35;
  const flashActive =
    encounterGeometry.shouldBurn &&
    tDays <= encounterGeometry.cutoff &&
    tDays >= encounterGeometry.cutoff - 0.35;
  const ghostVisible = encounterGeometry.shouldBurn && tDays <= encounterGeometry.cutoff;

  const finalRisk = payload?.outcome?.final_log10 ?? payload?.prediction.final_log10 ?? -30;
  const impactBurstActive = tDays <= 0.08 && finalRisk >= -6;

  return (
    <group
      name="encounter-scene-root"
      userData={{ opacity: clampedOpacity, worldScale, impactBurstActive }}
    >
      <ambientLight intensity={0.62 * clampedOpacity} color="#B8D4F5" />
      <directionalLight position={[7, 5, 6]} intensity={2.2 * clampedOpacity} color="#F8FAFC" />
      <pointLight
        position={[-6, -3, -5]}
        intensity={0.95 * clampedOpacity}
        color={SCENE_CONFIG.COLORS.cyan}
      />

      {/* LVLH local encounter reference plane */}
      <primitive object={gridObj} position={[0, -1.75, 0]} />

      {/* Primary spacecraft at origin (shifts smoothly along burn vector when burning) */}
      <SatelliteModel
        positionOverride={encounterGeometry.primaryPos}
        forwardDirOverride={encounterGeometry.primaryForwardDir}
        scale={0.95}
        opacity={clampedOpacity}
        allowAmbientMotion={allowAmbientMotion}
      />

      {/* Real Hard-Body Radius sphere rendered ONLY when supplied by dataset */}
      {hbrGeo && hbrMat && (
        <mesh
          position={encounterGeometry.primaryPos}
          geometry={hbrGeo}
          material={hbrMat}
          dispose={null}
        />
      )}

      {/* Combined 3-sigma relative uncertainty ellipsoid */}
      <UncertaintyEllipsoid
        position={encounterGeometry.relPosScene}
        radii={ellipsoidRadii}
        color={riskColor}
        pulseKey={cdmIndex}
        opacity={0.2 * clampedOpacity}
        allowAmbientMotion={allowAmbientMotion}
        motionReduced={motionReduced}
        isReviewPulsing={isReviewPaused}
      />

      {/* Straight secondary closing trajectory p(tau), arrows, TCA ring & dashed miss vector */}
      <ClosingPath
        relPosScene={encounterGeometry.relPosScene}
        relVelDirScene={encounterGeometry.relVelDir}
        secondaryPosScene={encounterGeometry.secondaryPos}
        primaryPosScene={encounterGeometry.primaryPos}
        originPos={[0, 0, 0]}
        halfLengthUnits={ENCOUNTER_VIEW_RADIUS}
        riskColor={riskColor}
        showMissVector
        opacity={clampedOpacity}
      />

      {/* Thruster plume + ignition flash */}
      <BurnEffect
        position={encounterGeometry.primaryPos}
        burnDirScene={encounterGeometry.burnDirScene}
        active={burnActive}
        flashActive={flashActive}
        burnSizeScale={burnSizeScale}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
      />

      {/* Phantom unburned primary + evasive curve */}
      <GhostPath
        visible={ghostVisible}
        alteredEndPos={encounterGeometry.alteredEndPos}
        relVelDirScene={encounterGeometry.relVelDir}
        allowAmbientMotion={allowAmbientMotion}
        opacity={clampedOpacity}
      />

      {/* High-risk conjunction burst at unburned origin near TCA */}
      <ImpactBurst
        position={[0, 0, 0]}
        active={impactBurstActive}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
      />
    </group>
  );
}
