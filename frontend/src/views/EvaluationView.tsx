import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, BarChart3, Play } from "lucide-react";
import { Link } from "react-router-dom";
import { ChartFrame, type ChartTableData } from "../components/analytics/ChartFrame";
import { DataProvenancePanel } from "../components/analytics/DataProvenancePanel";
import { useTheme } from "../context/ThemeContext";
import { useLiteMode } from "../context/LiteModeContext";
import type { EvaluateBootstrapCI, EvaluateLomoMissionRow, EvaluationReportResponse, TradeoffPoint } from "../types/api";
import { computeAdaptiveRateScale, formatRatePercentLabel } from "../utils/chartScale";

function formatPctNull(value: number | null | undefined, digits = 1): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Not enough data";
  return `${(value * 100).toFixed(digits)}%`;
}

function formatNumNull(value: number | null | undefined, digits = 3): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Not enough data";
  return value.toFixed(digits);
}

function formatMetricWithCi(
  value: number | null | undefined,
  ci: EvaluateBootstrapCI | undefined,
  asPercent = true,
  digits = 1
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Not enough data";
  const main = asPercent ? `${(value * 100).toFixed(digits)}%` : value.toFixed(digits);
  if (ci?.ci_95 && ci.ci_95.length === 2) {
    const lo = asPercent ? `${(ci.ci_95[0] * 100).toFixed(digits)}%` : ci.ci_95[0].toFixed(digits);
    const hi = asPercent ? `${(ci.ci_95[1] * 100).toFixed(digits)}%` : ci.ci_95[1].toFixed(digits);
    return `${main} [${lo}, ${hi}]`;
  }
  return main;
}

interface EvaluationViewProps {
  report: EvaluationReportResponse | null;
  loading: boolean;
  error: string | null;
  activeCostRatio: number;
  showingIllustrative: boolean;
  onRunEvaluation: () => void;
  onInspectMissedEvents?: () => void;
  onCostRatioChange?: (nextRatio: number) => void;
}

function EvaluationRadarDecor({ animateSweep }: { animateSweep: boolean }) {
  return (
    <div
      className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-accentCyan/40 bg-elevated"
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" className="h-10 w-10">
        <circle cx="24" cy="24" r="19" fill="none" stroke="var(--chart-grid)" strokeWidth="1" />
        <circle cx="24" cy="24" r="11" fill="none" stroke="var(--chart-grid)" strokeWidth="1" />
        <circle cx="24" cy="24" r="2.2" fill="#22D3EE" />
        <circle cx="31" cy="15" r="2" fill="#E5533D" />
        <circle cx="15" cy="28" r="2" fill="#2BB3A8" />
        <motion.g
          animate={animateSweep ? { rotate: 360 } : undefined}
          transition={{ duration: 6, repeat: Infinity, ease: "linear" }}
          style={{ originX: "24px", originY: "24px" }}
        >
          <path d="M 24 24 L 24 5 A 19 19 0 0 1 39 13 Z" fill="rgba(34, 211, 238, 0.22)" />
        </motion.g>
      </svg>
    </div>
  );
}

export function EvaluationView({
  report,
  loading,
  error,
  activeCostRatio,
  showingIllustrative,
  onRunEvaluation,
  onInspectMissedEvents,
  onCostRatioChange,
}: EvaluationViewProps) {
  const { theme } = useTheme();
  const { allowAmbientMotion } = useLiteMode();
  const [scaleMode, setScaleMode] = useState<"linear" | "log">("linear");
  const [hoveredTarget, setHoveredTarget] = useState<
    | { kind: "point"; point: TradeoffPoint }
    | { kind: "baseline"; burnRate: number; missedRate: number; fn: number; fp: number }
    | null
  >(null);
  const isDark = theme === "dark";

  const oursColor = isDark ? "#22D3EE" : "#0284C7";
  const baselineColor = isDark ? "#F2A93B" : "#B45309";
  const bandFill = isDark ? "rgba(34, 211, 238, 0.16)" : "rgba(2, 132, 199, 0.14)";

  const orbitGuardModel = useMemo(
    () =>
      report
        ? report.models.find((m) => m.is_primary) ??
          report.models.find((m) => !m.model.toLowerCase().includes("persistence")) ??
          report.models[0] ??
          null
        : null,
    [report]
  );

  const xgbCurve = useMemo(() => {
    if (!report) return [];
    const primaryName = orbitGuardModel?.model;
    return report.tradeoff_curve
      .filter((p) => {
        if (p.is_primary) return true;
        if (primaryName) return p.model === primaryName;
        return p.model === "XGBoost (Calibrated)";
      })
      .sort((a, b) => a.burn_rate - b.burn_rate);
  }, [report, orbitGuardModel]);

  const persistencePoint = useMemo(
    () =>
      report
        ? report.models.find((m) => m.model.toLowerCase().includes("persistence")) ?? null
        : null,
    [report]
  );

  const persistenceBurnRate =
    persistencePoint && report
      ? persistencePoint.fp /
        Math.max(1, report.test_event_count - report.test_positive_count)
      : 0;
  const persistenceMissedRate =
    persistencePoint && report
      ? persistencePoint.fn / Math.max(1, report.test_positive_count)
      : 0;

  const ciRates = xgbCurve.flatMap((pt) => {
    if (!pt.recall_95_ci) return [pt.missed_threat_rate];
    const hiMissed = Math.max(0, 1 - pt.recall_95_ci[0]);
    return [pt.missed_threat_rate, hiMissed];
  });

  const xScale = useMemo(
    () =>
      computeAdaptiveRateScale(
        [...xgbCurve.map((p) => p.burn_rate), persistenceBurnRate],
        { minUpper: 0.04, maxUpper: 1.0, tickCount: 5, headroom: 1.16 }
      ),
    [xgbCurve, persistenceBurnRate]
  );

  const yScale = useMemo(
    () =>
      computeAdaptiveRateScale(
        [...ciRates, persistenceMissedRate],
        { minUpper: 0.1, maxUpper: 1.0, tickCount: 5, headroom: 1.14 }
      ),
    [ciRates, persistenceMissedRate]
  );

  const width = 680;
  const height = 312;
  const padL = 68;
  const padR = 32;
  const padT = 26;
  const padB = 54;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const mapRate = (rate: number, maxVal: number): number => {
    const clamped = Math.max(0, Math.min(maxVal, rate));
    if (scaleMode === "log") {
      return Math.log10(1 + clamped * 99) / Math.log10(1 + maxVal * 99);
    }
    return clamped / Math.max(0.001, maxVal);
  };

  const toX = (burn: number) => padL + mapRate(burn, xScale.max) * plotW;
  const toY = (missed: number) => padT + (1 - mapRate(missed, yScale.max)) * plotH;

  const curvePath = xgbCurve
    .map(
      (pt, i) =>
        `${i === 0 ? "M" : "L"} ${toX(pt.burn_rate).toFixed(1)} ${toY(pt.missed_threat_rate).toFixed(1)}`
    )
    .join(" ");

  const ciPointsWithBounds = xgbCurve.filter((pt) => Boolean(pt.recall_95_ci));
  const ciPolygonPoints =
    ciPointsWithBounds.length >= 2
      ? [
          ...ciPointsWithBounds.map((pt) => {
            const hiMissed = pt.recall_95_ci ? Math.max(0, 1 - pt.recall_95_ci[0]) : pt.missed_threat_rate;
            return `${toX(pt.burn_rate).toFixed(1)},${toY(hiMissed).toFixed(1)}`;
          }),
          ...[...ciPointsWithBounds].reverse().map((pt) => {
            const loMissed = pt.recall_95_ci ? Math.max(0, 1 - pt.recall_95_ci[1]) : pt.missed_threat_rate;
            return `${toX(pt.burn_rate).toFixed(1)},${toY(loMissed).toFixed(1)}`;
          }),
        ].join(" ")
      : "";

  const activePoint =
    xgbCurve.find((p) => p.cost_ratio === Math.round(activeCostRatio)) ??
    xgbCurve.reduce<TradeoffPoint | null>((best, cand) => {
      if (!best) return cand;
      return Math.abs(cand.cost_ratio - activeCostRatio) <
        Math.abs(best.cost_ratio - activeCostRatio)
        ? cand
        : best;
    }, null);

  const frontierTable: ChartTableData | null = report
    ? {
        caption: "Model operating frontier points",
        headers: ["Policy", "Cost Ratio", "Burn Rate", "Missed Rate", "F2"],
        rows: [
          ...xgbCurve.map((pt) => [
            pt.model,
            `${pt.cost_ratio}:1`,
            `${(pt.burn_rate * 100).toFixed(2)}%`,
            `${(pt.missed_threat_rate * 100).toFixed(1)}% (${pt.missed_threats})`,
            pt.f2.toFixed(3),
          ]),
          ...(persistencePoint
            ? [
                [
                  "Persistence Baseline",
                  "Physical >= -6",
                  `${(persistenceBurnRate * 100).toFixed(2)}%`,
                  `${(persistenceMissedRate * 100).toFixed(1)}% (${persistencePoint.fn})`,
                  persistencePoint.f2.toFixed(3),
                ],
              ]
            : []),
        ],
      }
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-subtle bg-surface p-5 sm:p-6">
        <div className="flex items-center gap-3.5">
          <EvaluationRadarDecor animateSweep={allowAmbientMotion} />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold text-ink">Evaluation &amp; Trade-off</h1>
              {showingIllustrative && (
                <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#B45309] dark:text-[#F2A93B]">
                  Illustrative
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-secondary">
              Frozen benchmarks for final recorded CDM risk and advisory decision trade-offs on validation data.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/dashboard/audit?tab=benchmarks"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-4 text-xs font-semibold text-ink transition hover:border-accentCyan/60"
          >
            <span>Full Benchmark CIs</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>

          <button
            type="button"
            data-testid="run-evaluation-btn"
            disabled={loading}
            onClick={onRunEvaluation}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#22D3EE] px-4 text-xs font-bold text-[#05080F] transition hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{loading ? "Running..." : report ? "Refresh benchmarks" : "Load benchmarks"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#E5533D]/60 bg-[#E5533D]/15 px-4 py-3 text-sm text-[#B91C1C] dark:text-[#F87171]">
          {error}
        </div>
      )}

      {!report ? (
        <div
          data-testid="evaluation-empty-state"
          className="flex min-h-[360px] flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-subtle bg-surface p-8 text-center"
        >
          <BarChart3 className="h-10 w-10 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <div className="max-w-md space-y-1">
            <h2 className="font-display text-lg font-bold text-ink">
              Saved benchmarks unavailable
            </h2>
            <p className="text-sm text-secondary">
              Load the existing benchmark results and the validation decision curve.
            </p>
          </div>
          <button
            type="button"
            data-testid="empty-run-evaluation-btn"
            disabled={loading}
            onClick={onRunEvaluation}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-5 py-2.5 text-sm font-bold text-[#05080F] transition hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>{loading ? "Evaluating..." : "Load benchmarks"}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {report.locked_classifier_benchmark && (
            <section className="rounded-2xl border border-subtle bg-surface p-5 text-sm" aria-label="Locked Phase 4D benchmark">
              <h2 className="font-display font-bold">Locked Phase 4D benchmark</h2>
              <p className="text-secondary">{report.locked_classifier_benchmark.cohort}</p>
              <p>{report.locked_classifier_benchmark.events.toLocaleString()} events · {report.locked_classifier_benchmark.dangerous_events} high-risk · {(report.locked_classifier_benchmark.recall * 100).toFixed(1)}% recall · {report.locked_classifier_benchmark.false_negatives} missed · {report.locked_classifier_benchmark.false_positives} false positives</p>
              <p>20:1 advisory cost {report.locked_classifier_benchmark.decision_cost}, compared with {report.locked_classifier_benchmark.persistence_decision_cost} for persistence and {report.locked_classifier_benchmark.previous_deployed_decision_cost} for the prior release.</p>
              <p>Retained interval coverage {(report.locked_classifier_benchmark.retained_interval_coverage * 100).toFixed(1)}% at {(report.locked_classifier_benchmark.retained_interval_nominal_coverage * 100).toFixed(0)}% nominal.</p>
              <ul className="list-inside list-disc text-secondary">{report.locked_classifier_benchmark.limitations.map((note) => <li key={note}>{note}</li>)}</ul>
            </section>
          )}
          {report.historical_benchmark_scope && <h2 className="font-display font-semibold">{report.historical_benchmark_scope}</h2>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-subtle bg-surface p-5">
              <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Held-Out Events
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ink">
                {report.test_event_count.toLocaleString()}
              </div>
              <span className="text-xs text-secondary">{report.test_positive_count} positive threats</span>
            </div>

            {onInspectMissedEvents ? (
              <button
                type="button"
                onClick={onInspectMissedEvents}
                className="group rounded-2xl border border-subtle bg-surface p-5 text-left transition hover:border-accentCyan/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
              >
                <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                  OrbitGuard Recall
                </span>
                <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0284C7] dark:text-[#22D3EE]">
                  {orbitGuardModel ? `${(orbitGuardModel.recall * 100).toFixed(1)}%` : "--"}
                </div>
                <span className="inline-flex items-center gap-1 text-xs text-secondary group-hover:text-ink">
                  {orbitGuardModel ? `${orbitGuardModel.fn} missed threats · Open queue` : ""}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </span>
              </button>
            ) : (
              <div className="rounded-2xl border border-subtle bg-surface p-5">
                <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                  OrbitGuard Recall
                </span>
                <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0284C7] dark:text-[#22D3EE]">
                  {orbitGuardModel ? `${(orbitGuardModel.recall * 100).toFixed(1)}%` : "--"}
                </div>
                <span className="text-xs text-secondary">
                  {orbitGuardModel ? `${orbitGuardModel.fn} missed threats` : ""}
                </span>
              </div>
            )}

            <div className="rounded-2xl border border-subtle bg-surface p-5">
              <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Persistence Misses
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#B45309] dark:text-[#F2A93B]">
                {persistencePoint ? persistencePoint.fn : "--"}
              </div>
              <span className="text-xs text-secondary">Baseline without trend forecast</span>
            </div>

            <div className="rounded-2xl border border-subtle bg-surface p-5">
              <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Stability Bootstrap Resamples
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ink">
                {report.bootstrap_resamples?.toLocaleString() ?? "Unavailable"}
              </div>
              <span className="font-mono text-xs text-secondary">{report.model_version}</span>
            </div>
          </div>

          <ChartFrame
            title="Missed Threats vs. Unnecessary Burns"
            subtitle={report.validation_model_version ? `Validation curve for ${report.validation_model_version}. Persistence marker uses the frozen internal holdout.` : "Lower rates indicate fewer missed threats and fewer unnecessary advisories."}
            loading={loading}
            error={error}
            empty={xgbCurve.length === 0}
            onRetry={onRunEvaluation}
            tableData={frontierTable}
            headerRight={
              <div className="flex flex-wrap items-center gap-2">
                {onCostRatioChange && (
                  <label className="inline-flex items-center gap-2 rounded-lg border border-subtle bg-elevated px-2.5 py-1 text-xs font-medium text-ink">
                    <span>Policy R</span>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={activeCostRatio}
                      onChange={(e) => onCostRatioChange(Number(e.target.value))}
                      aria-label="Sync cost ratio policy on Evaluation frontier"
                      className="cost-slider w-20 cursor-pointer"
                    />
                    <span className="font-mono font-bold tabular-nums">{activeCostRatio}:1</span>
                  </label>
                )}
                <div className="inline-flex rounded-lg border border-subtle bg-elevated p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setScaleMode("linear")}
                    aria-pressed={scaleMode === "linear"}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      scaleMode === "linear" ? "bg-surface text-ink shadow-sm" : "text-secondary"
                    }`}
                  >
                    Linear
                  </button>
                  <button
                    type="button"
                    onClick={() => setScaleMode("log")}
                    aria-pressed={scaleMode === "log"}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      scaleMode === "log" ? "bg-surface text-ink shadow-sm" : "text-secondary"
                    }`}
                  >
                    Log
                  </button>
                </div>
              </div>
            }
            legend={
              <div className="flex flex-wrap items-center gap-4 text-xs text-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#0284C7] dark:bg-[#22D3EE]" aria-hidden="true" />
                  OrbitGuard Curve
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rotate-45 bg-[#B45309] dark:bg-[#F2A93B]" aria-hidden="true" />
                  Persistence Baseline
                </span>
              </div>
            }
          >
            <div
              style={{ backgroundColor: "var(--chart-bg)" }}
              className="relative overflow-hidden rounded-xl border border-subtle"
            >
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="block h-auto w-full select-none"
                role="img"
                aria-label="Evaluation chart comparing missed threats against unnecessary burn rate for OrbitGuard and Persistence Baseline"
              >
                {yScale.ticks.map((yt) => (
                  <g key={yt}>
                    <line
                      x1={padL}
                      x2={width - padR}
                      y1={toY(yt)}
                      y2={toY(yt)}
                      stroke="var(--chart-grid)"
                      strokeOpacity="0.7"
                    />
                    <text
                      x={padL - 8}
                      y={toY(yt) + 4}
                      textAnchor="end"
                      fill="var(--chart-axis)"
                      fontSize="12"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatRatePercentLabel(yt)}
                    </text>
                  </g>
                ))}

                <text
                  x={16}
                  y={padT + plotH / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 16 ${padT + plotH / 2})`}
                  fill="var(--chart-axis)"
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="Inter, sans-serif"
                >
                  Missed threats (%)
                </text>

                {xScale.ticks.map((xt) => (
                  <g key={xt}>
                    <line
                      x1={toX(xt)}
                      x2={toX(xt)}
                      y1={padT}
                      y2={padT + plotH}
                      stroke="var(--chart-grid)"
                      strokeOpacity="0.6"
                    />
                    <text
                      x={toX(xt)}
                      y={height - 24}
                      textAnchor="middle"
                      fill="var(--chart-axis)"
                      fontSize="12"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatRatePercentLabel(xt)}
                    </text>
                  </g>
                ))}

                <text
                  x={padL + plotW / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fill="var(--chart-axis)"
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="Inter, sans-serif"
                >
                  Unnecessary burn rate (%)
                </text>

                {ciPolygonPoints && <polygon points={ciPolygonPoints} fill={bandFill} />}

                {curvePath && (
                  <path
                    d={curvePath}
                    fill="none"
                    stroke={oursColor}
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {xgbCurve.map((pt, idx) => (
                  <g
                    key={`${pt.threshold}-${idx}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`Operating point R ${pt.cost_ratio}:1 — burn ${(pt.burn_rate * 100).toFixed(1)}%, missed ${(pt.missed_threat_rate * 100).toFixed(1)}%`}
                    onMouseEnter={() => setHoveredTarget({ kind: "point", point: pt })}
                    onMouseLeave={() => setHoveredTarget(null)}
                    onFocus={() => setHoveredTarget({ kind: "point", point: pt })}
                    onBlur={() => setHoveredTarget(null)}
                    className="cursor-pointer focus:outline-none"
                  >
                    <circle cx={toX(pt.burn_rate)} cy={toY(pt.missed_threat_rate)} r="10" fill="transparent" />
                    <circle
                      cx={toX(pt.burn_rate)}
                      cy={toY(pt.missed_threat_rate)}
                      r="3.6"
                      fill={oursColor}
                      stroke="var(--chart-bg)"
                      strokeWidth="1.5"
                    />
                  </g>
                ))}

                {activePoint && (
                  <g>
                    <circle
                      cx={toX(activePoint.burn_rate)}
                      cy={toY(activePoint.missed_threat_rate)}
                      r="10"
                      fill={oursColor}
                      fillOpacity="0.2"
                      stroke={oursColor}
                      strokeWidth="1.8"
                    />
                    <circle
                      cx={toX(activePoint.burn_rate)}
                      cy={toY(activePoint.missed_threat_rate)}
                      r="5.5"
                      fill={oursColor}
                      stroke="var(--chart-bg)"
                      strokeWidth="2"
                    />
                    <text
                      x={Math.min(width - padR - 110, toX(activePoint.burn_rate) + 12)}
                      y={Math.max(padT + 14, toY(activePoint.missed_threat_rate) - 10)}
                      fill={oursColor}
                      fontSize="12"
                      fontWeight="700"
                      fontFamily="Inter, sans-serif"
                    >
                      OrbitGuard ({activePoint.cost_ratio}:1)
                    </text>
                  </g>
                )}

                {persistencePoint && (
                  <g
                    tabIndex={0}
                    role="button"
                    aria-label={`Persistence baseline: burn ${(persistenceBurnRate * 100).toFixed(1)}%, missed ${(persistenceMissedRate * 100).toFixed(1)}%`}
                    onMouseEnter={() =>
                      setHoveredTarget({
                        kind: "baseline",
                        burnRate: persistenceBurnRate,
                        missedRate: persistenceMissedRate,
                        fn: persistencePoint.fn,
                        fp: persistencePoint.fp,
                      })
                    }
                    onMouseLeave={() => setHoveredTarget(null)}
                    onFocus={() =>
                      setHoveredTarget({
                        kind: "baseline",
                        burnRate: persistenceBurnRate,
                        missedRate: persistenceMissedRate,
                        fn: persistencePoint.fn,
                        fp: persistencePoint.fp,
                      })
                    }
                    onBlur={() => setHoveredTarget(null)}
                    className="cursor-pointer focus:outline-none"
                  >
                    <polygon
                      points={`${toX(persistenceBurnRate)},${toY(persistenceMissedRate) - 8} ${
                        toX(persistenceBurnRate) + 8
                      },${toY(persistenceMissedRate)} ${toX(persistenceBurnRate)},${
                        toY(persistenceMissedRate) + 8
                      } ${toX(persistenceBurnRate) - 8},${toY(persistenceMissedRate)}`}
                      fill={baselineColor}
                      stroke="var(--chart-bg)"
                      strokeWidth="1.5"
                    />
                    <text
                      x={Math.min(width - padR - 140, toX(persistenceBurnRate) + 12)}
                      y={Math.min(padT + plotH - 8, toY(persistenceMissedRate) + 16)}
                      fill={baselineColor}
                      fontSize="12"
                      fontWeight="700"
                      fontFamily="Inter, sans-serif"
                    >
                      Baseline (Physical -6)
                    </text>
                  </g>
                )}
              </svg>

              {hoveredTarget && (
                <div className="glass-overlay pointer-events-none absolute right-3 top-3 rounded-xl border border-subtle px-3 py-2 text-xs text-ink shadow-lg">
                  {hoveredTarget.kind === "point" ? (
                    <>
                      <div className="font-semibold text-[#0284C7] dark:text-[#22D3EE]">
                        OrbitGuard · Policy {hoveredTarget.point.cost_ratio}:1
                      </div>
                      <div className="mt-0.5 font-mono tabular-nums text-secondary">
                        Burn {(hoveredTarget.point.burn_rate * 100).toFixed(2)}% (
                        {hoveredTarget.point.false_positives}) · Missed{" "}
                        {(hoveredTarget.point.missed_threat_rate * 100).toFixed(1)}% (
                        {hoveredTarget.point.missed_threats})
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="font-semibold text-[#B45309] dark:text-[#F2A93B]">
                        Persistence Baseline (Physical -6)
                      </div>
                      <div className="mt-0.5 font-mono tabular-nums text-secondary">
                        Burn {(hoveredTarget.burnRate * 100).toFixed(2)}% ({hoveredTarget.fp}) ·
                        Missed {(hoveredTarget.missedRate * 100).toFixed(1)}% ({hoveredTarget.fn})
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </ChartFrame>

          {report.phase1_evaluation && (() => {
            const ev = report.phase1_evaluation;
            const modelRows = [
              ev.models.orbitguard_ai,
              ev.models.persistence_lrp,
              ev.models.logistic_regression,
              ev.models.random_forest,
            ].filter((row): row is NonNullable<typeof row> => Boolean(row));
            const audit = ev.stability_lab_audit;
            const sel = ev.selective_risk_coverage;
            const wl = ev.analyst_workload;
            const lomoMissions = Array.isArray(ev.lomo_summary.missions)
              ? (ev.lomo_summary.missions as EvaluateLomoMissionRow[])
              : [];

            return (
              <div className="space-y-4" data-testid="phase1-evaluation-sections">
                {/* 1. SQLite Evaluation Run Provenance Strip */}
                <section
                  aria-label="Evaluation Run Provenance"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface px-5 py-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono font-semibold text-ink" title={`Run ID: ${ev.run_id}`}>
                      Run {ev.run_id.slice(0, 8)}
                    </span>
                    <span className="text-secondary">
                      Evaluated: <strong className="font-mono text-ink">{ev.evaluated_at_utc}</strong>
                    </span>
                    <span className="text-secondary">
                      Split: <strong className="font-mono text-ink">{ev.split_name}</strong>
                    </span>
                    <span className="text-secondary">
                      Eligible: <strong className="font-mono text-ink">{ev.n_events_eligible.toLocaleString()}/{ev.n_events_total.toLocaleString()}</strong>
                    </span>
                    <span className="text-secondary">
                      Positives: <strong className="font-mono text-ink">{ev.n_pos}</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                        ev.is_synthetic
                          ? "border-[#F2A93B]/50 bg-[#F2A93B]/15 text-[#B45309] dark:text-[#F2A93B]"
                          : "border-[#0D9488]/45 bg-[#0D9488]/12 text-[#0F766E] dark:border-[#2BB3A8]/45 dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]"
                      }`}
                    >
                      {ev.dataset_label}
                    </span>
                    {ev.low_positive_warning && (
                      <span
                        data-testid="low-positive-power-badge"
                        className="rounded-full border border-[#F2A93B]/55 bg-[#F2A93B]/15 px-2.5 py-0.5 font-semibold text-[#B45309] dark:text-[#F2A93B]"
                      >
                        Low statistical power (positives = {ev.n_pos} &lt; 30)
                      </span>
                    )}
                  </div>
                </section>

                {/* 2. Held-Out Benchmark Table (OrbitGuard AI vs Baselines) */}
                <section aria-label="Held-Out Model Benchmark" className="rounded-2xl border border-subtle bg-surface p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-base font-bold text-ink">
                        Held-Out Eligible Test Benchmark (95% Bootstrap CI, n={ev.bootstrap_resamples.toLocaleString()})
                      </h2>
                      <p className="text-xs text-secondary">{ev.eligibility_filter}</p>
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-subtle">
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="bg-elevated text-[11px] uppercase tracking-wider text-secondary">
                        <tr>
                          <th className="px-3 py-2.5">Model</th>
                          <th className="px-3 py-2.5">Recall [95% CI]</th>
                          <th className="px-3 py-2.5">Missed</th>
                          <th className="px-3 py-2.5">Unnec. Burns</th>
                          <th className="px-3 py-2.5">PR-AUC [95% CI]</th>
                          <th className="px-3 py-2.5">F2 [95% CI]</th>
                          <th className="px-3 py-2.5">Brier</th>
                          <th className="px-3 py-2.5">ECE</th>
                          <th className="px-3 py-2.5">RMSE</th>
                          <th className="px-3 py-2.5">Kelvins Loss L</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle">
                        {modelRows.map((m) => (
                          <tr key={m.model_label} className="hover:bg-elevated/45">
                            <td className="px-3 py-2 font-sans font-semibold text-ink">{m.model_label}</td>
                            <td className="px-3 py-2 tabular-nums text-ink">
                              {formatMetricWithCi(m.recall, m.ci_95.recall, true, 1)}
                            </td>
                            <td className="px-3 py-2 tabular-nums text-ink">{m.missed_threats}</td>
                            <td className="px-3 py-2 tabular-nums text-ink">{m.unnecessary_burns}</td>
                            <td className="px-3 py-2 tabular-nums text-ink">
                              {formatMetricWithCi(m.pr_auc, m.ci_95.pr_auc, false, 3)}
                            </td>
                            <td className="px-3 py-2 tabular-nums text-ink">
                              {formatMetricWithCi(m.f2, m.ci_95.f2, false, 3)}
                            </td>
                            <td className="px-3 py-2 tabular-nums text-secondary">{formatNumNull(m.brier_score, 4)}</td>
                            <td className="px-3 py-2 tabular-nums text-secondary">{formatNumNull(m.ece, 4)}</td>
                            <td className="px-3 py-2 tabular-nums text-secondary">{formatNumNull(m.rmse, 3)}</td>
                            <td className="px-3 py-2 tabular-nums text-ink">
                              {formatMetricWithCi(m.kelvins_loss_L, m.ci_95.kelvins_loss_L, false, 2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2.5 text-[11px] text-secondary">
                    Published literature reference (Uriot et al. 2022 full Zenodo protocol: 13,154 events, L = MSE_HR / F2) is provided for background context only and is not directly comparable to the strict pre-48h + &lt;24h eligibility cohort above.
                  </p>
                </section>

                {/* 3. Multi-Tier Policy Comparison Table */}
                {ev.multi_tier_policies.length > 0 && (
                  <section aria-label="Multi-Tier Policy Comparison" className="rounded-2xl border border-subtle bg-surface p-5">
                    <h2 className="mb-3 font-display text-base font-bold text-ink">
                      Multi-Tier Policy Comparison (Test Cohort)
                    </h2>
                    <div className="overflow-x-auto rounded-xl border border-subtle">
                      <table className="w-full text-left font-mono text-xs">
                        <thead className="bg-elevated text-[11px] uppercase tracking-wider text-secondary">
                          <tr>
                            <th className="px-3 py-2.5">Policy Tier</th>
                            <th className="px-3 py-2.5">Threshold (log10)</th>
                            <th className="px-3 py-2.5">Events</th>
                            <th className="px-3 py-2.5">Positives</th>
                            <th className="px-3 py-2.5">Recall</th>
                            <th className="px-3 py-2.5">Precision</th>
                            <th className="px-3 py-2.5">Missed Threats</th>
                            <th className="px-3 py-2.5">Unnec. Burns</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-subtle">
                          {ev.multi_tier_policies.map((p) => (
                            <tr key={p.policy_name} className="hover:bg-elevated/45">
                              <td className="px-3 py-2 font-sans font-semibold text-ink">{p.policy_name}</td>
                              <td className="px-3 py-2 tabular-nums text-secondary">{p.threshold_log10.toFixed(1)}</td>
                              <td className="px-3 py-2 tabular-nums text-secondary">{p.n_events.toLocaleString()}</td>
                              <td className="px-3 py-2 tabular-nums text-ink">
                                {p.n_pos}
                                {p.low_positive_warning && (
                                  <span className="ml-1.5 rounded bg-[#F2A93B]/20 px-1.5 py-0.5 text-[10px] text-[#B45309] dark:text-[#F2A93B]">
                                    &lt;30
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 tabular-nums text-ink">{formatPctNull(p.recall, 1)}</td>
                              <td className="px-3 py-2 tabular-nums text-ink">{formatPctNull(p.precision, 1)}</td>
                              <td className="px-3 py-2 tabular-nums text-ink">{p.missed_threats}</td>
                              <td className="px-3 py-2 tabular-nums text-ink">{p.unnecessary_burns}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {/* 4. Stability Audit + Selective Risk-Coverage + Analyst Workload */}
                <div className="grid gap-4 lg:grid-cols-3">
                  <div className="rounded-2xl border border-subtle bg-surface p-5">
                    <h3 className="font-display text-sm font-bold text-ink">Empirical Stability Audit</h3>
                    <dl className="mt-3 space-y-2 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-secondary">Flagged Cohort ({audit.flagged_events})</dt>
                        <dd className="font-mono font-semibold text-[#B45309] dark:text-[#F2A93B]">
                          {formatPctNull(audit.error_rate_flagged, 2)} error
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-secondary">Unflagged Cohort ({audit.unflagged_events})</dt>
                        <dd className="font-mono font-semibold text-[#0F766E] dark:text-[#2BB3A8]">
                          {formatPctNull(audit.error_rate_unflagged, 2)} error
                        </dd>
                      </div>
                      <div className="flex justify-between border-t border-subtle pt-2">
                        <dt className="text-secondary">Error Diff [95% CI]</dt>
                        <dd className="font-mono text-ink">
                          {audit.error_rate_difference !== null
                            ? `${(audit.error_rate_difference * 100).toFixed(2)}%`
                            : "Not enough data"}
                          {audit.error_rate_difference_95_ci &&
                            ` [${(audit.error_rate_difference_95_ci[0] * 100).toFixed(1)}%, ${(
                              audit.error_rate_difference_95_ci[1] * 100
                            ).toFixed(1)}%]`}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="rounded-2xl border border-subtle bg-surface p-5">
                    <h3 className="font-display text-sm font-bold text-ink">Selective Risk-Coverage</h3>
                    <dl className="mt-3 space-y-2 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-secondary">Retained Coverage ({sel.retained_count}/{sel.n_events})</dt>
                        <dd className="font-mono font-semibold text-ink">{formatPctNull(sel.coverage, 1)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-secondary">Selective Error Risk</dt>
                        <dd className="font-mono font-semibold text-ink">{formatPctNull(sel.selective_risk, 2)}</dd>
                      </div>
                      <div className="flex justify-between border-t border-subtle pt-2">
                        <dt className="text-secondary">AURC vs Baseline AURC</dt>
                        <dd className="font-mono text-ink">
                          {formatNumNull(sel.aurc, 4)} vs {formatNumNull(sel.baseline_aurc, 4)}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="rounded-2xl border border-subtle bg-surface p-5">
                    <h3 className="font-display text-sm font-bold text-ink">Analyst Workload Triage</h3>
                    <dl className="mt-3 space-y-2 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-secondary">Auto-Cleared ({wl.auto_cleared_count})</dt>
                        <dd className="font-mono font-semibold text-[#0F766E] dark:text-[#2BB3A8]">
                          {wl.auto_cleared_pct !== null ? `${wl.auto_cleared_pct.toFixed(1)}%` : "Not enough data"}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-secondary">Human Review ({wl.human_review_count})</dt>
                        <dd className="font-mono font-semibold text-[#B45309] dark:text-[#F2A93B]">
                          {wl.human_review_pct !== null ? `${wl.human_review_pct.toFixed(1)}%` : "Not enough data"}
                        </dd>
                      </div>
                      <div className="flex justify-between border-t border-subtle pt-2">
                        <dt className="text-secondary">Threats Caught / Escalated</dt>
                        <dd className="font-mono font-semibold text-ink">
                          {wl.threats_caught_or_escalated_pct !== null
                            ? `${wl.threats_caught_or_escalated_pct.toFixed(1)}%`
                            : "Not enough data"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                {/* 5. LOMO Cross-Mission Generalization */}
                {ev.lomo_summary.available && lomoMissions.length > 0 && (
                  <section aria-label="Cross-Mission LOMO Evaluation" className="rounded-2xl border border-subtle bg-surface p-5">
                    <h2 className="mb-3 font-display text-base font-bold text-ink">
                      Leave-One-Mission-Out (LOMO) Generalization ({ev.lomo_summary.n_missions ?? lomoMissions.length} missions)
                    </h2>
                    <div className="overflow-x-auto rounded-xl border border-subtle">
                      <table className="w-full text-left font-mono text-xs">
                        <thead className="bg-elevated text-[11px] uppercase tracking-wider text-secondary">
                          <tr>
                            <th className="px-3 py-2">Mission ID</th>
                            <th className="px-3 py-2">Events</th>
                            <th className="px-3 py-2">Positives</th>
                            <th className="px-3 py-2">Recall</th>
                            <th className="px-3 py-2">Precision</th>
                            <th className="px-3 py-2">PR-AUC</th>
                            <th className="px-3 py-2">Missed</th>
                            <th className="px-3 py-2">Unnec. Burns</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-subtle">
                          {lomoMissions.slice(0, 12).map((row) => (
                            <tr key={String(row.mission_id)} className="hover:bg-elevated/45">
                              <td className="px-3 py-2 font-semibold text-ink">Mission {row.mission_id}</td>
                              <td className="px-3 py-2 text-secondary">{row.n_events}</td>
                              <td className="px-3 py-2 text-ink">{row.n_pos}</td>
                              <td className="px-3 py-2 text-ink">{formatPctNull(row.recall, 1)}</td>
                              <td className="px-3 py-2 text-ink">{formatPctNull(row.precision, 1)}</td>
                              <td className="px-3 py-2 text-ink">{formatNumNull(row.pr_auc, 3)}</td>
                              <td className="px-3 py-2 text-ink">{row.missed_threats}</td>
                              <td className="px-3 py-2 text-ink">{row.unnecessary_burns}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </div>
            );
          })()}

          <DataProvenancePanel report={report} showingIllustrative={showingIllustrative} />
        </div>
      )}
    </div>
  );
}

