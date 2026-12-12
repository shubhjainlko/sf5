import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

interface HeroSceneCanvasProps {
  allowAmbientMotion: boolean;
}

interface OrbitalStageProps {
  allowAmbientMotion: boolean;
}

const CONTINENT_POLYGONS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // North America
  [
    [-168, 66], [-152, 71], [-130, 70], [-95, 69], [-78, 63], [-60, 52],
    [-67, 45], [-76, 35], [-81, 25], [-90, 29], [-97, 25], [-104, 19],
    [-84, 9], [-79, 8], [-87, 15], [-92, 16], [-106, 22], [-115, 31],
    [-124, 41], [-126, 51], [-140, 60], [-162, 58],
  ],
  // Greenland
  [
    [-52, 60], [-42, 62], [-22, 72], [-20, 81], [-48, 82], [-66, 77], [-56, 68],
  ],
  // South America
  [
    [-79, 9], [-72, 12], [-60, 7], [-49, 1], [-35, -6], [-38, -14],
    [-46, -24], [-55, -35], [-65, -43], [-68, -54], [-73, -52], [-74, -40],
    [-71, -24], [-80, -5], [-80, 3],
  ],
  // Europe
  [
    [-9, 37], [-9, 43], [-2, 44], [-4, 48], [2, 51], [8, 54], [10, 58],
    [6, 61], [18, 69], [30, 71], [44, 67], [56, 66], [42, 50], [32, 46],
    [28, 41], [23, 38], [16, 40], [12, 44], [3, 42], [-4, 37],
  ],
  // Africa
  [
    [-6, 35], [10, 37], [24, 32], [33, 31], [43, 12], [51, 12], [44, 1],
    [40, -11], [35, -24], [28, -33], [18, -35], [14, -22], [11, -7],
    [8, 4], [-5, 5], [-16, 13], [-17, 21], [-10, 31],
  ],
  // Eurasia / Asia
  [
    [28, 41], [44, 42], [56, 66], [85, 74], [125, 73], [165, 67], [176, 65],
    [160, 56], [142, 54], [132, 43], [122, 38], [121, 30], [114, 22],
    [108, 16], [104, 2], [99, 8], [96, 16], [88, 22], [79, 9], [73, 19],
    [66, 25], [56, 26], [48, 29], [36, 31],
  ],
  // Japan
  [
    [130, 32], [136, 35], [141, 39], [144, 44], [140, 42], [136, 36],
  ],
  // Indonesia / Borneo accent
  [
    [98, 4], [106, -6], [118, -8], [122, -2], [114, 3], [104, 1],
  ],
  // Australia
  [
    [114, -22], [124, -16], [131, -12], [137, -14], [142, -11], [150, -21],
    [153, -29], [148, -38], [138, -36], [128, -32], [115, -34],
  ],
];

const CITY_CLUSTERS: ReadonlyArray<readonly [number, number, number]> = [
  [-74, 40.7, 1.0],   // New York
  [-87.6, 41.8, 0.8], // Chicago
  [-118.2, 34, 0.9],  // Los Angeles
  [-99.1, 19.4, 0.8], // Mexico City
  [-46.6, -23.5, 0.9],// Sao Paulo
  [-0.1, 51.5, 1.0],  // London
  [2.3, 48.8, 0.9],   // Paris
  [12.5, 41.9, 0.7],  // Rome
  [37.6, 55.7, 0.85], // Moscow
  [31.2, 30.0, 0.9],  // Cairo
  [55.3, 25.2, 0.8],  // Dubai
  [72.8, 19.0, 0.95], // Mumbai
  [77.2, 28.6, 0.95], // Delhi
  [103.8, 1.3, 0.85], // Singapore
  [116.4, 39.9, 0.95],// Beijing
  [121.4, 31.2, 0.95],// Shanghai
  [139.7, 35.6, 1.0], // Tokyo
  [151.2, -33.8, 0.8],// Sydney
];

function lonLatToCanvas(lon: number, lat: number, width: number, height: number): readonly [number, number] {
  const x = ((lon + 180) / 360) * width;
  const y = ((90 - lat) / 180) * height;
  return [x, y];
}

function createProceduralEarthTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const width = 1024;
  const height = 512;

  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext("2d");

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext("2d");

  if (ctx && rCtx) {
    // Bathymetric deep orbital ocean gradient
    const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
    oceanGrad.addColorStop(0, "#08142B");
    oceanGrad.addColorStop(0.5, "#0B2042");
    oceanGrad.addColorStop(1, "#071329");
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, width, height);

    rCtx.fillStyle = "#525252"; // Smoother reflective water
    rCtx.fillRect(0, 0, width, height);

    // Subtle telemetry graticule directly on globe surface
    ctx.strokeStyle = "rgba(92, 194, 242, 0.08)";
    ctx.lineWidth = 1;
    for (let lon = -150; lon <= 150; lon += 30) {
      const [x] = lonLatToCanvas(lon, 0, width, height);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const [, y] = lonLatToCanvas(0, lat, width, height);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Continental landmasses with subtle coastal rim glow
    ctx.shadowColor = "rgba(43, 179, 168, 0.35)";
    ctx.shadowBlur = 8;
    ctx.fillStyle = "#16354C";
    ctx.strokeStyle = "#2BB3A8";
    ctx.lineWidth = 1.6;

    rCtx.fillStyle = "#E2E2E2"; // Rough matte landmass

    for (const poly of CONTINENT_POLYGONS) {
      const first = poly[0];
      if (!first) continue;

      ctx.beginPath();
      rCtx.beginPath();
      const [startX, startY] = lonLatToCanvas(first[0], first[1], width, height);
      ctx.moveTo(startX, startY);
      rCtx.moveTo(startX, startY);

      for (let i = 1; i < poly.length; i += 1) {
        const pt = poly[i];
        if (!pt) continue;
        const [px, py] = lonLatToCanvas(pt[0], pt[1], width, height);
        ctx.lineTo(px, py);
        rCtx.lineTo(px, py);
      }

      ctx.closePath();
      rCtx.closePath();
      ctx.fill();
      ctx.stroke();
      rCtx.fill();
    }

    // Nocturnal golden city light clusters along orbital belts
    ctx.shadowBlur = 0;
    for (const [lon, lat, intensity] of CITY_CLUSTERS) {
      const [cx, cy] = lonLatToCanvas(lon, lat, width, height);
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 12 * intensity);
      glow.addColorStop(0, "rgba(242, 169, 59, 0.92)");
      glow.addColorStop(0.4, "rgba(242, 169, 59, 0.32)");
      glow.addColorStop(1, "rgba(242, 169, 59, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 12 * intensity, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  return { map, roughnessMap };
}

function buildArcGeometry(
  points: ReadonlyArray<readonly [number, number, number]>,
  radius = 0.013
) {
  const vectors = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vectors);
  return {
    curve,
    geometry: new THREE.TubeGeometry(curve, 96, radius, 8, false),
  };
}

function AtmosphereGlow() {
  const shaderMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color("#5CC2F2") },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vPositionNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vPositionNormal = normalize((modelViewMatrix * vec4(position, 1.0)).xyz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vPositionNormal;
        void main() {
          float rim = pow(0.66 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.2);
          float alpha = clamp(rim, 0.0, 1.0) * 0.65;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
  }, []);

  useEffect(() => {
    return () => {
      shaderMaterial.dispose();
    };
  }, [shaderMaterial]);

  return (
    <mesh scale={[1.12, 1.12, 1.12]}>
      <sphereGeometry args={[1.56, 48, 48]} />
      <primitive object={shaderMaterial} attach="material" />
    </mesh>
  );
}

function Starfield({ allowAmbientMotion }: { allowAmbientMotion: boolean }) {
  const pointsRef = useRef<THREE.Points>(null);

  const positions = useMemo(() => {
    const count = 820;
    const coords = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / count);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const distance = 11.5 + ((i * 19) % 12) * 0.65;
      coords[i * 3] = distance * Math.sin(phi) * Math.cos(theta);
      coords[i * 3 + 1] = distance * Math.sin(phi) * Math.sin(theta);
      coords[i * 3 + 2] = distance * Math.cos(phi);
    }
    return coords;
  }, []);

  useFrame((state, delta) => {
    if (!allowAmbientMotion || !pointsRef.current) return;
    pointsRef.current.rotation.y += delta * 0.012;
    pointsRef.current.position.x = THREE.MathUtils.lerp(
      pointsRef.current.position.x,
      state.pointer.x * 0.35,
      0.035
    );
    pointsRef.current.position.y = THREE.MathUtils.lerp(
      pointsRef.current.position.y,
      state.pointer.y * 0.24,
      0.035
    );
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#E2E8F0" size={0.055} sizeAttenuation transparent opacity={0.8} />
    </points>
  );
}

function OrbitalStage({ allowAmbientMotion }: OrbitalStageProps) {
  const systemRef = useRef<THREE.Group>(null);
  const earthRef = useRef<THREE.Mesh>(null);
  const satMeshRef = useRef<THREE.Mesh>(null);
  const satTrail1Ref = useRef<THREE.Mesh>(null);
  const satTrail2Ref = useRef<THREE.Mesh>(null);
  const debrisMeshRef = useRef<THREE.Mesh>(null);
  const debrisTrail1Ref = useRef<THREE.Mesh>(null);
  const debrisTrail2Ref = useRef<THREE.Mesh>(null);
  const tcaHaloRef = useRef<THREE.Mesh>(null);

  const earthTextures = useMemo(() => createProceduralEarthTextures(), []);

  const { satArc, debrisArc, equatorGeometry, tcaPoint } = useMemo(() => {
    const satPath = buildArcGeometry(
      [
        [-2.7, -0.58, 1.25],
        [-1.45, -0.14, 2.15],
        [0.05, 0.36, 2.38],
        [1.45, 0.86, 1.84],
        [2.45, 1.18, 0.3],
      ],
      0.015
    );

    const debrisPath = buildArcGeometry(
      [
        [-1.92, 1.62, 1.48],
        [-0.5, 0.96, 2.22],
        [1.18, 0.74, 1.98],
        [2.28, 0.44, 0.98],
        [2.65, -0.22, -0.62],
      ],
      0.013
    );

    const ring = new THREE.TorusGeometry(2.26, 0.009, 8, 128);
    const conjunction = satPath.curve.getPointAt(0.71);

    return {
      satArc: satPath,
      debrisArc: debrisPath,
      equatorGeometry: ring,
      tcaPoint: conjunction,
    };
  }, []);

  useEffect(() => {
    return () => {
      earthTextures.map.dispose();
      earthTextures.roughnessMap.dispose();
      satArc.geometry.dispose();
      debrisArc.geometry.dispose();
      equatorGeometry.dispose();
    };
  }, [earthTextures, satArc, debrisArc, equatorGeometry]);

  useFrame((state, delta) => {
    if (earthRef.current && allowAmbientMotion) {
      earthRef.current.rotation.y += delta * 0.042;
    }

    if (systemRef.current) {
      if (allowAmbientMotion) {
        const targetX = state.pointer.y * 0.09 + 0.14;
        const targetY = state.pointer.x * 0.14 - 0.16;
        systemRef.current.rotation.x = THREE.MathUtils.lerp(
          systemRef.current.rotation.x,
          targetX,
          0.035
        );
        systemRef.current.rotation.y = THREE.MathUtils.lerp(
          systemRef.current.rotation.y,
          targetY,
          0.035
        );
      } else {
        systemRef.current.rotation.set(0.14, -0.16, 0);
      }
    }

    // Slower, dramatic orbital cadence (~12s cycle)
    const cycle = allowAmbientMotion ? (state.clock.elapsedTime * 0.085) % 1 : 0.61;
    const clampT = (t: number) => Math.max(0.01, Math.min(0.99, t));

    if (satMeshRef.current) {
      satMeshRef.current.position.copy(satArc.curve.getPointAt(clampT(cycle)));
    }
    if (satTrail1Ref.current) {
      satTrail1Ref.current.position.copy(satArc.curve.getPointAt(clampT(cycle - 0.035)));
    }
    if (satTrail2Ref.current) {
      satTrail2Ref.current.position.copy(satArc.curve.getPointAt(clampT(cycle - 0.07)));
    }

    const debrisT = clampT(cycle * 0.94 + 0.04);
    if (debrisMeshRef.current) {
      debrisMeshRef.current.position.copy(debrisArc.curve.getPointAt(debrisT));
    }
    if (debrisTrail1Ref.current) {
      debrisTrail1Ref.current.position.copy(debrisArc.curve.getPointAt(clampT(debrisT - 0.035)));
    }
    if (debrisTrail2Ref.current) {
      debrisTrail2Ref.current.position.copy(debrisArc.curve.getPointAt(clampT(debrisT - 0.07)));
    }

    if (tcaHaloRef.current && allowAmbientMotion) {
      const pulse = 1 + Math.sin(state.clock.elapsedTime * 2.1) * 0.16;
      tcaHaloRef.current.scale.set(pulse, pulse, pulse);
    }
  });

  return (
    <group ref={systemRef} rotation={[0.14, -0.16, 0]}>
      {/* Procedural Earth Globe with Continents & Nocturnal City Lights */}
      <mesh ref={earthRef} rotation={[0.15, -0.9, 0]}>
        <sphereGeometry args={[1.54, 64, 64]} />
        <meshStandardMaterial
          map={earthTextures.map}
          roughnessMap={earthTextures.roughnessMap}
          roughness={0.78}
          metalness={0.14}
        />
      </mesh>

      {/* Fresnel Atmospheric Rim Glow */}
      <AtmosphereGlow />

      {/* Reference Orbit Ring */}
      <mesh geometry={equatorGeometry} rotation={[Math.PI / 2.22, 0.24, 0]}>
        <meshBasicMaterial color="#354C75" transparent opacity={0.48} />
      </mesh>

      {/* Protected Satellite Trajectory (Teal) */}
      <mesh geometry={satArc.geometry}>
        <meshBasicMaterial color="#2BB3A8" transparent opacity={0.92} />
      </mesh>

      {/* Approaching Debris Trajectory (Amber) */}
      <mesh geometry={debrisArc.geometry}>
        <meshBasicMaterial color="#F2A93B" transparent opacity={0.92} />
      </mesh>

      {/* Chaser Satellite + Kinetic Trail */}
      <mesh ref={satMeshRef}>
        <sphereGeometry args={[0.064, 16, 16]} />
        <meshBasicMaterial color="#5CC2F2" />
      </mesh>
      <mesh ref={satTrail1Ref}>
        <sphereGeometry args={[0.04, 12, 12]} />
        <meshBasicMaterial color="#2BB3A8" transparent opacity={0.65} />
      </mesh>
      <mesh ref={satTrail2Ref}>
        <sphereGeometry args={[0.025, 10, 10]} />
        <meshBasicMaterial color="#2BB3A8" transparent opacity={0.35} />
      </mesh>

      {/* Debris Fragment + Kinetic Trail */}
      <mesh ref={debrisMeshRef}>
        <octahedronGeometry args={[0.066, 0]} />
        <meshBasicMaterial color="#C8412D" />
      </mesh>
      <mesh ref={debrisTrail1Ref}>
        <sphereGeometry args={[0.04, 10, 10]} />
        <meshBasicMaterial color="#F2A93B" transparent opacity={0.65} />
      </mesh>
      <mesh ref={debrisTrail2Ref}>
        <sphereGeometry args={[0.024, 10, 10]} />
        <meshBasicMaterial color="#F2A93B" transparent opacity={0.35} />
      </mesh>

      {/* Converging TCA Marker Ring */}
      <mesh ref={tcaHaloRef} position={[tcaPoint.x, tcaPoint.y, tcaPoint.z]}>
        <ringGeometry args={[0.115, 0.155, 32]} />
        <meshBasicMaterial color="#F2A93B" side={THREE.DoubleSide} transparent opacity={0.88} />
      </mesh>
    </group>
  );
}

export default function HeroSceneCanvas({ allowAmbientMotion }: HeroSceneCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={allowAmbientMotion ? "always" : "demand"}
      camera={{ position: [0.15, 0.35, 4.95], fov: 42, near: 0.1, far: 100 }}
      gl={{ antialias: true, powerPreference: "high-performance", alpha: true }}
      aria-label="3D Earth with continents, atmospheric glow, and converging orbital paths"
    >
      <color attach="background" args={["#070C16"]} />
      <ambientLight intensity={0.45} color="#94A3B8" />
      <directionalLight position={[5.2, 2.6, 3.8]} intensity={2.2} color="#F8FAFC" />
      <pointLight position={[-4.5, -2.0, -3.5]} intensity={0.95} color="#2BB3A8" />
      <Starfield allowAmbientMotion={allowAmbientMotion} />
      <OrbitalStage allowAmbientMotion={allowAmbientMotion} />
    </Canvas>
  );
}
