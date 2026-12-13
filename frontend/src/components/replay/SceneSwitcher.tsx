import { Camera, Globe2, Moon, Orbit, Presentation, Video } from "lucide-react";
import { Link } from "react-router-dom";
import { DEMO_CONFIG } from "../../replay/adapter";
import { useReplayStore } from "../../replay/useReplayStore";
import type { CameraShot, ReplaySceneId } from "../../replay/types";
import type { CuratedDemos } from "../../types/api";

const CAMERA_SHOTS: ReadonlyArray<{ id: CameraShot; label: string }> = [
  { id: "establishing", label: "Establishing" },
  { id: "tracking", label: "Tracking" },
  { id: "freeze", label: "Freeze T-48h" },
  { id: "encounter", label: "Encounter" },
  { id: "aftermath", label: "Aftermath" },
];

const SCENE_ORDER: readonly ReplaySceneId[] = [
  "rising_threat",
  "harmless_pass",
  "uncertain_fragile",
];

const SCENE_LABELS: Record<ReplaySceneId, string> = {
  rising_threat: "2: Manoeuvre / Baseline Miss",
  harmless_pass: "1: No Manoeuvre",
  uncertain_fragile: "3: Fragile / Slider Flip",
};

interface SceneSwitcherProps {
  curatedDemos?: CuratedDemos | null;
  onSelectEvent?: (eventId: string) => void;
}

export function SceneSwitcher({ curatedDemos = null, onSelectEvent }: SceneSwitcherProps) {
  const scene = useReplayStore((s) => s.scene);
  const storeEventId = useReplayStore((s) => s.eventId);
  const mode = useReplayStore((s) => s.mode);
  const cameraShot = useReplayStore((s) => s.cameraShot);
  const freeOrbit = useReplayStore((s) => s.freeOrbit);
  const celestialBody = useReplayStore((s) => s.celestialBody);

  const loadScene = useReplayStore((s) => s.loadScene);
  const setMode = useReplayStore((s) => s.setMode);
  const setCameraShot = useReplayStore((s) => s.setCameraShot);
  const setFreeOrbit = useReplayStore((s) => s.setFreeOrbit);
  const toggleCelestialBody = useReplayStore((s) => s.toggleCelestialBody);

  const isPresentation = mode === "presentation";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1B2A44] bg-[#0C1424] px-4 py-3">
      {/* 3 Curated Held-Out Scenes */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Curated Held-Out Scenes">
        {SCENE_ORDER.map((id, index) => {
          const meta = DEMO_CONFIG.scenes[id];
          const resolvedId =
            (id === "rising_threat"
              ? curatedDemos?.rising_risk_event_id
              : id === "harmless_pass"
                ? curatedDemos?.low_risk_event_id
                : curatedDemos?.fragile_event_id) ?? meta.event_id;
          const active = scene === id || storeEventId === resolvedId;
          return (
            <button
              key={id}
              type="button"
              data-testid={`scene-btn-${id}`}
              onClick={() => {
                onSelectEvent?.(resolvedId);
                void loadScene(id, { eventIdOverride: resolvedId, autoplay: true });
              }}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3.5 font-mono text-xs font-semibold transition ${
                active
                  ? "border-[#22D3EE] bg-[#22D3EE]/15 text-[#F1F5F9]"
                  : "border-[#1B2A44] bg-[#070D19] text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              <span className="rounded bg-[#1B2A44] px-1.5 py-0.5 text-[10px] text-[#22D3EE]">
                {index + 1}
              </span>
              <span>{SCENE_LABELS[id]}</span>
              <span className="hidden opacity-75 sm:inline">({resolvedId})</span>
            </button>
          );
        })}
      </div>

      {/* Camera & Display Controls (slimmed cleanly in Presentation mode) */}
      <div className="flex flex-wrap items-center gap-2">
        {!isPresentation && (
          <div className="hidden items-center gap-1 rounded-xl border border-[#1B2A44] bg-[#070D19] p-1 xl:flex">
            {CAMERA_SHOTS.map((shot) => {
              const active = !freeOrbit && cameraShot === shot.id;
              return (
                <button
                  key={shot.id}
                  type="button"
                  onClick={() => setCameraShot(shot.id)}
                  className={`min-h-[34px] rounded-lg px-2.5 font-mono text-[11px] font-medium transition ${
                    active ? "bg-[#22D3EE]/20 text-[#22D3EE]" : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  {shot.label}
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={() => setFreeOrbit(!freeOrbit)}
          aria-pressed={freeOrbit}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 font-mono text-xs font-semibold transition ${
            freeOrbit
              ? "border-[#F2A93B] bg-[#F2A93B]/15 text-[#F2A93B]"
              : "border-[#1B2A44] bg-[#070D19] text-[#CBD5E1] hover:border-[#22D3EE]"
          }`}
        >
          {freeOrbit ? (
            <Orbit className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{freeOrbit ? "Free Orbit ON" : "Auto Camera"}</span>
        </button>

        <button
          type="button"
          onClick={toggleCelestialBody}
          aria-label={`Switch celestial backdrop (currently ${celestialBody})`}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#1B2A44] bg-[#070D19] px-3 font-mono text-xs font-semibold text-[#CBD5E1] hover:border-[#22D3EE]"
        >
          {celestialBody === "earth" ? (
            <Globe2 className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
          )}
          <span>{celestialBody === "earth" ? "Earth" : "Moon"}</span>
        </button>

        <button
          type="button"
          data-testid="toggle-presentation-btn"
          aria-pressed={isPresentation}
          onClick={() => setMode(isPresentation ? "interactive" : "presentation")}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 font-mono text-xs font-semibold transition ${
            isPresentation
              ? "border-[#8B8CF8] bg-[#8B8CF8]/20 text-[#F1F5F9]"
              : "border-[#1B2A44] bg-[#070D19] text-[#CBD5E1] hover:border-[#8B8CF8]"
          }`}
        >
          <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isPresentation ? "Presentation ON" : "Present"}</span>
        </button>

        {!isPresentation && (
          <Link
            to="/dashboard/replay?record=1"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#1B2A44] bg-[#070D19] px-3 font-mono text-xs font-semibold text-[#CBD5E1] hover:border-[#22D3EE]"
            title="Open unobstructed 1920x1080 automated recording storyboard"
          >
            <Video className="h-3.5 w-3.5 text-[#E5533D]" aria-hidden="true" />
            <span>Record Mode</span>
          </Link>
        )}
      </div>
    </div>
  );
}
