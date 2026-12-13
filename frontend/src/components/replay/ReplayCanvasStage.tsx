import { Suspense, lazy, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import type { ScaleBarSpec } from "../../replay/encounterMath";
import { SCENE_CONFIG } from "../../replay/sceneConfig";
import { ENCOUNTER_FULL_DAYS, ENCOUNTER_START_DAYS } from "../../replay/shots";
import { useReplayStore } from "../../replay/useReplayStore";
import { CameraDirector, type EncounterFramingState } from "../../scene/CameraDirector";
import { EncounterScene } from "../../scene/EncounterScene";
import { OrbitScene } from "../../scene/OrbitScene";
import { Starfield } from "../../scene/Starfield";

const LazyPostProcessing = lazy(async () => {
  const { Bloom, EffectComposer } = await import("@react-three/postprocessing");
  function PostProcessingEffects() {
    return (
      <EffectComposer multisampling={0}>
        <Bloom luminanceThreshold={0.92} intensity={0.62} mipmapBlur />
      </EffectComposer>
    );
  }
  return { default: PostProcessingEffects };
});

export interface ReplayCanvasStageProps {
  liteMode: boolean;
  allowAmbientMotion: boolean;
  motionReduced: boolean;
  paused?: boolean;
  onScaleBarChange?: (spec: ScaleBarSpec) => void;
  onReady?: () => void;
  onContextLost?: () => void;
}

function smoothstep01(x: number): number {
  const c = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}

export default function ReplayCanvasStage({
  liteMode,
  allowAmbientMotion,
  motionReduced,
  paused = false,
  onScaleBarChange,
  onReady,
  onContextLost,
}: ReplayCanvasStageProps) {
  const tDays = useReplayStore((s) => s.tDays);
  const encounterBlend = smoothstep01(
    (ENCOUNTER_START_DAYS - tDays) / (ENCOUNTER_START_DAYS - ENCOUNTER_FULL_DAYS)
  );

  const encounterFramingRef = useRef<EncounterFramingState>({
    primaryPos: [0, 0, 0],
    secondaryPos: [0.4, 0, 0],
    alteredEndPos: [1, 0, 0],
    relVelDir: [0, 0, 1],
  });

  return (
    <Canvas
      frameloop={paused ? "never" : "always"}
      dpr={liteMode ? [1, 1] : [1, 1.5]}
      camera={{ position: [18.5, 2.6, 15.8], fov: 42, near: 0.1, far: 320 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      onCreated={({ gl, invalidate }) => {
        onReady?.();
        gl.domElement.addEventListener("webglcontextlost", (event) => {
          event.preventDefault();
          onContextLost?.();
        });
        invalidate();
      }}
      aria-label="3D orbital conjunction simulation stage"
    >
      <color attach="background" args={[SCENE_CONFIG.COLORS.bg]} />

      {/* Persistent Starfield across Orbit <-> Encounter crossfade */}
      <Starfield liteMode={liteMode} allowAmbientMotion={allowAmbientMotion} />

      <CameraDirector
        motionReduced={motionReduced}
        encounterFramingRef={encounterFramingRef}
      />

      {encounterBlend < 0.999 && (
        <OrbitScene
          opacity={1 - encounterBlend}
          liteMode={liteMode}
          allowAmbientMotion={allowAmbientMotion}
          motionReduced={motionReduced}
        />
      )}

      {encounterBlend > 0.001 && (
        <EncounterScene
          opacity={encounterBlend}
          liteMode={liteMode}
          allowAmbientMotion={allowAmbientMotion}
          motionReduced={motionReduced}
          framingRef={encounterFramingRef}
          onScaleBarChange={onScaleBarChange}
        />
      )}

      {!liteMode && !motionReduced && (
        <Suspense fallback={null}>
          <LazyPostProcessing />
        </Suspense>
      )}
    </Canvas>
  );
}
