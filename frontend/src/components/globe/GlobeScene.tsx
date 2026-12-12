import { Suspense, lazy, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import type { EventSummary } from "../../types/api";
import { formatDecisionLabel } from "../../utils/format";
import { WebGLBoundary } from "./WebGLBoundary";
import { LegendPanel } from "./LegendPanel";
import type { GlobeCameraPreset, GlobeLayerState } from "./GlobeSceneCanvas";

const GlobeSceneCanvas = lazy(() => import("./GlobeSceneCanvas"));

interface GlobeSceneProps {
  events: EventSummary[];
  selectedEvent: EventSummary | null;
}

function StaticMissionGlobe({
  selectedEvent,
  theme,
}: {
  selectedEvent: EventSummary | null;
  theme: "dark" | "light";
}) {
  const isDark = theme === "dark";
  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <svg
        viewBox="0 0 640 380"
        className="h-full max-h-[380px] w-full max-w-[640px]"
        role="img"
        aria-label="Schematic orbital risk map"
      >
        <defs>
          <radialGradient id="og-mc-globe" cx="42%" cy="38%" r="60%">
            <stop offset="0%" stopColor={isDark ? "#1E3A8A" : "#38BDF8"} stopOpacity="0.9" />
            <stop offset="62%" stopColor={isDark ? "#0C1A38" : "#1D4ED8"} stopOpacity="0.96" />
            <stop offset="100%" stopColor={isDark ? "#050A14" : "#0F172A"} stopOpacity="1" />
          </radialGradient>
        </defs>

        <ellipse
          cx="290"
          cy="195"
          rx="236"
          ry="78"
          transform="rotate(-14 290 195)"
          fill="none"
          stroke="#22D3EE"
          strokeOpacity="0.28"
          strokeWidth="1.2"
          strokeDasharray="5 5"
        />
        <ellipse
          cx="290"
          cy="195"
          rx="212"
          ry="92"
          transform="rotate(24 290 195)"
          fill="none"
          stroke="#8B8CF8"
          strokeOpacity="0.24"
          strokeWidth="1.2"
        />
        <circle
          cx="290"
          cy="195"
          r="128"
          fill="url(#og-mc-globe)"
          stroke={isDark ? "#22D3EE" : "#0284C7"}
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />

        {/* Schematic orbital shell points */}
        <circle cx="135" cy="148" r="3" fill="#2BB3A8" />
        <circle cx="164" cy="242" r="3" fill="#22D3EE" />
        <circle cx="388" cy="112" r="3.5" fill="#F2A93B" />
        <circle cx="448" cy="212" r="3.5" fill="#E5533D" />
        <circle cx="218" cy="96" r="3" fill="#2BB3A8" />
        <circle cx="354" cy="272" r="3" fill="#22D3EE" />

        {selectedEvent && (
          <>
            <path
              d="M 104 234 Q 214 148 338 142 T 482 162"
              fill="none"
              stroke="#22D3EE"
              strokeWidth="2.4"
            />
            <path
              d="M 456 266 Q 388 184 338 142 T 218 88"
              fill="none"
              stroke="#E5533D"
              strokeWidth="2.4"
            />
            <circle cx="338" cy="142" r="6.5" fill="#F2A93B" />
          </>
        )}
      </svg>
    </div>
  );
}

export function GlobeScene({ events, selectedEvent }: GlobeSceneProps) {
  const { theme } = useTheme();
  const { render3D, allowAmbientMotion } = useLiteMode();
  const [cameraPreset, setCameraPreset] = useState<GlobeCameraPreset>("orbital");
  const [layers, setLayers] = useState<GlobeLayerState>({
    pointCloud: true,
    conjunctionPaths: true,
    atmosphere: true,
  });

  function handleToggleLayer(key: keyof GlobeLayerState) {
    setLayers((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }

  return (
    <section
      aria-label="Mission Control Orbital Globe"
      className="relative h-[430px] overflow-hidden rounded-3xl border border-subtle bg-surface sm:h-[490px]"
    >
      <div
        aria-hidden="true"
        className="bg-starfield pointer-events-none absolute inset-0 opacity-85"
      />

      {render3D ? (
        <WebGLBoundary fallback={<StaticMissionGlobe selectedEvent={selectedEvent} theme={theme} />}>
          <Suspense fallback={<StaticMissionGlobe selectedEvent={selectedEvent} theme={theme} />}>
            <GlobeSceneCanvas
              events={events}
              selectedEvent={selectedEvent}
              layers={layers}
              cameraPreset={cameraPreset}
              allowAmbientMotion={allowAmbientMotion}
              theme={theme}
            />
          </Suspense>
        </WebGLBoundary>
      ) : (
        <StaticMissionGlobe selectedEvent={selectedEvent} theme={theme} />
      )}

      {/* Top-left telemetry tag + selected conjunction HUD */}
      <div className="pointer-events-none absolute left-4 top-4 right-4 flex flex-wrap items-start justify-between gap-3">
        <div className="pointer-events-auto space-y-2">
          <div className="glass-overlay inline-flex items-center gap-2 rounded-full border border-subtle px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-secondary">
            <span>Illustrative schematic · Not to scale</span>
          </div>

          {selectedEvent && (
            <div className="glass-overlay rounded-2xl border border-subtle p-3.5 shadow-xl">
              <div className="font-mono text-[10px] uppercase tracking-widest text-secondary">
                Selected Conjunction
              </div>
              <div className="mt-1 flex items-center gap-2.5">
                <span className="font-mono text-base font-bold text-ink">
                  {selectedEvent.event_id}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    selectedEvent.decision === "MANOEUVRE"
                      ? "bg-[#E5533D]/15 text-[#B91C1C] dark:text-[#F87171]"
                      : "bg-[#2BB3A8]/15 text-[#0F766E] dark:text-[#2BB3A8]"
                  }`}
                >
                  {formatDecisionLabel(selectedEvent.decision, true)}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-3 font-mono text-[11px] text-secondary">
                <span>T-{selectedEvent.latest_time_to_tca.toFixed(1)}d</span>
                <span>P={Math.round(selectedEvent.manoeuvre_probability * 100)}%</span>
                <span>{selectedEvent.stability_status}</span>
              </div>
              <Link
                to={`/dashboard/events/${encodeURIComponent(selectedEvent.event_id)}`}
                className="mt-2.5 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0284C7]/12 px-3.5 font-mono text-xs font-semibold text-[#0284C7] transition hover:bg-[#0284C7]/20 dark:bg-[#22D3EE]/12 dark:text-[#22D3EE]"
              >
                Open Collision Center
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>

        <LegendPanel
          events={events}
          layers={layers}
          onToggleLayer={handleToggleLayer}
          cameraPreset={cameraPreset}
          onSelectPreset={setCameraPreset}
        />
      </div>
    </section>
  );
}
