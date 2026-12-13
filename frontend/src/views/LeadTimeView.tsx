import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Clock, RefreshCw } from "lucide-react";
import { fetchLeadTimeSummary, runLeadTimeEvaluation } from "../api/client";
import { useBackendHealthQuery } from "../api/queries";
import { ChartFrame, type ChartTableData } from "../components/analytics/ChartFrame";
import { useTheme } from "../context/ThemeContext";
import type { LeadTimeCutoffMetric, LeadTimeSummaryResponse } from "../types/api";

interface LeadTimeViewProps {
  apiOnline: boolean;
  isMockMode: boolean;
}

function fmtRecallCi(metric: LeadTimeCutoffMetric["ours_recall"]): string {
  if (metric.status !== "ok" || metric.estimate === null) return "Not enough data";
  const pct = (metric.estimate * 100).toFixed(1) + "%";
  if (!metric.ci_95) return pct;
  return `${pct} (${(metric.ci_95[0] * 100).toFixed(0)}–${(metric.ci_95[1] * 100).toFixed(0)}%)`;
}

export function LeadTimeView({ apiOnline, isMockMode }: LeadTimeViewProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [data, setData] = useState<LeadTimeSummaryResponse | null>(null);
  const [cohortMode, setCohortMode] = useState<"all" | "common">("all");
  const [loading, setLoading] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const health = useBackendHealthQuery();
  const canRun = apiOnline && !isMockMode && health.data?.leadtime_available !== false;

  const loadSummary = useCallback(async () => {
    if (!apiOnline || isMockMode) {
      setData(null);
      setError("Earliest Trusted Decision Time requires a live SQLite-backed backend.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchLeadTimeSummary();
      setData(res);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : "Failed to load lead-time evaluation.");
    } finally {
      setLoading(false);
    }
  }, [apiOnline, isMockMode]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  async function handleRunSweep() {
    if (!canRun) return;
    setRunning(true);
    setError(null);
    try {
      const res = await runLeadTimeEvaluation(true);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to refresh lead-time sweep.");
    } finally {
      setRunning(false);
    }
  }

  const rows: LeadTimeCutoffMetric[] =
    cohortMode === "all" ? (data?.all_available ?? []) : (data?.common_subset ?? []);

  const hasLowPower = rows.some((r) => r.low_statistical_power);
  const anyNoGain = rows.some(
    (r) =>
      r.ours_recall.estimate !== null &&
      r.baseline_recall.estimate !== null &&
      r.ours_recall.estimate < r.baseline_recall.estimate
  );

  // SVG chart dimensions
  const width = 680;
  const height = 276;
  const padL = 56;
  const padR = 26;
  const padT = 20;
  const padB = 56;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toX = (idx: number, count: number) =>
    count <= 1 ? padL + plotW / 2 : padL + (idx / (count - 1)) * plotW;
  const toY = (val: number) =>
    padT + (1 - Math.max(0, Math.min(1, val))) * plotH;

  const oursPath = rows
    .map((r, i) => {
      const v = r.ours_recall.estimate;
      if (v === null) return "";
      return `${i === 0 ? "M" : "L"} ${toX(i, rows.length).toFixed(1)} ${toY(v).toFixed(1)}`;
    })
    .filter(Boolean)
    .join(" ");

  const basePath = rows
    .map((r, i) => {
      const v = r.baseline_recall.estimate;
      if (v === null) return "";
      return `${i === 0 ? "M" : "L"} ${toX(i, rows.length).toFixed(1)} ${toY(v).toFixed(1)}`;
    })
    .filter(Boolean)
    .join(" ");

  function buildBandPolygon(pick: "ours_recall" | "baseline_recall"): string {
    if (rows.length < 2) return "";
    const upper: string[] = [];
    const lower: string[] = [];
    rows.forEach((r, i) => {
      const ci = r[pick].ci_95;
      const x = toX(i, rows.length).toFixed(1);
      if (!ci) return;
      upper.push(`${x},${toY(ci[1]).toFixed(1)}`);
      lower.unshift(`${x},${toY(ci[0]).toFixed(1)}`);
    });
    return upper.length >= 2 ? [...upper, ...lower].join(" ") : "";
  }

  const oursBand = buildBandPolygon("ours_recall");
  const baseBand = buildBandPolygon("baseline_recall");

  const stableDistEntries = (data?.cutoffs ?? [6, 5, 4, 3, 2]).map((c) => ({
    cutoff: c,
    count: data?.earliest_stable_distribution[String(c)] ?? 0,
    correctCount: data?.earliest_correct_distribution[String(c)] ?? 0,
  }));
  const maxDistCount = Math.max(1, ...stableDistEntries.map((d) => Math.max(d.count, d.correctCount)));

  const tableData: ChartTableData | undefined = data
    ? {
        caption: `Lead-time sweep (${cohortMode === "all" ? "All available events" : "Common subset"})`,
        headers: [
          "Cutoff",
          "n_events",
          "n_positive",
          "OrbitGuard Recall (95% CI)",
          "Persistence Recall (95% CI)",
          "Missed (Ours / Base)",
          "Headline",
        ],
        rows: rows.map((r) => [
          `T-${r.cutoff_days}d`,
          r.n_events,
          r.n_positive,
          fmtRecallCi(r.ours_recall),
          fmtRecallCi(r.baseline_recall),
          `${r.ours_missed_threats} / ${r.baseline_missed_threats}`,
          r.headline,
        ]),
      }
    : undefined;

  return (
    <div className="space-y-5" data-testid="leadtime-view">
      {/* Header & Cohort Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface px-5 py-4 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-ink">
              Earliest Trusted Decision Time (T-6d → T-2d)
            </h2>
          </div>
          <p className="mt-1 text-xs text-secondary">
            Matched validation false-alarm budget per cutoff · 1,000-resample event bootstrap 95% CIs
            {data ? ` · Run ${data.run_id.slice(0, 8)} (${data.cached ? "cached" : "fresh"})` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Cohort filter"
            className="inline-flex rounded-xl border border-subtle bg-elevated p-0.5"
          >
            <button
              type="button"
              data-testid="leadtime-toggle-all"
              onClick={() => setCohortMode("all")}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition ${
                cohortMode === "all"
                  ? "bg-[#0284C7] text-white dark:bg-[#22D3EE] dark:text-slate-950"
                  : "text-secondary hover:text-ink"
              }`}
            >
              All available events
            </button>
            <button
              type="button"
              data-testid="leadtime-toggle-common"
              onClick={() => setCohortMode("common")}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition ${
                cohortMode === "common"
                  ? "bg-[#0284C7] text-white dark:bg-[#22D3EE] dark:text-slate-950"
                  : "text-secondary hover:text-ink"
              }`}
            >
              Common subset ({data?.n_common_events ?? "—"})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleRunSweep()}
            disabled={!canRun || loading || running}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-3.5 text-xs font-semibold text-ink transition hover:border-[#0284C7] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{running ? "Running..." : "Re-run Sweep"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#E5533D]/50 bg-[#E5533D]/10 px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]">
          {error}
        </div>
      )}

      {loading && !data && (
        <div className="rounded-2xl border border-subtle bg-surface p-8 text-center text-sm text-secondary">
          Running cutoff sweep evaluation across T-6d to T-2d...
        </div>
      )}

      {hasLowPower && data && (
        <div
          data-testid="leadtime-low-power-banner"
          className="flex items-start gap-2.5 rounded-xl border border-[#F2A93B]/60 bg-[#F2A93B]/12 px-4 py-3 text-xs text-[#92400E] dark:text-[#FCD34D]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Low statistical power (&lt; 30 dangerous events):</strong> Earlier cutoffs or the
            fixed common subset contain fewer than 30 positive events. Wide confidence intervals reflect
            small-sample uncertainty.
          </span>
        </div>
      )}

      {anyNoGain && data && (
        <div className="rounded-xl border border-subtle bg-elevated/60 px-4 py-2.5 text-xs text-secondary">
          Note: At cutoffs where OrbitGuard recall does not exceed Persistence at equal false alarms, no
          improvement over persistence is claimed.
        </div>
      )}

      {data && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Main Chart: Recall vs Lead Time */}
          <div className="lg:col-span-8">
            <ChartFrame
              title="Recall of Dangerous Events vs. Lead Time (Matched False-Alarm Budget)"
              subtitle={`Sample n=${cohortMode === "all" ? `${rows[rows.length - 1]?.n_events ?? data.n_test_events} max` : data.n_common_events} held-out test events · Model ${data.model_version}`}
              tableData={tableData}
            >
              <div className="overflow-x-auto">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="h-auto w-full min-w-[480px]"
                  role="img"
                  aria-label="Recall versus lead time chart comparing OrbitGuard and Persistence Baseline"
                >
                  {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => {
                    const y = toY(tick);
                    return (
                      <g key={tick}>
                        <line
                          x1={padL}
                          x2={width - padR}
                          y1={y}
                          y2={y}
                          stroke={isDark ? "#243554" : "#E2E8F0"}
                          strokeDasharray="3 3"
                        />
                        <text
                          x={padL - 8}
                          y={y + 4}
                          textAnchor="end"
                          fontSize={11}
                          fill={isDark ? "#CBD5E1" : "#334155"}
                          className="font-mono"
                        >
                          {Math.round(tick * 100)}%
                        </text>
                      </g>
                    );
                  })}

                  <text
                    x={16}
                    y={padT + plotH / 2}
                    textAnchor="middle"
                    fontSize={11}
                    fill={isDark ? "#94A3B8" : "#475569"}
                    transform={`rotate(-90 16 ${padT + plotH / 2})`}
                  >
                    Recall (%)
                  </text>

                  {/* 95% CI Bands */}
                  {baseBand && (
                    <polygon
                      points={baseBand}
                      fill={isDark ? "rgba(242, 169, 59, 0.14)" : "rgba(180, 83, 9, 0.12)"}
                    />
                  )}
                  {oursBand && (
                    <polygon
                      points={oursBand}
                      fill={isDark ? "rgba(34, 211, 238, 0.18)" : "rgba(2, 132, 199, 0.16)"}
                    />
                  )}

                  {/* Curves */}
                  {basePath && (
                    <path
                      d={basePath}
                      fill="none"
                      stroke={isDark ? "#F2A93B" : "#B45309"}
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                    />
                  )}
                  {oursPath && (
                    <path
                      d={oursPath}
                      fill="none"
                      stroke={isDark ? "#22D3EE" : "#0284C7"}
                      strokeWidth={3}
                    />
                  )}

                  {/* Data points + sample size n under each cutoff tick */}
                  {rows.map((r, i) => {
                    const x = toX(i, rows.length);
                    const yO = r.ours_recall.estimate !== null ? toY(r.ours_recall.estimate) : null;
                    const yB =
                      r.baseline_recall.estimate !== null ? toY(r.baseline_recall.estimate) : null;
                    return (
                      <g key={r.cutoff_days}>
                        {yB !== null && (
                          <circle
                            cx={x}
                            cy={yB}
                            r={4.5}
                            fill={isDark ? "#F2A93B" : "#B45309"}
                          />
                        )}
                        {yO !== null && (
                          <circle
                            cx={x}
                            cy={yO}
                            r={5}
                            fill={isDark ? "#22D3EE" : "#0284C7"}
                            stroke={isDark ? "#070C16" : "#FFFFFF"}
                            strokeWidth={1.5}
                          />
                        )}
                        <text
                          x={x}
                          y={height - 26}
                          textAnchor="middle"
                          fontSize={12}
                          fontWeight={600}
                          fill={isDark ? "#F1F5F9" : "#0F172A"}
                          className="font-mono"
                        >
                          T-{r.cutoff_days}d
                        </text>
                        <text
                          x={x}
                          y={height - 10}
                          textAnchor="middle"
                          fontSize={10}
                          fill={isDark ? "#94A3B8" : "#475569"}
                          className="font-mono"
                        >
                          n={r.n_events} (+{r.n_positive})
                        </text>
                      </g>
                    );
                  })}

                  {/* Legend */}
                  <g transform={`translate(${padL + 10}, ${padT + 8})`}>
                    <line
                      x1={0}
                      x2={20}
                      y1={0}
                      y2={0}
                      stroke={isDark ? "#22D3EE" : "#0284C7"}
                      strokeWidth={3}
                    />
                    <text x={26} y={4} fontSize={11} fill={isDark ? "#F1F5F9" : "#0F172A"}>
                      OrbitGuard stacked (with 95% CI)
                    </text>
                    <line
                      x1={230}
                      x2={250}
                      y1={0}
                      y2={0}
                      stroke={isDark ? "#F2A93B" : "#B45309"}
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                    />
                    <text x={256} y={4} fontSize={11} fill={isDark ? "#CBD5E1" : "#334155"}>
                      Persistence baseline
                    </text>
                  </g>
                </svg>
              </div>
            </ChartFrame>
          </div>

          {/* Right: Earliest-Stable & Earliest-Correct Histogram */}
          <div className="rounded-2xl border border-subtle bg-surface p-5 shadow-sm lg:col-span-4">
            <h3 className="font-display text-sm font-bold text-ink">
              Earliest Stable / Correct Times
            </h3>
            <p className="mt-1 text-xs text-secondary">
              Dangerous test events reaching a final call that never flips down to T-2d.
            </p>

            <div className="mt-4 space-y-3" data-testid="leadtime-stable-histogram">
              {stableDistEntries.map((item) => {
                const wStable = Math.round((item.count / maxDistCount) * 100);
                const wCorrect = Math.round((item.correctCount / maxDistCount) * 100);
                return (
                  <div key={item.cutoff} className="space-y-1">
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="font-semibold text-ink">T-{item.cutoff}d</span>
                      <span className="text-secondary tabular-nums">
                        stable {item.count} · correct {item.correctCount}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-elevated">
                      <div
                        className="h-full rounded-full bg-[#0284C7] dark:bg-[#22D3EE]"
                        style={{ width: `${wStable}%` }}
                      />
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                      <div
                        className="h-full rounded-full bg-[#0F766E] dark:bg-[#2BB3A8]"
                        style={{ width: `${wCorrect}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap gap-3 text-[11px] text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#0284C7] dark:bg-[#22D3EE]" />
                Earliest stable
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#0F766E] dark:bg-[#2BB3A8]" />
                Earliest correct (eval only)
              </span>
            </div>
          </div>

          {/* Per-cutoff Headline Summary */}
          <div className="rounded-2xl border border-subtle bg-surface p-5 shadow-sm lg:col-span-12">
            <h3 className="font-display text-sm font-bold text-ink">
              Cutoff Headlines ({cohortMode === "all" ? "All available" : "Common subset"})
            </h3>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {rows.map((r) => (
                <div
                  key={r.cutoff_days}
                  className="rounded-xl border border-subtle bg-elevated/60 p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-mono font-bold text-ink">
                    <span>T-{r.cutoff_days}d</span>
                    <span className="text-secondary">
                      n={r.n_events} (+{r.n_positive})
                    </span>
                  </div>
                  <div className="mt-1.5 text-ink">
                    Ours: <strong className="font-mono">{fmtRecallCi(r.ours_recall)}</strong>
                  </div>
                  <div className="text-secondary">
                    Base: <span className="font-mono">{fmtRecallCi(r.baseline_recall)}</span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-secondary">{r.headline}</div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-subtle pt-3 text-xs text-secondary">
              <span>{data.honesty_note}</span>
              <span className="font-medium text-ink">{data.advisory_notice}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
