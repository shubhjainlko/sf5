import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { EncounterFrameState } from "../../replay/geometry";
import type { CameraShot } from "../../replay/types";
import { ENCOUNTER_STAGE_OFFSET } from "./EncounterScene";

interface CameraDirectorProps {
  cameraShot: CameraShot;
  freeOrbit: boolean;
  frame: EncounterFrameState;
  motionReduced: boolean;
}

export function CameraDirector({
  cameraShot,
  freeOrbit,
  frame,
  motionReduced,
}: CameraDirectorProps) {
  const { camera } = useThree();
  const desiredPos = useMemo(() => new THREE.Vector3(), []);
  const desiredLook = useMemo(() => new THREE.Vector3(), []);
  const currentLook = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));

  const isEncounterShot = cameraShot === "encounter" || cameraShot === "aftermath";
  const controlsTarget: [number, number, number] = isEncounterShot
    ? [
        ENCOUNTER_STAGE_OFFSET[0] + frame.encounterPrimaryPos[0] * 0.4,
        ENCOUNTER_STAGE_OFFSET[1],
        ENCOUNTER_STAGE_OFFSET[2],
      ]
    : [0, 0, 0];

  useFrame((_, delta) => {
    if (freeOrbit) {
      return;
    }

    const [px, py, pz] = frame.orbitPrimaryPos;
    const [sx, sy, sz] = frame.orbitSecondaryPos;
    const [ex, ey, ez] = frame.encounterPrimaryPos;
    const [ox, oy, oz] = ENCOUNTER_STAGE_OFFSET;

    if (cameraShot === "establishing") {
      desiredPos.set(4.1, 2.25, 6.2);
      desiredLook.set(0, 0, 0);
    } else if (cameraShot === "tracking") {
      desiredPos.set(px * 1.45 + 1.1, py + 1.25, pz * 1.45 + 2.35);
      desiredLook.set(px * 0.55, py * 0.55, pz * 0.55);
    } else if (cameraShot === "freeze") {
      desiredPos.set((px + sx) * 0.72 - 1.35, (py + sy) * 0.5 + 1.5, (pz + sz) * 0.72 + 2.55);
      desiredLook.set((px + sx) * 0.45, (py + sy) * 0.45, (pz + sz) * 0.45);
    } else if (cameraShot === "encounter") {
      desiredPos.set(ox + ex * 0.35 + 2.5, oy + ey + 2.15, oz + ez * 0.35 + 5.1);
      desiredLook.set(ox + ex * 0.45, oy + ey, oz + ez * 0.45);
    } else {
      // "aftermath"
      desiredPos.set(ox + 3.7, oy + 1.85, oz + 4.35);
      desiredLook.set(ox + ex * 0.55, oy + 0.15, oz + 0.15);
    }

    const blend = motionReduced ? 1 : 1 - Math.exp(-4.6 * Math.min(0.1, delta));
    camera.position.lerp(desiredPos, blend);
    currentLook.current.lerp(desiredLook, blend);
    camera.lookAt(currentLook.current);
  });

  if (freeOrbit) {
    return (
      <OrbitControls
        target={controlsTarget}
        enableDamping={!motionReduced}
        minDistance={2.2}
        maxDistance={12}
      />
    );
  }

  return null;
}
