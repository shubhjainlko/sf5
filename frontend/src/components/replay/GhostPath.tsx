import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { SatelliteModel } from "./SatelliteModel";

interface GhostPathProps {
  visible: boolean;
  burnOffsetUnits: [number, number, number];
  ghostPos: [number, number, number];
  impactRiskActive: boolean;
  allowAmbientMotion: boolean;
}

export function GhostPath({
  visible,
  burnOffsetUnits,
  ghostPos,
  impactRiskActive,
  allowAmbientMotion,
}: GhostPathProps) {
  const burstRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  const { evadeGeom, ghostArcGeom } = useMemo(() => {
    const evadeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.2, -0.05, -0.9),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(
        burnOffsetUnits[0] * 0.55,
        burnOffsetUnits[1] * 0.55,
        burnOffsetUnits[2] * 0.55
      ),
      new THREE.Vector3(burnOffsetUnits[0], burnOffsetUnits[1], burnOffsetUnits[2]),
    ]);

    const ghostCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.2, -0.05, -0.9),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(ghostPos[0] + 0.15, ghostPos[1], ghostPos[2] + 0.65),
    ]);

    return {
      evadeGeom: new THREE.TubeGeometry(evadeCurve, 28, 0.012, 8, false),
      ghostArcGeom: new THREE.TubeGeometry(ghostCurve, 20, 0.01, 8, false),
    };
  }, [burnOffsetUnits, ghostPos]);

  useEffect(() => {
    return () => {
      evadeGeom.dispose();
      ghostArcGeom.dispose();
    };
  }, [evadeGeom, ghostArcGeom]);

  useFrame((state) => {
    if (!impactRiskActive) return;
    const pulse = allowAmbientMotion
      ? 1 + Math.sin(state.clock.getElapsedTime() * 8) * 0.24
      : 1.05;
    if (burstRef.current) {
      burstRef.current.scale.setScalar(pulse);
    }
    if (ringRef.current) {
      ringRef.current.scale.setScalar(pulse * 1.35);
    }
  });

  if (!visible) {
    return null;
  }

  return (
    <group>
      {/* Safe altered trajectory tube */}
      <mesh geometry={evadeGeom}>
        <meshBasicMaterial color="#2BB3A8" transparent opacity={0.78} />
      </mesh>

      {/* Old unburned collision track */}
      <mesh geometry={ghostArcGeom}>
        <meshBasicMaterial color="#E5533D" transparent opacity={0.48} />
      </mesh>

      {/* Translucent phantom satellite continuing on the unperturbed trajectory */}
      <SatelliteModel position={ghostPos} isGhost ghostColor="#E5533D" scale={0.95} />

      {/* Red impact burst marking what would have happened without burn */}
      {impactRiskActive && (
        <group position={ghostPos}>
          <mesh ref={burstRef}>
            <sphereGeometry args={[0.24, 20, 20]} />
            <meshBasicMaterial
              color={[2.4, 0.45, 0.35]}
              toneMapped={false}
              transparent
              opacity={0.78}
            />
          </mesh>
          <mesh ref={ringRef} rotation={[Math.PI / 2.2, 0.2, 0]}>
            <torusGeometry args={[0.42, 0.018, 10, 48]} />
            <meshBasicMaterial color={[2.2, 0.55, 0.3]} toneMapped={false} transparent opacity={0.75} />
          </mesh>
        </group>
      )}
    </group>
  );
}
