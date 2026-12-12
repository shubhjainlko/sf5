import { Suspense, lazy } from "react";
import { Canvas } from "@react-three/fiber";
import { SCENE_CONFIG } from "../../replay/sceneConfig";
import { OrbitScene } from "../../scene/OrbitScene";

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
}

export default function ReplayCanvasStage({
  liteMode,
  allowAmbientMotion,
  motionReduced,
}: ReplayCanvasStageProps) {
  return (
    <Canvas
      dpr={liteMode ? [1, 1] : [1, 1.5]}
      camera={{ position: [18.5, 2.6, 15.8], fov: 42, near: 0.1, far: 320 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      aria-label="3D orbital conjunction simulation stage"
    >
      <color attach="background" args={[SCENE_CONFIG.COLORS.bg]} />

      <OrbitScene
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
        motionReduced={motionReduced}
      />

      {!liteMode && !motionReduced && (
        <Suspense fallback={null}>
          <LazyPostProcessing />
        </Suspense>
      )}
    </Canvas>
  );
}
