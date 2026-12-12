import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { SCENE_CONFIG } from "../replay/sceneConfig";

export interface UncertaintyEllipsoidProps {
  position: [number, number, number];
  radii: [number, number, number];
  color: string;
  pulseKey?: number;
  opacity?: number;
  allowAmbientMotion: boolean;
  motionReduced: boolean;
  isReviewPulsing?: boolean;
}

function safeRadius(value: number): number {
  return Number.isFinite(value) ? Math.max(0.03, value) : 0.08;
}

export function UncertaintyEllipsoid({
  position,
  radii,
  color,
  pulseKey,
  opacity = 0.2,
  allowAmbientMotion,
  motionReduced,
  isReviewPulsing = false,
}: UncertaintyEllipsoidProps) {
  const groupRef = useRef<THREE.Group>(null);
  const pulseRingOuterRef = useRef<THREE.Mesh>(null);
  const pulseRingInnerRef = useRef<THREE.Mesh>(null);

  // Map RTN [Radial, Transverse, Normal] -> LVLH scene [X=R, Y=N, Z=T]
  const currentPosRef = useRef(new THREE.Vector3(position[0], position[1], position[2]));
  const targetPosRef = useRef(new THREE.Vector3(position[0], position[1], position[2]));
  const currentRadiiRef = useRef(
    new THREE.Vector3(safeRadius(radii[0]), safeRadius(radii[2]), safeRadius(radii[1]))
  );
  const targetRadiiRef = useRef(
    new THREE.Vector3(safeRadius(radii[0]), safeRadius(radii[2]), safeRadius(radii[1]))
  );

  targetPosRef.current.set(position[0], position[1], position[2]);
  targetRadiiRef.current.set(
    safeRadius(radii[0]),
    safeRadius(radii[2]),
    safeRadius(radii[1])
  );

  const baseColorRef = useRef(new THREE.Color(color));
  const amberColorRef = useRef(new THREE.Color(SCENE_CONFIG.COLORS.amber));
  const workColorRef = useRef(new THREE.Color(color));

  const prevPulseKeyRef = useRef<number | undefined>(pulseKey);
  const pulseProgressRef = useRef<number>(1);
  const pulseActiveRef = useRef<boolean>(false);

  const allowMotionRef = useRef(allowAmbientMotion);
  const motionReducedRef = useRef(motionReduced);
  const isReviewRef = useRef(isReviewPulsing);
  const baseOpacityRef = useRef(opacity);

  allowMotionRef.current = allowAmbientMotion;
  motionReducedRef.current = motionReduced;
  isReviewRef.current = isReviewPulsing;
  baseOpacityRef.current = opacity;

  const { sphereGeo, wireGeo, pulseRingGeo, innerMat, wireMat, pulseMatOuter, pulseMatInner } =
    useMemo(() => {
      const sGeo = new THREE.SphereGeometry(1, 32, 22);
      const wGeo = new THREE.SphereGeometry(1.005, 16, 12);
      const rGeo = new THREE.TorusGeometry(1.0, 0.022, 10, 56);

      const iMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const wMat = new THREE.MeshBasicMaterial({
        color,
        wireframe: true,
        transparent: true,
        opacity: Math.min(0.6, opacity + 0.18),
        depthWrite: false,
      });

      const pMatOuter = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const pMatInner = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      return {
        sphereGeo: sGeo,
        wireGeo: wGeo,
        pulseRingGeo: rGeo,
        innerMat: iMat,
        wireMat: wMat,
        pulseMatOuter: pMatOuter,
        pulseMatInner: pMatInner,
      };
    }, []);

  useEffect(() => {
    baseColorRef.current.set(color);
    innerMat.color.copy(baseColorRef.current);
    wireMat.color.copy(baseColorRef.current);
    pulseMatOuter.color.copy(baseColorRef.current);
    pulseMatInner.color.copy(baseColorRef.current);
  }, [color, innerMat, wireMat, pulseMatOuter, pulseMatInner]);

  useEffect(() => {
    if (pulseKey !== undefined && pulseKey !== prevPulseKeyRef.current) {
      prevPulseKeyRef.current = pulseKey;
      if (allowAmbientMotion && !motionReduced) {
        pulseProgressRef.current = 0;
        pulseActiveRef.current = true;
      }
    }
  }, [pulseKey, allowAmbientMotion, motionReduced]);

  useLayoutEffect(() => {
    if (motionReduced && groupRef.current) {
      currentPosRef.current.copy(targetPosRef.current);
      currentRadiiRef.current.copy(targetRadiiRef.current);
      groupRef.current.position.copy(currentPosRef.current);
      groupRef.current.scale.copy(currentRadiiRef.current);
    }
  }, [motionReduced, position, radii]);

  useEffect(() => {
    return () => {
      sphereGeo.dispose();
      wireGeo.dispose();
      pulseRingGeo.dispose();
      innerMat.dispose();
      wireMat.dispose();
      pulseMatOuter.dispose();
      pulseMatInner.dispose();
    };
  }, [sphereGeo, wireGeo, pulseRingGeo, innerMat, wireMat, pulseMatOuter, pulseMatInner]);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    const dt = Math.min(0.1, Math.max(0.001, delta));
    if (motionReducedRef.current) {
      currentPosRef.current.copy(targetPosRef.current);
      currentRadiiRef.current.copy(targetRadiiRef.current);
    } else {
      // ~1.2s smooth damped settling (98.5% settled by ~1.1s)
      const damp = 1 - Math.exp(-3.8 * dt);
      currentPosRef.current.lerp(targetPosRef.current, damp);
      currentRadiiRef.current.lerp(targetRadiiRef.current, damp);
    }

    group.position.copy(currentPosRef.current);
    group.scale.copy(currentRadiiRef.current);

    // Review pulse amber modulation
    const baseOp = baseOpacityRef.current;
    if (isReviewRef.current) {
      const wave = allowMotionRef.current
        ? 0.5 + 0.5 * Math.sin(state.clock.getElapsedTime() * 4.5)
        : 0.7;
      workColorRef.current.lerpColors(
        baseColorRef.current,
        amberColorRef.current,
        0.55 + wave * 0.45
      );
      innerMat.color.copy(workColorRef.current);
      wireMat.color.copy(workColorRef.current);
      innerMat.opacity = baseOp * (0.9 + wave * 0.65);
      wireMat.opacity = Math.min(0.85, baseOp + 0.22 + wave * 0.28);
    } else {
      innerMat.color.copy(baseColorRef.current);
      wireMat.color.copy(baseColorRef.current);
      innerMat.opacity = baseOp;
      wireMat.opacity = Math.min(0.6, baseOp + 0.18);
    }

    // Concentric expanding ring pulse on new CDM arrival
    const outerMesh = pulseRingOuterRef.current;
    const innerMesh = pulseRingInnerRef.current;
    if (outerMesh && innerMesh) {
      if (pulseActiveRef.current && allowMotionRef.current && !motionReducedRef.current) {
        const nextP = pulseProgressRef.current + dt / 0.95;
        if (nextP >= 1) {
          pulseProgressRef.current = 1;
          pulseActiveRef.current = false;
          outerMesh.visible = false;
          innerMesh.visible = false;
        } else {
          pulseProgressRef.current = nextP;
          const easeOut = 1 - Math.pow(1 - nextP, 2);
          outerMesh.visible = true;
          outerMesh.scale.setScalar(1.0 + easeOut * 1.15);
          pulseMatOuter.opacity = (1 - nextP) * 0.72;

          const innerP = Math.max(0, Math.min(1, (nextP - 0.14) / 0.86));
          const innerEase = 1 - Math.pow(1 - innerP, 2);
          innerMesh.visible = nextP >= 0.14;
          innerMesh.scale.setScalar(1.0 + innerEase * 0.85);
          pulseMatInner.opacity = (1 - innerP) * 0.55;
        }
      } else {
        outerMesh.visible = false;
        innerMesh.visible = false;
      }
    }
  });

  return (
    <group ref={groupRef} position={position}>
      <mesh geometry={sphereGeo} material={innerMat} dispose={null} />
      <mesh geometry={wireGeo} material={wireMat} dispose={null} />
      <mesh
        ref={pulseRingOuterRef}
        rotation={[Math.PI / 2, 0, 0]}
        geometry={pulseRingGeo}
        material={pulseMatOuter}
        visible={false}
        dispose={null}
      />
      <mesh
        ref={pulseRingInnerRef}
        rotation={[Math.PI / 2, 0, 0]}
        geometry={pulseRingGeo}
        material={pulseMatInner}
        visible={false}
        dispose={null}
      />
    </group>
  );
}
