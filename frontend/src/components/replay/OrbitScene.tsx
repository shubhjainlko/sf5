import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { CelestialBody } from "../../replay/types";
import type { EncounterFrameState } from "../../replay/geometry";
import { DebrisField } from "./DebrisField";
import { SatelliteModel } from "./SatelliteModel";

interface OrbitSceneProps {
  frame: EncounterFrameState;
  celestialBody: CelestialBody;
  riskAccent: string;
  liteMode: boolean;
  allowAmbientMotion: boolean;
}

function buildEarthFallbackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#102446");
    grad.addColorStop(0.5, "#071429");
    grad.addColorStop(1, "#0D203F");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildMoonTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#64748B";
    ctx.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 160; i += 1) {
      const x = (((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1) * 512;
      const y = (((Math.sin(i * 78.233) * 19341.7321) % 1 + 1) % 1) * 256;
      const r = 3 + (i % 14);
      ctx.fillStyle = i % 3 === 0 ? "rgba(51,65,85,0.45)" : "rgba(148,163,184,0.3)";
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function PlanetAtmosphere({ colorHex }: { colorHex: string }) {
  const shader = useMemo(
    () => ({
      uniforms: { uColor: { value: new THREE.Color(colorHex) } },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float rim = pow(clamp(0.72 - dot(vNormal, normalize(vViewPos)), 0.0, 1.0), 3.1);
          gl_FragColor = vec4(uColor, rim * 0.72);
        }
      `,
    }),
    [colorHex]
  );

  return (
    <mesh>
      <sphereGeometry args={[1.63, 48, 48]} />
      <shaderMaterial
        uniforms={shader.uniforms}
        vertexShader={shader.vertexShader}
        fragmentShader={shader.fragmentShader}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

export function OrbitScene({
  frame,
  celestialBody,
  riskAccent,
  liteMode,
  allowAmbientMotion,
}: OrbitSceneProps) {
  const { pointer } = useThree();
  const starsRef = useRef<THREE.Points>(null);
  const planetRef = useRef<THREE.Mesh>(null);

  const earthFallback = useMemo(() => buildEarthFallbackTexture(), []);
  const moonTex = useMemo(() => buildMoonTexture(), []);
  const [earthTex, setEarthTex] = useState<THREE.Texture>(earthFallback);

  useEffect(() => {
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.load(
      "/textures/earth_day.jpg",
      (loaded) => {
        if (cancelled) {
          loaded.dispose();
          return;
        }
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.anisotropy = 4;
        setEarthTex(loaded);
      },
      undefined,
      () => {
        // Retain procedural fallback
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      earthFallback.dispose();
      moonTex.dispose();
      if (earthTex !== earthFallback) {
        earthTex.dispose();
      }
    };
  }, [earthFallback, moonTex, earthTex]);

  const starCount = liteMode ? 180 : 650;
  const starGeo = useMemo(() => {
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const a = ((Math.sin(i * 45.164) * 43758.5453) % 1 + 1) % 1;
      const b = ((Math.sin(i * 93.719) * 19432.117) % 1 + 1) % 1;
      const theta = a * Math.PI * 2;
      const phi = Math.acos(2 * b - 1);
      const r = 18 + (i % 7) * 2.2;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return geom;
  }, [starCount]);

  useEffect(() => {
    return () => {
      starGeo.dispose();
    };
  }, [starGeo]);

  useFrame((_, delta) => {
    if (planetRef.current && allowAmbientMotion) {
      planetRef.current.rotation.y += delta * 0.055;
    }
    if (starsRef.current && allowAmbientMotion) {
      starsRef.current.position.x = THREE.MathUtils.lerp(
        starsRef.current.position.x,
        pointer.x * 0.35,
        0.05
      );
      starsRef.current.position.y = THREE.MathUtils.lerp(
        starsRef.current.position.y,
        pointer.y * 0.25,
        0.05
      );
    }
  });

  const activePrimaryOrbit = frame.burnActive ? frame.orbitBurnedPos : frame.orbitPrimaryPos;
  const ringTilt: [number, number, number] = [Math.PI * 0.44, 0.28, 0.12];

  return (
    <group>
      <points ref={starsRef} geometry={starGeo}>
        <pointsMaterial size={0.055} color="#CBD5E1" transparent opacity={0.62} sizeAttenuation />
      </points>

      {/* Earth or Moon toggle */}
      <mesh ref={planetRef}>
        <sphereGeometry args={[1.55, 64, 64]} />
        <meshStandardMaterial
          map={celestialBody === "earth" ? earthTex : moonTex}
          roughness={celestialBody === "earth" ? 0.76 : 0.92}
          metalness={celestialBody === "earth" ? 0.08 : 0.02}
        />
      </mesh>

      <PlanetAtmosphere colorHex={celestialBody === "earth" ? "#22D3EE" : "#94A3B8"} />

      {/* Thin nominal satellite orbit ring */}
      <mesh rotation={ringTilt}>
        <torusGeometry args={[2.25, 0.009, 10, 144]} />
        <meshBasicMaterial color="#22D3EE" transparent opacity={0.45} />
      </mesh>

      {/* Expanded post-burn transfer orbit ring */}
      {frame.burnActive && (
        <mesh rotation={ringTilt}>
          <torusGeometry args={[2.38, 0.01, 10, 144]} />
          <meshBasicMaterial color="#2BB3A8" transparent opacity={0.65} />
        </mesh>
      )}

      {/* Primary satellite */}
      <SatelliteModel position={activePrimaryOrbit} scale={0.42} />

      {/* Approaching debris field */}
      <DebrisField
        centerPosition={frame.orbitSecondaryPos}
        accentColor={riskAccent}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
        scale={0.48}
      />

      {/* Dashed relative miss-distance line in Orbit View */}
      <Line
        points={[activePrimaryOrbit, frame.orbitSecondaryPos]}
        color={riskAccent}
        dashed
        dashSize={0.14}
        gapSize={0.09}
        lineWidth={1.6}
        transparent
        opacity={0.85}
      />
    </group>
  );
}
