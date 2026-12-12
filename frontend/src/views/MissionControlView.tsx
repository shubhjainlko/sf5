import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  Search,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { predictCustomEvent } from "../api/client";
import type {
  ConsoleTab,
  CuratedDemos,
  EventQueueFilter,
  EventSummary,
  HealthResponse,
  PredictResponse,
} from "../types/api";
import {
  formatDecisionLabel,
  formatStabilityBadge,
  getDecisionBadgeClasses,
  getStabilityBadgeClasses,
} from "../utils/format";

interface MissionControlViewProps {
  events: EventSummary[];
  totalEvents: number;
  manoeuvreCount: number;
  flaggedCount: number;
  filter: EventQueueFilter;
  search: string;
  activeCostRatio: number;
  activeThreshold: number;
  health: HealthResponse;
  curatedDemos: CuratedDemos;
  apiOnline: boolean;
  onFilterChange: (next: EventQueueFilter) => void;
  onSearchChange: (next: string) => void;
  onInspectEvent: (eventId: string, targetTab?: ConsoleTab) => void;
}

export function MissionControlView({
  events,
  totalEvents,
  manoeuvreCount,
  flaggedCount,
  filter,
  search,
  activeCostRatio,
  activeThreshold,
  health,
  curatedDemos,
  apiOnline,
  onFilterChange,
  onSearchChange,
  onInspectEvent,
}: MissionControlViewProps) {
  const [probeResult, setProbeResult] = useState<PredictResponse | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);

  async function runLeakageGuardProbe() {
    setProbing(true);
    setProbeError(null);
    try {
      const result = await predictCustomEvent({
        event_id: "PROBE-T48H-DEMO",
        cost_ratio: activeCostRatio,
        cdms: [
          {
            time_to_tca: 5.2,
            risk: -7.9,
            miss_distance: 420,
            relative_speed: 10800,
            c_sigma_r: 25,
            c_sigma_t: 310,
            c_sigma_n: 45,
            t_sigma_r: 20,
            t_sigma_t: 260,
            t_sigma_n: 35,
            max_risk_estimate: -7.1,
            mahalanobis_distance: 1.9,
          },
          {
            time_to_tca: 2.35,
            risk: -6.9,
            miss_distance: 210,
            relative_speed: 10810,
            c_sigma_r: 14,
            c_sigma_t: 185,
            c_sigma_n: 28,
            t_sigma_r: 12,
            t_sigma_t: 150,
            t_sigma_n: 22,
            max_risk_estimate: -6.1,
            mahalanobis_distance: 1.1,
          },
          {
            time_to_tca: 0.9,
            risk: -24.0,
            miss_distance: 8500,
            relative_speed: 10805,
            c_sigma_r: 6,
            c_sigma_t: 75,
            c_sigma_n: 10,
            t_sigma_r: 5,
            t_sigma_t: 65,
            t_sigma_n: 9,
            max_risk_estimate: -23.0,
            mahalanobis_distance: 11.2,
          },
        ],
      });
      setProbeResult(result);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Prediction probe failed");
    } finally {
      setProbing(false);
    }
  }

  const recallPct =
    health.metrics.recall !== undefined
      ? `${(Number(health.metrics.recall) * 100).toFixed(1)}%`
      : "—";
  const baselineRecallPct =
    health.metrics.baseline_recall !== undefined
      ? `${(Number(health.metrics.baseline_recall) * 100).toFixed(1)}%`
      : "—";

  return (
    <div className="space-y-4">
      {/* Fleet KPI Overview Strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Filtered Fleet Scope
          </span>
          <p className="mt-1 font-mono text-2xl font-bold text-ink">{totalEvents}</p>
          <p className="mt-0.5 text-xs text-muted">
            Strict T-{health.cutoff_hours}h pre-cutoff conjunctions
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Active Manoeuvre Alerts
          </span>
          <p className="mt-1 font-mono text-2xl font-bold text-[#B91C1C] dark:text-[#FB7185]">
            {manoeuvreCount}
          </p>
          <p className="mt-0.5 font-mono text-xs text-muted">
            Threshold P ≥ {(activeThreshold * 100).toFixed(2)}% ({activeCostRatio.toFixed(0)}:1)
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Flagged / Fragile Queue
          </span>
          <p className="mt-1 font-mono text-2xl font-bold text-[#B45309] dark:text-[#F59E0B]">
            {flaggedCount}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            Events with Stability Lab flips needing human review
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Held-Out Threat Recall
          </span>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F766E] dark:text-[#14B8A6]">
            {recallPct}{" "}
            <span className="text-sm font-normal text-muted">vs {baselineRecallPct}</span>
          </p>
          <p className="mt-0.5 font-mono text-xs text-muted">
            Brier: {String(health.metrics.brier_score ?? "—")} (raw{" "}
            {String(health.metrics.uncalibrated_brier_score ?? "—")})
          </p>
        </div>
      </div>

      {/* 3 Hero Demo Spotlights + Live T-48h Firewall Probe */}
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none xl:col-span-7">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink">
            Curated Operator Demo Scenarios (1-Click Inspection)
          </h3>
          <div className="grid gap-3 md:grid-cols-3">
            {curatedDemos.low_risk_event_id && (
              <div className="flex flex-col justify-between rounded-lg border border-[#0F766E]/35 bg-elevated p-3 dark:border-[#14B8A6]/40">
                <div>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#0F766E] dark:text-[#14B8A6]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    1 · LOW-RISK FIRM
                  </span>
                  <p className="mt-1 font-mono text-sm font-bold text-ink">
                    {curatedDemos.low_risk_event_id}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    Shrinking uncertainty bubble clears satellite; 5/5 checks NO MANOEUVRE.
                  </p>
                </div>
                <div className="mt-3 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onInspectEvent(curatedDemos.low_risk_event_id!, "event")}
                    className="flex-1 rounded bg-teal-700/15 px-2 py-1 text-[11px] font-semibold text-[#0F766E] hover:bg-teal-700/25 dark:bg-[#14B8A6]/20 dark:text-[#14B8A6] dark:hover:bg-[#14B8A6]/30"
                  >
                    Event View
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspectEvent(curatedDemos.low_risk_event_id!, "replay")}
                    className="rounded border border-subtle bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-[#0369A1] dark:bg-transparent dark:hover:border-[#38BDF8]"
                  >
                    Replay
                  </button>
                </div>
              </div>
            )}

            {curatedDemos.rising_risk_event_id && (
              <div className="flex flex-col justify-between rounded-lg border border-[#B91C1C]/35 bg-elevated p-3 dark:border-[#FB7185]/40">
                <div>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#B91C1C] dark:text-[#FB7185]">
                    <TrendingUp className="h-3.5 w-3.5" />
                    2 · RISING THREAT
                  </span>
                  <p className="mt-1 font-mono text-sm font-bold text-ink">
                    {curatedDemos.rising_risk_event_id}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    Persistence missed risk below -6 at T-48h; OrbitGuard caught rising trajectory.
                  </p>
                </div>
                <div className="mt-3 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onInspectEvent(curatedDemos.rising_risk_event_id!, "event")}
                    className="flex-1 rounded bg-red-700/15 px-2 py-1 text-[11px] font-semibold text-[#B91C1C] hover:bg-red-700/25 dark:bg-[#FB7185]/20 dark:text-[#FB7185] dark:hover:bg-[#FB7185]/30"
                  >
                    Event View
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspectEvent(curatedDemos.rising_risk_event_id!, "replay")}
                    className="rounded border border-subtle bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-[#0369A1] dark:bg-transparent dark:hover:border-[#38BDF8]"
                  >
                    Replay
                  </button>
                </div>
              </div>
            )}

            {curatedDemos.fragile_event_id && (
              <div className="flex flex-col justify-between rounded-lg border border-[#B45309]/35 bg-elevated p-3 dark:border-[#F59E0B]/40">
                <div>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#B45309] dark:text-[#F59E0B]">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    3 · FRAGILE CALL
                  </span>
                  <p className="mt-1 font-mono text-sm font-bold text-ink">
                    {curatedDemos.fragile_event_id}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    Flagged by Stability Lab perturbations — requires human-in-the-loop audit.
                  </p>
                </div>
                <div className="mt-3 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onInspectEvent(curatedDemos.fragile_event_id!, "event")}
                    className="flex-1 rounded bg-amber-700/15 px-2 py-1 text-[11px] font-semibold text-[#B45309] hover:bg-amber-700/25 dark:bg-[#F59E0B]/20 dark:text-[#F59E0B] dark:hover:bg-[#F59E0B]/30"
                  >
                    Event View
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspectEvent(curatedDemos.fragile_event_id!, "stability")}
                    className="rounded border border-subtle bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-[#0369A1] dark:bg-transparent dark:hover:border-[#38BDF8]"
                  >
                    Lab
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Live T-48h Firewall API Probe */}
        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none xl:col-span-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-[#B45309] dark:text-[#F59E0B]" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                T-48h Firewall API Probe
              </h3>
            </div>
            <button
              type="button"
              disabled={!apiOnline || probing}
              onClick={() => void runLeakageGuardProbe()}
              className="rounded-lg border border-[#0369A1]/40 bg-sky-700/10 px-3 py-1 text-xs font-semibold text-[#0369A1] transition hover:bg-sky-700/20 disabled:opacity-40 dark:border-[#38BDF8]/50 dark:bg-[#38BDF8]/15 dark:text-[#38BDF8] dark:hover:bg-[#38BDF8]/25"
            >
              {probing ? "Probing..." : "Test POST /api/predict"}
            </button>
          </div>
          <p className="mb-3 text-xs text-muted">
            Sends 2 pre-48h CDMs plus 1 post-48h leaky row (<code>T-0.9d</code>) to prove runtime
            truncation strips post-cutoff telemetry before inference.
          </p>

          {probeError && (
            <div className="rounded-lg border border-[#B91C1C]/40 bg-red-700/10 p-2.5 text-xs font-medium text-[#B91C1C] dark:border-[#FB7185]/40 dark:bg-[#EF4444]/15 dark:text-[#FB7185]">
              {probeError}
            </div>
          )}

          {probeResult ? (
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-subtle bg-elevated p-3 font-mono text-xs sm:grid-cols-4">
              <div>
                <span className="block text-[10px] text-muted">Decision</span>
                <span
                  className={
                    probeResult.decision === "MANOEUVRE"
                      ? "font-semibold text-[#B91C1C] dark:text-[#FB7185]"
                      : "font-semibold text-[#0F766E] dark:text-[#14B8A6]"
                  }
                >
                  {formatDecisionLabel(probeResult.decision, true)}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-muted">P(Risk)</span>
                <span className="text-ink">
                  {(probeResult.manoeuvre_probability * 100).toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-muted">CDMs Used</span>
                <span className="font-semibold text-[#0369A1] dark:text-[#38BDF8]">
                  {probeResult.cdm_count_used}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-muted">Stripped &lt;48h</span>
                <span className="font-bold text-[#B45309] dark:text-[#F59E0B]">
                  {probeResult.dropped_post_cutoff_rows}
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-subtle p-3 text-xs text-muted">
              {apiOnline
                ? "Click 'Test POST /api/predict' to execute a live firewall verification."
                : "API offline — start FastAPI on port 8000 to run live /api/predict checks."}
            </div>
          )}
        </div>
      </div>

      {/* Fleet Triage Queue Table */}
      <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Fleet Conjunction Triage Queue (Top {events.length} by Risk Probability)
            </h3>
            <p className="text-xs text-muted">
              Click any conjunction row to open the Slide-3 operator workspace or Mission Replay.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter event_id..."
                className="w-44 rounded-lg border border-subtle bg-surface py-1.5 pl-8 pr-3 font-mono text-xs text-ink placeholder-muted/80 focus:border-[#0369A1] focus:outline-none dark:bg-canvas dark:focus:border-[#38BDF8]"
              />
            </div>

            <div className="flex rounded-lg border border-subtle bg-canvas p-0.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "flagged", label: `Flagged (${flaggedCount})` },
                  { id: "manoeuvre", label: `Manoeuvre (${manoeuvreCount})` },
                  { id: "safe", label: "No Manoeuvre" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onFilterChange(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    filter === tab.id
                      ? "bg-sky-700/15 text-[#0369A1] dark:bg-[#38BDF8]/20 dark:text-[#38BDF8]"
                      : "text-muted hover:text-ink"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="max-h-80 overflow-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead className="sticky top-0 bg-elevated text-[10px] uppercase text-muted">
              <tr>
                <th className="px-3 py-2">Event ID</th>
                <th className="px-3 py-2">Pre-48h CDMs</th>
                <th className="px-3 py-2">Last Risk</th>
                <th className="px-3 py-2">Calibrated P(Risk)</th>
                <th className="px-3 py-2">LGBM Forecast</th>
                <th className="px-3 py-2">Recommendation</th>
                <th className="px-3 py-2">Stability</th>
                <th className="px-3 py-2 text-right">Workspace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle/70 text-ink">
              {events.map((ev) => {
                const isManoeuvre = ev.decision === "MANOEUVRE";
                return (
                  <tr key={ev.event_id} className="hover:bg-elevated/70">
                    <td className="px-3 py-2 font-semibold text-[#0369A1] dark:text-[#38BDF8]">
                      {ev.event_id}
                    </td>
                    <td className="px-3 py-2">{ev.cdm_count}</td>
                    <td className="px-3 py-2">{ev.last_risk.toFixed(2)}</td>
                    <td
                      className={`px-3 py-2 font-semibold ${
                        isManoeuvre ? "text-[#B91C1C] dark:text-[#FB7185]" : "text-ink"
                      }`}
                    >
                      {(ev.manoeuvre_probability * 100).toFixed(2)}%
                    </td>
                    <td className="px-3 py-2 font-medium text-[#B45309] dark:text-[#F59E0B]">
                      {ev.predicted_final_log10_risk.toFixed(2)}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${getDecisionBadgeClasses(
                          ev.decision
                        )}`}
                      >
                        {isManoeuvre ? (
                          <ShieldAlert className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {formatDecisionLabel(ev.decision)}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${getStabilityBadgeClasses(
                          ev.stability_status
                        )}`}
                      >
                        {ev.stability_passed}/5 {formatStabilityBadge(ev.stability_status, true)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onInspectEvent(ev.event_id, "event")}
                        className="inline-flex items-center gap-1 rounded border border-subtle bg-canvas px-2 py-1 text-[11px] font-semibold text-ink hover:border-[#0369A1] hover:text-[#0369A1] dark:hover:border-[#38BDF8] dark:hover:text-[#38BDF8]"
                      >
                        Inspect
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
