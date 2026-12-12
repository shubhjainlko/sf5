import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { SCENE_CONFIG } from "../replay/sceneConfig";

export interface ImpactBurstProps {
  position: [number, number, number];
  active: boolean;
  liteMode: boolean;
  allowAmbientMotion: boolean;
}

const SPARK_COUNT = 72;

function hash01(index: number, seed: number): number {
  const val = Math.sin(index * 23.17 + seed * 67.43) * 43758.5453;
  return val - Math.floor(val);
}

export function ImpactBurst({
  position,
  active,
  liteMode,
  allowAmbientMotion,
}: ImpactBurstProps) {
  const coreRef = useRef<THREE.Mesh>(null);
  const shockRingRef = useRef<THREE.Mesh>(null);

  const activeRef = useRef(active);
  const allowMotionRef = useRef(allowAmbientMotion);

  activeRef.current = active;
  allowMotionRef.current = allowAmbientMotion;

  const {
    sparkGeo,
    sparkPosArr,
    sparkColArr,
    sparkDirs,
    sparkPhases,
    sparkMat,
    coreGeo,
    coreMat,
    ringGeo,
    ringMat,
  } = useMemo(() => {
    const sGeo = new THREE.BufferGeometry();
    const sPos = new Float32Array(SPARK_COUNT * 3);
    const sCol = new Float32Array(SPARK_COUNT * 3);
    const dirs = new Float32Array(SPARK_COUNT * 4);
    const phases = new Float32Array(SPARK_COUNT);

    for (let i = 0; i < SPARK_COUNT; i += 1) {
      const u = hash01(i, 1.9);
      const v = hash01(i, 4.3);
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const sinP = Math.sin(phi);

      dirs[i * 4] = sinP * Math.cos(theta);
      dirs[i * 4 + 1] = Math.cos(phi);
      dirs[i * 4 + 2] = sinP * Math.sin(theta);
      dirs[i * 4 + 3] = 0.65 + hash01(i, 8.7) * 0.75; // speed factor
      phases[i] = hash01(i, 12.1);
    }

    sGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    sGeo.setAttribute("color", new THREE.BufferAttribute(sCol, 3));

    const sMat = new THREE.PointsMaterial({
      size: liteMode ? 0.085 : 0.072,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: liteMode,
    });

    const cGeo = new THREE.SphereGeometry(0.22, 18, 16);
    const cMat = new THREE.MeshBasicMaterial({
      color: liteMode
        ? new THREE.Color(SCENE_CONFIG.COLORS.red)
        : new THREE.Color(2.4, 0.55, 0.35),
      toneMapped: liteMode,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const rGeo = new THREE.TorusGeometry(0.36, 0.022, 10, 48);
    const rMat = new THREE.MeshBasicMaterial({
      color: liteMode
        ? new THREE.Color(SCENE_CONFIG.COLORS.amber)
        : new THREE.Color(2.2, 0.68, 0.32),
      toneMapped: liteMode,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    return {
      sparkGeo: sGeo,
      sparkPosArr: sPos,
      sparkColArr: sCol,
      sparkDirs: dirs,
      sparkPhases: phases,
      sparkMat: sMat,
      coreGeo: cGeo,
      coreMat: cMat,
      ringGeo: rGeo,
      ringMat: rMat,
    };
  }, [liteMode]);

  useEffect(() => {
    return () => {
      sparkGeo.dispose();
      sparkMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    };
  }, [sparkGeo, sparkMat, coreGeo, coreMat, ringGeo, ringMat]);

  useFrame((state) => {
    if (!activeRef.current) return;

    const elapsed = allowMotionRef.current ? state.clock.getElapsedTime() : 0.45;
    const cycle = allowMotionRef.current ? (elapsed * 0.95) % 1 : 0.42;

    if (coreRef.current) {
      const corePulse = allowMotionRef.current ? 1 + Math.sin(elapsed * 8.5) * 0.26 : 1.08;
      coreRef.current.scale.setScalar(corePulse);
      coreMat.opacity = allowMotionRef.current
        ? 0.68 + 0.26 * Math.sin(elapsed * 8.5)
        : 0.82;
    }

    if (shockRingRef.current) {
      const ringScale = 0.85 + cycle * 2.15;
      shockRingRef.current.scale.setScalar(ringScale);
      ringMat.opacity = (1 - cycle) * 0.86;
    }

    for (let i = 0; i < SPARK_COUNT; i += 1) {
      const dx = sparkDirs[i * 4] ?? 0;
      const dy = sparkDirs[i * 4 + 1] ?? 1;
      const dz = sparkDirs[i * 4 + 2] ?? 0;
      const speed = sparkDirs[i * 4 + 3] ?? 1;
      const phaseSeed = sparkPhases[i] ?? 0;

      const phase = allowMotionRef.current
        ? (cycle + phaseSeed * 0.35) % 1
        : 0.35 + phaseSeed * 0.4;
      const dist = phase * 1.35 * speed;
      const idx = i * 3;

      sparkPosArr[idx] = dx * dist;
      sparkPosArr[idx + 1] = dy * dist;
      sparkPosArr[idx + 2] = dz * dist;

      const fade = 1 - phase;
      sparkColArr[idx] = 0.95 * fade + 0.15;
      sparkColArr[idx + 1] = 0.38 * fade + 0.08;
      sparkColArr[idx + 2] = 0.18 * fade;
    }

    const posAttr = sparkGeo.getAttribute("position");
    const colAttr = sparkGeo.getAttribute("color");
    if (posAttr instanceof THREE.BufferAttribute) {
      posAttr.needsUpdate = true;
    }
    if (colAttr instanceof THREE.BufferAttribute) {
      colAttr.needsUpdate = true;
    }
  });

  if (!active) {
    return null;
  }

  return (
    <group position={position}>
      {/* Hot core flash */}
      <mesh ref={coreRef} geometry={coreGeo} material={coreMat} dispose={null} />

      {/* Expanding shockwave torus ring */}
      <mesh
        ref={shockRingRef}
        rotation={[Math.PI / 2.2, 0.25, 0]}
        geometry={ringGeo}
        material={ringMat}
        dispose={null}
      />

      {/* 72 pooled radial spark particles */}
      <points geometry={sparkGeo} material={sparkMat} frustumCulled={false} dispose={null} />
    </group>
  );
}
