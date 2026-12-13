import { useState } from "react";
import { Link } from "react-router-dom";
import { Cpu, FlaskConical, Settings as SettingsIcon, SlidersHorizontal, Terminal } from "lucide-react";
import { FirewallProbe } from "../components/analytics/FirewallProbe";
import { useLiteMode } from "../context/LiteModeContext";
import { useDevFpsEnabled } from "../utils/developerPrefs";
import { CALLSIGN_STORAGE_KEY, readStoredCallsign } from "./LoginView";

interface SettingsViewProps {
  activeCostRatio: number;
  onCostRatioChange: (next: number) => void;
}

export function SettingsView({ activeCostRatio, onCostRatioChange }: SettingsViewProps) {
  const { liteMode, toggleLiteMode } = useLiteMode();
  const [devFps, setDevFps] = useDevFpsEnabled();
  const [callsign, setCallsign] = useState(readStoredCallsign);
  const [savedNote, setSavedNote] = useState(false);

  function saveCallsign(next: string) {
    setCallsign(next);
    try {
      window.localStorage.setItem(CALLSIGN_STORAGE_KEY, next.trim() || "FD-OPS-01");
      setSavedNote(true);
      window.setTimeout(() => setSavedNote(false), 1800);
    } catch {
      // Ignore storage failures cleanly
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-5 sm:p-6">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-ink">
            <SettingsIcon className="h-5 w-5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
            <span>Console Settings &amp; Verification</span>
          </h1>
          <p className="mt-1 text-sm text-secondary">
            Manage operator preferences, graphics fallback mode, developer telemetry, and T-48h firewall verification.
          </p>
        </div>

        <Link
          to="/dashboard"
          className="inline-flex min-h-[44px] items-center rounded-xl border border-subtle bg-elevated px-4 text-xs font-semibold text-ink transition hover:border-accentCyan/60"
        >
          Back to Mission Control
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-subtle bg-surface p-5">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-ink">
            <Cpu className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
            <span>3D Rendering &amp; Performance</span>
          </h2>
          <p className="mt-1 text-xs text-secondary">
            Switch between Three.js orbital scenes and lightweight SVG schematics. Color theme (Light/Dark) is toggled in the top navigation bar.
          </p>

          <div className="mt-4 flex items-center justify-between rounded-xl border border-subtle bg-elevated/60 p-4">
            <div>
              <div className="text-sm font-semibold text-ink">Lite Graphics Mode</div>
              <div className="text-xs text-secondary">
                Disables Three.js post-processing and uses static 2D vectors.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={liteMode}
              onClick={toggleLiteMode}
              className={`min-h-[44px] min-w-[84px] rounded-xl border px-3 text-xs font-semibold transition ${
                liteMode
                  ? "border-accentCyan bg-accentCyan/15 text-ink"
                  : "border-subtle bg-surface text-secondary hover:text-ink"
              }`}
            >
              {liteMode ? "Lite ON" : "3D Active"}
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-subtle bg-surface p-5">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-ink">
            <SlidersHorizontal className="h-4 w-4 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
            <span>Default Policy &amp; Callsign</span>
          </h2>
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <div className="flex items-center justify-between">
                <label htmlFor="settings-cost-ratio" className="text-xs font-semibold text-secondary">
                  Default Cost Ratio (Miss vs. Burn)
                </label>
                <span className="font-mono text-lg font-bold tabular-nums text-[#B45309] dark:text-[#F2A93B]">
                  {activeCostRatio}:1
                </span>
              </div>
              <input
                id="settings-cost-ratio"
                type="range"
                min={10}
                max={100}
                step={5}
                value={activeCostRatio}
                onChange={(e) => onCostRatioChange(Number(e.target.value))}
                className="cost-slider mt-2 h-9 w-full cursor-pointer"
              />
            </div>

            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <div className="flex items-center justify-between">
                <label htmlFor="settings-callsign" className="text-xs font-semibold text-secondary">
                  Operator Callsign
                </label>
                {savedNote && (
                  <span className="text-xs font-semibold text-[#0F766E] dark:text-[#2BB3A8]">
                    Saved
                  </span>
                )}
              </div>
              <input
                id="settings-callsign"
                type="text"
                maxLength={24}
                value={callsign}
                onChange={(e) => saveCallsign(e.target.value)}
                className="mt-2 h-11 w-full rounded-xl border border-subtle bg-surface px-3 font-mono text-sm text-ink focus:border-accentCyan focus:outline-none"
              />
            </div>
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-subtle bg-surface p-5">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-ink">
          <Terminal className="h-4 w-4 text-[#0F766E] dark:text-[#2BB3A8]" aria-hidden="true" />
          <span>Developer Diagnostics</span>
        </h2>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-subtle bg-elevated/60 p-4">
          <div>
            <div className="text-sm font-semibold text-ink">Show FPS Meter in Top Bar</div>
            <div className="text-xs text-secondary">
              Hidden by default so flight-dynamics chrome remains clean during operations.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={devFps}
            data-testid="settings-dev-fps-toggle"
            onClick={() => setDevFps(!devFps)}
            className={`min-h-[44px] min-w-[84px] rounded-xl border px-3 text-xs font-semibold transition ${
              devFps
                ? "border-accentCyan bg-accentCyan/15 text-ink"
                : "border-subtle bg-surface text-secondary hover:text-ink"
            }`}
          >
            {devFps ? "Shown" : "Hidden"}
          </button>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2 px-1 text-sm font-semibold text-ink">
          <FlaskConical className="h-4 w-4 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
          <span>Runtime Temporal Isolation Verification</span>
        </div>
        <FirewallProbe activeCostRatio={activeCostRatio} />
      </section>
    </div>
  );
}
