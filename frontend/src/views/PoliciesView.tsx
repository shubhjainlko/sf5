import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, Scale } from "lucide-react";
import { evaluatePolicy } from "../api/client";
import { ChartFrame, type ChartTableData } from "../components/analytics/ChartFrame";
import { usePolicy } from "../context/PolicyContext";
import { useTheme } from "../context/ThemeContext";
import type { BootstrapMetric, PolicyEvaluateResponse, PolicyId } from "../types/api";

interface PoliciesViewProps {
  activeCostRatio: number;
  apiOnline: boolean;
  isMockMode: boolean;
}

function formatBootstrapCell(metric: BootstrapMetric, decimals = 3): string {
  if (metric.status === "not_enough_data" || metric.estimate === null) {
    return "Not enough data";
  }
  const val = metric.estimate.toFixed(decimals);
  if (!metric.ci_95) return val;
  return `${val} (${metric.ci_95[0].toFixed(decimals)}–${metric.ci_95[1].toFixed(decimals)})`;
}

function formatCountWithCi(count: number, ci: [number, number] | null): string {
  if (!ci) return String(count);
  return `${count} (${Math.round(ci[0])}–${Math.round(ci[1])})`;
}

export function PoliciesView({ activeCostRatio, apiOnline, isMockMode }: PoliciesViewProps) {
  const {
    policies,
    activePolicyId,
    setActivePolicyId,
    customRedLog10,
    setCustomRedLog10,
    customWatchLog10,
    setCustomWatchLog10,
    loadingPolicies,
  } = usePolicy();
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [results, setResults] = useState<Record<string, PolicyEvaluateResponse>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadAllPolicies = useCallback(async () => {
    if (loadingPolicies) return;
    if (!apiOnline || isMockMode) {
      setError("Policy test evaluation requires a live FastAPI backend.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const entries = await Promise.all(
        policies.map(async (policy) => {
          const res = await evaluatePolicy({
            policy_id: policy.id,
            split: "test",
            cost_ratio: activeCostRatio,
            red_log10: policy.id === "custom" ? customRedLog10 : undefined,
            watch_log10: policy.id === "custom" ? customWatchLog10 : undefined,
          });
          return [policy.id, res] as const;
        })
      );
      setResults(Object.fromEntries(entries));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to evaluate policy presets.");
    } finally {
      setLoading(false);
    }
  }, [policies, loadingPolicies, activeCostRatio, customRedLog10, customWatchLog10, apiOnline, isMockMode]);

  useEffect(() => {
    void loadAllPolicies();
  }, [loadAllPolicies]);

  const orderedRows = policies
    .map((p) => results[p.id])
    .filter((r): r is PolicyEvaluateResponse => r !== undefined);

  const lowPowerPolicies = orderedRows.filter((r) => r.low_statistical_power);
  const firstRun = orderedRows[0] ?? null;

  const maxBar = Math.max(
    1,
    ...orderedRows.flatMap((r) => [
      r.baseline.missed_threats,
      r.model.missed_threats,
      r.baseline.unnecessary_manoeuvres,
      r.model.unnecessary_manoeuvres,
    ])
  );

  const tableData: ChartTableData = {
    caption: "Policy Comparison on Held-Out Test Partition",
    headers: [
      "Policy",
      "Positives (n)",
      "Baseline Missed (95% CI)",
      "Ours Missed (95% CI)",
      "Baseline Unnecessary (95% CI)",
      "Ours Unnecessary (95% CI)",
    ],
    rows: orderedRows.map((row) => [
      row.policy_name,
      `${row.n_positive} / ${row.n_events}`,
      formatCountWithCi(row.baseline.missed_threats, row.baseline.missed_threats_ci_95),
      formatCountWithCi(row.model.missed_threats, row.model.missed_threats_ci_95),
      formatCountWithCi(row.baseline.unnecessary_manoeuvres, row.baseline.unnecessary_manoeuvres_ci_95),
      formatCountWithCi(row.model.unnecessary_manoeuvres, row.model.unnecessary_manoeuvres_ci_95),
    ]),
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-4">
        <div>
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-accentCyan" aria-hidden="true" />
            <h1 className="font-display text-xl font-bold text-ink">Policy Presets Evaluation</h1>
          </div>
          <p className="mt-1 text-xs text-secondary">
            Compare Kelvins/ESA, NASA CARA-style, and custom thresholds on identical held-out test events (Cost Ratio{" "}
            <span className="font-mono font-semibold text-ink">{activeCostRatio}:1</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-1.5 text-xs text-secondary">
            <span>Custom Red (log10):</span>
            <input
              type="number"
              aria-label="Custom Red log10 threshold"
              min={-12}
              max={0}
              step={0.1}
              value={customRedLog10}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= -20 && v <= 0) setCustomRedLog10(v);
              }}
              className="w-16 rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-xs text-ink"
            />
          </label>
          <label className="flex items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-1.5 text-xs text-secondary">
            <span>Watch (optional):</span>
            <input
              type="number"
              aria-label="Custom Watch log10 threshold"
              min={-12}
              max={0}
              step={0.1}
              placeholder="None"
              value={customWatchLog10 ?? ""}
              onChange={(e) => {
                if (!e.target.value.trim()) {
                  setCustomWatchLog10(null);
                  return;
                }
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= -20 && v <= customRedLog10) setCustomWatchLog10(v);
              }}
              className="w-16 rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-xs text-ink"
            />
          </label>
          <button
            type="button"
            onClick={() => void loadAllPolicies()}
            disabled={loading}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-accentCyan/60 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>Re-evaluate</span>
          </button>
        </div>
      </div>

      {lowPowerPolicies.length > 0 && (
        <div
          role="status"
          data-testid="low-power-banner"
          className="flex items-start gap-2.5 rounded-xl border border-accentAmber/45 bg-accentAmber/10 px-4 py-3 text-xs text-ink"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
          <div>
            <strong className="font-semibold">Low statistical power:</strong>{" "}
            {lowPowerPolicies.map((p) => `${p.policy_name} (${p.n_positive} positives)`).join(", ")} — fewer than 30
            positive test events. Zero-positive policies report <span className="font-mono">Not enough data</span> for
            recall/PR-AUC/F2 rather than fabricated estimates.
          </div>
        </div>
      )}

      <ChartFrame
        title="Missed Threats & Unnecessary Manoeuvres by Policy (Test Split)"
        subtitle={
          firstRun
            ? `Run ${firstRun.run_id.slice(0, 8)} · ${firstRun.created_at.slice(0, 19).replace("T", " ")} UTC · n=${firstRun.n_events.toLocaleString()} events · 1,000 bootstrap resamples`
            : "Held-out SQLite policy comparison"
        }
        loading={loading}
        error={error}
        empty={!loading && !error && orderedRows.length === 0}
        emptyMessage="No policy evaluation runs recorded yet."
        onRetry={() => void loadAllPolicies()}
        tableData={tableData}
      >
        <div className="space-y-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-subtle text-secondary">
                  <th className="py-2 pr-3 font-semibold">Policy</th>
                  <th className="px-3 py-2 font-semibold">Positives</th>
                  <th className="px-3 py-2 font-semibold">Baseline Missed (95% CI)</th>
                  <th className="px-3 py-2 font-semibold">Ours Missed (95% CI)</th>
                  <th className="px-3 py-2 font-semibold">Baseline Unnecessary (95% CI)</th>
                  <th className="px-3 py-2 font-semibold">Ours Unnecessary (95% CI)</th>
                  <th className="px-3 py-2 font-semibold">Model Recall / F2</th>
                  <th className="pl-3 py-2 font-semibold">Estimator</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle/60">
                {orderedRows.map((row) => {
                  const isActive = row.policy_id === activePolicyId;
                  return (
                    <tr
                      key={row.policy_id}
                      data-testid={`policy-row-${row.policy_id}`}
                      onClick={() => setActivePolicyId(row.policy_id as PolicyId)}
                      className={`cursor-pointer transition hover:bg-elevated/60 ${
                        isActive ? "bg-accentCyan/10" : ""
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-medium text-ink">
                        <div className="flex items-center gap-2">
                          <span>{row.policy_name}</span>
                          {row.low_statistical_power && (
                            <span className="rounded bg-accentAmber/20 px-1.5 py-0.5 text-[11px] font-semibold text-[#B45309] dark:text-[#F2A93B]">
                              Low statistical power
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-secondary">
                          τ = {row.red_log10.toFixed(2)} log10 · run {row.run_id.slice(0, 8)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-ink">
                        {row.n_positive} / {row.n_events}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-ink">
                        {formatCountWithCi(row.baseline.missed_threats, row.baseline.missed_threats_ci_95)}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#0F766E] dark:text-[#2BB3A8]">
                        {formatCountWithCi(row.model.missed_threats, row.model.missed_threats_ci_95)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-ink">
                        {formatCountWithCi(
                          row.baseline.unnecessary_manoeuvres,
                          row.baseline.unnecessary_manoeuvres_ci_95
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#0284C7] dark:text-[#22D3EE]">
                        {formatCountWithCi(
                          row.model.unnecessary_manoeuvres,
                          row.model.unnecessary_manoeuvres_ci_95
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-secondary">
                        <div>R: {formatBootstrapCell(row.model.recall, 3)}</div>
                        <div>F2: {formatBootstrapCell(row.model.f2, 3)}</div>
                      </td>
                      <td className="pl-3 py-2.5 text-secondary">
                        <span className="rounded-md border border-subtle bg-elevated px-2 py-0.5 text-[11px]">
                          {row.estimation_label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {orderedRows.length > 0 && (
            <div className="rounded-xl border border-subtle bg-elevated/40 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink">
                  Grouped Comparison (Missed Threats &amp; Unnecessary Manoeuvres with 95% CI Whiskers)
                </span>
                <div className="flex items-center gap-3 text-[11px] text-secondary">
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#64748B]" /> Baseline Missed
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#E5533D]" /> Ours Missed
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#F2A93B]" /> Baseline Unnecessary
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#2BB3A8]" /> Ours Unnecessary
                  </span>
                </div>
              </div>
              <svg
                viewBox="0 0 640 180"
                role="img"
                aria-label="Grouped bar chart comparing baseline and OrbitGuard missed threats and unnecessary manoeuvres across policies"
                className="h-44 w-full"
              >
                {orderedRows.map((row, idx) => {
                  const groupX = 48 + idx * 190;
                  const bars = [
                    {
                      val: row.baseline.missed_threats,
                      ci: row.baseline.missed_threats_ci_95,
                      color: isDark ? "#94A3B8" : "#64748B",
                    },
                    {
                      val: row.model.missed_threats,
                      ci: row.model.missed_threats_ci_95,
                      color: "#E5533D",
                    },
                    {
                      val: row.baseline.unnecessary_manoeuvres,
                      ci: row.baseline.unnecessary_manoeuvres_ci_95,
                      color: "#F2A93B",
                    },
                    {
                      val: row.model.unnecessary_manoeuvres,
                      ci: row.model.unnecessary_manoeuvres_ci_95,
                      color: "#2BB3A8",
                    },
                  ];
                  return (
                    <g key={row.policy_id}>
                      {bars.map((bar, bIdx) => {
                        const x = groupX + bIdx * 32;
                        const h = Math.max(2, (bar.val / maxBar) * 115);
                        const y = 140 - h;
                        const loY = bar.ci ? 140 - Math.min(115, (bar.ci[0] / maxBar) * 115) : y;
                        const hiY = bar.ci ? 140 - Math.min(115, (bar.ci[1] / maxBar) * 115) : y;
                        return (
                          <g key={bIdx}>
                            <rect x={x} y={y} width={22} height={h} rx={3} fill={bar.color} />
                            {bar.ci && (
                              <line
                                x1={x + 11}
                                y1={loY}
                                x2={x + 11}
                                y2={hiY}
                                stroke={isDark ? "#F1F5F9" : "#0F172A"}
                                strokeWidth={1.5}
                              />
                            )}
                            <text
                              x={x + 11}
                              y={Math.max(12, y - 4)}
                              textAnchor="middle"
                              fontSize="10"
                              fill={isDark ? "#CBD5E1" : "#334155"}
                            >
                              {bar.val}
                            </text>
                          </g>
                        );
                      })}
                      <text
                        x={groupX + 60}
                        y={162}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="600"
                        fill={isDark ? "#E2E8F0" : "#0F172A"}
                      >
                        {row.policy_name}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          <div className="rounded-xl border border-subtle bg-elevated/50 px-3.5 py-2.5 text-xs text-secondary">
            <p className="font-semibold text-ink">Recommendation only. An operator approves every action.</p>
            <p className="mt-1">
              Final recorded CDM risk is a proxy label, not an observed collision. ESA Kelvins sets over-represent
              high-risk events; relative comparisons (OrbitGuard vs. baseline on identical events) are the primary
              claim.
            </p>
          </div>
        </div>
      </ChartFrame>
    </div>
  );
}
