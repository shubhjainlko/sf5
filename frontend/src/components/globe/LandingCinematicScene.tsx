import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import * as THREE from "three";
import { WebGLBoundary } from "./WebGLBoundary";

interface LandingCinematicSceneProps {
  render3D: boolean;
  motionEnabled: boolean;
  className?: string;
}

interface SceneMotion {
  pointer: MutableRefObject<THREE.Vector2>;
  scroll: MutableRefObject<number>;
  animated: boolean;
  centerX: number;
  lowGraphics: boolean;
}

const EARTH_RADIUS = 3.65;
const LOOP_SECONDS = 16;
const CONJUNCTION_RADIUS = 4.54;

const CAMERA_POINTS = [
  new THREE.Vector3(0, 1.5, 16),
  new THREE.Vector3(2.8, 2.1, 12.2),
  new THREE.Vector3(1.8, 0.5, 5),
  new THREE.Vector3(4.5, 1.1, 7.2),
  new THREE.Vector3(0.7, -1.1, 10.8),
  new THREE.Vector3(-3.8, 1.4, 14),
  new THREE.Vector3(-1.5, 2, 17),
];

const LOOK_POINTS = [
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0.6, 0, 0),
  new THREE.Vector3(1.1, 0.1, 0),
  new THREE.Vector3(4.2, 0.1, 0),
  new THREE.Vector3(0.6, 0, 0),
  new THREE.Vector3(-0.2, 0, 0),
  new THREE.Vector3(-0.1, 0, 0),
];

const CAMERA_PATH = new THREE.CatmullRomCurve3(CAMERA_POINTS, true, "centripetal");
const LOOK_PATH = new THREE.CatmullRomCurve3(LOOK_POINTS, true, "centripetal");

function createCloudTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("A 2D canvas is required to build the landing cloud layer.");
  }

  let seed = 19371;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let cluster = 0; cluster < 135; cluster += 1) {
    const x = random() * canvas.width;
    const y = 18 + random() * (canvas.height - 36);
    const radius = 12 + random() * 48;
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(226, 242, 255, ${0.1 + random() * 0.16})`);
    gradient.addColorStop(0.5, `rgba(214, 233, 250, ${0.06 + random() * 0.08})`);
    gradient.addColorStop(1, "rgba(214, 233, 250, 0)");
    context.fillStyle = gradient;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function createFlareTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("A 2D canvas is required to build the sunrise flare.");
  }
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255, 246, 225, 0.9)");
  gradient.addColorStop(0.12, "rgba(255, 202, 139, 0.5)");
  gradient.addColorStop(0.38, "rgba(255, 151, 94, 0.16)");
  gradient.addColorStop(1, "rgba(255, 151, 94, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function Starfield({ count }: { count: number }) {
  const pointsRef = useRef<THREE.Points>(null);
  const elapsed = useRef(0);
  const geometry = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const direction = new THREE.Vector3(
        Math.random() * 2 - 1,
        Math.random() * 2 - 1,
        Math.random() * 2 - 1
      ).normalize();
      const radius = 26 + Math.random() * 60;
      positions.set(direction.multiplyScalar(radius).toArray(), i * 3);
      const tint = Math.random();
      colors.set(
        tint > 0.82 ? [0.55, 0.78, 1] : [0.83, 0.9, 1],
        i * 3
      );
    }

    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    result.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return result;
  }, [count]);

  useFrame((_, delta) => {
    elapsed.current += Math.min(delta, 0.05);
    if (pointsRef.current) {
      pointsRef.current.rotation.y = elapsed.current * 0.0015;
      pointsRef.current.rotation.x = Math.sin(elapsed.current * 0.012) * 0.012;
    }
  });

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <points ref={pointsRef} geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        size={0.075}
        sizeAttenuation
        vertexColors
        transparent
        opacity={0.78}
        depthWrite={false}
      />
    </points>
  );
}

function Earth({ animated }: { animated: boolean }) {
  const earthRef = useRef<THREE.Mesh>(null);
  const cloudsRef = useRef<THREE.Mesh>(null);
  const earthTexture = useLoader(THREE.TextureLoader, "/textures/earth_day.jpg");
  const cloudTexture = useMemo(createCloudTexture, []);
  const { gl } = useThree();

  useEffect(() => {
    earthTexture.colorSpace = THREE.SRGBColorSpace;
    earthTexture.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
    earthTexture.needsUpdate = true;
    return () => cloudTexture.dispose();
  }, [cloudTexture, earthTexture, gl]);

  useFrame((_, delta) => {
    if (!animated) return;
    const step = Math.min(delta, 0.05);
    if (earthRef.current) earthRef.current.rotation.y += step * 0.018;
    if (cloudsRef.current) cloudsRef.current.rotation.y -= step * 0.025;
  });

  return (
    <group>
      <mesh ref={earthRef} rotation={[0.08, -0.25, 0]}>
        <sphereGeometry args={[EARTH_RADIUS, 72, 56]} />
        <meshStandardMaterial
          map={earthTexture}
          color="#d2e8ff"
          emissive="#071b32"
          emissiveIntensity={0.12}
          roughness={0.84}
          metalness={0.035}
        />
      </mesh>
      <mesh ref={cloudsRef} scale={1.008} rotation={[0.08, -0.25, 0]}>
        <sphereGeometry args={[EARTH_RADIUS, 64, 48]} />
        <meshStandardMaterial
          map={cloudTexture}
          color="#dcecff"
          transparent
          opacity={0.72}
          depthWrite={false}
          roughness={1}
        />
      </mesh>
      <mesh scale={1.05}>
        <sphereGeometry args={[EARTH_RADIUS, 48, 36]} />
        <shaderMaterial
          uniforms={{
            uSunDirection: { value: new THREE.Vector3(0.55, 0.36, 0.75).normalize() },
          }}
          vertexShader={`
            varying vec3 vNormal;
            varying vec3 vView;
            void main() {
              vec4 worldPosition = modelMatrix * vec4(position, 1.0);
              vNormal = normalize(mat3(modelMatrix) * normal);
              vView = normalize(cameraPosition - worldPosition.xyz);
              gl_Position = projectionMatrix * viewMatrix * worldPosition;
            }
          `}
          fragmentShader={`
            uniform vec3 uSunDirection;
            varying vec3 vNormal;
            varying vec3 vView;
            void main() {
              vec3 normal = normalize(vNormal);
              float rim = pow(1.0 - abs(dot(normal, normalize(vView))), 2.35);
              float sunrise = pow(max(dot(normal, normalize(uSunDirection)), 0.0), 2.0);
              vec3 atmosphere = mix(vec3(0.08, 0.42, 1.0), vec3(1.0, 0.47, 0.2), sunrise * 0.7);
              gl_FragColor = vec4(atmosphere, rim * (0.82 + sunrise * 0.16));
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }
          `}
          side={THREE.DoubleSide}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function SunriseFlare({ animated }: { animated: boolean }) {
  const texture = useMemo(createFlareTexture, []);
  const material = useRef<THREE.SpriteMaterial>(null);
  const elapsed = useRef(0);

  useEffect(() => () => texture.dispose(), [texture]);

  useFrame((_, delta) => {
    if (!animated || !material.current) return;
    elapsed.current += Math.min(delta, 0.05);
    material.current.opacity = 0.27 + Math.sin(elapsed.current * 0.42) * 0.035;
  });

  return (
    <sprite position={[3.05, 1.45, 3.1]} scale={[2.1, 2.1, 1]}>
      <spriteMaterial
        ref={material}
        map={texture}
        color="#ffd19b"
        transparent
        opacity={0.27}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </sprite>
  );
}

function SolarWing({ side }: { side: -1 | 1 }) {
  const panel = useRef<THREE.Group>(null);
  const elapsed = useRef(0);
  useFrame((_, delta) => {
    elapsed.current += Math.min(delta, 0.05);
    if (panel.current) {
      panel.current.rotation.y = side * 0.06 + Math.sin(elapsed.current * 0.3) * 0.018;
    }
  });

  return (
    <group ref={panel} position={[side * 0.1, 0, 0]}>
      <mesh position={[side * 0.29, 0, 0]}>
        <boxGeometry args={[0.4, 0.025, 0.29]} />
        <meshPhysicalMaterial
          color="#174b80"
          emissive="#0b2e55"
          emissiveIntensity={0.48}
          metalness={0.52}
          roughness={0.27}
          clearcoat={0.55}
          clearcoatRoughness={0.2}
        />
      </mesh>
      {[-0.1, 0, 0.1].map((z) => (
        <mesh key={z} position={[side * 0.29, 0.014, z]}>
          <boxGeometry args={[0.37, 0.003, 0.006]} />
          <meshBasicMaterial color="#55c9ff" transparent opacity={0.62} />
        </mesh>
      ))}
      {[-0.12, 0, 0.12].map((x) => (
        <mesh key={x} position={[side * (0.29 + x), 0.014, 0]}>
          <boxGeometry args={[0.005, 0.003, 0.27]} />
          <meshBasicMaterial color="#55c9ff" transparent opacity={0.42} />
        </mesh>
      ))}
    </group>
  );
}

interface SatelliteProps {
  radius: number;
  speed: number;
  phase: number;
  tilt: number;
  color: string;
  scale?: number;
  animated: boolean;
}

function Satellite({
  radius,
  speed,
  phase,
  tilt,
  color,
  scale = 1,
  animated,
}: SatelliteProps) {
  const orbit = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (!animated) return;
    const step = Math.min(delta, 0.05);
    if (orbit.current) orbit.current.rotation.y += step * speed;
    if (body.current) {
      body.current.rotation.y += step * 0.11;
      body.current.rotation.z += step * 0.02;
    }
  });

  return (
    <group rotation={[tilt, 0, 0]}>
      <group ref={orbit} rotation={[0, phase, 0]}>
        <group position={[radius, 0, 0]} scale={scale}>
          <group ref={body}>
            <mesh>
              <boxGeometry args={[0.14, 0.12, 0.14]} />
              <meshPhysicalMaterial
                color="#e5edf5"
                metalness={0.86}
                roughness={0.22}
                clearcoat={0.62}
                clearcoatRoughness={0.16}
                emissive={color}
                emissiveIntensity={0.18}
              />
            </mesh>
            <mesh position={[0, 0.09, 0]}>
              <cylinderGeometry args={[0.035, 0.055, 0.06, 8]} />
              <meshStandardMaterial color="#f0bc72" metalness={0.72} roughness={0.3} />
            </mesh>
            <SolarWing side={-1} />
            <SolarWing side={1} />
            <mesh position={[0, 0.015, 0.1]} rotation={[Math.PI / 2.5, 0, 0]}>
              <coneGeometry args={[0.07, 0.09, 8]} />
              <meshStandardMaterial color="#dce6ee" metalness={0.7} roughness={0.32} />
            </mesh>
            <mesh position={[0, -0.018, -0.11]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.018, 0.018, 0.19, 6]} />
              <meshBasicMaterial color={color} />
            </mesh>
            <mesh position={[0.09, -0.025, 0.035]} rotation={[0.2, 0.35, 0]}>
              <boxGeometry args={[0.045, 0.055, 0.055]} />
              <meshPhysicalMaterial color="#c99052" metalness={0.82} roughness={0.25} />
            </mesh>
            <mesh position={[-0.09, 0.025, -0.035]}>
              <sphereGeometry args={[0.018, 8, 6]} />
              <meshBasicMaterial color="#67ddff" />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}

interface OrbitTrackProps {
  radius: number;
  tilt: number;
  color: string;
  opacity: number;
  speed: number;
  phase: number;
  animated: boolean;
}

function OrbitTracer({
  curve,
  color,
  speed,
  phase,
  animated,
}: {
  curve: THREE.CatmullRomCurve3;
  color: string;
  speed: number;
  phase: number;
  animated: boolean;
}) {
  const tracer = useRef<THREE.Group>(null);
  const elapsed = useRef(0);
  const position = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    if (!animated || !tracer.current) return;
    elapsed.current += Math.min(delta, 0.05);
    const progress = THREE.MathUtils.euclideanModulo(
      phase / (Math.PI * 2) + (elapsed.current * speed) / (Math.PI * 2),
      1
    );
    curve.getPoint(progress, position);
    tracer.current.position.copy(position);
  });

  return (
    <group ref={tracer}>
      <mesh>
        <sphereGeometry args={[0.052, 12, 8]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh scale={2.2}>
        <sphereGeometry args={[0.052, 10, 8]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.3}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

function OrbitTrack({
  radius,
  tilt,
  color,
  opacity,
  speed,
  phase,
  animated,
}: OrbitTrackProps) {
  const { curve, geometry, glowGeometry } = useMemo(() => {
    const points = Array.from({ length: 129 }, (_, index) => {
      const angle = (index / 128) * Math.PI * 2;
      return new THREE.Vector3(radius * Math.cos(angle), 0, radius * 0.83 * Math.sin(angle));
    });
    const curve = new THREE.CatmullRomCurve3(points, true, "centripetal");
    return {
      curve,
      geometry: new THREE.TubeGeometry(curve, 160, 0.022, 5, true),
      glowGeometry: new THREE.TubeGeometry(curve, 160, 0.075, 5, true),
    };
  }, [radius]);

  useEffect(() => () => {
    geometry.dispose();
    glowGeometry.dispose();
  }, [geometry, glowGeometry]);

  return (
    <group rotation={[tilt, 0, 0]}>
      <mesh geometry={glowGeometry}>
        <meshBasicMaterial
          color={color}
          transparent
          opacity={opacity * 0.13}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh geometry={geometry}>
        <meshBasicMaterial
          color={color}
          transparent
          opacity={opacity}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <OrbitTracer
        curve={curve}
        color={color}
        speed={speed}
        phase={phase}
        animated={animated}
      />
    </group>
  );
}

interface DebrisProps {
  radius: number;
  speed: number;
  phase: number;
  tilt: number;
  size: number;
  animated: boolean;
}

function Debris({ radius, speed, phase, tilt, size, animated }: DebrisProps) {
  const orbit = useRef<THREE.Group>(null);
  const fragment = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (!animated) return;
    const step = Math.min(delta, 0.05);
    if (orbit.current) orbit.current.rotation.y += step * speed;
    if (fragment.current) {
      fragment.current.rotation.x += step * 0.42;
      fragment.current.rotation.z += step * 0.29;
    }
  });

  return (
    <group rotation={[tilt, 0, 0]}>
      <group ref={orbit} rotation={[0, phase, 0]}>
        <mesh ref={fragment} position={[radius, 0, 0]} scale={size}>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial
            color="#8995a8"
            emissive="#302a3d"
            emissiveIntensity={0.3}
            metalness={0.35}
            roughness={0.86}
          />
        </mesh>
      </group>
    </group>
  );
}

function ConjunctionMarker({ animated }: { animated: boolean }) {
  const marker = useRef<THREE.Group>(null);
  const ringMaterial = useRef<THREE.MeshBasicMaterial>(null);
  const pointLight = useRef<THREE.PointLight>(null);
  const elapsed = useRef(0);

  useFrame((_, delta) => {
    if (!animated || !marker.current) return;
    elapsed.current += Math.min(delta, 0.05);
    const phase = (elapsed.current % LOOP_SECONDS) / LOOP_SECONDS;
    const envelope = Math.max(0, 1 - Math.abs(phase - 0.39) / 0.16);
    const pulse = (Math.sin(elapsed.current * 6.2) + 1) * 0.5;
    marker.current.scale.setScalar(0.84 + envelope * (0.28 + pulse * 0.42));
    if (ringMaterial.current) ringMaterial.current.opacity = 0.16 + envelope * (0.48 + pulse * 0.3);
    if (pointLight.current) pointLight.current.intensity = envelope * (1.2 + pulse * 3);
  });

  return (
    <group ref={marker} position={[CONJUNCTION_RADIUS, 0.1, 0]}>
      <mesh>
        <sphereGeometry args={[0.085, 16, 12]} />
        <meshBasicMaterial color="#ff415c" />
      </mesh>
      <mesh rotation={[0.18, 0, 0]}>
        <torusGeometry args={[0.26, 0.012, 6, 48]} />
        <meshBasicMaterial
          ref={ringMaterial}
          color="#ff344f"
          transparent
          opacity={0.18}
          depthWrite={false}
        />
      </mesh>
      <mesh rotation={[0.18, 0, 0]}>
        <torusGeometry args={[0.47, 0.006, 4, 56]} />
        <meshBasicMaterial color="#ff344f" transparent opacity={0.32} depthWrite={false} />
      </mesh>
      <mesh rotation={[0.18, 0, 0]}>
        <torusGeometry args={[0.7, 0.003, 4, 56]} />
        <meshBasicMaterial color="#ff344f" transparent opacity={0.18} depthWrite={false} />
      </mesh>
      <pointLight ref={pointLight} color="#ff3154" intensity={0} distance={3.5} decay={2} />
    </group>
  );
}

function CinematicWorld({ motion }: { motion: SceneMotion }) {
  const { size } = useThree();
  const centerX = size.width < 700 ? 0.35 : motion.centerX;
  const sceneOffsetX = size.width < 700 ? 0.15 : 1.3;
  const animated = motion.animated;
  const camera = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const desired = useMemo(() => new THREE.Vector3(), []);
  const focus = useMemo(() => new THREE.Vector3(), []);
  const world = useRef<THREE.Group>(null);
  const elapsed = useRef(0);

  useFrame((state, delta) => {
    const step = Math.min(delta, 0.05);
    elapsed.current += step;
    if (world.current) world.current.position.x = centerX + sceneOffsetX;
    if (!animated) {
      state.camera.position.set(centerX, 1.5, 16);
      state.camera.lookAt(centerX, 0, 0);
      return;
    }

    const progress = (elapsed.current % LOOP_SECONDS) / LOOP_SECONDS;
    CAMERA_PATH.getPoint(progress, camera);
    LOOK_PATH.getPoint(progress, look);
    desired.set(
      camera.x + centerX + motion.pointer.current.x * 0.42,
      camera.y + motion.pointer.current.y * -0.24 - motion.scroll.current * 0.4,
      camera.z
    );
    focus.set(
      look.x + centerX + motion.pointer.current.x * 0.16,
      look.y + motion.pointer.current.y * -0.1 - motion.scroll.current * 0.18,
      look.z
    );
    const smoothing = 1 - Math.exp(-step * 2.3);
    state.camera.position.lerp(desired, smoothing);
    state.camera.lookAt(focus);
  });

  return (
    <>
      <Starfield count={motion.lowGraphics ? 520 : motion.animated ? 1250 : 850} />
      <ambientLight intensity={0.34} />
      <directionalLight position={[7, 5, 9]} intensity={4.4} color="#fff1d9" />
      <directionalLight position={[-8, -2, -5]} intensity={0.78} color="#2a78d0" />
      <group ref={world}>
        <Earth animated={animated} />
        <pointLight
          position={[2.8, 1.8, 4.5]}
          intensity={11}
          distance={14}
          decay={2}
          color="#ffc27f"
        />
        <SunriseFlare animated={animated} />
        <OrbitTrack
          radius={4.45}
          tilt={0.1}
          color="#4cdcff"
          opacity={0.9}
          speed={0.31}
          phase={-0.31 * 6.2}
          animated={animated}
        />
        <OrbitTrack
          radius={4.62}
          tilt={-0.1}
          color="#a876ff"
          opacity={0.82}
          speed={-0.25}
          phase={0.25 * 6.2}
          animated={animated}
        />
        <OrbitTrack
          radius={5.15}
          tilt={0.34}
          color="#4cdcff"
          opacity={0.25}
          speed={0.18}
          phase={-1.75}
          animated={animated}
        />
        <Satellite
          radius={4.45}
          speed={0.31}
          phase={-0.31 * 6.2}
          tilt={0.1}
          color="#4cdcff"
          scale={1.65}
          animated={animated}
        />
        <Satellite
          radius={4.62}
          speed={-0.25}
          phase={0.25 * 6.2}
          tilt={-0.1}
          color="#a876ff"
          scale={1.35}
          animated={animated}
        />
        <Satellite
          radius={5.15}
          speed={0.18}
          phase={-1.75}
          tilt={0.34}
          color="#62c9ff"
          scale={1.4}
          animated={animated}
        />
        <Debris radius={4.78} speed={0.42} phase={1.9} tilt={0.2} size={0.09} animated={animated} />
        <Debris radius={5.35} speed={-0.3} phase={3.8} tilt={-0.38} size={0.065} animated={animated} />
        <Debris radius={4.15} speed={0.26} phase={4.1} tilt={0.52} size={0.055} animated={animated} />
        <Debris radius={5.5} speed={-0.2} phase={5.3} tilt={0.12} size={0.075} animated={animated} />
        <ConjunctionMarker animated={animated} />
      </group>
    </>
  );
}

export function LandingCinematicScene({
  render3D,
  motionEnabled,
  className = "",
}: LandingCinematicSceneProps) {
  const sceneEnabled = render3D && motionEnabled;
  const containerRef = useRef<HTMLDivElement>(null);
  const pointer = useRef(new THREE.Vector2());
  const scroll = useRef(0);
  const [visible, setVisible] = useState(true);
  const [lowGraphics, setLowGraphics] = useState(false);

  useEffect(() => {
    const updatePointer = (event: PointerEvent) => {
      const bounds = containerRef.current?.getBoundingClientRect();
      if (!bounds || event.pointerType !== "mouse") return;
      if (
        event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom
      ) {
        pointer.current.set(0, 0);
        return;
      }
      pointer.current.set(
        ((event.clientX - bounds.left) / bounds.width - 0.5) * 2,
        ((event.clientY - bounds.top) / bounds.height - 0.5) * 2
      );
    };
    const updateScroll = () => {
      const height = Math.max(window.innerHeight, 1);
      scroll.current = THREE.MathUtils.clamp(window.scrollY / height, 0, 1);
    };
    const updateVisibility = () => setVisible(!document.hidden);
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(!document.hidden && Boolean(entry?.isIntersecting)),
      { rootMargin: "80px" }
    );
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener("pointermove", updatePointer, { passive: true });
    window.addEventListener("scroll", updateScroll, { passive: true });
    document.addEventListener("visibilitychange", updateVisibility);
    updateScroll();
    updateVisibility();
    setLowGraphics(
      (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4) ||
        window.matchMedia("(prefers-reduced-data: reduce)").matches
    );

    return () => {
      observer.disconnect();
      window.removeEventListener("pointermove", updatePointer);
      window.removeEventListener("scroll", updateScroll);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);

  const fallback = (
    <img
      src="/orbitguard-hero.jpg"
      alt="OrbitGuard AI — AI-Powered Space Collision Risk Intelligence"
      className="landing-cinematic-fallback"
    />
  );
  const errorFallback = (
    <img
      src="/orbitguard-hero.jpg"
      alt="OrbitGuard AI — AI-Powered Space Collision Risk Intelligence"
      className="landing-cinematic-error-fallback"
    />
  );

  return (
    <div
      ref={containerRef}
      data-testid="landing-hero-visual"
      data-webgl={sceneEnabled}
      className={`landing-cinematic-scene ${className}`}
      aria-label="Illustrative orbital scene, not live tracking"
    >
      {fallback}
      {sceneEnabled && (
        <WebGLBoundary fallback={errorFallback}>
          <Canvas
            className="landing-cinematic-canvas"
            dpr={lowGraphics ? 1 : [1, 1.35]}
            frameloop={!visible ? "never" : "always"}
            camera={{ position: [2.2, 1.5, 16], fov: 42, near: 0.1, far: 120 }}
            gl={{
              alpha: true,
              antialias: false,
              powerPreference: "high-performance",
              depth: true,
              stencil: false,
            }}
          >
            <Suspense fallback={null}>
              <CinematicWorld
                motion={{
                  pointer,
                  scroll,
                  animated: motionEnabled,
                  centerX: 2.2,
                  lowGraphics,
                }}
              />
            </Suspense>
          </Canvas>
        </WebGLBoundary>
      )}
    </div>
  );
}
