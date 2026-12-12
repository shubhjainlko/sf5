import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import { SCENE_CONFIG } from "../replay/sceneConfig";
import { SatelliteModel } from "./SatelliteModel";

export interface GhostPathProps {
  visible: boolean;
  alteredEndPos: [number, number, number];
  relVelDirScene: [number, number, number];
  allowAmbientMotion: boolean;
  opacity?: number;
}

const INITIAL_LINE_POINTS: [[number, number, number], [number, number, number]] = [
  [0, 0, -1],
  [0, 0, 1],
];

function computePrimaryTrackDir(
  relVelDirScene: readonly [number, number, number]
): [number, number, number] {
  // Choose primary orbital track orthogonal in XZ to relative approach so unburned track stays visually clear
  const rx = -relVelDirScene[2];
  const rz = relVelDirScene[0];
  const len = Math.hypot(rx, rz);
  if (len > 0.15) {
    return [rx / len, 0, rz / len];
  }
  return [1, 0, 0];
}

function updateLineSegmentInPlace(
  lineObj: React.ComponentRef<typeof Line> | null,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number
): void {
  if (!lineObj) return;
  const startAttr = lineObj.geometry.getAttribute("instanceStart");
  if (startAttr instanceof THREE.InterleavedBufferAttribute) {
    const arr = startAttr.data.array;
    if (arr instanceof Float32Array && arr.length >= 6) {
      arr[0] = x0;
      arr[1] = y0;
      arr[2] = z0;
      arr[3] = x1;
      arr[4] = y1;
      arr[5] = z1;
      startAttr.data.needsUpdate = true;
      lineObj.geometry.computeBoundingBox();
      lineObj.geometry.computeBoundingSphere();
      lineObj.computeLineDistances();
    }
  }
}

export function GhostPath({
  visible,
  alteredEndPos,
  relVelDirScene,
  allowAmbientMotion,
  opacity = 1,
}: GhostPathProps) {
  const unburnedLineRef = useRef<React.ComponentRef<typeof Line>>(null);

  const ghostForwardDir = useMemo<[number, number, number]>(
    () => computePrimaryTrackDir(relVelDirScene),
    [relVelDirScene]
  );

  const evadeGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(
        alteredEndPos[0] * 0.42 + ghostForwardDir[0] * 0.28,
        alteredEndPos[1] * 0.42 + ghostForwardDir[1] * 0.28,
        alteredEndPos[2] * 0.42 + ghostForwardDir[2] * 0.28
      ),
      new THREE.Vector3(alteredEndPos[0], alteredEndPos[1], alteredEndPos[2]),
    ]);
    return new THREE.TubeGeometry(curve, 28, 0.018, 8, false);
  }, [alteredEndPos, ghostForwardDir]);

  const { evadeMat, markerGeo, markerMat } = useMemo(() => {
    const eMat = new THREE.MeshBasicMaterial({
      color: SCENE_CONFIG.COLORS.teal,
      transparent: true,
      opacity: 0.82 * opacity,
      depthWrite: false,
    });
    const mGeo = new THREE.SphereGeometry(0.055, 12, 10);
    const mMat = new THREE.MeshBasicMaterial({
      color: SCENE_CONFIG.COLORS.teal,
      transparent: true,
      opacity: 0.9 * opacity,
      depthWrite: false,
    });
    return { evadeMat: eMat, markerGeo: mGeo, markerMat: mMat };
  }, []);

  useEffect(() => {
    evadeMat.opacity = 0.82 * opacity;
    markerMat.opacity = 0.9 * opacity;
  }, [opacity, evadeMat, markerMat]);

  useEffect(() => {
    return () => {
      evadeGeo.dispose();
    };
  }, [evadeGeo]);

  useEffect(() => {
    return () => {
      evadeMat.dispose();
      markerGeo.dispose();
      markerMat.dispose();
    };
  }, [evadeMat, markerGeo, markerMat]);

  useLayoutEffect(() => {
    if (!visible) return;
    const span = 1.65;
    updateLineSegmentInPlace(
      unburnedLineRef.current,
      -ghostForwardDir[0] * span,
      -ghostForwardDir[1] * span,
      -ghostForwardDir[2] * span,
      ghostForwardDir[0] * span,
      ghostForwardDir[1] * span,
      ghostForwardDir[2] * span
    );
  }, [visible, ghostForwardDir]);

  if (!visible) {
    return null;
  }

  return (
    <group>
      {/* Dashed "without action" unburned primary track through [0,0,0] */}
      <Line
        ref={unburnedLineRef}
        points={INITIAL_LINE_POINTS}
        color={SCENE_CONFIG.COLORS.red}
        dashed
        dashSize={0.18}
        gapSize={0.12}
        lineWidth={1.75}
        transparent
        opacity={0.78 * opacity}
        depthWrite={false}
        frustumCulled={false}
      />

      {/* Translucent ghost satellite holding unperturbed position at [0,0,0] */}
      <SatelliteModel
        positionOverride={[0, 0, 0]}
        forwardDirOverride={ghostForwardDir}
        scale={0.95}
        isGhost
        ghostColor={SCENE_CONFIG.COLORS.red}
        opacity={opacity}
        allowAmbientMotion={allowAmbientMotion}
      />

      {/* Safe teal evasive trajectory [0,0,0] -> alteredEndPos */}
      <mesh geometry={evadeGeo} material={evadeMat} dispose={null} />
      <mesh
        position={alteredEndPos}
        geometry={markerGeo}
        material={markerMat}
        dispose={null}
      />
    </group>
  );
}
