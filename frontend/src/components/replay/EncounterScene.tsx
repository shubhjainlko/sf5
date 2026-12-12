import { useMemo } from "react";
import { Line } from "@react-three/drei";
import type { EncounterFrameState } from "../../replay/geometry";
import { BurnEffect } from "./BurnEffect";
import { DebrisField } from "./DebrisField";
import { GhostPath } from "./GhostPath";
import { SatelliteModel } from "./SatelliteModel";
import { UncertaintyEllipsoid } from "./UncertaintyEllipsoid";

export const ENCOUNTER_STAGE_OFFSET: [number, number, number] = [14, 0, 0];

interface EncounterSceneProps {
  frame: EncounterFrameState;
  riskAccent: string;
  burnSizeScale: number;
  liteMode: boolean;
  allowAmbientMotion: boolean;
}

export function EncounterScene({
  frame,
  riskAccent,
  burnSizeScale,
  liteMode,
  allowAmbientMotion,
}: EncounterSceneProps) {
  // Predicted debris trajectory ray passing through encounterSecondaryPos toward closest approach
  const approachTrackPoints = useMemo<Array<[number, number, number]>>(() => {
    const [sx, sy, sz] = frame.encounterSecondaryPos;
    return [
      [sx - 2.2, sy - 0.15, sz - 3.6],
      [sx, sy, sz],
      [sx + 0.9, sy + 0.08, sz + 1.8],
    ];
  }, [frame.encounterSecondaryPos]);

  return (
    <group position={ENCOUNTER_STAGE_OFFSET}>
      {/* Faint LVLH orbital encounter reference grid */}
      <gridHelper args={[10, 20, "#1B2A44", "#0C182D"]} position={[0, -1.65, 0]} />

      {/* Predicted debris closing path */}
      <Line
        points={approachTrackPoints}
        color={riskAccent}
        lineWidth={1.8}
        transparent
        opacity={0.58}
      />

      {/* Dashed instantaneous miss-distance vector between primary and secondary */}
      <Line
        points={[frame.encounterPrimaryPos, frame.encounterSecondaryPos]}
        color="#F2A93B"
        dashed
        dashSize={0.18}
        gapSize={0.12}
        lineWidth={1.8}
        transparent
        opacity={0.9}
      />

      {/* Primary Satellite + Shrinking Covariance Ellipsoid */}
      <SatelliteModel position={frame.encounterPrimaryPos} scale={0.95} />
      <UncertaintyEllipsoid
        position={frame.encounterPrimaryPos}
        radii={frame.primaryEllipsoidRadii}
        color="#22D3EE"
        opacity={0.16}
      />

      {/* Thruster plume + Ghost "Without Action" path & collision burst */}
      <BurnEffect
        position={frame.encounterPrimaryPos}
        active={frame.burnActive}
        burnSizeScale={burnSizeScale}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
      />
      <GhostPath
        visible={frame.burnActive}
        burnOffsetUnits={frame.burnOffsetUnits}
        ghostPos={frame.encounterGhostPos}
        impactRiskActive={frame.impactRiskActive}
        allowAmbientMotion={allowAmbientMotion}
      />

      {/* Tumbling Secondary Debris + Shrinking Covariance Ellipsoid */}
      <DebrisField
        centerPosition={frame.encounterSecondaryPos}
        accentColor={riskAccent}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
        scale={0.92}
      />
      <UncertaintyEllipsoid
        position={frame.encounterSecondaryPos}
        radii={frame.secondaryEllipsoidRadii}
        color={riskAccent}
        opacity={0.2}
      />
    </group>
  );
}
