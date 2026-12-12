import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface UncertaintyEllipsoidProps {
  position: [number, number, number];
  radii: [number, number, number];
  color: string;
  opacity?: number;
  visible?: boolean;
}

export function UncertaintyEllipsoid({
  position,
  radii,
  color,
  opacity = 0.2,
  visible = true,
}: UncertaintyEllipsoidProps) {
  const groupRef = useRef<THREE.Group>(null);
  // Map RTN [Radial, Transverse-Along-Track, Normal] -> LVLH scene axes [X=R, Y=N, Z=T]
  const currentRadii = useRef<THREE.Vector3>(new THREE.Vector3(radii[0], radii[2], radii[1]));

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const damp = 1 - Math.exp(-8 * Math.min(0.1, delta));
    currentRadii.current.x = THREE.MathUtils.lerp(currentRadii.current.x, radii[0], damp);
    currentRadii.current.y = THREE.MathUtils.lerp(currentRadii.current.y, radii[2], damp);
    currentRadii.current.z = THREE.MathUtils.lerp(currentRadii.current.z, radii[1], damp);
    groupRef.current.scale.copy(currentRadii.current);
  });

  if (!visible) {
    return null;
  }

  return (
    <group ref={groupRef} position={position}>
      {/* Soft inner covariance bubble */}
      <mesh>
        <sphereGeometry args={[1, 28, 20]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={opacity}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Meridian cage showing axis anisotropy as R/T/N sigmas shrink */}
      <mesh>
        <sphereGeometry args={[1.005, 16, 12]} />
        <meshBasicMaterial
          color={color}
          wireframe
          transparent
          opacity={Math.min(0.55, opacity + 0.16)}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
