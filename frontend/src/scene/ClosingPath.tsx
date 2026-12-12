import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import { SCENE_CONFIG } from "../replay/sceneConfig";

export interface ClosingPathProps {
  relPosScene: [number, number, number];
  relVelDirScene: [number, number, number];
  secondaryPosScene: [number, number, number];
  primaryPosScene: [number, number, number];
  originPos?: [number, number, number];
  halfLengthUnits?: number;
  riskColor: string;
  showMissVector?: boolean;
  opacity?: number;
}

const INITIAL_LINE_POINTS: [[number, number, number], [number, number, number]] = [
  [0, 0, -1],
  [0, 0, 1],
];

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const DEFAULT_ORIGIN: [number, number, number] = [0, 0, 0];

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

export function ClosingPath({
  relPosScene,
  relVelDirScene,
  secondaryPosScene,
  primaryPosScene,
  originPos = DEFAULT_ORIGIN,
  halfLengthUnits = 5.5,
  riskColor,
  showMissVector = true,
  opacity = 1,
}: ClosingPathProps) {
  const trackLineRef = useRef<React.ComponentRef<typeof Line>>(null);
  const missLineRef = useRef<React.ComponentRef<typeof Line>>(null);
  const clearanceLineRef = useRef<React.ComponentRef<typeof Line>>(null);
  const dotGroupRef = useRef<THREE.Group>(null);
  const tcaRingRef = useRef<THREE.Mesh>(null);
  const arrow0Ref = useRef<THREE.Mesh>(null);
  const arrow1Ref = useRef<THREE.Mesh>(null);
  const arrow2Ref = useRef<THREE.Mesh>(null);

  const dirVecRef = useRef(new THREE.Vector3(0, 0, 1));
  const arrowQuatRef = useRef(new THREE.Quaternion());
  const ringQuatRef = useRef(new THREE.Quaternion());

  const secondaryPosRef = useRef(secondaryPosScene);
  secondaryPosRef.current = secondaryPosScene;

  useFrame(() => {
    if (dotGroupRef.current) {
      const sec = secondaryPosRef.current;
      dotGroupRef.current.position.set(sec[0], sec[1], sec[2]);
    }
  });

  const { coneGeo, dotGeo, dotHaloGeo, tcaRingGeo, arrowMat, dotMat, dotHaloMat, tcaRingMat } =
    useMemo(() => {
      const cGeo = new THREE.ConeGeometry(0.068, 0.21, 12);
      const dGeo = new THREE.SphereGeometry(0.09, 16, 12);
      const dhGeo = new THREE.SphereGeometry(0.19, 16, 12);
      const trGeo = new THREE.TorusGeometry(0.24, 0.014, 10, 40);

      const aMat = new THREE.MeshBasicMaterial({
        color: riskColor,
        transparent: true,
        opacity: 0.88 * opacity,
        depthWrite: false,
      });
      const dMat = new THREE.MeshBasicMaterial({
        color: riskColor,
        toneMapped: false,
        transparent: opacity < 0.999,
        opacity,
      });
      const dhMat = new THREE.MeshBasicMaterial({
        color: riskColor,
        transparent: true,
        opacity: 0.36 * opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const trMat = new THREE.MeshBasicMaterial({
        color: SCENE_CONFIG.COLORS.amber,
        transparent: true,
        opacity: 0.85 * opacity,
        depthWrite: false,
      });

      return {
        coneGeo: cGeo,
        dotGeo: dGeo,
        dotHaloGeo: dhGeo,
        tcaRingGeo: trGeo,
        arrowMat: aMat,
        dotMat: dMat,
        dotHaloMat: dhMat,
        tcaRingMat: trMat,
      };
    }, []);

  useEffect(() => {
    arrowMat.color.set(riskColor);
    arrowMat.opacity = 0.88 * opacity;
    dotMat.color.set(riskColor);
    dotMat.opacity = opacity;
    dotMat.transparent = opacity < 0.999;
    dotHaloMat.color.set(riskColor);
    dotHaloMat.opacity = 0.36 * opacity;
    tcaRingMat.opacity = 0.85 * opacity;
  }, [riskColor, opacity, arrowMat, dotMat, dotHaloMat, tcaRingMat]);

  useEffect(() => {
    return () => {
      coneGeo.dispose();
      dotGeo.dispose();
      dotHaloGeo.dispose();
      tcaRingGeo.dispose();
      arrowMat.dispose();
      dotMat.dispose();
      dotHaloMat.dispose();
      tcaRingMat.dispose();
    };
  }, [coneGeo, dotGeo, dotHaloGeo, tcaRingGeo, arrowMat, dotMat, dotHaloMat, tcaRingMat]);

  const primaryMovedFromOrigin =
    (primaryPosScene[0] - originPos[0]) * (primaryPosScene[0] - originPos[0]) +
      (primaryPosScene[1] - originPos[1]) * (primaryPosScene[1] - originPos[1]) +
      (primaryPosScene[2] - originPos[2]) * (primaryPosScene[2] - originPos[2]) >
    1e-4;

  useLayoutEffect(() => {
    const dir = dirVecRef.current.set(
      relVelDirScene[0],
      relVelDirScene[1],
      relVelDirScene[2]
    );
    if (dir.lengthSq() < 1e-12) {
      dir.set(0, 0, 1);
    } else {
      dir.normalize();
    }

    // Ensure straight track p(tau) extends cleanly through both relPosScene and secondaryPosScene
    const dxSec = secondaryPosScene[0] - relPosScene[0];
    const dySec = secondaryPosScene[1] - relPosScene[1];
    const dzSec = secondaryPosScene[2] - relPosScene[2];
    const secProj = dxSec * dir.x + dySec * dir.y + dzSec * dir.z;
    const minS = Math.min(-halfLengthUnits, secProj - 1.0);
    const maxS = Math.max(halfLengthUnits, secProj + 1.0);

    updateLineSegmentInPlace(
      trackLineRef.current,
      relPosScene[0] + dir.x * minS,
      relPosScene[1] + dir.y * minS,
      relPosScene[2] + dir.z * minS,
      relPosScene[0] + dir.x * maxS,
      relPosScene[1] + dir.y * maxS,
      relPosScene[2] + dir.z * maxS
    );

    if (showMissVector) {
      updateLineSegmentInPlace(
        missLineRef.current,
        originPos[0],
        originPos[1],
        originPos[2],
        relPosScene[0],
        relPosScene[1],
        relPosScene[2]
      );
    }

    if (primaryMovedFromOrigin) {
      updateLineSegmentInPlace(
        clearanceLineRef.current,
        primaryPosScene[0],
        primaryPosScene[1],
        primaryPosScene[2],
        relPosScene[0],
        relPosScene[1],
        relPosScene[2]
      );
    }

    if (dotGroupRef.current) {
      dotGroupRef.current.position.set(
        secondaryPosScene[0],
        secondaryPosScene[1],
        secondaryPosScene[2]
      );
    }

    ringQuatRef.current.setFromUnitVectors(Z_AXIS, dir);
    if (tcaRingRef.current) {
      tcaRingRef.current.position.set(relPosScene[0], relPosScene[1], relPosScene[2]);
      tcaRingRef.current.quaternion.copy(ringQuatRef.current);
    }

    arrowQuatRef.current.setFromUnitVectors(UP_AXIS, dir);
    const arrowOffsets: readonly [React.RefObject<THREE.Mesh>, number] = [
      arrow0Ref,
      -halfLengthUnits * 0.58,
    ];
    const arrowConfigs: ReadonlyArray<readonly [React.RefObject<THREE.Mesh>, number]> = [
      arrowOffsets,
      [arrow1Ref, -halfLengthUnits * 0.22],
      [arrow2Ref, halfLengthUnits * 0.42],
    ];
    for (const [ref, s] of arrowConfigs) {
      const mesh = ref.current;
      if (!mesh) continue;
      mesh.position.set(
        relPosScene[0] + dir.x * s,
        relPosScene[1] + dir.y * s,
        relPosScene[2] + dir.z * s
      );
      mesh.quaternion.copy(arrowQuatRef.current);
    }
  }, [
    relPosScene,
    relVelDirScene,
    secondaryPosScene,
    primaryPosScene,
    originPos,
    halfLengthUnits,
    showMissVector,
    primaryMovedFromOrigin,
  ]);

  return (
    <group>
      {/* Straight secondary trajectory p(tau) = relPos + relVel * tau */}
      <Line
        ref={trackLineRef}
        points={INITIAL_LINE_POINTS}
        color={riskColor}
        lineWidth={1.85}
        transparent
        opacity={0.72 * opacity}
        depthWrite={false}
        frustumCulled={false}
      />

      {/* Directional cone arrowheads along relVelDirScene */}
      <mesh ref={arrow0Ref} geometry={coneGeo} material={arrowMat} dispose={null} />
      <mesh ref={arrow1Ref} geometry={coneGeo} material={arrowMat} dispose={null} />
      <mesh ref={arrow2Ref} geometry={coneGeo} material={arrowMat} dispose={null} />

      {/* TCA closest-approach target ring perpendicular to velocity */}
      <mesh ref={tcaRingRef} geometry={tcaRingGeo} material={tcaRingMat} dispose={null} />

      {/* Glowing secondary debris position dot */}
      <group ref={dotGroupRef} position={secondaryPosScene}>
        <mesh geometry={dotGeo} material={dotMat} dispose={null} />
        <mesh geometry={dotHaloGeo} material={dotHaloMat} dispose={null} />
      </group>

      {/* Dashed miss vector from [0,0,0] (or originPos) to TCA relPosScene */}
      {showMissVector && (
        <Line
          ref={missLineRef}
          points={INITIAL_LINE_POINTS}
          color={SCENE_CONFIG.COLORS.amber}
          dashed
          dashSize={0.22}
          gapSize={0.14}
          lineWidth={1.9}
          transparent
          opacity={0.92 * opacity}
          depthWrite={false}
          frustumCulled={false}
        />
      )}

      {/* Subtle post-burn clearance line when primary moves away from origin */}
      {showMissVector && primaryMovedFromOrigin && (
        <Line
          ref={clearanceLineRef}
          points={INITIAL_LINE_POINTS}
          color={SCENE_CONFIG.COLORS.teal}
          dashed
          dashSize={0.18}
          gapSize={0.14}
          lineWidth={1.5}
          transparent
          opacity={0.68 * opacity}
          depthWrite={false}
          frustumCulled={false}
        />
      )}
    </group>
  );
}
