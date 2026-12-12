import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { EventSummary } from "../../types/api";
import { classifyEventRisk } from "../../utils/format";
import { ConjunctionPaths } from "./ConjunctionPaths";

export type GlobeCameraPreset = "orbital" | "polar" | "horizon";

export interface GlobeLayerState {
  pointCloud: boolean;
  conjunctionPaths: boolean;
  atmosphere: boolean;
}

interface GlobeSceneCanvasProps {
  events: EventSummary[];
  selectedEvent: EventSummary | null;
  layers: GlobeLayerState;
  cameraPreset: GlobeCameraPreset;
  allowAmbientMotion: boolean;
  theme: "dark" | "light";
}

function buildFallbackEarthTexture(): THREE.CanvasTexture {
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

function AtmosphereShell() {
  const shader = useMemo(
    () => ({
      uniforms: { uColor: { value: new THREE.Color("#22D3EE") } },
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
          float rim = pow(clamp(0.70 - dot(vNormal, normalize(vViewPos)), 0.0, 1.0), 3.0);
          gl_FragColor = vec4(uColor, rim * 0.72);
        }
      `,
    }),
    []
  );

  return (
    <mesh>
      <sphereGeometry args={[1.64, 48, 48]} />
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

function CameraPresetRig({ preset }: { preset: GlobeCameraPreset }) {
  const { camera } = useThree();
  const targetRef = useRef<THREE.Vector3>(new THREE.Vector3(0.4, 1.2, 4.9));

  useEffect(() => {
    if (preset === "polar") {
      targetRef.current.set(0.2, 4.6, 1.8);
    } else if (preset === "horizon") {
      targetRef.current.set(4.6, 0.35, 1.9);
    } else {
      targetRef.current.set(0.4, 1.2, 4.9);
    }
  }, [preset]);

  useFrame(() => {
    camera.position.lerp(targetRef.current, 0.08);
  });

  return null;
}

function OrbitalGlobeContents({
  events,
  selectedEvent,
  layers,
  cameraPreset,
  allowAmbientMotion,
  theme,
}: GlobeSceneCanvasProps) {
  const globeRef = useRef<THREE.Group>(null);
  const [dragging, setDragging] = useState(false);

  const fallbackTex = useMemo(() => buildFallbackEarthTexture(), []);
  const [earthTex, setEarthTex] = useState<THREE.Texture>(fallbackTex);

  useEffect(() => {
    let cancelled = false;
    const loader = new THREE.TextureLoader();
    loader.load(
      "/textures/earth_day.jpg",
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        setEarthTex(tex);
      },
      undefined,
      () => {
        // Fallback already loaded
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      fallbackTex.dispose();
      if (earthTex !== fallbackTex) {
        earthTex.dispose();
      }
    };
  }, [fallbackTex, earthTex]);

  const pointCloudGeometry = useMemo(() => {
    const colorSafe = new THREE.Color("#2BB3A8");
    const colorWatch = new THREE.Color("#22D3EE");
    const colorReview = new THREE.Color("#F2A93B");
    const colorManoeuvre = new THREE.Color("#E5533D");

    // 2,200 schematic orbital shell points + emphasis weighting aligned with real queue risk distribution
    const count = 2200;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    const queueClasses = events.map((ev) =>
      classifyEventRisk(ev.decision, ev.stability_status, ev.risk_tier)
    );

    for (let i = 0; i < count; i += 1) {
      const a = ((Math.sin(i * 19.37) * 43758.5453) % 1 + 1) % 1;
      const b = ((Math.sin(i * 73.11) * 19341.7321) % 1 + 1) % 1;
      const c = ((Math.sin(i * 37.91) * 28411.1917) % 1 + 1) % 1;

      const theta = a * Math.PI * 2;
      const phi = Math.acos(2 * b - 1);
      const shellRadius = 1.85 + c * 0.58;

      positions[i * 3] = shellRadius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = shellRadius * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = shellRadius * Math.cos(phi);

      const sampledClass =
        queueClasses.length > 0
          ? (queueClasses[i % queueClasses.length] ?? "safe")
          : i % 19 === 0
            ? "manoeuvre"
            : i % 11 === 0
              ? "review"
              : i % 4 === 0
                ? "watch"
                : "safe";

      const chosenColor =
        sampledClass === "manoeuvre"
          ? colorManoeuvre
          : sampledClass === "review"
            ? colorReview
            : sampledClass === "watch"
              ? colorWatch
              : colorSafe;

      colors[i * 3] = chosenColor.r;
      colors[i * 3 + 1] = chosenColor.g;
      colors[i * 3 + 2] = chosenColor.b;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geom;
  }, [events]);

  useEffect(() => {
    return () => {
      pointCloudGeometry.dispose();
    };
  }, [pointCloudGeometry]);

  useFrame((_, delta) => {
    if (allowAmbientMotion && !dragging && globeRef.current) {
      globeRef.current.rotation.y += delta * 0.075;
    }
  });

  return (
    <>
      <ambientLight intensity={theme === "dark" ? 0.65 : 1.05} color="#BFDBFE" />
      <directionalLight position={[5, 2.5, 4.2]} intensity={theme === "dark" ? 2.15 : 2.4} color="#F8FAFC" />
      <pointLight position={[-4, -2, -3]} intensity={0.75} color="#22D3EE" />

      <CameraPresetRig preset={cameraPreset} />
      <OrbitControls
        enablePan={false}
        enableZoom
        minDistance={2.8}
        maxDistance={7.6}
        onStart={() => setDragging(true)}
        onEnd={() => setDragging(false)}
      />

      <group ref={globeRef} rotation={[0.12, -0.4, THREE.MathUtils.degToRad(16)]}>
        <mesh>
          <sphereGeometry args={[1.55, 64, 64]} />
          <meshStandardMaterial map={earthTex} roughness={0.76} metalness={0.08} />
        </mesh>

        {layers.atmosphere && <AtmosphereShell />}

        {layers.pointCloud && (
          <points geometry={pointCloudGeometry}>
            <pointsMaterial
              size={0.036}
              vertexColors
              transparent
              opacity={0.86}
              sizeAttenuation
            />
          </points>
        )}

        <ConjunctionPaths
          selectedEvent={selectedEvent}
          allowAmbientMotion={allowAmbientMotion}
          visible={layers.conjunctionPaths}
        />
      </group>
    </>
  );
}

export default function GlobeSceneCanvas(props: GlobeSceneCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0.4, 1.2, 4.9], fov: 40 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      aria-label="Mission control 3D conjunction globe"
    >
      <OrbitalGlobeContents {...props} />
    </Canvas>
  );
}
