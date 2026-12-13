import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ChevronDown,
  Database,
  Keyboard,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import type { HealthResponse, PolicyId } from "../../types/api";
import { useDevFpsEnabled } from "../../utils/developerPrefs";
import { readStoredCallsign } from "../../views/LoginView";
import { PolicySelector } from "./PolicySelector";

interface TopBarProps {
  apiOnline: boolean;
  useMock: boolean;
  health: HealthResponse;
  totalEvents: number;
  searchQuery: string;
  onOpenCommandPalette: () => void;
  onOpenShortcutHelp: () => void;
  onPolicySelected?: (policyId: PolicyId, defaultCostRatio: number) => void;
}

function formatUtcClock(now: Date): string {
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  const ss = String(now.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss} UTC`;
}

function getCallsignInitials(callsign: string): string {
  const clean = callsign.replace(/[^A-Za-z0-9]/g, "");
  return clean.slice(0, 2).toUpperCase() || "FD";
}

export function TopBar({
  apiOnline,
  useMock,
  health,
  totalEvents,
  searchQuery,
  onOpenCommandPalette,
  onOpenShortcutHelp,
  onPolicySelected,
}: TopBarProps) {
  const { theme, toggleTheme } = useTheme();
  const [devFpsEnabled] = useDevFpsEnabled();
  const [healthOpen, setHealthOpen] = useState(false);
  const [utcNow, setUtcNow] = useState<string>(() => formatUtcClock(new Date()));
  const [fps, setFps] = useState<number>(60);
  const callsign = useMemo(() => readStoredCallsign(), []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setUtcNow(formatUtcClock(new Date()));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!devFpsEnabled) return;
    let frames = 0;
    let lastSample = performance.now();
    let rafId = 0;

    function measure(now: number) {
      frames += 1;
      const elapsed = now - lastSample;
      if (elapsed >= 1000) {
        setFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        lastSample = now;
      }
      rafId = window.requestAnimationFrame(measure);
    }

    rafId = window.requestAnimationFrame(measure);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [devFpsEnabled]);

  const statusChip = apiOnline
    ? {
        label: "SYSTEMS NOMINAL",
        dotClass: "bg-[#2BB3A8]",
        textClass: "text-[#5EEAD4] dark:text-[#2BB3A8]",
        borderClass: "border-[#2BB3A8]/45 bg-[#2BB3A8]/15 dark:border-[#2BB3A8]/40 dark:bg-[#2BB3A8]/12",
      }
    : useMock
      ? {
          label: "ILLUSTRATIVE MOCK",
          dotClass: "bg-[#F2A93B]",
          textClass: "text-[#FCD34D] dark:text-[#F2A93B]",
          borderClass: "border-[#F2A93B]/45 bg-[#F2A93B]/15 dark:border-[#F2A93B]/40 dark:bg-[#F2A93B]/12",
        }
      : {
          label: "BACKEND OFFLINE",
          dotClass: "bg-[#E5533D]",
          textClass: "text-[#FCA5A5] dark:text-[#F87171]",
          borderClass: "border-[#E5533D]/50 bg-[#E5533D]/20 dark:border-[#E5533D]/40 dark:bg-[#E5533D]/12",
        };

  if (!useMock && (health.status === "checking" || health.status === "degraded")) {
    statusChip.label = health.status === "checking" ? "CHECKING BACKEND" : "BACKEND DEGRADED";
    statusChip.dotClass = "bg-[#F2A93B]";
    statusChip.textClass = "text-amber-200";
    statusChip.borderClass = "border-amber-400/40 bg-amber-400/10";
  }

  const activeModelVersion =
    typeof health.metrics.active_model_version === "string"
      ? health.metrics.active_model_version
      : "Unavailable";

  const datasetLabel = health.dataset_label ?? health.dataset_source ?? "Unavailable";
  const hasCounts =
    typeof health.events_total === "number" &&
    health.events_total > 0 &&
    typeof health.eligible_events_total === "number" &&
    health.eligible_events_total > 0;
  const provenanceLabel = hasCounts
    ? `${datasetLabel} · ${health.eligible_events_total?.toLocaleString()}/${health.events_total?.toLocaleString()} eligible`
    : datasetLabel;

  return (
    <header className="mission-topbar sticky top-0 z-30 border-b border-subtle bg-surface/95 text-ink shadow-sm backdrop-blur-md">
      <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="flex min-w-[200px] max-w-md flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            data-testid="command-palette-trigger"
            className="flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-[#293B5C] bg-[#16233B] px-3.5 text-left text-xs text-slate-200 transition hover:border-[#5CC2F2]/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5CC2F2] dark:border-subtle dark:bg-elevated dark:text-secondary dark:hover:border-accentCyan/60 dark:hover:text-ink"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="h-4 w-4 shrink-0 text-[#5CC2F2] dark:text-[#22D3EE]" aria-hidden="true" />
              <span className="truncate">
                {searchQuery.trim()
                  ? `Filtered: ${searchQuery}`
                  : "Search event ID or jump view..."}
              </span>
            </span>
            <kbd className="hidden shrink-0 rounded border border-[#293B5C] bg-[#0B1528] px-1.5 py-0.5 font-mono text-xs text-slate-300 dark:border-subtle dark:bg-surface dark:text-secondary sm:inline-block">
              ⌘K /
            </kbd>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            data-testid="dataset-provenance-banner"
            title={
              health.is_synthetic
                ? "Running against a synthetic fixture dataset"
                : "Verified held-out ESA Kelvins dataset provenance from /api/health"
            }
            className={`hidden items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium lg:inline-flex ${
              health.is_synthetic
                ? "border-[#F2A93B]/55 bg-[#F2A93B]/15 text-[#FCD34D] dark:text-[#F2A93B]"
                : "border-[#22D3EE]/40 bg-[#22D3EE]/12 text-[#BAE6FD] dark:text-[#22D3EE]"
            }`}
          >
            <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="max-w-[260px] truncate">{provenanceLabel}</span>
          </div>

          <PolicySelector onPolicySelected={onPolicySelected} />

          <div
            data-testid="guardrail-badge"
            title="Decision support only — no autonomous spacecraft commands"
            className="hidden items-center gap-1.5 rounded-full border border-[#293B5C] bg-[#16233B] px-3 py-1.5 text-xs font-medium text-slate-100 dark:border-subtle dark:bg-elevated/80 dark:text-ink xl:inline-flex"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#2BB3A8]" aria-hidden="true" />
            <span>RECOMMENDATION ONLY</span>
          </div>

          <div className="relative">
            <button
              type="button"
              data-testid="system-health-trigger"
              aria-expanded={healthOpen}
              onClick={() => setHealthOpen((prev) => !prev)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border px-3 text-xs font-semibold tracking-wide transition hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan ${statusChip.borderClass} ${statusChip.textClass}`}
            >
              <span className={`h-2 w-2 rounded-full ${statusChip.dotClass}`} aria-hidden="true" />
              <span>{statusChip.label}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            </button>

            {healthOpen && (
              <div
                role="dialog"
                aria-label="System Health & Telemetry Status"
                data-testid="system-health-popover"
                className="glass-overlay absolute right-0 top-[calc(100%+8px)] z-50 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-subtle bg-surface p-4 text-left text-xs text-ink shadow-2xl"
              >
                <div className="mb-3 flex items-center justify-between border-b border-subtle pb-2.5">
                  <div className="flex items-center gap-2 font-display text-sm font-bold text-ink">
                    <Activity className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
                    <span>System Health &amp; Provenance</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHealthOpen(false)}
                    aria-label="Close system health details"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary hover:bg-elevated hover:text-ink"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <dl className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-secondary">API Runtime</dt>
                    <dd className="font-mono font-semibold text-ink">
                      {useMock ? "Mock mode" : statusChip.label}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="flex items-center gap-1 text-secondary">
                      <Database className="h-3.5 w-3.5" aria-hidden="true" />
                      Audit Storage
                    </dt>
                    <dd className="font-mono text-ink">{health.database_backend}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-secondary">48h Active Model</dt>
                    <dd className="truncate font-mono text-ink" title={activeModelVersion}>
                      {activeModelVersion}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-secondary">Held-Out Catalog</dt>
                    <dd className="font-mono tabular-nums text-ink">
                      {totalEvents.toLocaleString()} events · T-{health.cutoff_hours}h
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-secondary">Data Source</dt>
                    <dd className="truncate font-mono text-ink" title={provenanceLabel}>
                      {provenanceLabel}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3 flex items-center justify-between border-t border-subtle pt-2.5">
                  <Link
                    to="/dashboard/evaluation"
                    onClick={() => setHealthOpen(false)}
                    className="font-semibold text-[#0284C7] hover:underline dark:text-[#22D3EE]"
                  >
                    View Benchmarks
                  </Link>
                  <Link
                    to="/dashboard/settings"
                    onClick={() => setHealthOpen(false)}
                    className="font-semibold text-secondary hover:text-ink"
                  >
                    Console Settings
                  </Link>
                </div>
              </div>
            )}
          </div>

          <span className="hidden rounded-lg border border-[#293B5C] bg-[#16233B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-white dark:border-subtle dark:bg-elevated/70 dark:text-ink sm:inline-block">
            {utcNow}
          </span>

          {devFpsEnabled && (
            <span
              data-testid="topbar-dev-fps"
              className="rounded-lg border border-[#293B5C] bg-[#16233B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-200 dark:border-subtle dark:bg-elevated/70 dark:text-secondary"
            >
              {fps} FPS
            </span>
          )}

          <button
            type="button"
            onClick={onOpenShortcutHelp}
            aria-label="Open keyboard shortcuts reference"
            title="Keyboard shortcuts (?)"
            className="hidden h-11 w-11 items-center justify-center rounded-xl border border-[#293B5C] bg-[#16233B] text-white transition hover:border-[#5CC2F2]/60 dark:border-subtle dark:bg-elevated/75 dark:text-ink dark:hover:border-accentCyan/50 sm:flex focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            data-testid="theme-toggle"
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#293B5C] bg-[#16233B] text-white transition hover:border-[#5CC2F2]/60 dark:border-subtle dark:bg-elevated/75 dark:text-ink dark:hover:border-accentCyan/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <Link
            to="/login"
            title={`Operator Callsign: ${callsign}`}
            aria-label={`Operator Callsign ${callsign}, open sign-in settings`}
            className="flex h-11 min-w-[44px] items-center justify-center rounded-xl border border-[#293B5C] bg-[#16233B] px-2.5 font-mono text-xs font-bold text-white transition hover:border-[#5CC2F2]/60 dark:border-subtle dark:bg-elevated dark:text-ink dark:hover:border-accentCyan/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            {getCallsignInitials(callsign)}
          </Link>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-[#1E293B] bg-[#111F38] px-4 py-1.5 text-xs text-slate-200 dark:border-subtle/60 dark:bg-canvas/60 dark:text-secondary xl:hidden">
        <span>Recommendation only. An operator approves every action.</span>
        <span className="font-mono sm:hidden">{utcNow}</span>
      </div>
    </header>
  );
}
