import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import { SCENE_CONFIG } from "../replay/sceneConfig";

export interface OrbitRingProps {
  highRisk: boolean;
  inclinationRad?: number;
}

const DEFAULT_INCLINATION_RAD = 0.24;
const RING_SEGMENTS = 192;

export function OrbitRing({
  highRisk,
  inclinationRad = DEFAULT_INCLINATION_RAD,
}: OrbitRingProps) {
  const targetOpacityRef = useRef(highRisk ? 0.34 : 0.14);
  const currentOpacityRef = useRef(highRisk ? 0.34 : 0.14);
  targetOpacityRef.current = highRisk ? 0.34 : 0.14;

  const ringPoints = useMemo<Array<[number, number, number]>>(() => {
    const pts: Array<[number, number, number]> = [];
    const r = SCENE_CONFIG.ORBIT_RADIUS;
    const sinI = Math.sin(inclinationRad);
    const cosI = Math.cos(inclinationRad);
    for (let i = 0; i <= RING_SEGMENTS; i += 1) {
      const theta = (i / RING_SEGMENTS) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      pts.push([r * cosT, r * sinT * sinI, r * sinT * cosI]);
    }
    return pts;
  }, [inclinationRad]);

  const glowGeo = useMemo(
    () => new THREE.TorusGeometry(SCENE_CONFIG.ORBIT_RADIUS, 0.048, 12, RING_SEGMENTS),
    []
  );
  const outerHaloGeo = useMemo(
    () => new THREE.TorusGeometry(SCENE_CONFIG.ORBIT_RADIUS, 0.13, 12, RING_SEGMENTS),
    []
  );

  const glowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: SCENE_CONFIG.COLORS.cyan,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    []
  );

  const outerHaloMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: SCENE_CONFIG.COLORS.cyan,
        transparent: true,
        opacity: 0.06,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    []
  );

  useEffect(() => {
    return () => {
      glowGeo.dispose();
      outerHaloGeo.dispose();
      glowMat.dispose();
      outerHaloMat.dispose();
    };
  }, [glowGeo, outerHaloGeo, glowMat, outerHaloMat]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const alpha = 1 - Math.exp(-dt * 6);
    const next = THREE.MathUtils.lerp(
      currentOpacityRef.current,
      targetOpacityRef.current,
      alpha
    );
    currentOpacityRef.current = next;
    glowMat.opacity = next;
    outerHaloMat.opacity = next * 0.4;
  });

  // TorusGeometry defaults to the XY plane; rotating X by (pi/2 - inclinationRad)
  // aligns it with [r*cos(t), r*sin(t)*sin(i), r*sin(t)*cos(i)].
  const torusRotation: [number, number, number] = [Math.PI / 2 - inclinationRad, 0, 0];

  return (
    <group>
      <Line
        points={ringPoints}
        color={SCENE_CONFIG.COLORS.cyan}
        dashed
        dashSize={0.55}
        gapSize={0.32}
        lineWidth={1.35}
        transparent
        opacity={0.72}
        depthWrite={false}
      />

      <mesh
        rotation={torusRotation}
        geometry={glowGeo}
        material={glowMat}
        dispose={null}
      />
      <mesh
        rotation={torusRotation}
        geometry={outerHaloGeo}
        material={outerHaloMat}
        dispose={null}
      />
    </group>
  );
}
