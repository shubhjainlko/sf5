import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface SatelliteModelProps {
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
  isGhost?: boolean;
  ghostColor?: string;
}

export function SatelliteModel({
  position,
  rotation = [0, 0, 0],
  scale = 1,
  isGhost = false,
  ghostColor = "#E5533D",
}: SatelliteModelProps) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (groupRef.current && !isGhost) {
      groupRef.current.rotation.z = Math.sin(performance.now() * 0.0007) * 0.06;
    } else if (groupRef.current && isGhost) {
      groupRef.current.rotation.y += delta * 0.4;
    }
  });

  if (isGhost) {
    return (
      <group ref={groupRef} position={position} rotation={rotation} scale={scale}>
        <mesh>
          <boxGeometry args={[0.24, 0.18, 0.28]} />
          <meshBasicMaterial color={ghostColor} wireframe transparent opacity={0.62} />
        </mesh>
        <mesh position={[-0.44, 0, 0]}>
          <boxGeometry args={[0.52, 0.02, 0.16]} />
          <meshBasicMaterial color={ghostColor} wireframe transparent opacity={0.48} />
        </mesh>
        <mesh position={[0.44, 0, 0]}>
          <boxGeometry args={[0.52, 0.02, 0.16]} />
          <meshBasicMaterial color={ghostColor} wireframe transparent opacity={0.48} />
        </mesh>
      </group>
    );
  }

  return (
    <group ref={groupRef} position={position} rotation={rotation} scale={scale}>
      {/* Gold foil spacecraft bus */}
      <mesh>
        <boxGeometry args={[0.24, 0.18, 0.28]} />
        <meshStandardMaterial color="#D99B26" metalness={0.78} roughness={0.28} />
      </mesh>

      {/* Carbon instrument collar */}
      <mesh position={[0, 0, 0.16]}>
        <cylinderGeometry args={[0.08, 0.1, 0.08, 12]} />
        <meshStandardMaterial color="#CBD5E1" metalness={0.85} roughness={0.2} />
      </mesh>

      {/* Aft RCS thruster nozzle */}
      <mesh position={[0, 0, -0.18]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.065, 0.11, 14]} />
        <meshStandardMaterial color="#475569" metalness={0.8} roughness={0.35} />
      </mesh>

      {/* Solar wing connecting booms */}
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.015, 0.015, 1.38, 8]} />
        <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.25} />
      </mesh>

      {/* Port & starboard photovoltaic wings */}
      <mesh position={[-0.46, 0, 0]}>
        <boxGeometry args={[0.54, 0.018, 0.18]} />
        <meshStandardMaterial
          color="#0E4A82"
          emissive="#22D3EE"
          emissiveIntensity={0.28}
          metalness={0.55}
          roughness={0.22}
        />
      </mesh>
      <mesh position={[0.46, 0, 0]}>
        <boxGeometry args={[0.54, 0.018, 0.18]} />
        <meshStandardMaterial
          color="#0E4A82"
          emissive="#22D3EE"
          emissiveIntensity={0.28}
          metalness={0.55}
          roughness={0.22}
        />
      </mesh>
    </group>
  );
}
