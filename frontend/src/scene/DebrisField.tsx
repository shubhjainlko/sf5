import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import { hashEventSeed } from "../replay/geometry";
import { ORBIT_OMEGA_RAD_PER_DAY, heroDebrisOrbitPosition } from "../replay/orbitMath";
import { SCENE_CONFIG } from "../replay/sceneConfig";
import type { ReplayCDM } from "../replay/types";

export interface DebrisFieldProps {
  tDays: number;
  latestCdm: ReplayCDM | null;
  eventId: string;
  liveRiskLog10: number | null;
  liteMode: boolean;
  allowAmbientMotion: boolean;
  satPosition: readonly [number, number, number];
  opacity?: number;
}

interface BgFragmentSeed {
  readonly radius: number;
  readonly inclination: number;
  readonly theta0: number;
  readonly omegaMul: number;
  readonly scale: number;
  readonly rot0X: number;
  readonly rot0Y: number;
  readonly rot0Z: number;
  readonly spinX: number;
  readonly spinY: number;
  readonly spinZ: number;
}

const INITIAL_LINE_POINTS: [[number, number, number], [number, number, number]] = [
  [0, 0, 0],
  [0, 0, 1],
];

function hash01(index: number, seed: number): number {
  const val = Math.sin(index * 19.371 + seed * 73.119) * 43758.5453;
  return val - Math.floor(val);
}

function createJaggedFragmentGeometry(
  radius: number,
  variantSeed: number,
  axisScale: readonly [number, number, number]
): THREE.BufferGeometry {
  const geom = new THREE.IcosahedronGeometry(radius, 0);
  const posAttr = geom.getAttribute("position");

  if (posAttr instanceof THREE.BufferAttribute) {
    for (let i = 0; i < posAttr.count; i += 1) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);

      // Quantize coordinates so shared vertices displace identically (watertight mesh)
      const qx = Math.round(x * 1000);
      const qy = Math.round(y * 1000);
      const qz = Math.round(z * 1000);
      const h = hash01(qx * 0.13 + qy * 0.29 + qz * 0.53, variantSeed);
      const stretch = 0.72 + h * 0.56;

      posAttr.setXYZ(
        i,
        x * stretch * axisScale[0],
        y * stretch * axisScale[1],
        z * stretch * axisScale[2]
      );
    }
    posAttr.needsUpdate = true;
  }

  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

function buildRiskPulseRingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const center = 64;
    const radial = ctx.createRadialGradient(center, center, 16, center, center, 62);
    radial.addColorStop(0.0, "rgba(229, 83, 61, 0.0)");
    radial.addColorStop(0.48, "rgba(229, 83, 61, 0.08)");
    radial.addColorStop(0.66, "rgba(229, 83, 61, 0.85)");
    radial.addColorStop(0.78, "rgba(248, 113, 113, 0.95)");
    radial.addColorStop(0.88, "rgba(229, 83, 61, 0.22)");
    radial.addColorStop(1.0, "rgba(229, 83, 61, 0.0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, 128, 128);

    ctx.strokeStyle = "rgba(254, 202, 202, 0.95)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(center, center, 44, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function DebrisField({
  tDays,
  latestCdm,
  eventId,
  liveRiskLog10,
  liteMode,
  allowAmbientMotion,
  satPosition,
  opacity = 1,
}: DebrisFieldProps) {
  const heroGroupRef = useRef<THREE.Group>(null);
  const heroMeshRef = useRef<THREE.Mesh>(null);
  const riskSpriteRef = useRef<THREE.Sprite>(null);
  const connectorRef = useRef<React.ComponentRef<typeof Line>>(null);

  const instMesh0Ref = useRef<THREE.InstancedMesh>(null);
  const instMesh1Ref = useRef<THREE.InstancedMesh>(null);
  const instMesh2Ref = useRef<THREE.InstancedMesh>(null);

  // Sync latest props into refs so useFrame reads cleanly without closure staleness
  const tDaysRef = useRef(tDays);
  const latestCdmRef = useRef(latestCdm);
  const eventIdRef = useRef(eventId);
  const satPositionRef = useRef(satPosition);
  const allowMotionRef = useRef(allowAmbientMotion);
  const opacityRef = useRef(opacity);

  tDaysRef.current = tDays;
  latestCdmRef.current = latestCdm;
  eventIdRef.current = eventId;
  satPositionRef.current = satPosition;
  allowMotionRef.current = allowAmbientMotion;
  opacityRef.current = Math.max(0, Math.min(1, opacity));

  const activeRisk = latestCdm ? latestCdm.risk_log10 : liveRiskLog10;
  const isHighRisk = activeRisk !== null && activeRisk >= -6;
  const isHighRiskRef = useRef(isHighRisk);
  isHighRiskRef.current = isHighRisk;

  // Pre-allocated scratch structures (zero allocations in render/useFrame)
  const heroPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpMatRef = useRef(new THREE.Matrix4());
  const tmpVecRef = useRef(new THREE.Vector3());
  const tmpEulerRef = useRef(new THREE.Euler());

  const perVariantCount = liteMode ? 4 : 14;
  const totalBgCount = perVariantCount * 3;

  const bgSeeds = useMemo<ReadonlyArray<BgFragmentSeed>>(() => {
    const eventSeed = hashEventSeed(eventId);
    const out: BgFragmentSeed[] = [];
    for (let i = 0; i < totalBgCount; i += 1) {
      const u1 = hash01(i, eventSeed * 11.3 + 1.1);
      const u2 = hash01(i, eventSeed * 17.7 + 2.3);
      const u3 = hash01(i, eventSeed * 23.9 + 3.7);
      const u4 = hash01(i, eventSeed * 31.1 + 5.1);
      const u5 = hash01(i, eventSeed * 43.3 + 7.9);
      out.push({
        radius: Math.max(SCENE_CONFIG.PLANET_RADIUS + 2.2, 8.4 + u1 * 6.6),
        inclination: -0.58 + u2 * 1.16,
        theta0: u3 * Math.PI * 2,
        omegaMul: 0.52 + u4 * 0.92,
        scale: 0.72 + u5 * 0.78,
        rot0X: u2 * Math.PI * 2,
        rot0Y: u3 * Math.PI * 2,
        rot0Z: u4 * Math.PI * 2,
        spinX: (u1 - 0.5) * 2.8,
        spinY: (u4 - 0.5) * 2.8,
        spinZ: (u5 - 0.5) * 2.8,
      });
    }
    return out;
  }, [eventId, totalBgCount]);

  const bgSeedsRef = useRef(bgSeeds);
  bgSeedsRef.current = bgSeeds;

  const { heroGeometry, bgGeometries } = useMemo((): {
    heroGeometry: THREE.BufferGeometry;
    bgGeometries: readonly [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  } => {
    const hero = createJaggedFragmentGeometry(0.22, 4.7, [1.25, 0.88, 1.05]);
    const v0 = createJaggedFragmentGeometry(0.08, 1.3, [1.4, 0.75, 0.95]);
    const v1 = createJaggedFragmentGeometry(0.075, 2.9, [0.82, 1.35, 0.7]);
    const v2 = createJaggedFragmentGeometry(0.085, 5.1, [1.05, 0.9, 1.32]);
    return {
      heroGeometry: hero,
      bgGeometries: [v0, v1, v2],
    };
  }, []);

  const { heroMaterial, bgMaterial, ringTexture, ringMaterial } = useMemo(() => {
    const hMat = new THREE.MeshStandardMaterial({
      color: "#CBD5E1",
      emissive: SCENE_CONFIG.COLORS.amber,
      emissiveIntensity: 0.42,
      metalness: 0.62,
      roughness: 0.44,
      flatShading: true,
    });
    const bMat = new THREE.MeshStandardMaterial({
      color: "#94A3B8",
      emissive: "#475569",
      emissiveIntensity: 0.22,
      metalness: 0.58,
      roughness: 0.54,
      flatShading: true,
    });
    const rTex = buildRiskPulseRingTexture();
    const rMat = new THREE.SpriteMaterial({
      map: rTex,
      color: SCENE_CONFIG.COLORS.red,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return {
      heroMaterial: hMat,
      bgMaterial: bMat,
      ringTexture: rTex,
      ringMaterial: rMat,
    };
  }, []);

  useEffect(() => {
    heroMaterial.emissive.set(
      isHighRisk ? SCENE_CONFIG.COLORS.red : SCENE_CONFIG.COLORS.amber
    );
    heroMaterial.emissiveIntensity = isHighRisk ? 0.85 : 0.42;
  }, [heroMaterial, isHighRisk]);

  useEffect(() => {
    const clampedOp = Math.max(0, Math.min(1, opacity));
    const isFade = clampedOp < 0.999;
    heroMaterial.transparent = isFade;
    heroMaterial.opacity = clampedOp;
    heroMaterial.depthWrite = !isFade;
    bgMaterial.transparent = isFade;
    bgMaterial.opacity = clampedOp;
    bgMaterial.depthWrite = !isFade;
  }, [opacity, heroMaterial, bgMaterial]);

  useEffect(() => {
    return () => {
      heroGeometry.dispose();
      bgGeometries[0].dispose();
      bgGeometries[1].dispose();
      bgGeometries[2].dispose();
      heroMaterial.dispose();
      bgMaterial.dispose();
      ringTexture.dispose();
      ringMaterial.dispose();
    };
  }, [heroGeometry, bgGeometries, heroMaterial, bgMaterial, ringTexture, ringMaterial]);

  function syncScene(elapsedClockSec: number): void {
    const curT = tDaysRef.current;
    const curEventId = eventIdRef.current;
    const elapsedDays = SCENE_CONFIG.T0_DAYS - curT;
    const eventSeed = hashEventSeed(curEventId);

    // 1. Hero fragment position & deterministic tumble purely as function of tDays
    const hPos = heroDebrisOrbitPosition(
      latestCdmRef.current,
      curT,
      curEventId,
      heroPosRef.current
    );

    if (heroGroupRef.current) {
      heroGroupRef.current.position.set(hPos[0], hPos[1], hPos[2]);
    }
    if (heroMeshRef.current) {
      heroMeshRef.current.rotation.set(
        elapsedDays * 1.45 + eventSeed * 4.1,
        elapsedDays * 2.1 + eventSeed * 6.2,
        elapsedDays * 0.95 + eventSeed * 2.3
      );
    }

    // 2. Red pulsing ring sprite enabled cleanly ONLY when latest visible CDM has risk_log10 >= -6
    const sprite = riskSpriteRef.current;
    const op = opacityRef.current;
    if (sprite) {
      const highRiskActive = isHighRiskRef.current;
      sprite.visible = highRiskActive && op > 0.005;
      if (highRiskActive) {
        if (allowMotionRef.current) {
          const wave = Math.sin(elapsedClockSec * 4.2);
          const pulseScale = 1.2 + wave * 0.25;
          sprite.scale.set(pulseScale, pulseScale, 1);
          ringMaterial.opacity = (0.72 + wave * 0.22) * op;
        } else {
          sprite.scale.set(1.2, 1.2, 1);
          ringMaterial.opacity = 0.88 * op;
        }
      }
    }

    // 3. Background fragments updated in ONE single loop using ONE reused Matrix4 / Vector3 / Euler
    const meshes = [instMesh0Ref.current, instMesh1Ref.current, instMesh2Ref.current];
    const seeds = bgSeedsRef.current;
    const mat = tmpMatRef.current;
    const vec = tmpVecRef.current;
    const euler = tmpEulerRef.current;

    for (let i = 0; i < seeds.length; i += 1) {
      const item = seeds[i];
      const variantIdx = i % 3;
      const targetMesh = meshes[variantIdx];
      if (!item || !targetMesh) continue;

      const instanceIdx = Math.floor(i / 3);
      const theta = item.theta0 + elapsedDays * item.omegaMul * ORBIT_OMEGA_RAD_PER_DAY;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const sinI = Math.sin(item.inclination);
      const cosI = Math.cos(item.inclination);

      const px = item.radius * cosT;
      const py = item.radius * sinT * sinI;
      const pz = item.radius * sinT * cosI;

      euler.set(
        item.rot0X + elapsedDays * item.spinX,
        item.rot0Y + elapsedDays * item.spinY,
        item.rot0Z + elapsedDays * item.spinZ
      );
      mat.makeRotationFromEuler(euler);
      vec.set(item.scale, item.scale, item.scale);
      mat.scale(vec);
      vec.set(px, py, pz);
      mat.setPosition(vec);
      targetMesh.setMatrixAt(instanceIdx, mat);
    }

    for (let m = 0; m < meshes.length; m += 1) {
      const mesh = meshes[m];
      if (mesh) {
        mesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 4. Dashed connector line: satPosition -> heroPos updated in-place without reallocating geometry
    const lineObj = connectorRef.current;
    if (lineObj) {
      const satPos = satPositionRef.current;
      const sx = satPos[0];
      const sy = satPos[1];
      const sz = satPos[2];
      const hx = hPos[0];
      const hy = hPos[1];
      const hz = hPos[2];

      const startAttr = lineObj.geometry.getAttribute("instanceStart");
      if (startAttr instanceof THREE.InterleavedBufferAttribute) {
        const arr = startAttr.data.array;
        if (arr instanceof Float32Array && arr.length >= 6) {
          arr[0] = sx;
          arr[1] = sy;
          arr[2] = sz;
          arr[3] = hx;
          arr[4] = hy;
          arr[5] = hz;
          startAttr.data.needsUpdate = true;
        }
      }

      const distAttr = lineObj.geometry.getAttribute("instanceDistanceStart");
      if (distAttr instanceof THREE.InterleavedBufferAttribute) {
        const arr = distAttr.data.array;
        if (arr instanceof Float32Array && arr.length >= 2) {
          arr[0] = 0;
          arr[1] = Math.hypot(hx - sx, hy - sy, hz - sz);
          distAttr.data.needsUpdate = true;
        }
      }
    }
  }

  useLayoutEffect(() => {
    syncScene(0);
  }, [tDays, latestCdm, eventId, liteMode, liveRiskLog10, allowAmbientMotion, satPosition, opacity]);

  useFrame((state) => {
    syncScene(state.clock.getElapsedTime());
  });

  const lineColor = isHighRisk ? SCENE_CONFIG.COLORS.red : SCENE_CONFIG.COLORS.amber;
  const clampedOpacity = Math.max(0, Math.min(1, opacity));

  return (
    <group>
      {/* Hero debris fragment + risk ring sprite */}
      <group ref={heroGroupRef}>
        <mesh
          ref={heroMeshRef}
          geometry={heroGeometry}
          material={heroMaterial}
          dispose={null}
        />
        <sprite
          ref={riskSpriteRef}
          visible={isHighRisk}
          scale={[1.2, 1.2, 1]}
          material={ringMaterial}
          dispose={null}
        />
      </group>

      {/* 3 instanced low-poly background debris variant meshes (~42 total, ~12 in liteMode) */}
      <instancedMesh
        key={`debris-bg-0-${perVariantCount}`}
        ref={instMesh0Ref}
        args={[bgGeometries[0], bgMaterial, perVariantCount]}
        frustumCulled={false}
        dispose={null}
      />
      <instancedMesh
        key={`debris-bg-1-${perVariantCount}`}
        ref={instMesh1Ref}
        args={[bgGeometries[1], bgMaterial, perVariantCount]}
        frustumCulled={false}
        dispose={null}
      />
      <instancedMesh
        key={`debris-bg-2-${perVariantCount}`}
        ref={instMesh2Ref}
        args={[bgGeometries[2], bgMaterial, perVariantCount]}
        frustumCulled={false}
        dispose={null}
      />

      {/* Dashed connector line from satellite to hero debris fragment */}
      <Line
        ref={connectorRef}
        points={INITIAL_LINE_POINTS}
        color={lineColor}
        dashed
        dashSize={0.45}
        gapSize={0.28}
        lineWidth={1.75}
        transparent
        opacity={0.88 * clampedOpacity}
        depthWrite={false}
        frustumCulled={false}
      />
    </group>
  );
}
