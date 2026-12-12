import { Canvas } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import type { EncounterFrameState } from "../../replay/geometry";
import type { CameraShot, CelestialBody } from "../../replay/types";
import { CameraDirector } from "./CameraDirector";
import { EncounterScene } from "./EncounterScene";
import { OrbitScene } from "./OrbitScene";

interface ReplayCanvasStageProps {
  frame: EncounterFrameState;
  celestialBody: CelestialBody;
  cameraShot: CameraShot;
  freeOrbit: boolean;
  riskAccent: string;
  burnSizeScale: number;
  liteMode: boolean;
  allowAmbientMotion: boolean;
  motionReduced: boolean;
}

export default function ReplayCanvasStage({
  frame,
  celestialBody,
  cameraShot,
  freeOrbit,
  riskAccent,
  burnSizeScale,
  liteMode,
  allowAmbientMotion,
  motionReduced,
}: ReplayCanvasStageProps) {
  return (
    <Canvas
      dpr={liteMode ? [1, 1] : [1, 1.5]}
      camera={{ position: [4.1, 2.25, 6.2], fov: 40 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      aria-label="3D orbital conjunction simulation stage"
    >
      <color attach="background" args={["#05080F"]} />
      <ambientLight intensity={0.62} color="#B8D4F5" />
      <directionalLight position={[6, 3.5, 5]} intensity={2.2} color="#F8FAFC" />
      <pointLight position={[14, 4, 4]} intensity={1.4} color="#22D3EE" />

      <CameraDirector
        cameraShot={cameraShot}
        freeOrbit={freeOrbit}
        frame={frame}
        motionReduced={motionReduced}
      />

      <OrbitScene
        frame={frame}
        celestialBody={celestialBody}
        riskAccent={riskAccent}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
      />

      <EncounterScene
        frame={frame}
        riskAccent={riskAccent}
        burnSizeScale={burnSizeScale}
        liteMode={liteMode}
        allowAmbientMotion={allowAmbientMotion}
      />

      {!liteMode && !motionReduced && (
        <EffectComposer multisampling={0}>
          <Bloom luminanceThreshold={0.92} intensity={0.65} mipmapBlur />
        </EffectComposer>
      )}
    </Canvas>
  );
}
