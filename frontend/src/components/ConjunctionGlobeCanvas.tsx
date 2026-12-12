import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { DecisionType } from "../types/api";

interface ConjunctionGlobeCanvasProps {
  decision: DecisionType;
  missDistanceMeters: number;
  allowAmbientMotion: boolean;
}

function buildArc(points: ReadonlyArray<readonly [number, number, number]>, radius = 0.016) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return { curve, geometry: new THREE.TubeGeometry(curve, 80, radius, 8, false) };
}

function GlobeStage({ decision, missDistanceMeters, allowAmbientMotion }: ConjunctionGlobeCanvasProps) {
  const groupRef = useRef<THREE.Group>(null);
  const satRef = useRef<THREE.Mesh>(null);
  const debrisRef = useRef<THREE.Mesh>(null);
  const reticleRef = useRef<THREE.Mesh>(null);

  const isAlert = decision === "MANOEUVRE";
  // Visual offset proportional to miss distance (capped for clarity)
  const sep = Math.min(0.45, Math.max(0.04, missDistanceMeters / 8000));

  const { satArc, debrisArc, equatorRing, convergencePoint } = useMemo(() => {
    const sat = buildArc([
      [-2.15, -0.45, 0.9],
      [-1.1, -0.1, 1.78],
      [0.15, 0.35, 1.92],
      [1.35, 0.72, 1.45],
      [2.1, 0.95, 0.1],
    ]);

    const deb = buildArc([
      [-1.55, 1.45, 1.15],
      [-0.35, 0.85, 1.85],
      [0.85, 0.56 + sep, 1.65],
      [1.92, 0.15 + sep, 0.65],
      [2.15, -0.45, -0.75],
    ]);

    const ring = new THREE.TorusGeometry(1.94, 0.008, 8, 120);
    const point = sat.curve.getPointAt(0.68);
    return { satArc: sat, debrisArc: deb, equatorRing: ring, convergencePoint: point };
  }, [sep]);

  useEffect(() => {
    return () => {
      satArc.geometry.dispose();
      debrisArc.geometry.dispose();
      equatorRing.dispose();
    };
  }, [satArc, debrisArc, equatorRing]);

  useFrame((state, delta) => {
    if (groupRef.current && allowAmbientMotion) {
      groupRef.current.rotation.y += delta * 0.08;
    }

    const cycle = allowAmbientMotion ? (state.clock.elapsedTime * 0.11) % 1 : 0.58;
    satRef.current?.position.copy(satArc.curve.getPointAt(cycle));
    debrisRef.current?.position.copy(debrisArc.curve.getPointAt(Math.min(0.98, cycle * 0.94 + 0.04)));

    if (reticleRef.current && allowAmbientMotion) {
      const s = 1 + Math.sin(state.clock.elapsedTime * 2.5) * 0.15;
      reticleRef.current.scale.set(s, s, s);
    }
  });

  return (
    <group ref={groupRef} rotation={[0.18, -0.3, 0]}>
      <mesh>
        <sphereGeometry args={[1.22, 48, 48]} />
        <meshStandardMaterial color="#0D2244" roughness={0.8} metalness={0.18} />
      </mesh>
      <mesh>
        <sphereGeometry args={[1.232, 22, 16]} />
        <meshBasicMaterial color="#5CC2F2" wireframe transparent opacity={0.18} />
      </mesh>
      <mesh>
        <sphereGeometry args={[1.31, 36, 36]} />
        <meshBasicMaterial color="#5CC2F2" side={THREE.BackSide} transparent opacity={0.12} />
      </mesh>
      <mesh geometry={equatorRing} rotation={[Math.PI / 2.25, 0.2, 0]}>
        <meshBasicMaterial color="#354C75" transparent opacity={0.45} />
      </mesh>
      <mesh geometry={satArc.geometry}>
        <meshBasicMaterial color="#2BB3A8" transparent opacity={0.95} />
      </mesh>
      <mesh geometry={debrisArc.geometry}>
        <meshBasicMaterial color={isAlert ? "#C8412D" : "#F2A93B"} transparent opacity={0.95} />
      </mesh>
      <mesh ref={satRef}>
        <sphereGeometry args={[0.055, 14, 14]} />
        <meshBasicMaterial color="#5CC2F2" />
      </mesh>
      <mesh ref={debrisRef}>
        <octahedronGeometry args={[0.06, 0]} />
        <meshBasicMaterial color={isAlert ? "#F27D6D" : "#F2A93B"} />
      </mesh>
      <mesh ref={reticleRef} position={[convergencePoint.x, convergencePoint.y, convergencePoint.z]}>
        <ringGeometry args={[0.11, 0.145, 28]} />
        <meshBasicMaterial
          color={isAlert ? "#C8412D" : "#2BB3A8"}
          side={THREE.DoubleSide}
          transparent
          opacity={0.9}
        />
      </mesh>
    </group>
  );
}

export default function ConjunctionGlobeCanvas(props: ConjunctionGlobeCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={props.allowAmbientMotion ? "always" : "demand"}
      camera={{ position: [0, 0.35, 4.45], fov: 42, near: 0.1, far: 100 }}
      gl={{ antialias: true, powerPreference: "high-performance", alpha: true }}
      aria-label="3D orbital close approach visualization for selected conjunction"
    >
      <color attach="background" args={["#0B1324"]} />
      <ambientLight intensity={0.6} color="#94A3B8" />
      <directionalLight position={[4, 3, 4]} intensity={2.0} color="#F8FAFC" />
      <GlobeStage {...props} />
    </Canvas>
  );
}
