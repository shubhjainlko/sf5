import { useTheme } from "../context/ThemeContext";
import type { EvaluationReportResponse, TradeoffPoint } from "../types/api";

interface EvaluationViewProps {
  report: EvaluationReportResponse | null;
  loading: boolean;
  activeCostRatio: number;
}

function interpolateTradeoffPoint(pts: TradeoffPoint[], costRatio: number): TradeoffPoint | null {
  if (pts.length === 0) return null;
  const sorted = [...pts].sort((a, b) => a.cost_ratio - b.cost_ratio);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return null;

  const exact = sorted.find((p) => p.cost_ratio === Math.round(costRatio));
  if (exact) return exact;
  if (costRatio <= first.cost_ratio) return first;
  if (costRatio >= last.cost_ratio) return last;

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const lo = sorted[i];
    const hi = sorted[i + 1];
    if (!lo || !hi) continue;
    if (costRatio >= lo.cost_ratio && costRatio <= hi.cost_ratio) {
      const t = (costRatio - lo.cost_ratio) / Math.max(1, hi.cost_ratio - lo.cost_ratio);
      return {
        model: lo.model,
        cost_ratio: Math.round(costRatio),
        threshold: 1 / (1 + costRatio),
        missed_threat_rate: lo.missed_threat_rate + t * (hi.missed_threat_rate - lo.missed_threat_rate),
        burn_rate: lo.burn_rate + t * (hi.burn_rate - lo.burn_rate),
        missed_threats: Math.round(lo.missed_threats + t * (hi.missed_threats - lo.missed_threats)),
        false_positives: Math.round(lo.false_positives + t * (hi.false_positives - lo.false_positives)),
        f2: lo.f2 + t * (hi.f2 - lo.f2),
      };
    }
  }
  return first;
}

export function EvaluationView({ report, loading, activeCostRatio }: EvaluationViewProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const chartColors = isDark
    ? {
        chartBg: "var(--chart-bg, #0B1324)",
        grid: "var(--chart-grid, #243554)",
        axisText: "var(--chart-axis, #CBD5E1)",
        pointStroke: "#0B1324",
        haloFill: "rgba(20, 184, 166, 0.25)",
        haloStroke: "#14B8A6",
        activeDot: "#F59E0B",
        series: {
          "XGBoost (Calibrated)": "#14B8A6",
          "Logistic Regression (Platt)": "#38BDF8",
          "Random Forest (Platt)": "#F59E0B",
        } as Record<string, string>,
      }
    : {
        chartBg: "var(--chart-bg, #FFFFFF)",
        grid: "var(--chart-grid, #E2E8F0)",
        axisText: "var(--chart-axis, #334155)",
        pointStroke: "#FFFFFF",
        haloFill: "rgba(15, 118, 110, 0.16)",
        haloStroke: "#0F766E",
        activeDot: "#B45309",
        series: {
          "XGBoost (Calibrated)": "#0F766E",
          "Logistic Regression (Platt)": "#0284C7",
          "Random Forest (Platt)": "#B45309",
        } as Record<string, string>,
      };

  if (loading || !report) {
    return (
      <div className="flex h-80 items-center justify-center rounded-xl border border-subtle bg-surface text-sm text-muted">
        Loading held-out multi-model evaluation &amp; bootstrap confidence intervals...
      </div>
    );
  }

  const width = 620;
  const height = 264;
  const padL = 56;
  const padR = 24;
  const padT = 20;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxBurn = Math.max(0.28, ...report.tradeoff_curve.map((p) => p.burn_rate)) * 1.08;
  const xScale = (burn: number): number => padL + (burn / maxBurn) * plotW;
  const yScale = (missed: number): number =>
    padT + (1.0 - Math.min(1.0, Math.max(0.0, missed))) * plotH;

  const curveModels = [
    "XGBoost (Calibrated)",
    "Logistic Regression (Platt)",
    "Random Forest (Platt)",
  ];
  const xgbPoints = report.tradeoff_curve.filter((p) => p.model === "XGBoost (Calibrated)");
  const activePoint = interpolateTradeoffPoint(xgbPoints, activeCostRatio);

  return (
    <div className="space-y-4">
      {/* Multi-Model Held-Out Benchmark Table */}
      <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">
              Held-Out Multi-Model Benchmark ({report.test_event_count} events ·{" "}
              {report.test_positive_count} threats)
            </h2>
            <p className="text-xs text-muted">
              95% confidence intervals via {report.bootstrap_resamples} paired bootstrap resamples.
              Lower ESA Kelvins Score (MSE_high / F2^2) is better.
            </p>
          </div>
          <span className="rounded-full border border-[#0369A1]/40 bg-elevated px-3 py-1 font-mono text-xs font-semibold text-[#0369A1] dark:border-[#38BDF8]/40 dark:text-[#38BDF8]">
            {report.model_version}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead className="border-b border-subtle bg-elevated text-[10px] uppercase text-muted">
              <tr>
                <th className="px-3 py-2">Model</th>
                <th className="px-3 py-2">F2 [95% CI]</th>
                <th className="px-3 py-2">Recall [95% CI]</th>
                <th className="px-3 py-2">Precision</th>
                <th className="px-3 py-2">PR-AUC</th>
                <th className="px-3 py-2">ROC-AUC</th>
                <th className="px-3 py-2">Brier</th>
                <th className="px-3 py-2">ESA Kelvins Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle/70 text-ink">
              {report.models.map((m) => {
                const isPrimary = m.model.startsWith("XGBoost");
                return (
                  <tr key={m.model} className={isPrimary ? "bg-elevated/90" : "hover:bg-elevated/50"}>
                    <td className="px-3 py-2.5 font-semibold text-ink">{m.model}</td>
                    <td className="px-3 py-2.5">
                      <span className="font-bold text-[#0F766E] dark:text-[#14B8A6]">
                        {m.f2.toFixed(3)}
                      </span>
                      <span className="block text-[10px] text-muted">
                        [{m.f2_ci[0].toFixed(2)}, {m.f2_ci[1].toFixed(2)}]
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="font-semibold text-[#0369A1] dark:text-[#38BDF8]">
                        {(m.recall * 100).toFixed(1)}%
                      </span>
                      <span className="block text-[10px] text-muted">
                        [{(m.recall_ci[0] * 100).toFixed(0)}%, {(m.recall_ci[1] * 100).toFixed(0)}%]
                      </span>
                    </td>
                    <td className="px-3 py-2.5">{(m.precision * 100).toFixed(1)}%</td>
                    <td className="px-3 py-2.5">{m.pr_auc.toFixed(3)}</td>
                    <td className="px-3 py-2.5">{m.roc_auc.toFixed(3)}</td>
                    <td className="px-3 py-2.5">{m.brier.toFixed(4)}</td>
                    <td className="px-3 py-2.5">
                      <span className={isPrimary ? "font-bold text-[#B45309] dark:text-[#F59E0B]" : ""}>
                        {m.esa_kelvins_score > 100000
                          ? m.esa_kelvins_score.toExponential(2)
                          : m.esa_kelvins_score.toFixed(1)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Missed-Threat vs Burn Rate Curve Synced Live with Cost Ratio R */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none lg:col-span-7">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                Missed-Threat vs. Burn Rate Curve (Cost Ratio 5:1 – 150:1)
              </h3>
              <p className="text-xs text-muted">
                Lower-left is optimal. Drag the Cost-Ratio Slider above to inspect OrbitGuard&apos;s
                active operating point.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 font-mono text-[11px] text-ink">
              {curveModels.map((name) => (
                <span key={name} className="flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: chartColors.series[name] ?? chartColors.axisText }}
                  />
                  {name.replace(" (Calibrated)", "").replace(" (Platt)", "")}
                </span>
              ))}
            </div>
          </div>

          {activePoint && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0F766E]/40 bg-elevated px-3 py-1.5 font-mono text-xs dark:border-[#14B8A6]/40">
              <span className="font-semibold text-[#0F766E] dark:text-[#14B8A6]">
                Active R = {activeCostRatio.toFixed(0)}:1 Operating Point
              </span>
              <div className="flex flex-wrap gap-3 text-ink">
                <span>Burn: {(activePoint.burn_rate * 100).toFixed(1)}%</span>
                <span>Missed Threats: {(activePoint.missed_threat_rate * 100).toFixed(1)}%</span>
                <span className="font-bold text-[#B45309] dark:text-[#F59E0B]">
                  F2: {activePoint.f2.toFixed(3)}
                </span>
              </div>
            </div>
          )}

          <svg viewBox={`0 0 ${width} ${height}`} className="w-full">
            <rect
              x={padL}
              y={padT}
              width={plotW}
              height={plotH}
              rx={4}
              fill={chartColors.chartBg}
              stroke={chartColors.grid}
              strokeOpacity={0.6}
              strokeWidth={1}
            />
            {[0, 0.25, 0.5, 0.75, 1.0].map((yt) => (
              <g key={yt}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={yScale(yt)}
                  y2={yScale(yt)}
                  stroke={chartColors.grid}
                  strokeOpacity={isDark ? 0.55 : 0.75}
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={yScale(yt) + 4}
                  textAnchor="end"
                  fill={chartColors.axisText}
                  className="font-mono text-[10px]"
                >
                  {(yt * 100).toFixed(0)}%
                </text>
              </g>
            ))}

            {[0, 0.05, 0.1, 0.15, 0.2, 0.25]
              .filter((xt) => xt <= maxBurn)
              .map((xt) => (
                <g key={xt}>
                  <line
                    x1={xScale(xt)}
                    x2={xScale(xt)}
                    y1={padT}
                    y2={padT + plotH}
                    stroke={chartColors.grid}
                    strokeOpacity={isDark ? 0.55 : 0.75}
                    strokeWidth={1}
                  />
                  <text
                    x={xScale(xt)}
                    y={height - 18}
                    textAnchor="middle"
                    fill={chartColors.axisText}
                    className="font-mono text-[10px]"
                  >
                    {(xt * 100).toFixed(0)}%
                  </text>
                </g>
              ))}

            <text
              x={padL + plotW / 2}
              y={height - 3}
              textAnchor="middle"
              fill={chartColors.axisText}
              className="font-mono text-[10px]"
            >
              Fleet Manoeuvre / Burn Rate ((TP + FP) / N)
            </text>

            {curveModels.map((modelName) => {
              const pts = report.tradeoff_curve
                .filter((p) => p.model === modelName)
                .sort((a, b) => a.burn_rate - b.burn_rate);
              if (pts.length === 0) return null;
              const color = chartColors.series[modelName] ?? chartColors.axisText;
              const pathD = pts
                .map(
                  (pt, idx) =>
                    `${idx === 0 ? "M" : "L"} ${xScale(pt.burn_rate).toFixed(1)} ${yScale(pt.missed_threat_rate).toFixed(1)}`
                )
                .join(" ");
              return (
                <g key={modelName}>
                  <path d={pathD} fill="none" stroke={color} strokeWidth={2.4} />
                  {pts.map((pt) => (
                    <circle
                      key={`${modelName}-${pt.cost_ratio}`}
                      cx={xScale(pt.burn_rate)}
                      cy={yScale(pt.missed_threat_rate)}
                      r={3.2}
                      fill={color}
                      stroke={chartColors.pointStroke}
                      strokeWidth={1.2}
                    >
                      <title>
                        {`${modelName} @ ${pt.cost_ratio}:1 | Burn ${(pt.burn_rate * 100).toFixed(1)}% | Missed ${(pt.missed_threat_rate * 100).toFixed(1)}% | F2=${pt.f2}`}
                      </title>
                    </circle>
                  ))}
                </g>
              );
            })}

            {activePoint && (
              <g>
                <line
                  x1={xScale(activePoint.burn_rate)}
                  x2={xScale(activePoint.burn_rate)}
                  y1={padT}
                  y2={padT + plotH}
                  stroke={chartColors.haloStroke}
                  strokeOpacity={0.5}
                  strokeDasharray="4 3"
                />
                <circle
                  cx={xScale(activePoint.burn_rate)}
                  cy={yScale(activePoint.missed_threat_rate)}
                  r={8}
                  fill={chartColors.haloFill}
                  stroke={chartColors.haloStroke}
                  strokeWidth={2}
                />
                <circle
                  cx={xScale(activePoint.burn_rate)}
                  cy={yScale(activePoint.missed_threat_rate)}
                  r={4}
                  fill={chartColors.activeDot}
                  stroke={chartColors.pointStroke}
                  strokeWidth={1.5}
                />
              </g>
            )}
          </svg>
        </div>

        {/* Empirical Stability Validation Card */}
        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none lg:col-span-5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
            Empirical Stability Lab Validation (Held-Out Test)
          </h3>
          <p className="mt-1 text-xs text-muted">
            Verifies whether events flagged by the 5-scenario Stability Lab carry higher empirical
            error rates than FIRM calls.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-xs">
            <div className="rounded-lg border border-[#0F766E]/40 bg-teal-700/10 p-3 dark:border-[#14B8A6]/40 dark:bg-[#14B8A6]/10">
              <span className="block text-[10px] font-semibold uppercase text-[#0F766E] dark:text-[#14B8A6]">
                FIRM Events ({report.empirical_stability.firm_count})
              </span>
              <p className="mt-1 text-xl font-bold text-ink">
                {(report.empirical_stability.firm_error_rate * 100).toFixed(2)}%
              </p>
              <span className="text-[11px] text-muted">Empirical error rate</span>
            </div>

            <div className="rounded-lg border border-[#B91C1C]/40 bg-red-700/10 p-3 dark:border-[#FB7185]/40 dark:bg-[#EF4444]/10">
              <span className="block text-[10px] font-semibold uppercase text-[#B91C1C] dark:text-[#FB7185]">
                Flagged / Fragile ({report.empirical_stability.flagged_count})
              </span>
              <p className="mt-1 text-xl font-bold text-[#B91C1C] dark:text-[#FB7185]">
                {(report.empirical_stability.flagged_error_rate * 100).toFixed(2)}%
              </p>
              <span className="text-[11px] text-muted">Empirical error rate</span>
            </div>
          </div>

          <div className="mt-3 rounded-lg border border-[#B45309]/40 bg-elevated p-3 font-mono text-xs dark:border-[#F59E0B]/40">
            <span className="font-semibold text-[#B45309] dark:text-[#F59E0B]">
              Error Ratio: {report.empirical_stability.error_rate_ratio.toFixed(1)}× higher error
              rate on Stability-Lab-flagged events
            </span>
            <p className="mt-1 font-sans text-[11px] text-muted">
              Drop-1-CDM Stability Score:{" "}
              {(report.empirical_stability.stability_score * 100).toFixed(1)}% held across held-out
              conjunction events.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
