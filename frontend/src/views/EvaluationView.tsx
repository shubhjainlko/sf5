import { motion } from "framer-motion";
import { ArrowRight, BarChart3, Play } from "lucide-react";
import { Link } from "react-router-dom";
import { useTheme } from "../context/ThemeContext";
import { useLiteMode } from "../context/LiteModeContext";
import type { EvaluationReportResponse } from "../types/api";

interface EvaluationViewProps {
  report: EvaluationReportResponse | null;
  loading: boolean;
  error: string | null;
  activeCostRatio: number;
  showingIllustrative: boolean;
  onRunEvaluation: () => void;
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
}: EvaluationViewProps) {
  const { theme } = useTheme();
  const { allowAmbientMotion } = useLiteMode();
  const isDark = theme === "dark";

  const oursColor = isDark ? "#22D3EE" : "#0284C7";
  const baselineColor = isDark ? "#F2A93B" : "#B45309";

  const width = 680;
  const height = 300;
  const padL = 62;
  const padR = 28;
  const padT = 24;
  const padB = 52;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xgbCurve = report
    ? report.tradeoff_curve
        .filter((p) => p.model === "XGBoost (Calibrated)")
        .sort((a, b) => a.burn_rate - b.burn_rate)
    : [];

  const persistencePoint = report
    ? report.models.find((m) => m.model.toLowerCase().includes("persistence")) ?? null
    : null;

  const persistenceBurnRate =
    persistencePoint && report
      ? (persistencePoint.tp + persistencePoint.fp) / Math.max(1, report.test_event_count)
      : 0;
  const persistenceMissedRate =
    persistencePoint && report
      ? persistencePoint.fn / Math.max(1, report.test_positive_count)
      : 0;

  const orbitGuardModel = report
    ? report.models.find((m) => m.model.toLowerCase().includes("xgboost")) ?? report.models[0] ?? null
    : null;

  const maxBurn = Math.max(0.28, persistenceBurnRate, ...xgbCurve.map((p) => p.burn_rate)) * 1.12;
  const toX = (burn: number) => padL + (Math.min(maxBurn, burn) / maxBurn) * plotW;
  const toY = (missed: number) => padT + (1 - Math.min(1, Math.max(0, missed))) * plotH;

  const curvePath = xgbCurve
    .map(
      (pt, i) =>
        `${i === 0 ? "M" : "L"} ${toX(pt.burn_rate).toFixed(1)} ${toY(pt.missed_threat_rate).toFixed(1)}`
    )
    .join(" ");

  const activePoint =
    xgbCurve.find((p) => p.cost_ratio === Math.round(activeCostRatio)) ?? xgbCurve[0] ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-subtle bg-surface p-5">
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
              Held-out safety vs. thruster burn Pareto frontier against persistence baselines.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/dashboard/audit?tab=benchmarks"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-4 font-mono text-xs font-semibold text-ink transition hover:border-accentCyan/60"
          >
            <span>Full Benchmark CIs</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>

          <button
            type="button"
            data-testid="run-evaluation-btn"
            disabled={loading}
            onClick={onRunEvaluation}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#22D3EE] px-4 font-mono text-xs font-bold text-[#05080F] transition hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{loading ? "Running..." : report ? "Refresh evaluation" : "Run evaluation"}</span>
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
              Held-Out Evaluation Not Run Yet
            </h2>
            <p className="text-sm text-secondary">
              Trigger live evaluation against the held-out dataset so all displayed rates come directly
              from scored events — zero simulated metrics.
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
            <span>{loading ? "Evaluating..." : "Run evaluation"}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-subtle bg-surface p-4">
              <span className="font-mono text-[11px] uppercase tracking-wider text-secondary">
                Held-Out Events
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ink">
                {report.test_event_count.toLocaleString()}
              </div>
              <span className="text-xs text-secondary">{report.test_positive_count} positive threats</span>
            </div>

            <div className="rounded-2xl border border-subtle bg-surface p-4">
              <span className="font-mono text-[11px] uppercase tracking-wider text-secondary">
                OrbitGuard Recall
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0284C7] dark:text-[#22D3EE]">
                {orbitGuardModel ? `${(orbitGuardModel.recall * 100).toFixed(1)}%` : "--"}
              </div>
              <span className="text-xs text-secondary">
                {orbitGuardModel ? `${orbitGuardModel.fn} missed threats` : ""}
              </span>
            </div>

            <div className="rounded-2xl border border-subtle bg-surface p-4">
              <span className="font-mono text-[11px] uppercase tracking-wider text-secondary">
                Persistence Misses
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#B45309] dark:text-[#F2A93B]">
                {persistencePoint ? persistencePoint.fn : "--"}
              </div>
              <span className="text-xs text-secondary">Baseline without trend forecast</span>
            </div>

            <div className="rounded-2xl border border-subtle bg-surface p-4">
              <span className="font-mono text-[11px] uppercase tracking-wider text-secondary">
                Bootstrap Resamples
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ink">
                {report.bootstrap_resamples.toLocaleString()}
              </div>
              <span className="text-xs text-secondary">Model {report.model_version}</span>
            </div>
          </div>

          <div className="rounded-2xl border border-subtle bg-surface p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Missed Threats vs. Unnecessary Burns
                </h2>
                <p className="text-xs text-secondary">
                  Closer to bottom-left corner means fewer destroyed spacecraft with fewer fuel burns.
                </p>
              </div>
              <div className="flex items-center gap-4 font-mono text-xs text-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#0284C7] dark:bg-[#22D3EE]" aria-hidden="true" />
                  OrbitGuard Curve
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rotate-45 bg-[#B45309] dark:bg-[#F2A93B]" aria-hidden="true" />
                  Persistence Baseline
                </span>
              </div>
            </div>

            <div
              style={{ backgroundColor: "var(--chart-bg)" }}
              className="overflow-hidden rounded-xl border border-subtle"
            >
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="block h-auto w-full select-none"
                role="img"
                aria-label="Evaluation chart comparing missed threats against fleet burns for OrbitGuard and Persistence Baseline"
              >
                {[0, 0.25, 0.5, 0.75, 1.0].map((yt) => (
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
                      {(yt * 100).toFixed(0)}%
                    </text>
                  </g>
                ))}

                {[0, 0.05, 0.1, 0.15, 0.2, 0.25]
                  .filter((xt) => xt <= maxBurn)
                  .map((xt) => (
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
                        {(xt * 100).toFixed(0)}%
                      </text>
                    </g>
                  ))}

                <text
                  x={padL + plotW / 2}
                  y={height - 5}
                  textAnchor="middle"
                  fill="var(--chart-axis)"
                  fontSize="12"
                  fontFamily="Inter, sans-serif"
                >
                  Fleet Burn Rate
                </text>

                {curvePath && (
                  <path d={curvePath} fill="none" stroke={oursColor} strokeWidth="3" strokeLinecap="round" />
                )}

                {activePoint && (
                  <circle
                    cx={toX(activePoint.burn_rate)}
                    cy={toY(activePoint.missed_threat_rate)}
                    r="6"
                    fill={oursColor}
                    stroke="var(--chart-bg)"
                    strokeWidth="2"
                  />
                )}

                {persistencePoint && (
                  <g>
                    <polygon
                      points={`${toX(persistenceBurnRate)},${toY(persistenceMissedRate) - 7} ${
                        toX(persistenceBurnRate) + 7
                      },${toY(persistenceMissedRate)} ${toX(persistenceBurnRate)},${
                        toY(persistenceMissedRate) + 7
                      } ${toX(persistenceBurnRate) - 7},${toY(persistenceMissedRate)}`}
                      fill={baselineColor}
                    />
                    <text
                      x={Math.min(width - 96, toX(persistenceBurnRate) + 12)}
                      y={toY(persistenceMissedRate) + 4}
                      fill={baselineColor}
                      fontSize="11"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      Persistence Baseline
                    </text>
                  </g>
                )}
              </svg>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
