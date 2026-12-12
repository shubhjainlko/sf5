import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface DebrisFieldProps {
  centerPosition: [number, number, number];
  accentColor: string;
  liteMode: boolean;
  allowAmbientMotion: boolean;
  scale?: number;
}

interface ShardSeed {
  offset: [number, number, number];
  scale: [number, number, number];
  spin: [number, number, number];
}

export function DebrisField({
  centerPosition,
  accentColor,
  liteMode,
  allowAmbientMotion,
  scale = 1,
}: DebrisFieldProps) {
  const coreRef = useRef<THREE.Mesh>(null);
  const instancedRef = useRef<THREE.InstancedMesh>(null);
  const shardCount = liteMode ? 24 : 96;

  const shardSeeds = useMemo<ShardSeed[]>(() => {
    const out: ShardSeed[] = [];
    for (let i = 0; i < shardCount; i += 1) {
      const a = ((Math.sin(i * 19.37) * 43758.5453) % 1 + 1) % 1;
      const b = ((Math.sin(i * 73.11) * 19341.7321) % 1 + 1) % 1;
      const c = ((Math.sin(i * 41.73) * 28411.1917) % 1 + 1) % 1;
      const theta = a * Math.PI * 2;
      const phi = Math.acos(2 * b - 1);
      const radius = 0.14 + c * 0.34;
      out.push({
        offset: [
          radius * Math.sin(phi) * Math.cos(theta),
          radius * Math.sin(phi) * Math.sin(theta),
          radius * Math.cos(phi),
        ],
        scale: [0.024 + a * 0.036, 0.02 + b * 0.03, 0.025 + c * 0.035],
        spin: [(a - 0.5) * 2.4, (b - 0.5) * 2.4, (c - 0.5) * 2.4],
      });
    }
    return out;
  }, [shardCount]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const fragmentGeo = useMemo(() => new THREE.DodecahedronGeometry(1, 0), []);

  useEffect(() => {
    return () => {
      fragmentGeo.dispose();
    };
  }, [fragmentGeo]);

  useFrame((state, delta) => {
    if (coreRef.current && allowAmbientMotion) {
      coreRef.current.rotation.x += delta * 0.8;
      coreRef.current.rotation.y += delta * 1.1;
    }

    const mesh = instancedRef.current;
    if (!mesh) return;
    const t = allowAmbientMotion ? state.clock.getElapsedTime() : 1.0;

    for (let i = 0; i < shardSeeds.length; i += 1) {
      const item = shardSeeds[i];
      if (!item) continue;
      dummy.position.set(item.offset[0], item.offset[1], item.offset[2]);
      dummy.rotation.set(item.spin[0] * t, item.spin[1] * t, item.spin[2] * t);
      dummy.scale.set(item.scale[0], item.scale[1], item.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group position={centerPosition} scale={scale}>
      {/* Jagged main fragment */}
      <mesh ref={coreRef}>
        <dodecahedronGeometry args={[0.11, 0]} />
        <meshStandardMaterial
          color="#94A3B8"
          emissive={accentColor}
          emissiveIntensity={0.95}
          metalness={0.65}
          roughness={0.42}
        />
      </mesh>

      {/* Instanced secondary micro-debris field */}
      <instancedMesh ref={instancedRef} args={[fragmentGeo, undefined, shardCount]}>
        <meshStandardMaterial
          color="#64748B"
          emissive={accentColor}
          emissiveIntensity={0.45}
          metalness={0.6}
          roughness={0.5}
        />
      </instancedMesh>
    </group>
  );
}
