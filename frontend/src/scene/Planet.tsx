import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { SCENE_CONFIG } from "../replay/sceneConfig";

export interface PlanetProps {
  body: "earth" | "moon";
  liteMode: boolean;
  allowAmbientMotion: boolean;
}

function hash01(index: number, seed: number): number {
  const value = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function buildEarthFallbackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const ocean = ctx.createLinearGradient(0, 0, 0, 256);
    ocean.addColorStop(0, "#17325C");
    ocean.addColorStop(0.5, "#081730");
    ocean.addColorStop(1, "#12294F");
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, 512, 256);

    ctx.fillStyle = "rgba(42, 98, 146, 0.56)";
    const landmasses: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [112, 74, 54, 34, 0.2],
      [148, 134, 30, 54, -0.15],
      [256, 68, 92, 46, 0.12],
      [272, 126, 46, 52, 0.08],
      [360, 82, 82, 48, -0.1],
      [410, 166, 40, 24, 0.25],
    ];
    for (const [cx, cy, rx, ry, rot] of landmasses) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = "rgba(210, 228, 248, 0.35)";
    ctx.fillRect(0, 0, 512, 16);
    ctx.fillRect(0, 240, 512, 16);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildMoonRegolithTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const base = ctx.createLinearGradient(0, 0, 0, 256);
    base.addColorStop(0, "#758090");
    base.addColorStop(0.5, "#646F80");
    base.addColorStop(1, "#6D7787");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle dark basaltic maria regions
    for (let i = 0; i < 14; i += 1) {
      const mx = hash01(i, 1.3) * 512;
      const my = 32 + hash01(i, 2.7) * 192;
      const rx = 26 + hash01(i, 4.1) * 52;
      const ry = 18 + hash01(i, 5.9) * 34;
      ctx.fillStyle = "rgba(58, 67, 82, 0.36)";
      ctx.beginPath();
      ctx.ellipse(mx, my, rx, ry, hash01(i, 7.2) * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layered impact craters with shaded interiors and sunlit rims
    for (let i = 0; i < 190; i += 1) {
      const x = hash01(i, 11.4) * 512;
      const y = hash01(i, 19.8) * 256;
      const radius = 2.2 + Math.pow(hash01(i, 23.5), 2.1) * 16;

      ctx.fillStyle = "rgba(176, 188, 204, 0.28)";
      ctx.beginPath();
      ctx.arc(x + radius * 0.14, y + radius * 0.14, radius * 1.06, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = i % 3 === 0 ? "rgba(44, 52, 66, 0.48)" : "rgba(74, 84, 99, 0.42)";
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine regolith grain
    for (let i = 0; i < 420; i += 1) {
      const gx = hash01(i, 31.1) * 512;
      const gy = hash01(i, 37.9) * 256;
      ctx.fillStyle = i % 2 === 0 ? "rgba(203, 213, 225, 0.14)" : "rgba(30, 41, 59, 0.16)";
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildAtmosphereHaloTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0.0, "rgba(34, 211, 238, 0.0)");
    grad.addColorStop(0.68, "rgba(34, 211, 238, 0.10)");
    grad.addColorStop(0.81, "rgba(34, 211, 238, 0.46)");
    grad.addColorStop(0.90, "rgba(34, 211, 238, 0.18)");
    grad.addColorStop(1.0, "rgba(34, 211, 238, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const ATMOSPHERE_VERTEX_SHADER = `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewPos = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const ATMOSPHERE_FRAGMENT_SHADER = `
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    float ndotv = dot(normalize(vNormal), normalize(vViewPos));
    float rim = pow(clamp(-ndotv * 3.38, 0.0, 1.0), 2.3);
    gl_FragColor = vec4(uColor, rim * 0.68);
  }
`;

export function Planet({ body, liteMode, allowAmbientMotion }: PlanetProps) {
  const planetRef = useRef<THREE.Mesh>(null);

  const earthFallbackTex = useMemo(() => buildEarthFallbackTexture(), []);
  const moonTex = useMemo(() => buildMoonRegolithTexture(), []);
  const haloTex = useMemo(() => buildAtmosphereHaloTexture(), []);
  const [loadedEarthTex, setLoadedEarthTex] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.load(
      SCENE_CONFIG.EARTH_TEXTURE_PATH,
      (texture) => {
        if (cancelled) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        setLoadedEarthTex(texture);
      },
      undefined,
      () => {
        // Keep procedural Earth fallback texture on load failure
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      loadedEarthTex?.dispose();
    };
  }, [loadedEarthTex]);

  const planetGeo = useMemo(
    () => new THREE.SphereGeometry(SCENE_CONFIG.PLANET_RADIUS, 64, 64),
    []
  );
  const atmosphereGeo = useMemo(
    () => new THREE.SphereGeometry(SCENE_CONFIG.PLANET_RADIUS + 0.28, 48, 48),
    []
  );

  const atmosphereMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(SCENE_CONFIG.COLORS.cyan) },
        },
        vertexShader: ATMOSPHERE_VERTEX_SHADER,
        fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      }),
    []
  );

  const haloSpriteMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: haloTex,
        color: new THREE.Color(SCENE_CONFIG.COLORS.cyan),
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [haloTex]
  );

  useEffect(() => {
    return () => {
      earthFallbackTex.dispose();
      moonTex.dispose();
      haloTex.dispose();
      planetGeo.dispose();
      atmosphereGeo.dispose();
      atmosphereMat.dispose();
      haloSpriteMat.dispose();
    };
  }, [
    earthFallbackTex,
    moonTex,
    haloTex,
    planetGeo,
    atmosphereGeo,
    atmosphereMat,
    haloSpriteMat,
  ]);

  useFrame((_, delta) => {
    if (planetRef.current && allowAmbientMotion && body === "earth") {
      planetRef.current.rotation.y += Math.min(delta, 0.1) * 0.032;
    }
  });

  const activeEarthTex = loadedEarthTex ?? earthFallbackTex;
  const activeMap = body === "earth" ? activeEarthTex : moonTex;
  const haloSize = SCENE_CONFIG.PLANET_RADIUS * 2.52;

  return (
    <group>
      <mesh ref={planetRef} geometry={planetGeo} dispose={null}>
        <meshStandardMaterial
          map={activeMap}
          roughness={body === "earth" ? 0.78 : 0.94}
          metalness={body === "earth" ? 0.06 : 0.02}
        />
      </mesh>

      {body === "earth" && !liteMode && (
        <mesh geometry={atmosphereGeo} material={atmosphereMat} dispose={null} />
      )}

      {body === "earth" && liteMode && (
        <sprite
          scale={[haloSize, haloSize, 1]}
          material={haloSpriteMat}
          dispose={null}
        />
      )}
    </group>
  );
}
