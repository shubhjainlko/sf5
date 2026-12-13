import { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  computeAssemblyDockFactor,
  type EncounterTelemetrySnapshot,
} from "../../utils/orbitalGeometry";

export interface OrbitSceneCanvasProps {
  mode: "hero" | "encounter";
  theme: "dark" | "light";
  motionReduced: boolean;
  showAssemblyOverlay: boolean;
  resetSignal: number;
  snapshot: EncounterTelemetrySnapshot | null;
  onWebGLError: () => void;
}

const EARTH_RADIUS = 2.0;
const ORBIT_RADIUS = 2.72;

function createProceduralEarthTextures(): {
  map: THREE.CanvasTexture;
  cloudsMap: THREE.CanvasTexture;
} {
  const width = 1024;
  const height = 512;

  // Land & ocean base texture with night-side illumination
  const earthCanvas = document.createElement("canvas");
  earthCanvas.width = width;
  earthCanvas.height = height;
  const eCtx = earthCanvas.getContext("2d");

  const continents: Array<[number, number, number, number, number]> = [
    [220, 148, 108, 68, -0.18], // North America
    [296, 268, 56, 106, 0.2], // South America
    [492, 132, 86, 52, 0.08], // Europe
    [526, 248, 86, 102, 0.12], // Africa
    [694, 154, 166, 94, 0.05], // Eurasia
    [814, 330, 82, 48, -0.12], // Australia
    [512, 476, 360, 32, 0], // Polar shelf
  ];

  if (eCtx) {
    const ocean = eCtx.createLinearGradient(0, 0, 0, height);
    ocean.addColorStop(0, "#0F274A");
    ocean.addColorStop(0.5, "#071428");
    ocean.addColorStop(1, "#0B1D3B");
    eCtx.fillStyle = ocean;
    eCtx.fillRect(0, 0, width, height);

    // Subtle lat/lon telemetry graticule
    eCtx.strokeStyle = "rgba(92, 194, 242, 0.08)";
    eCtx.lineWidth = 1;
    for (let x = 64; x < width; x += 64) {
      eCtx.beginPath();
      eCtx.moveTo(x, 0);
      eCtx.lineTo(x, height);
      eCtx.stroke();
    }
    for (let y = 64; y < height; y += 64) {
      eCtx.beginPath();
      eCtx.moveTo(0, y);
      eCtx.lineTo(width, y);
      eCtx.stroke();
    }

    for (const [cx, cy, rx, ry, rot] of continents) {
      eCtx.save();
      eCtx.beginPath();
      eCtx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
      eCtx.fillStyle = "#163B63";
      eCtx.fill();
      eCtx.strokeStyle = "rgba(92, 194, 242, 0.36)";
      eCtx.lineWidth = 2;
      eCtx.stroke();
      eCtx.restore();

    }

    // Illuminated coastal & orbital night-side light nodes
    const lights: Array<[number, number, number]> = [
      [210, 152, 65],
      [256, 166, 48],
      [304, 250, 42],
      [486, 138, 62],
      [528, 206, 45],
      [642, 174, 65],
      [740, 182, 74],
      [818, 326, 36],
    ];
    for (let i = 0; i < 320; i += 1) {
      const cluster = lights[i % lights.length];
      if (!cluster) continue;
      const [lx, ly, spread] = cluster;
      const s1 = Math.sin((i + 1) * 19.371) * 43758.5453;
      const s2 = Math.sin((i + 11) * 73.129) * 19432.171;
      const px = lx + (s1 - Math.floor(s1) - 0.5) * spread;
      const py = ly + (s2 - Math.floor(s2) - 0.5) * spread * 0.65;
      const bright = i % 7 === 0 ? "rgba(92, 194, 242, 0.72)" : "rgba(242, 169, 59, 0.55)";
      eCtx.fillStyle = bright;
      eCtx.fillRect(px, py, i % 5 === 0 ? 2.4 : 1.6, i % 5 === 0 ? 2.4 : 1.6);
    }
  }

  // Soft cloud layer overlay
  const cloudCanvas = document.createElement("canvas");
  cloudCanvas.width = 512;
  cloudCanvas.height = 256;
  const cCtx = cloudCanvas.getContext("2d");
  if (cCtx) {
    cCtx.clearRect(0, 0, 512, 256);
    for (let i = 0; i < 72; i += 1) {
      const a = Math.sin((i + 3) * 12.9898) * 43758.5453;
      const b = Math.sin((i + 17) * 78.233) * 29183.112;
      const u = (a - Math.floor(a)) * 512;
      const v = 24 + (b - Math.floor(b)) * 208;
      const rw = 26 + (i % 6) * 12;
      const rh = 7 + (i % 4) * 3.5;
      const grad = cCtx.createRadialGradient(u, v, 1, u, v, rw);
      grad.addColorStop(0, "rgba(226, 241, 255, 0.24)");
      grad.addColorStop(1, "rgba(226, 241, 255, 0)");
      cCtx.fillStyle = grad;
      cCtx.beginPath();
      cCtx.ellipse(u, v, rw, rh, 0.12, 0, Math.PI * 2);
      cCtx.fill();
    }
  }

  const map = new THREE.CanvasTexture(earthCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const cloudsMap = new THREE.CanvasTexture(cloudCanvas);
  cloudsMap.colorSpace = THREE.SRGBColorSpace;

  return { map, cloudsMap };
}

interface ModularSatelliteRig {
  root: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  dishModule: THREE.Group;
  dockGlow: THREE.Mesh;
  dockGlowMat: THREE.MeshBasicMaterial;
}

function createModularSatellite(scale = 1): ModularSatelliteRig {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  const busMat = new THREE.MeshStandardMaterial({
    color: "#CBD5E1",
    metalness: 0.72,
    roughness: 0.28,
  });
  const foilMat = new THREE.MeshStandardMaterial({
    color: "#F2A93B",
    metalness: 0.85,
    roughness: 0.24,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: "#0EA5E9",
    emissive: "#0284C7",
    emissiveIntensity: 0.45,
    metalness: 0.6,
    roughness: 0.22,
  });
  const dockGlowMat = new THREE.MeshBasicMaterial({
    color: "#5CC2F2",
    transparent: true,
    opacity: 0.65,
  });

  // Central octagonal bus + thermal collar
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 8), busMat);
  bus.rotation.z = Math.PI / 2;
  root.add(bus);

  const aftCap = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.08, 8), foilMat);
  aftCap.rotation.z = Math.PI / 2;
  aftCap.position.x = -0.14;
  root.add(aftCap);

  const dockGlow = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.015, 10, 24), dockGlowMat);
  dockGlow.rotation.x = Math.PI / 2;
  dockGlow.position.y = 0.09;
  root.add(dockGlow);

  // Left modular solar wing
  const leftWing = new THREE.Group();
  const lStrut = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.016, 0.02), foilMat);
  lStrut.position.z = -0.14;
  const lPanel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.014, 0.42), solarMat);
  lPanel.position.z = -0.36;
  leftWing.add(lStrut, lPanel);
  root.add(leftWing);

  // Right modular solar wing
  const rightWing = new THREE.Group();
  const rStrut = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.016, 0.02), foilMat);
  rStrut.position.z = 0.14;
  const rPanel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.014, 0.42), solarMat);
  rPanel.position.z = 0.36;
  rightWing.add(rStrut, rPanel);
  root.add(rightWing);

  // Zenith parabolic communications dish module
  const dishModule = new THREE.Group();
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 8), busMat);
  mast.position.y = 0.06;
  const dish = new THREE.Mesh(
    new THREE.ConeGeometry(0.1, 0.055, 16, 1, true),
    new THREE.MeshStandardMaterial({
      color: "#E2E8F0",
      metalness: 0.78,
      roughness: 0.2,
      side: THREE.DoubleSide,
    })
  );
  dish.position.y = 0.13;
  dish.rotation.x = Math.PI;
  dishModule.add(mast, dish);
  dishModule.position.y = 0.09;
  root.add(dishModule);

  return { root, leftWing, rightWing, dishModule, dockGlow, dockGlowMat };
}

function createOrbitLoopPoints(
  radius: number,
  tiltX: number,
  tiltZ: number,
  segments = 128
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const euler = new THREE.Euler(tiltX, 0, tiltZ);
  for (let i = 0; i <= segments; i += 1) {
    const theta = (i / segments) * Math.PI * 2;
    const p = new THREE.Vector3(Math.cos(theta) * radius, 0, Math.sin(theta) * radius);
    p.applyEuler(euler);
    pts.push(p);
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

export default function OrbitSceneCanvas({
  mode,
  theme,
  motionReduced,
  showAssemblyOverlay,
  resetSignal,
  snapshot,
  onWebGLError,
}: OrbitSceneCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({
    mode,
    theme,
    motionReduced,
    showAssemblyOverlay,
    snapshot,
  });
  stateRef.current = { mode, theme, motionReduced, showAssemblyOverlay, snapshot };

  const cameraCtrlRef = useRef({
    yaw: mode === "hero" ? 0.35 : 0.45,
    pitch: mode === "hero" ? 0.18 : 0.28,
    targetYaw: mode === "hero" ? 0.35 : 0.45,
    targetPitch: mode === "hero" ? 0.18 : 0.28,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });
  const cameraDistanceRef = useRef({
    current: mode === "hero" ? 6.15 : 6.45,
    target: mode === "hero" ? 6.15 : 6.45,
  });

  useEffect(() => {
    cameraCtrlRef.current.targetYaw = mode === "hero" ? 0.35 : 0.45;
    cameraCtrlRef.current.targetPitch = mode === "hero" ? 0.18 : 0.28;
    const resetDistance = mode === "hero" ? 6.15 : 6.45;
    cameraDistanceRef.current = { current: resetDistance, target: resetDistance };
  }, [resetSignal, mode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      onWebGLError();
      return;
    }

    const gl = renderer.getContext();
    if (!gl) {
      renderer.dispose();
      onWebGLError();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const initW = Math.max(container.clientWidth, 320);
    const initH = Math.max(container.clientHeight, 260);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.cursor = "grab";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.1, 100);
    // Lighting
    const ambient = new THREE.AmbientLight("#B8D4F8", 0.72);
    const keyLight = new THREE.DirectionalLight("#F8FAFC", 1.75);
    keyLight.position.set(6, 4.5, 5.5);
    const rimLight = new THREE.DirectionalLight("#38BDF8", 0.95);
    rimLight.position.set(-5.5, -2.5, -4);
    scene.add(ambient, keyLight, rimLight);

    // Starfield shell
    const starCount = 720;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const u = ((Math.sin(i * 17.31) * 43758.5453) % 1 + 1) % 1;
      const v = ((Math.sin(i * 53.71) * 19384.192) % 1 + 1) % 1;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 18 + (i % 7) * 1.4;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: "#E2E8F0",
      size: 0.08,
      transparent: true,
      opacity: 0.78,
      sizeAttenuation: true,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Planet Rig
    const planetGroup = new THREE.Group();
    planetGroup.rotation.z = 0.22;
    scene.add(planetGroup);

    const textures = createProceduralEarthTextures();
    let earthMaterial: THREE.MeshStandardMaterial | null = null;
    const earthMap = new THREE.TextureLoader().load(
      "/textures/earth_day.jpg",
      undefined,
      undefined,
      (error) => {
        console.error("Could not load the local Earth surface texture.", error);
        if (earthMaterial) {
          earthMaterial.map = textures.map;
          earthMaterial.needsUpdate = true;
        }
      }
    );
    earthMap.colorSpace = THREE.SRGBColorSpace;
    earthMap.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    earthMaterial = new THREE.MeshStandardMaterial({
      map: earthMap,
      roughness: 0.78,
      metalness: 0.03,
    });
    const earthMesh = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS, 64, 64),
      earthMaterial
    );
    planetGroup.add(earthMesh);

    const cloudMesh = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS + 0.03, 48, 48),
      new THREE.MeshStandardMaterial({
        map: textures.cloudsMap,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    planetGroup.add(cloudMesh);

    // Fresnel Atmosphere Glow Shell
    const atmoMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color("#5CC2F2") },
      },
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
          float rim = pow(clamp(0.74 - dot(vNormal, normalize(vViewPos)), 0.0, 1.0), 2.8);
          gl_FragColor = vec4(uColor, rim * 0.78);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
    });
    const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS + 0.16, 48, 48), atmoMat);
    planetGroup.add(atmoMesh);

    // Hero Modular Assembly Rig + Background Traffic
    const heroGroup = new THREE.Group();
    scene.add(heroGroup);

    const ringCyan = new THREE.Line(
      createOrbitLoopPoints(2.58, 0.42, -0.25),
      new THREE.LineBasicMaterial({ color: "#5CC2F2", transparent: true, opacity: 0.55 })
    );
    const ringAmber = new THREE.Line(
      createOrbitLoopPoints(2.86, -0.52, 0.34),
      new THREE.LineBasicMaterial({ color: "#F2A93B", transparent: true, opacity: 0.45 })
    );
    heroGroup.add(ringCyan, ringAmber);

    const heroSat = createModularSatellite(1.0);
    const wingSatA = createModularSatellite(0.42);
    const wingSatB = createModularSatellite(0.38);
    heroGroup.add(heroSat.root, wingSatA.root, wingSatB.root);

    // 200 orbital traffic particles (cyan active, amber debris, subtle crimson high-risk)
    const trafficCount = 200;
    const trafficPos = new Float32Array(trafficCount * 3);
    const trafficCol = new Float32Array(trafficCount * 3);
    const trafficMeta: Array<{ radius: number; speed: number; inc: number; phase: number }> = [];
    const cCyan = new THREE.Color("#5CC2F2");
    const cAmber = new THREE.Color("#F2A93B");
    const cRed = new THREE.Color("#EF4444");

    for (let i = 0; i < trafficCount; i += 1) {
      const frac = ((Math.sin(i * 31.7) * 43758.54) % 1 + 1) % 1;
      const radius = 2.32 + frac * 0.85;
      const speed = 0.16 + (1 - frac) * 0.18;
      const inc = (((Math.cos(i * 11.9) * 1982.3) % 1 + 1) % 1 - 0.5) * 1.45;
      const phase = (i / trafficCount) * Math.PI * 2;
      trafficMeta.push({ radius, speed, inc, phase });

      const color = i % 13 === 0 ? cRed : i % 3 === 0 ? cAmber : cCyan;
      trafficCol[i * 3] = color.r;
      trafficCol[i * 3 + 1] = color.g;
      trafficCol[i * 3 + 2] = color.b;
    }
    const trafficGeo = new THREE.BufferGeometry();
    trafficGeo.setAttribute("position", new THREE.BufferAttribute(trafficPos, 3));
    trafficGeo.setAttribute("color", new THREE.BufferAttribute(trafficCol, 3));
    const trafficPoints = new THREE.Points(
      trafficGeo,
      new THREE.PointsMaterial({
        size: 0.065,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
      })
    );
    heroGroup.add(trafficPoints);

    // Encounter Mode Rig (Primary cyan arc, Secondary amber arc, TCA Marker & Covariance Ellipsoid)
    const encounterGroup = new THREE.Group();
    scene.add(encounterGroup);

    const primaryArc = new THREE.Line(
      createOrbitLoopPoints(ORBIT_RADIUS, 0.36, -0.22),
      new THREE.LineBasicMaterial({ color: "#5CC2F2", transparent: true, opacity: 0.85 })
    );
    const debrisArc = new THREE.Line(
      createOrbitLoopPoints(ORBIT_RADIUS + 0.04, -0.44, 0.38),
      new THREE.LineBasicMaterial({ color: "#F2A93B", transparent: true, opacity: 0.82 })
    );
    encounterGroup.add(primaryArc, debrisArc);

    const encounterMarkerGroup = new THREE.Group();
    encounterGroup.add(encounterMarkerGroup);

    const ellipsoidFillMat = new THREE.MeshBasicMaterial({
      color: "#EF4444",
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const ellipsoidWireMat = new THREE.MeshBasicMaterial({
      color: "#EF4444",
      wireframe: true,
      transparent: true,
      opacity: 0.68,
    });
    const ellipsoidGeo = new THREE.SphereGeometry(1, 20, 14);
    const ellipsoidFill = new THREE.Mesh(ellipsoidGeo, ellipsoidFillMat);
    const ellipsoidWire = new THREE.Mesh(ellipsoidGeo, ellipsoidWireMat);
    encounterMarkerGroup.add(ellipsoidFill, ellipsoidWire);

    const tcaCoreMat = new THREE.MeshBasicMaterial({ color: "#FFFFFF" });
    const tcaCore = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 16), tcaCoreMat);
    const encounterSat = createModularSatellite(0.45);
    encounterSat.root.position.set(-0.24, 0.08, 0.16);
    const debrisMesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.065, 0),
      new THREE.MeshStandardMaterial({
        color: "#F2A93B",
        emissive: "#B45309",
        emissiveIntensity: 0.4,
        roughness: 0.4,
      })
    );
    debrisMesh.position.set(0.24, -0.06, -0.18);
    encounterMarkerGroup.add(tcaCore, encounterSat.root, debrisMesh);

    // Optional assembly overlay satellite inside encounter mode
    const encounterAssemblySat = createModularSatellite(0.86);
    encounterAssemblySat.root.position.set(-1.35, 1.38, 1.9);
    encounterGroup.add(encounterAssemblySat.root);

    // Pointer drag handlers
    const canvasEl = renderer.domElement;
    const onPointerDown = (ev: PointerEvent) => {
      cameraCtrlRef.current.dragging = true;
      cameraCtrlRef.current.lastX = ev.clientX;
      cameraCtrlRef.current.lastY = ev.clientY;
      canvasEl.style.cursor = "grabbing";
    };
    const onPointerMove = (ev: PointerEvent) => {
      if (!cameraCtrlRef.current.dragging) return;
      const dx = ev.clientX - cameraCtrlRef.current.lastX;
      const dy = ev.clientY - cameraCtrlRef.current.lastY;
      cameraCtrlRef.current.lastX = ev.clientX;
      cameraCtrlRef.current.lastY = ev.clientY;
      cameraCtrlRef.current.targetYaw += dx * 0.0065;
      cameraCtrlRef.current.targetPitch = Math.max(
        -1.05,
        Math.min(1.05, cameraCtrlRef.current.targetPitch + dy * 0.0055)
      );
    };
    const onPointerUp = () => {
      cameraCtrlRef.current.dragging = false;
      canvasEl.style.cursor = "grab";
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const zoom = cameraDistanceRef.current;
      zoom.target = Math.max(4.6, Math.min(10, zoom.target + event.deltaY * 0.006));
    };

    canvasEl.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    canvasEl.addEventListener("wheel", onWheel, { passive: false });

    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height);
    });
    resizeObserver.observe(container);

    const startMs = performance.now();
    let prevMs = startMs;
    let rafId = 0;

    const animate = (nowMs: number) => {
      if (document.hidden) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (nowMs - prevMs) / 1000);
      prevMs = nowMs;
      const elapsed = (nowMs - startMs) / 1000;

      const cur = stateRef.current;
      const isHero = cur.mode === "hero";
      heroGroup.visible = isHero;
      encounterGroup.visible = !isHero;
      starMat.opacity = cur.theme === "dark" ? 0.78 : 0.28;

      if (!cur.motionReduced) {
        earthMesh.rotation.y += 0.08 * dt;
        cloudMesh.rotation.y += 0.105 * dt;
        stars.rotation.y += 0.008 * dt;
        if (!cameraCtrlRef.current.dragging && isHero) {
          cameraCtrlRef.current.targetYaw += 0.03 * dt;
        }
      }

      // Smooth damped camera orbit
      const ctrl = cameraCtrlRef.current;
      ctrl.yaw += (ctrl.targetYaw - ctrl.yaw) * 0.09;
      ctrl.pitch += (ctrl.targetPitch - ctrl.pitch) * 0.09;
      const zoom = cameraDistanceRef.current;
      zoom.current += (zoom.target - zoom.current) * 0.09;
      camera.position.set(
        Math.sin(ctrl.yaw) * Math.cos(ctrl.pitch) * zoom.current,
        Math.sin(ctrl.pitch) * zoom.current,
        Math.cos(ctrl.yaw) * Math.cos(ctrl.pitch) * zoom.current
      );
      camera.lookAt(0, 0, 0);

      const dock = cur.motionReduced ? 1.0 : computeAssemblyDockFactor(elapsed);
      const sep = (1 - dock) * 0.34;

      if (isHero) {
        // Animate hero assembling modular satellite prominently along foreground arc
        const heroAngle = cur.motionReduced ? 0.4 : elapsed * 0.24;
        const hx = Math.cos(heroAngle) * 2.58;
        const hy = Math.sin(heroAngle) * 0.82 + 0.55;
        const hz = Math.sin(heroAngle) * 2.15 + 1.15;
        heroSat.root.position.set(hx, hy, hz);
        heroSat.root.lookAt(0, 0, 0);
        heroSat.leftWing.position.z = -sep;
        heroSat.rightWing.position.z = sep;
        heroSat.dishModule.position.y = 0.09 + sep * 0.85;
        heroSat.dockGlowMat.opacity = 0.25 + dock * 0.7;

        // Wing companion satellites on tilted orbits
        const a1 = (cur.motionReduced ? 2.1 : elapsed * 0.34) + 1.4;
        wingSatA.root.position.set(
          Math.cos(a1) * 2.58,
          Math.sin(a1) * 0.96,
          Math.sin(a1) * 2.28
        );
        wingSatA.root.lookAt(0, 0, 0);

        const a2 = (cur.motionReduced ? -1.1 : -elapsed * 0.28) + 3.2;
        wingSatB.root.position.set(
          Math.cos(a2) * 2.86,
          -Math.sin(a2) * 1.12,
          Math.sin(a2) * 2.5
        );
        wingSatB.root.lookAt(0, 0, 0);

        // Update 200 orbital traffic particles
        const posAttr = trafficGeo.getAttribute("position") as THREE.BufferAttribute;
        const tVal = cur.motionReduced ? 0 : elapsed;
        for (let i = 0; i < trafficCount; i += 1) {
          const meta = trafficMeta[i];
          if (!meta) continue;
          const th = meta.phase + tVal * meta.speed;
          const px = Math.cos(th) * meta.radius;
          const py = Math.sin(th) * Math.sin(meta.inc) * meta.radius;
          const pz = Math.sin(th) * Math.cos(meta.inc) * meta.radius;
          posAttr.setXYZ(i, px, py, pz);
        }
        posAttr.needsUpdate = true;
      } else {
        // Encounter mode updates from live EventSummary/EventDetail snapshot
        const snap = cur.snapshot;
        const bearing = snap?.approachBearingRad ?? 0.65;
        const ex = Math.cos(bearing) * ORBIT_RADIUS;
        const ey = Math.sin(bearing * 1.3) * 0.75;
        const ez = Math.sin(bearing) * ORBIT_RADIUS;
        encounterMarkerGroup.position.set(ex, ey, ez);

        const colorHex = snap?.visualState.colorHex ?? "#2BB3A8";
        ellipsoidFillMat.color.set(colorHex);
        ellipsoidWireMat.color.set(colorHex);

        const pulse =
          snap?.visualState.shouldPulse && !cur.motionReduced
            ? 1 + Math.sin(elapsed * 4.2) * 0.08
            : 1;
        const dims = snap?.ellipsoid ?? { rx: 0.34, ry: 0.28, rz: 0.42 };
        ellipsoidFill.scale.set(dims.rx * pulse, dims.ry * pulse, dims.rz * pulse);
        ellipsoidWire.scale.set(dims.rx * pulse, dims.ry * pulse, dims.rz * pulse);
        ellipsoidFillMat.opacity = snap?.visualState.shouldPulse
          ? 0.2 + Math.sin(elapsed * 4.2) * 0.08
          : 0.18;

        encounterSat.root.lookAt(0, 0, 0);
        if (!cur.motionReduced) {
          debrisMesh.rotation.x += 0.9 * dt;
          debrisMesh.rotation.y += 1.2 * dt;
        }

        encounterAssemblySat.root.visible = cur.showAssemblyOverlay;
        if (cur.showAssemblyOverlay) {
          encounterAssemblySat.leftWing.position.z = -sep;
          encounterAssemblySat.rightWing.position.z = sep;
          encounterAssemblySat.dishModule.position.y = 0.09 + sep * 0.85;
          encounterAssemblySat.dockGlowMat.opacity = 0.25 + dock * 0.7;
          encounterAssemblySat.root.lookAt(camera.position);
        }
      }

      renderer.render(scene, camera);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelAnimationFrame(rafId);
        return;
      }
      prevMs = performance.now();
      rafId = requestAnimationFrame(animate);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (!document.hidden) {
      rafId = requestAnimationFrame(animate);
    }

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      resizeObserver.disconnect();
      canvasEl.removeEventListener("pointerdown", onPointerDown);
      canvasEl.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);

      textures.map.dispose();
      textures.cloudsMap.dispose();
      earthMap.dispose();

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => m.dispose());
          } else {
            mat.dispose();
          }
        }
      });

      renderer.dispose();
      if (canvasEl.parentNode === container) {
        container.removeChild(canvasEl);
      }
    };
  }, [mode, onWebGLError]);

  return <div ref={mountRef} className="h-full w-full" aria-hidden="true" />;
}
