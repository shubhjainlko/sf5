import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import type { MotionValue } from "framer-motion";
import * as THREE from "three";

interface HeroEarthCanvasProps {
  scrollProgress: MotionValue<number>;
  allowAmbientMotion: boolean;
  theme: "dark" | "light";
}

function buildProceduralDayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const ocean = ctx.createLinearGradient(0, 0, 0, 256);
    ocean.addColorStop(0, "#102446");
    ocean.addColorStop(0.5, "#071429");
    ocean.addColorStop(1, "#0D203F");
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, 512, 256);

    ctx.fillStyle = "rgba(38, 86, 134, 0.52)";
    const continents: Array<[number, number, number, number]> = [
      [115, 74, 56, 36],
      [148, 128, 30, 56],
      [252, 66, 94, 48],
      [268, 120, 48, 52],
      [352, 82, 84, 52],
      [405, 162, 42, 26],
    ];
    for (const [x, y, w, h] of continents) {
      ctx.beginPath();
      ctx.ellipse(x, y, w, h, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildProceduralCityLightsTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 512, 256);

    // Subtle synthetic orbital city belts strictly mapped onto major landmass bands
    const clusters: Array<[number, number, number]> = [
      [108, 76, 18],
      [126, 86, 22],
      [152, 136, 14],
      [156, 158, 10],
      [246, 68, 24],
      [268, 78, 22],
      [262, 114, 14],
      [288, 108, 16],
      [338, 92, 26],
      [374, 96, 28],
      [402, 84, 22],
      [414, 166, 10],
    ];
    for (let i = 0; i < 220; i += 1) {
      const cluster = clusters[i % clusters.length];
      if (!cluster) continue;
      const [cx, cy, spread] = cluster;
      const a = Math.sin(i * 12.9898) * 43758.5453;
      const b = Math.sin((i + 7) * 78.233) * 19341.123;
      const rx = (a - Math.floor(a) - 0.5) * spread;
      const ry = (b - Math.floor(b) - 0.5) * spread * 0.72;
      const alpha = 0.25 + ((i % 5) * 0.12);
      ctx.fillStyle = `rgba(242, 189, 104, ${alpha.toFixed(2)})`;
      ctx.fillRect(cx + rx, cy + ry, 1.8, 1.8);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function AtmosphereGlow({ radius }: { radius: number }) {
  const shader = useMemo(
    () => ({
      uniforms: {
        uColor: { value: new THREE.Color("#22D3EE") },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewPos = -mvPosition.xyz;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 viewDir = normalize(vViewPos);
          float rim = pow(clamp(0.72 - dot(vNormal, viewDir), 0.0, 1.0), 3.1);
          gl_FragColor = vec4(uColor, rim * 0.78);
        }
      `,
    }),
    []
  );

  return (
    <mesh>
      <sphereGeometry args={[radius, 48, 48]} />
      <shaderMaterial
        uniforms={shader.uniforms}
        vertexShader={shader.vertexShader}
        fragmentShader={shader.fragmentShader}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.FrontSide}
      />
    </mesh>
  );
}

function EarthAssembly({ scrollProgress, allowAmbientMotion, theme }: HeroEarthCanvasProps) {
  const rootRef = useRef<THREE.Group>(null);
  const planetRef = useRef<THREE.Mesh>(null);
  const satRef = useRef<THREE.Mesh>(null);
  const debRef = useRef<THREE.Mesh>(null);

  const fallbackDay = useMemo(() => buildProceduralDayTexture(), []);
  const nightTexture = useMemo(() => buildProceduralCityLightsTexture(), []);
  const [dayTexture, setDayTexture] = useState<THREE.Texture>(fallbackDay);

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
        setDayTexture(loaded);
      },
      undefined,
      () => {
        // Keep procedural texture cleanly if texture fails to load
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      fallbackDay.dispose();
      nightTexture.dispose();
      if (dayTexture !== fallbackDay) {
        dayTexture.dispose();
      }
    };
  }, [fallbackDay, nightTexture, dayTexture]);

  const { satCurve, debCurve, satGeom, debGeom, starGeom } = useMemo(() => {
    const sCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.72, -0.58, 0.92),
      new THREE.Vector3(-0.78, 0.35, 1.62),
      new THREE.Vector3(0.45, 0.88, 1.48),
      new THREE.Vector3(1.52, 0.55, 0.72),
    ]);
    const dCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.62, -0.78, 0.68),
      new THREE.Vector3(1.06, 0.14, 1.44),
      new THREE.Vector3(0.45, 0.88, 1.48),
      new THREE.Vector3(-0.42, 1.42, 0.95),
    ]);

    const sGeom = new THREE.TubeGeometry(sCurve, 56, 0.014, 8, false);
    const dGeom = new THREE.TubeGeometry(dCurve, 56, 0.014, 8, false);

    const starCount = 420;
    const positions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const u = ((Math.sin(i * 45.164) * 43758.5453) % 1 + 1) % 1;
      const v = ((Math.sin(i * 93.719) * 19432.117) % 1 + 1) % 1;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 6.5 + (i % 5) * 0.7;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    const pts = new THREE.BufferGeometry();
    pts.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    return {
      satCurve: sCurve,
      debCurve: dCurve,
      satGeom: sGeom,
      debGeom: dGeom,
      starGeom: pts,
    };
  }, []);

  useEffect(() => {
    return () => {
      satGeom.dispose();
      debGeom.dispose();
      starGeom.dispose();
    };
  }, [satGeom, debGeom, starGeom]);

  useFrame((state, delta) => {
    const scroll = THREE.MathUtils.clamp(scrollProgress.get(), 0, 1);

    if (rootRef.current) {
      const targetScale = 1 + scroll * 0.24;
      const targetX = -scroll * 0.42;
      const targetY = scroll * 0.18;
      rootRef.current.scale.setScalar(
        THREE.MathUtils.lerp(rootRef.current.scale.x, targetScale, 0.1)
      );
      rootRef.current.position.x = THREE.MathUtils.lerp(rootRef.current.position.x, targetX, 0.1);
      rootRef.current.position.y = THREE.MathUtils.lerp(rootRef.current.position.y, targetY, 0.1);
    }

    if (planetRef.current) {
      if (allowAmbientMotion) {
        planetRef.current.rotation.y += delta * 0.095;
      }
      planetRef.current.rotation.y += scroll * 0.008;
    }

    if (allowAmbientMotion && satRef.current && debRef.current) {
      const t = (state.clock.getElapsedTime() * 0.18) % 1;
      const satPos = satCurve.getPointAt(t);
      const debPos = debCurve.getPointAt(t);
      satRef.current.position.copy(satPos);
      debRef.current.position.copy(debPos);
    }
  });

  const tcaPoint = useMemo(() => satCurve.getPointAt(0.66), [satCurve]);

  return (
    <>
      <ambientLight intensity={theme === "dark" ? 0.55 : 0.95} color="#B8D4F5" />
      <directionalLight position={[4.5, 2.2, 4.2]} intensity={theme === "dark" ? 2.1 : 2.5} color="#F8FAFC" />
      <pointLight position={[-4.5, -2.5, -2]} intensity={0.7} color="#22D3EE" />

      {theme === "dark" && (
        <points geometry={starGeom}>
          <pointsMaterial size={0.032} color="#CBD5E1" transparent opacity={0.55} sizeAttenuation />
        </points>
      )}

      <group ref={rootRef} rotation={[0.16, -0.3, THREE.MathUtils.degToRad(23.4)]}>
        <mesh ref={planetRef}>
          <sphereGeometry args={[1.45, 64, 64]} />
          <meshStandardMaterial
            map={dayTexture}
            emissiveMap={nightTexture}
            emissive="#F2B864"
            emissiveIntensity={theme === "dark" ? 0.85 : 0.15}
            roughness={0.78}
            metalness={0.08}
          />
        </mesh>

        <AtmosphereGlow radius={1.54} />

        {/* Subtle LEO orbital plane ring */}
        <mesh rotation={[Math.PI * 0.44, 0.2, 0]}>
          <torusGeometry args={[1.82, 0.006, 12, 128]} />
          <meshBasicMaterial color="#22D3EE" transparent opacity={0.32} />
        </mesh>

        <mesh geometry={satGeom}>
          <meshBasicMaterial color="#22D3EE" transparent opacity={0.85} />
        </mesh>

        <mesh geometry={debGeom}>
          <meshBasicMaterial color="#E5533D" transparent opacity={0.85} />
        </mesh>

        <mesh ref={satRef} position={satCurve.getPointAt(0.2)}>
          <sphereGeometry args={[0.048, 16, 16]} />
          <meshBasicMaterial color="#22D3EE" />
        </mesh>

        <mesh ref={debRef} position={debCurve.getPointAt(0.2)}>
          <sphereGeometry args={[0.042, 16, 16]} />
          <meshBasicMaterial color="#E5533D" />
        </mesh>

        {/* Predicted closest approach reticle */}
        <mesh position={tcaPoint}>
          <sphereGeometry args={[0.064, 18, 18]} />
          <meshBasicMaterial color="#F2A93B" transparent opacity={0.92} />
        </mesh>
      </group>
    </>
  );
}

export default function HeroEarthCanvas({
  scrollProgress,
  allowAmbientMotion,
  theme,
}: HeroEarthCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 0.05, 4.75], fov: 38 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      aria-label="Interactive orbital telemetry globe"
    >
      <EarthAssembly
        scrollProgress={scrollProgress}
        allowAmbientMotion={allowAmbientMotion}
        theme={theme}
      />
    </Canvas>
  );
}
