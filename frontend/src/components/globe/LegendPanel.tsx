import { useState } from "react";
import { Bookmark, Check, Eye, Layers, MapPin } from "lucide-react";
import type { EventSummary } from "../../types/api";
import { classifyEventRisk } from "../../utils/format";
import type { GlobeCameraPreset, GlobeLayerState } from "./GlobeSceneCanvas";

interface LegendPanelProps {
  events: EventSummary[];
  layers: GlobeLayerState;
  onToggleLayer: (key: keyof GlobeLayerState) => void;
  cameraPreset: GlobeCameraPreset;
  onSelectPreset: (preset: GlobeCameraPreset) => void;
}

const BOOKMARKS: Array<{ id: GlobeCameraPreset; label: string }> = [
  { id: "orbital", label: "Orbital Default" },
  { id: "polar", label: "North Polar View" },
  { id: "horizon", label: "Equatorial Limb" },
];

export function LegendPanel({
  events,
  layers,
  onToggleLayer,
  cameraPreset,
  onSelectPreset,
}: LegendPanelProps) {
  const [legendOpen, setLegendOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );
  const [layersOpen, setLayersOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [savedBookmarkLabel, setSavedBookmarkLabel] = useState<string | null>(null);

  const counts = events.reduce(
    (acc, ev) => {
      const cls = classifyEventRisk(ev.decision, ev.stability_status, ev.risk_tier);
      acc[cls] += 1;
      return acc;
    },
    { safe: 0, watch: 0, review: 0, manoeuvre: 0 }
  );

  function handleSaveView() {
    const active = BOOKMARKS.find((b) => b.id === cameraPreset)?.label ?? "Custom Orbit";
    setSavedBookmarkLabel(`Pinned: ${active}`);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  }

  return (
    <div className="pointer-events-none flex flex-col items-end gap-2">
      <div className="glass-overlay pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl border border-subtle p-1 shadow-xl">
        <button
          type="button"
          onClick={handleSaveView}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 font-mono text-[11px] font-medium text-ink transition hover:bg-elevated"
        >
          {savedNotice ? (
            <Check className="h-3.5 w-3.5 text-[#2BB3A8]" aria-hidden="true" />
          ) : (
            <MapPin className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          )}
          <span>{savedNotice ? "Saved" : "Save view"}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setBookmarksOpen((prev) => !prev);
            setLayersOpen(false);
          }}
          aria-expanded={bookmarksOpen}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 font-mono text-[11px] font-medium transition ${
            bookmarksOpen ? "bg-elevated text-ink" : "text-secondary hover:bg-elevated hover:text-ink"
          }`}
        >
          <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Bookmarks</span>
        </button>

        <button
          type="button"
          onClick={() => setLegendOpen((prev) => !prev)}
          aria-expanded={legendOpen}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 font-mono text-[11px] font-medium transition ${
            legendOpen ? "bg-elevated text-ink" : "text-secondary hover:bg-elevated hover:text-ink"
          }`}
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Legend</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setLayersOpen((prev) => !prev);
            setBookmarksOpen(false);
          }}
          aria-expanded={layersOpen}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 font-mono text-[11px] font-medium transition ${
            layersOpen ? "bg-elevated text-ink" : "text-secondary hover:bg-elevated hover:text-ink"
          }`}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Layers</span>
        </button>
      </div>

      {bookmarksOpen && (
        <div className="glass-overlay pointer-events-auto w-56 rounded-2xl border border-subtle p-2 shadow-2xl">
          <div className="px-2 py-1 font-mono text-[10px] uppercase tracking-widest text-secondary">
            Camera Bookmarks
          </div>
          {BOOKMARKS.map((bm) => (
            <button
              key={bm.id}
              type="button"
              onClick={() => {
                onSelectPreset(bm.id);
                setBookmarksOpen(false);
              }}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-xs font-medium transition ${
                cameraPreset === bm.id
                  ? "bg-accentCyan/15 text-ink"
                  : "text-secondary hover:bg-elevated hover:text-ink"
              }`}
            >
              <span>{bm.label}</span>
              {cameraPreset === bm.id && (
                <span className="h-2 w-2 rounded-full bg-[#22D3EE]" aria-hidden="true" />
              )}
            </button>
          ))}
          {savedBookmarkLabel && (
            <div className="mt-1 border-t border-subtle px-2 pt-2 font-mono text-[10px] text-[#0F766E] dark:text-[#2BB3A8]">
              {savedBookmarkLabel}
            </div>
          )}
        </div>
      )}

      {layersOpen && (
        <div className="glass-overlay pointer-events-auto w-60 rounded-2xl border border-subtle p-2 shadow-2xl">
          <div className="px-2 py-1 font-mono text-[10px] uppercase tracking-widest text-secondary">
            Overlay Layers
          </div>
          {(
            [
              { key: "pointCloud", label: "Risk Point Cloud" },
              { key: "conjunctionPaths", label: "Converging Tracks" },
              { key: "atmosphere", label: "Atmosphere Rim" },
            ] as const
          ).map((layer) => (
            <button
              key={layer.key}
              type="button"
              role="switch"
              aria-checked={layers[layer.key]}
              onClick={() => onToggleLayer(layer.key)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-xs font-medium text-ink transition hover:bg-elevated"
            >
              <span>{layer.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                  layers[layer.key]
                    ? "bg-[#22D3EE]/15 text-[#0284C7] dark:text-[#22D3EE]"
                    : "bg-elevated text-secondary"
                }`}
              >
                {layers[layer.key] ? "ON" : "OFF"}
              </span>
            </button>
          ))}
        </div>
      )}

      {legendOpen && (
        <div className="glass-overlay pointer-events-auto w-60 rounded-2xl border border-subtle p-3.5 shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-widest text-secondary">
              Risk Classes
            </span>
            <span className="font-mono text-[10px] text-secondary">Schema map</span>
          </div>
          <ul className="mt-2.5 space-y-2 text-xs">
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-ink">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2BB3A8]" aria-hidden="true" />
                Safe
              </span>
              <span className="font-mono tabular-nums text-secondary">{counts.safe}</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-ink">
                <span className="h-2.5 w-2.5 rounded-full bg-[#22D3EE]" aria-hidden="true" />
                Watch
              </span>
              <span className="font-mono tabular-nums text-secondary">{counts.watch}</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-ink">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F2A93B]" aria-hidden="true" />
                Review Flagged
              </span>
              <span className="font-mono tabular-nums text-secondary">{counts.review}</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-ink">
                <span className="h-2.5 w-2.5 rounded-full bg-[#E5533D]" aria-hidden="true" />
                Manoeuvre
              </span>
              <span className="font-mono tabular-nums text-secondary">{counts.manoeuvre}</span>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
