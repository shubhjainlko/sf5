import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

export interface BurnEffectProps {
  position: [number, number, number];
  burnDirScene: [number, number, number];
  active: boolean;
  flashActive?: boolean;
  burnSizeScale: number;
  liteMode: boolean;
  allowAmbientMotion: boolean;
}

const FORWARD = new THREE.Vector3(0, 0, 1);

function hash01(index: number, seed: number): number {
  const val = Math.sin(index * 14.37 + seed * 53.91) * 43758.5453;
  return val - Math.floor(val);
}

export function BurnEffect({
  position,
  burnDirScene,
  active,
  flashActive = false,
  burnSizeScale,
  liteMode,
  allowAmbientMotion,
}: BurnEffectProps) {
  const groupRef = useRef<THREE.Group>(null);
  const coneRef = useRef<THREE.Mesh>(null);
  const flashMeshRef = useRef<THREE.Mesh>(null);

  const particleCount = liteMode ? 90 : 220;

  const dirVecRef = useRef(new THREE.Vector3(0, 0, 1));
  const quatRef = useRef(new THREE.Quaternion());

  const activeRef = useRef(active);
  const flashActiveRef = useRef(flashActive);
  const scaleRef = useRef(burnSizeScale);
  const allowMotionRef = useRef(allowAmbientMotion);

  activeRef.current = active;
  flashActiveRef.current = flashActive;
  scaleRef.current = burnSizeScale;
  allowMotionRef.current = allowAmbientMotion;

  const { geometry, positionsArr, colorsArr, seeds, pointsMat, coneGeo, coneMat, flashGeo, flashMat } =
    useMemo(() => {
      const geom = new THREE.BufferGeometry();
      const pos = new Float32Array(particleCount * 3);
      const col = new Float32Array(particleCount * 3);
      const seedArr = new Float32Array(particleCount * 4);

      for (let i = 0; i < particleCount; i += 1) {
        seedArr[i * 4] = hash01(i, 1.3); // phase offset
        seedArr[i * 4 + 1] = hash01(i, 3.7) * Math.PI * 2; // radial angle
        seedArr[i * 4 + 2] = 0.25 + hash01(i, 7.1) * 0.75; // radial spread factor
        seedArr[i * 4 + 3] = 0.75 + hash01(i, 11.9) * 0.55; // speed multiplier
      }

      geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geom.setAttribute("color", new THREE.BufferAttribute(col, 3));

      const pMat = new THREE.PointsMaterial({
        size: liteMode ? 0.085 : 0.068,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: liteMode,
      });

      const cGeo = new THREE.ConeGeometry(0.085, 0.36, 14);
      const cMat = new THREE.MeshBasicMaterial({
        color: liteMode ? new THREE.Color("#38BDF8") : new THREE.Color(0.35, 1.9, 2.3),
        toneMapped: liteMode,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const fGeo = new THREE.SphereGeometry(0.22, 16, 14);
      const fMat = new THREE.MeshBasicMaterial({
        color: liteMode ? new THREE.Color("#BAE6FD") : new THREE.Color(0.9, 2.4, 2.8),
        toneMapped: liteMode,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      return {
        geometry: geom,
        positionsArr: pos,
        colorsArr: col,
        seeds: seedArr,
        pointsMat: pMat,
        coneGeo: cGeo,
        coneMat: cMat,
        flashGeo: fGeo,
        flashMat: fMat,
      };
    }, [particleCount, liteMode]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      pointsMat.dispose();
      coneGeo.dispose();
      coneMat.dispose();
      flashGeo.dispose();
      flashMat.dispose();
    };
  }, [geometry, pointsMat, coneGeo, coneMat, flashGeo, flashMat]);

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    group.position.set(position[0], position[1], position[2]);
    const dir = dirVecRef.current.set(burnDirScene[0], burnDirScene[1], burnDirScene[2]);
    if (dir.lengthSq() > 1e-12) {
      dir.normalize();
      quatRef.current.setFromUnitVectors(FORWARD, dir);
      group.quaternion.copy(quatRef.current);
    } else {
      group.quaternion.identity();
    }
  }, [position, burnDirScene]);

  useFrame((state) => {
    if (!activeRef.current) return;

    const clampedScale = Math.max(0.4, Math.min(2.4, scaleRef.current));
    const plumeLength = 0.95 * clampedScale;
    const t = allowMotionRef.current ? state.clock.getElapsedTime() * 2.5 : 0.4;

    // Mutate pre-allocated Float32Arrays in-place (zero allocations)
    for (let i = 0; i < particleCount; i += 1) {
      const sPhase = seeds[i * 4] ?? 0;
      const angle = seeds[i * 4 + 1] ?? 0;
      const spreadFac = seeds[i * 4 + 2] ?? 0.5;
      const speedMul = seeds[i * 4 + 3] ?? 1;

      const phase = (sPhase + t * speedMul) % 1;
      const radial = (0.025 + phase * 0.16 * clampedScale) * spreadFac;
      const idx = i * 3;

      positionsArr[idx] = Math.cos(angle) * radial;
      positionsArr[idx + 1] = Math.sin(angle) * radial;
      // Exhaust shoots strictly along -Z (opposite burnDirScene)
      positionsArr[idx + 2] = -0.22 - phase * plumeLength;

      const fade = 1 - phase;
      colorsArr[idx] = 0.25 + fade * 0.75;
      colorsArr[idx + 1] = 0.72 * fade + 0.18;
      colorsArr[idx + 2] = 0.98 * fade + 0.22;
    }

    const posAttr = geometry.getAttribute("position");
    const colAttr = geometry.getAttribute("color");
    if (posAttr instanceof THREE.BufferAttribute) {
      posAttr.needsUpdate = true;
    }
    if (colAttr instanceof THREE.BufferAttribute) {
      colAttr.needsUpdate = true;
    }

    if (coneRef.current) {
      const flicker = allowMotionRef.current
        ? 0.92 + 0.16 * Math.sin(state.clock.getElapsedTime() * 26)
        : 1.0;
      coneRef.current.scale.set(
        0.7 + clampedScale * 0.3,
        clampedScale * flicker,
        0.7 + clampedScale * 0.3
      );
    }

    if (flashMeshRef.current) {
      const showFlash = flashActiveRef.current;
      flashMeshRef.current.visible = showFlash;
      if (showFlash) {
        const pulse = allowMotionRef.current
          ? 1 + 0.28 * Math.sin(state.clock.getElapsedTime() * 18)
          : 1.05;
        flashMeshRef.current.scale.setScalar(pulse * Math.max(0.8, clampedScale * 0.85));
      }
    }
  });

  if (!active) {
    return null;
  }

  return (
    <group ref={groupRef} position={position}>
      {/* Thruster cone pointing exhaust along -Z (-burnDirScene) */}
      <mesh
        ref={coneRef}
        position={[0, 0, -0.34]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={coneGeo}
        material={coneMat}
        dispose={null}
      />

      {/* Brief ignition / burn bloom flash */}
      <mesh
        ref={flashMeshRef}
        position={[0, 0, -0.24]}
        geometry={flashGeo}
        material={flashMat}
        visible={flashActive}
        dispose={null}
      />

      {/* Pooled additive exhaust particle plume */}
      <points geometry={geometry} material={pointsMat} frustumCulled={false} dispose={null} />
    </group>
  );
}
