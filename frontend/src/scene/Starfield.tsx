import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { SCENE_CONFIG } from "../replay/sceneConfig";

export interface StarfieldProps {
  liteMode?: boolean;
  allowAmbientMotion?: boolean;
}

function hash01(index: number, seed: number): number {
  const value = Math.sin(index * 45.164 + seed * 93.719) * 43758.5453;
  return value - Math.floor(value);
}

const STAR_VERTEX_SHADER = `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uPixelRatio;

  varying float vTwinkle;
  varying vec3 vColor;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float twinkle = 0.72 + 0.28 * sin(uTime * 1.45 + aPhase);
    vTwinkle = twinkle;
    vColor = aColor;
    float dist = max(1.0, -mvPosition.z);
    gl_PointSize = clamp(aSize * uPixelRatio * (185.0 / dist) * (0.9 + 0.1 * twinkle), 1.0, 9.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT_SHADER = `
  varying float vTwinkle;
  varying vec3 vColor;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float alpha = smoothstep(0.5, 0.08, d) * vTwinkle * 0.88;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

export function Starfield({
  liteMode = false,
  allowAmbientMotion = true,
}: StarfieldProps) {
  const count = liteMode ? 500 : SCENE_CONFIG.STAR_COUNT;

  const uniformsRef = useRef<{
    uTime: { value: number };
    uPixelRatio: { value: number };
  }>({
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
  });

  const geometry = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i += 1) {
      const u = hash01(i, 1.13);
      const v = hash01(i, 2.71);
      const w = hash01(i, 4.37);
      const s = hash01(i, 6.89);
      const tint = hash01(i, 9.17);

      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const isInnerShell = i % 2 === 0;
      const radius = isInnerShell ? 55 + w * 20 : 95 + w * 30;

      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = radius * Math.cos(phi);

      sizes[i] = isInnerShell ? 1.35 + s * 1.75 : 0.9 + s * 1.35;
      phases[i] = hash01(i, 11.53) * Math.PI * 2;

      if (tint < 0.14) {
        // Subtle cool cyan starlight
        colors[i * 3] = 0.72;
        colors[i * 3 + 1] = 0.90;
        colors[i * 3 + 2] = 0.99;
      } else if (tint < 0.24) {
        // Subtle warm stellar tint
        colors[i * 3] = 0.98;
        colors[i * 3 + 1] = 0.94;
        colors[i * 3 + 2] = 0.82;
      } else {
        // Crisp slate-white starlight
        colors[i * 3] = 0.88;
        colors[i * 3 + 1] = 0.92;
        colors[i * 3 + 2] = 0.97;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    geom.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    return geom;
  }, [count]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: uniformsRef.current,
        vertexShader: STAR_VERTEX_SHADER,
        fragmentShader: STAR_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    []
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  useFrame((state) => {
    uniformsRef.current.uTime.value = allowAmbientMotion
      ? state.clock.getElapsedTime()
      : 0;
    uniformsRef.current.uPixelRatio.value = state.gl.getPixelRatio();
  });

  return <points geometry={geometry} material={material} dispose={null} frustumCulled={false} />;
}
