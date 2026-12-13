import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Gauge, RefreshCw } from "lucide-react";
import { fetchWorkloadGainCurve, fetchWorkloadSummary, simulateWorkload } from "../api/client";
import { AnimatedNumber } from "../components/analytics/AnimatedNumber";
import { ChartFrame, type ChartTableData } from "../components/analytics/ChartFrame";
import { usePolicy } from "../context/PolicyContext";
import { useTheme } from "../context/ThemeContext";
import type {
  BootstrapMetric,
  WorkloadGainCurveResponse,
  WorkloadSimulateResponse,
  WorkloadSummaryResponse,
} from "../types/api";

interface WorkloadViewProps {
  apiOnline: boolean;
  isMockMode: boolean;
}

function formatPct(metric: BootstrapMetric): string {
  if (metric.status === "not_enough_data" || metric.estimate === null) {
    return "Not enough data";
  }
  const val = (metric.estimate * 100).toFixed(1);
  if (!metric.ci_95) return `${val}%`;
  return `${val}% (${(metric.ci_95[0] * 100).toFixed(1)}–${(metric.ci_95[1] * 100).toFixed(1)}%)`;
}

export function WorkloadView({ apiOnline, isMockMode }: WorkloadViewProps) {
  const { activePolicyId, activePolicy } = usePolicy();
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [summary, setSummary] = useState<WorkloadSummaryResponse | null>(null);
  const [gainCurve, setGainCurve] = useState<WorkloadGainCurveResponse | null>(null);
  const [simResult, setSimResult] = useState<WorkloadSimulateResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [capacityPct, setCapacityPct] = useState<number>(10);
  const [minutesInput, setMinutesInput] = useState<string>("");

  const parsedMinutes = useMemo(() => {
    const trimmed = minutesInput.trim();
    if (!trimmed) return undefined;
    const val = Number(trimmed);
    return Number.isFinite(val) && val > 0 ? val : undefined;
  }, [minutesInput]);

  const loadWorkload = useCallback(async () => {
    if (!apiOnline || isMockMode) {
      setSummary(null);
      setGainCurve(null);
      setError("Workload reduction requires a live SQLite-backed backend.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sumRes, gcRes] = await Promise.all([
        fetchWorkloadSummary(activePolicyId, "0.9,0.95,0.99"),
        fetchWorkloadGainCurve(activePolicyId),
      ]);
      setSummary(sumRes);
      setGainCurve(gcRes);
    } catch (err) {
      setSummary(null);
      setGainCurve(null);
      setError(err instanceof Error ? err.message : "Failed to load workload metrics.");
    } finally {
      setLoading(false);
    }
  }, [activePolicyId, apiOnline, isMockMode]);

  useEffect(() => {
    void loadWorkload();
  }, [loadWorkload]);

  useEffect(() => {
    if (!apiOnline || isMockMode || !summary) return;
    let active = true;
    simulateWorkload({
      policy_id: activePolicyId,
      capacity_fraction: capacityPct / 100,
      minutes_per_event: parsedMinutes,
    })
      .then((res) => {
        if (active) setSimResult(res);
      })
      .catch(() => {
        if (active) setSimResult(null);
      });
    return () => {
      active = false;
    };
  }, [activePolicyId, capacityPct, parsedMinutes, apiOnline, isMockMode, summary]);

  const points = gainCurve?.points ?? [];
  const width = 660;
  const height = 280;
  const padL = 56;
  const padR = 24;
  const padT = 20;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toX = (f: number) => padL + Math.min(1, Math.max(0, f)) * plotW;
  const toY = (r: number) => padT + (1 - Math.min(1, Math.max(0, r))) * plotH;

  const oursPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${toX(p.review_fraction).toFixed(1)} ${toY(p.ours_recall).toFixed(1)}`)
    .join(" ");
  const basePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${toX(p.review_fraction).toFixed(1)} ${toY(p.baseline_recall).toFixed(1)}`)
    .join(" ");

  const tableData: ChartTableData | null =
    points.length > 0
      ? {
          caption: "Cumulative Gain Curve Coordinates",
          headers: ["Reviewed (%)", "Events Reviewed", "Ours Recall (%)", "Baseline Recall (%)", "Random (%)"],
          rows: points
            .filter((_, i) => i === 0 || i === points.length - 1 || i % 10 === 0)
            .map((p) => [
              `${(p.review_fraction * 100).toFixed(1)}%`,
              p.events_reviewed,
              `${(p.ours_recall * 100).toFixed(1)}%`,
              `${(p.baseline_recall * 100).toFixed(1)}%`,
              `${(p.random_recall * 100).toFixed(1)}%`,
            ]),
        }
      : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-4">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="h-5 w-5 text-accentCyan" aria-hidden="true" />
            <h1 className="font-display text-xl font-bold text-ink">Workload Reduction</h1>
            <span className="rounded-full border border-accentCyan/40 bg-accentCyan/10 px-2.5 py-0.5 text-[11px] font-semibold text-ink">
              Relative comparison on identical held-out events
            </span>
          </div>
          <p className="mt-1 text-xs text-secondary">
            Policy: <strong className="text-ink">{activePolicy?.name ?? activePolicyId}</strong> · Queue ordered by
            calibrated P(high-risk) vs. latest-CDM persistence.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadWorkload()}
          disabled={loading}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-accentCyan/60 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>Refresh Run</span>
        </button>
      </div>

      {summary && (
        <div
          data-testid="workload-run-meta"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-elevated/60 px-4 py-2 text-xs text-secondary"
        >
          <span>
            SQLite Run <strong className="font-mono text-ink">{summary.run_id.slice(0, 8)}</strong> ·{" "}
            {summary.created_at.slice(0, 19).replace("T", " ")} UTC ·{" "}
            <strong className="font-mono text-ink">n={summary.n_events.toLocaleString()}</strong> events ·{" "}
            <strong className="font-mono text-ink">n_positive={summary.n_positive}</strong>
          </span>
          {summary.low_statistical_power && (
            <span
              data-testid="workload-low-power"
              className="inline-flex items-center gap-1 rounded bg-accentAmber/20 px-2 py-0.5 font-semibold text-[#B45309] dark:text-[#F2A93B]"
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Low statistical power (&lt; 30 positives)
            </span>
          )}
        </div>
      )}

      {summary && (
        <div className="grid gap-3 sm:grid-cols-3">
          {summary.targets.map((row) => {
            const pctLabel = Math.round(row.target_recall * 100);
            const redPct =
              row.workload_reduction.status === "ok" && row.workload_reduction.estimate !== null
                ? Math.round(row.workload_reduction.estimate * 100)
                : null;
            return (
              <div
                key={row.target_recall}
                data-testid={`workload-kpi-${pctLabel}`}
                className="rounded-2xl border border-subtle bg-surface p-4"
              >
                <div className="text-xs font-semibold uppercase tracking-wide text-secondary">
                  Workload @ {pctLabel}% Recall
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-bold text-[#0F766E] dark:text-[#2BB3A8]">
                    {redPct !== null ? (
                      <>
                        <AnimatedNumber value={redPct} />% less queue
                      </>
                    ) : (
                      "Not enough data"
                    )}
                  </span>
                </div>
                <dl className="mt-2.5 space-y-1 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-secondary">Ours reviewed:</dt>
                    <dd className="font-mono text-ink">{formatPct(row.k_ours)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-secondary">Baseline reviewed:</dt>
                    <dd className="font-mono text-ink">{formatPct(row.k_baseline)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-secondary">False alerts avoided:</dt>
                    <dd className="font-mono text-ink">
                      {row.alert_reduction.status === "ok" && row.alert_reduction.estimate !== null
                        ? `${Math.round(row.alert_reduction.estimate)} (${row.baseline_false_alerts} -> ${row.ours_false_alerts})`
                        : "Not enough data"}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>
      )}

      <ChartFrame
        title="Cumulative Gain Curve (Queue Efficiency)"
        subtitle={
          gainCurve
            ? `${gainCurve.tie_handling} · Run ${gainCurve.run_id.slice(0, 8)}`
            : "Waiting for stored workload_runs record"
        }
        loading={loading}
        error={error}
        empty={!loading && !error && points.length === 0}
        emptyMessage={
          summary?.status === "insufficient_positives"
            ? "Not enough data (0 positive test events under this policy threshold)."
            : "No workload gain curve available."
        }
        onRetry={() => void loadWorkload()}
        tableData={tableData}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-subtle bg-elevated/40 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">Fraction of Events Reviewed vs. Dangerous Events Found</span>
              <div className="flex items-center gap-3 text-[11px] text-secondary">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-4 rounded bg-[#2BB3A8]" /> OrbitGuard
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-4 rounded bg-[#F2A93B]" /> Baseline
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-4 border-t-2 border-dashed border-[#94A3B8]" /> Random
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-3 w-0.5 bg-[#E5533D]" /> Capacity ({capacityPct}%)
                </span>
              </div>
            </div>
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label="Workload gain curve comparing OrbitGuard, persistence baseline, and random ordering"
              className="h-64 w-full"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
                <g key={tick}>
                  <line
                    x1={padL}
                    y1={toY(tick)}
                    x2={width - padR}
                    y2={toY(tick)}
                    stroke={isDark ? "#243554" : "#E2E8F0"}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padL - 8}
                    y={toY(tick) + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill={isDark ? "#CBD5E1" : "#334155"}
                  >
                    {Math.round(tick * 100)}%
                  </text>
                  <text
                    x={toX(tick)}
                    y={height - padB + 18}
                    textAnchor="middle"
                    fontSize="11"
                    fill={isDark ? "#CBD5E1" : "#334155"}
                  >
                    {Math.round(tick * 100)}%
                  </text>
                </g>
              ))}

              <line
                x1={toX(0)}
                y1={toY(0)}
                x2={toX(1)}
                y2={toY(1)}
                stroke={isDark ? "#64748B" : "#94A3B8"}
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              {basePath && <path d={basePath} fill="none" stroke="#F2A93B" strokeWidth={2.5} />}
              {oursPath && <path d={oursPath} fill="none" stroke="#2BB3A8" strokeWidth={2.75} />}

              <line
                x1={toX(capacityPct / 100)}
                y1={padT}
                x2={toX(capacityPct / 100)}
                y2={height - padB}
                stroke="#E5533D"
                strokeWidth={2}
                strokeDasharray="4 3"
              />

              <text
                x={padL + plotW / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize="11"
                fill={isDark ? "#94A3B8" : "#475569"}
              >
                Fraction of events reviewed
              </text>
            </svg>
          </div>

          <div className="grid gap-3 rounded-xl border border-subtle bg-elevated/50 p-4 md:grid-cols-12">
            <div className="space-y-2 md:col-span-7">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="capacity-slider" className="font-semibold text-ink">
                  Analyst can review <span className="font-mono text-accentCyan">{capacityPct}%</span> of events
                </label>
                {simResult && (
                  <span className="font-mono text-secondary">({simResult.events_reviewed.toLocaleString()} events)</span>
                )}
              </div>
              <input
                id="capacity-slider"
                data-testid="workload-capacity-slider"
                type="range"
                min={1}
                max={100}
                step={1}
                value={capacityPct}
                onChange={(e) => setCapacityPct(Number(e.target.value))}
                className="w-full accent-[#2BB3A8]"
              />
              <div className="flex items-center gap-2 text-xs">
                <label htmlFor="minutes-per-event" className="text-secondary">
                  Minutes per event (optional):
                </label>
                <input
                  id="minutes-per-event"
                  data-testid="workload-minutes-input"
                  type="number"
                  min={1}
                  max={240}
                  placeholder="Optional"
                  value={minutesInput}
                  onChange={(e) => setMinutesInput(e.target.value)}
                  className="w-24 rounded-lg border border-subtle bg-surface px-2 py-1 font-mono text-xs text-ink"
                />
              </div>
            </div>

            <div className="flex flex-col justify-center rounded-xl border border-subtle bg-surface p-3 text-xs md:col-span-5">
              <div data-testid="workload-missed-comparison" className="font-semibold text-ink">
                {simResult && simResult.status === "ok"
                  ? `Dangerous events missed: baseline ${simResult.baseline_dangerous_missed} vs ours ${simResult.ours_dangerous_missed}`
                  : "Dangerous events missed: Not enough data"}
              </div>
              {simResult && simResult.hours_saved !== null && (
                <div data-testid="workload-hours-saved" className="mt-1 font-mono text-[#0F766E] dark:text-[#2BB3A8]">
                  Estimated analyst time saved (@90% recall): {simResult.hours_saved.toFixed(1)} hrs
                </div>
              )}
              <div className="mt-1.5 text-[11px] text-secondary">
                Recommendation only. An operator approves every action.
              </div>
            </div>
          </div>
        </div>
      </ChartFrame>
    </div>
  );
}
