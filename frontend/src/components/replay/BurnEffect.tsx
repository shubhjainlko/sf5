import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface BurnEffectProps {
  position: [number, number, number];
  active: boolean;
  burnSizeScale: number;
  liteMode: boolean;
  allowAmbientMotion: boolean;
}

export function BurnEffect({
  position,
  active,
  burnSizeScale,
  liteMode,
  allowAmbientMotion,
}: BurnEffectProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const plumeCount = liteMode ? 18 : 64;

  const { geometry, seeds } = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const positions = new Float32Array(plumeCount * 3);
    const seedArr = new Float32Array(plumeCount * 3);
    for (let i = 0; i < plumeCount; i += 1) {
      const s0 = ((Math.sin(i * 14.37) * 43758.5453) % 1 + 1) % 1;
      const s1 = ((Math.sin(i * 53.91) * 19341.112) % 1 + 1) % 1;
      const s2 = ((Math.sin(i * 29.17) * 28411.713) % 1 + 1) % 1;
      seedArr[i * 3] = s0;
      seedArr[i * 3 + 1] = s1;
      seedArr[i * 3 + 2] = s2;
    }
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return { geometry: geom, seeds: seedArr };
  }, [plumeCount]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useFrame((state) => {
    if (!active || !pointsRef.current) return;
    const attr = geometry.getAttribute("position");
    if (!(attr instanceof THREE.BufferAttribute)) return;

    const t = allowAmbientMotion ? state.clock.getElapsedTime() * 2.4 : 0.45;
    const plumeLength = 0.72 * Math.max(0.4, Math.min(2.2, burnSizeScale));

    for (let i = 0; i < plumeCount; i += 1) {
      const phase = ((seeds[i * 3] ?? 0) + t) % 1;
      const spreadX = ((seeds[i * 3 + 1] ?? 0.5) - 0.5) * 0.14 * (0.3 + phase * 1.4);
      const spreadY = ((seeds[i * 3 + 2] ?? 0.5) - 0.5) * 0.14 * (0.3 + phase * 1.4);
      const backZ = -0.22 - phase * plumeLength;
      attr.setXYZ(i, spreadX, spreadY, backZ);
    }
    attr.needsUpdate = true;
  });

  if (!active) {
    return null;
  }

  return (
    <group position={position}>
      {/* Thruster emissive core triggering selective Bloom */}
      <mesh position={[0, 0, -0.26]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.075, 0.28 * Math.max(0.5, burnSizeScale), 12]} />
        <meshBasicMaterial color={[0.3, 1.9, 2.2]} toneMapped={false} transparent opacity={0.85} />
      </mesh>

      <points ref={pointsRef} geometry={geometry}>
        <pointsMaterial
          size={0.06}
          color="#38BDF8"
          transparent
          opacity={0.82}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </points>
    </group>
  );
}
