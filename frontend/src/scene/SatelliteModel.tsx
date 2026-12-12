import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { orbitPosition } from "../replay/orbitMath";
import { SCENE_CONFIG } from "../replay/sceneConfig";

export interface SatelliteModelProps {
  tDays: number;
  theta0?: number;
  allowAmbientMotion: boolean;
}

const FORWARD = new THREE.Vector3(0, 0, 1);
const DEFAULT_INCLINATION_RAD = 0.24;

function buildSolarGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#0B3A6A";
    ctx.fillRect(0, 0, 128, 64);

    // Subtle solar cell grid dividers
    ctx.strokeStyle = "rgba(125, 211, 252, 0.45)";
    ctx.lineWidth = 1.5;
    for (let x = 16; x < 128; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 64);
      ctx.stroke();
    }
    for (let y = 16; y < 64; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(128, y);
      ctx.stroke();
    }

    // Outer cell frame highlight
    ctx.strokeStyle = "rgba(186, 230, 253, 0.65)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 126, 62);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function syncOrbitTransform(
  group: THREE.Group | null,
  tDays: number,
  theta0: number,
  tmpPos: [number, number, number],
  tmpVel: [number, number, number],
  tangentDir: THREE.Vector3,
  quat: THREE.Quaternion
): void {
  if (!group) return;
  const { position, velocity } = orbitPosition(
    tDays,
    SCENE_CONFIG.ORBIT_RADIUS,
    DEFAULT_INCLINATION_RAD,
    theta0,
    tmpPos,
    tmpVel
  );
  group.position.set(position[0], position[1], position[2]);
  const velSq =
    velocity[0] * velocity[0] +
    velocity[1] * velocity[1] +
    velocity[2] * velocity[2];
  if (velSq > 1e-12) {
    tangentDir.set(velocity[0], velocity[1], velocity[2]).normalize();
    quat.setFromUnitVectors(FORWARD, tangentDir);
    group.quaternion.copy(quat);
  }
}

export function SatelliteModel({
  tDays,
  theta0 = 0,
  allowAmbientMotion,
}: SatelliteModelProps) {
  const groupRef = useRef<THREE.Group>(null);
  const navLightMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const tDaysRef = useRef(tDays);
  const theta0Ref = useRef(theta0);
  const allowMotionRef = useRef(allowAmbientMotion);

  tDaysRef.current = tDays;
  theta0Ref.current = theta0;
  allowMotionRef.current = allowAmbientMotion;

  const tmpPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpVelRef = useRef<[number, number, number]>([0, 0, 0]);
  const tangentDirRef = useRef(new THREE.Vector3(0, 0, 1));
  const quatRef = useRef(new THREE.Quaternion());

  const solarGridTex = useMemo(() => buildSolarGridTexture(), []);

  useEffect(() => {
    return () => {
      solarGridTex.dispose();
    };
  }, [solarGridTex]);

  useLayoutEffect(() => {
    syncOrbitTransform(
      groupRef.current,
      tDays,
      theta0,
      tmpPosRef.current,
      tmpVelRef.current,
      tangentDirRef.current,
      quatRef.current
    );
  }, [tDays, theta0]);

  useFrame((state) => {
    syncOrbitTransform(
      groupRef.current,
      tDaysRef.current,
      theta0Ref.current,
      tmpPosRef.current,
      tmpVelRef.current,
      tangentDirRef.current,
      quatRef.current
    );

    if (navLightMatRef.current) {
      if (allowMotionRef.current) {
        const pulse =
          0.5 + 0.5 * Math.sin(state.clock.getElapsedTime() * Math.PI * 2 * 1.5);
        navLightMatRef.current.emissiveIntensity = 0.25 + pulse * 2.15;
      } else {
        navLightMatRef.current.emissiveIntensity = 0.75;
      }
    }
  });

  return (
    <group ref={groupRef}>
      {/* Scaled ~0.40 units overall so spacecraft stays clearly legible in wide Orbit View */}
      <group scale={0.4}>
        {/* Gold MLI foil spacecraft bus */}
        <mesh>
          <boxGeometry args={[0.24, 0.18, 0.28]} />
          <meshStandardMaterial color="#D99B26" metalness={0.78} roughness={0.28} />
        </mesh>

        {/* Forward (+Z) optical / sensor collar */}
        <mesh position={[0, 0, 0.175]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.078, 0.098, 0.075, 14]} />
          <meshStandardMaterial color="#CBD5E1" metalness={0.85} roughness={0.22} />
        </mesh>

        {/* Aft (-Z) RCS thruster nozzle */}
        <mesh position={[0, 0, -0.195]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.064, 0.11, 14]} />
          <meshStandardMaterial color="#475569" metalness={0.8} roughness={0.35} />
        </mesh>

        {/* Central solar array yoke boom */}
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.013, 0.013, 1.12, 8]} />
          <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.25} />
        </mesh>

        {/* Port photovoltaic wing + structural frame rails */}
        <group position={[-0.36, 0, 0]}>
          <mesh>
            <boxGeometry args={[0.42, 0.016, 0.19]} />
            <meshStandardMaterial
              map={solarGridTex}
              color="#1D6FA8"
              emissive="#22D3EE"
              emissiveIntensity={0.2}
              metalness={0.55}
              roughness={0.24}
            />
          </mesh>
          <mesh position={[0, 0, 0.098]}>
            <boxGeometry args={[0.43, 0.02, 0.012]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.28} />
          </mesh>
          <mesh position={[0, 0, -0.098]}>
            <boxGeometry args={[0.43, 0.02, 0.012]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.28} />
          </mesh>
          <mesh position={[-0.21, 0, 0]}>
            <boxGeometry args={[0.012, 0.022, 0.21]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.28} />
          </mesh>
        </group>

        {/* Starboard photovoltaic wing + structural frame rails */}
        <group position={[0.36, 0, 0]}>
          <mesh>
            <boxGeometry args={[0.42, 0.016, 0.19]} />
            <meshStandardMaterial
              map={solarGridTex}
              color="#1D6FA8"
              emissive="#22D3EE"
              emissiveIntensity={0.2}
              metalness={0.55}
              roughness={0.24}
            />
          </mesh>
          <mesh position={[0, 0, 0.098]}>
            <boxGeometry args={[0.43, 0.02, 0.012]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.28} />
          </mesh>
          <mesh position={[0, 0, -0.098]}>
            <boxGeometry args={[0.43, 0.02, 0.012]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.28} />
          </mesh>
          <mesh position={[0.21, 0, 0]}>
            <boxGeometry args={[0.012, 0.022, 0.21]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.28} />
          </mesh>
        </group>

        {/* Dorsal high-gain parabolic dish */}
        <group position={[0.04, 0.115, -0.02]} rotation={[0.22, 0, -0.16]}>
          <mesh position={[0, -0.015, 0]}>
            <cylinderGeometry args={[0.01, 0.014, 0.055, 8]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.82} roughness={0.28} />
          </mesh>
          <mesh position={[0, 0.095, 0]} rotation={[Math.PI, 0, 0]}>
            <sphereGeometry args={[0.088, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42]} />
            <meshStandardMaterial
              color="#E2E8F0"
              metalness={0.55}
              roughness={0.28}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh position={[0, 0.045, 0]}>
            <cylinderGeometry args={[0.004, 0.008, 0.07, 6]} />
            <meshStandardMaterial color="#64748B" metalness={0.85} roughness={0.25} />
          </mesh>
        </group>

        {/* Dorsal whip telemetry antenna */}
        <group position={[-0.065, 0.09, -0.08]} rotation={[-0.18, 0, 0.1]}>
          <mesh position={[0, 0.145, 0]}>
            <cylinderGeometry args={[0.003, 0.006, 0.29, 6]} />
            <meshStandardMaterial color="#CBD5E1" metalness={0.88} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.295, 0]}>
            <sphereGeometry args={[0.011, 8, 8]} />
            <meshStandardMaterial color="#F8FAFC" metalness={0.6} roughness={0.25} />
          </mesh>
        </group>

        {/* Blinking emissive navigation strobe (~1.5 Hz) */}
        <group position={[0, 0.115, 0.1]}>
          <mesh position={[0, -0.015, 0]}>
            <cylinderGeometry args={[0.007, 0.009, 0.03, 8]} />
            <meshStandardMaterial color="#64748B" metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.008, 0]}>
            <sphereGeometry args={[0.022, 10, 10]} />
            <meshStandardMaterial
              ref={navLightMatRef}
              color="#22D3EE"
              emissive="#22D3EE"
              emissiveIntensity={1.2}
              toneMapped={false}
            />
          </mesh>
        </group>
      </group>
    </group>
  );
}
