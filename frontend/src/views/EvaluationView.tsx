import { motion } from "framer-motion";
import { BarChart3, Play, TableProperties } from "lucide-react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps } from "../motion";
import type { EvaluationReportResponse, TradeoffPoint } from "../types/api";

interface EvaluationViewProps {
  report: EvaluationReportResponse | null;
  loading: boolean;
  error: string | null;
  activeCostRatio: number;
  showingIllustrative: boolean;
  onRunEvaluation: () => void;
  onOpenBenchmarks: () => void;
}

function interpolateOrbitGuard(pts: TradeoffPoint[], costRatio: number): TradeoffPoint | null {
  if (pts.length === 0) return null;
  const sorted = [...pts].sort((a, b) => a.cost_ratio - b.cost_ratio);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return null;
  if (costRatio <= first.cost_ratio) return first;
  if (costRatio >= last.cost_ratio) return last;

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const lo = sorted[i];
    const hi = sorted[i + 1];
    if (!lo || !hi) continue;
    if (costRatio >= lo.cost_ratio && costRatio <= hi.cost_ratio) {
      const t = (costRatio - lo.cost_ratio) / Math.max(1, hi.cost_ratio - lo.cost_ratio);
      return {
        ...lo,
        cost_ratio: Math.round(costRatio),
        threshold: 1 / (1 + costRatio),
        missed_threat_rate:
          lo.missed_threat_rate + t * (hi.missed_threat_rate - lo.missed_threat_rate),
        burn_rate: lo.burn_rate + t * (hi.burn_rate - lo.burn_rate),
      };
    }
  }
  return first;
}

export function EvaluationView({
  report,
  loading,
  error,
  activeCostRatio,
  showingIllustrative,
  onRunEvaluation,
  onOpenBenchmarks,
}: EvaluationViewProps) {
  const { motionReduced } = useLiteMode();
  const pressProps = getPressProps(motionReduced);

  if (loading) {
    return (
      <div className="flex h-[460px] items-center justify-center rounded-2xl border border-[#243554] bg-[#111A2D] text-sm text-[#94A3B8]">
        Running held-out evaluation...
      </div>
    );
  }

  if (!report) {
    return (
      <div
        data-testid="evaluation-empty-state"
        className="flex min-h-[460px] flex-col items-center justify-center gap-4 rounded-2xl border border-[#243554] bg-[#111A2D] p-8 text-center"
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#243554] bg-[#0B1324]">
          <BarChart3 className="h-7 w-7 text-[#5CC2F2]" aria-hidden="true" />
        </div>
        <h2 className="font-display text-2xl font-bold text-[#F1F5F9]">Held-Out Evaluation</h2>
        <p className="max-w-md text-sm text-[#94A3B8]">
          No evaluation metrics loaded yet. Run offline evaluation against backend telemetry to plot
          missed threats versus unnecessary burns.
        </p>

        {error && (
          <p className="rounded-xl border border-[#C8412D]/60 bg-[#C8412D]/15 px-4 py-2 text-sm text-[#F27D6D]">
            {error}
          </p>
        )}

        <motion.button
          type="button"
          data-testid="run-evaluation-btn"
          {...pressProps}
          onClick={onRunEvaluation}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-6 py-2.5 text-sm font-semibold text-[#070C16] hover:bg-[#f5b656]"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          <span>Run evaluation</span>
        </motion.button>
      </div>
    );
  }

  const xgbPoints = report.tradeoff_curve
    .filter((p) => p.model === "XGBoost (Calibrated)")
    .sort((a, b) => a.burn_rate - b.burn_rate);
  const activePoint = interpolateOrbitGuard(xgbPoints, activeCostRatio);

  const primaryModel = report.models.find((m) => m.model.startsWith("XGBoost"));
  const persistenceModel = report.models.find((m) =>
    m.model.toLowerCase().includes("persistence")
  );

  const persistencePoint =
    persistenceModel && report.test_event_count > 0
      ? {
          burn_rate:
            (persistenceModel.tp + persistenceModel.fp) / Math.max(1, report.test_event_count),
          missed_threat_rate: 1 - persistenceModel.recall,
        }
      : null;

  const width = 680;
  const height = 300;
  const padL = 58;
  const padR = 26;
  const padT = 24;
  const padB = 54;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxBurn =
    Math.max(0.28, persistencePoint?.burn_rate ?? 0, ...xgbPoints.map((p) => p.burn_rate)) * 1.1;
  const toX = (burn: number) => padL + (Math.min(maxBurn, burn) / maxBurn) * plotW;
  const toY = (missed: number) =>
    padT + (1 - Math.min(1, Math.max(0, missed))) * plotH;

  const curvePath = xgbPoints
    .map(
      (pt, idx) =>
        `${idx === 0 ? "M" : "L"} ${toX(pt.burn_rate).toFixed(1)} ${toY(pt.missed_threat_rate).toFixed(1)}`
    )
    .join(" ");

  return (
    <div className="space-y-4">
      {/* Header + Top 3 Verified Summary Numbers */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#243554] bg-[#111A2D] px-5 py-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            OrbitGuard Recall
          </span>
          <p className="mt-1 font-display text-3xl font-bold text-[#2BB3A8] tabular-nums">
            {primaryModel ? `${(primaryModel.recall * 100).toFixed(1)}%` : "—"}
          </p>
        </div>

        <div className="rounded-2xl border border-[#243554] bg-[#111A2D] px-5 py-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Persistence Recall
          </span>
          <p className="mt-1 font-display text-3xl font-bold text-[#F2A93B] tabular-nums">
            {persistenceModel ? `${(persistenceModel.recall * 100).toFixed(1)}%` : "—"}
          </p>
        </div>

        <div className="rounded-2xl border border-[#243554] bg-[#111A2D] px-5 py-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Calibrated Brier
          </span>
          <p className="mt-1 font-display text-3xl font-bold text-[#5CC2F2] tabular-nums">
            {primaryModel ? primaryModel.brier.toFixed(4) : "—"}
          </p>
        </div>
      </div>

      {/* Single Clean Comparison Chart: Missed Threats vs Burns (OrbitGuard vs Baseline) */}
      <div className="rounded-2xl border border-[#243554] bg-[#111A2D] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-lg font-bold text-[#F1F5F9]">
                Missed Threats vs. Fleet Burns
              </h2>
              {showingIllustrative && (
                <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F2A93B]">
                  Illustrative
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-[#94A3B8]">
              {report.test_event_count.toLocaleString()} held-out events · lower-left is optimal
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-4 text-xs text-[#CBD5E1]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2BB3A8]" aria-hidden="true" />
                OrbitGuard AI
              </span>
              {persistencePoint && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rotate-45 bg-[#F2A93B]" aria-hidden="true" />
                  Persistence
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenBenchmarks}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#243554] bg-[#0B1324] px-3.5 py-2 text-xs font-semibold text-[#5CC2F2] hover:border-[#5CC2F2]"
            >
              <TableProperties className="h-4 w-4" aria-hidden="true" />
              <span>Benchmark table</span>
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#243554] bg-[#0B1324]">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="block h-auto w-full select-none"
            role="img"
            aria-label="Evaluation curve comparing OrbitGuard AI and Persistence Baseline"
          >
            {[0, 0.25, 0.5, 0.75, 1.0].map((yt) => (
              <g key={yt}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={toY(yt)}
                  y2={toY(yt)}
                  stroke="#243554"
                  strokeOpacity="0.7"
                />
                <text
                  x={padL - 8}
                  y={toY(yt) + 4}
                  textAnchor="end"
                  fill="#94A3B8"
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
                    stroke="#243554"
                    strokeOpacity="0.55"
                  />
                  <text
                    x={toX(xt)}
                    y={height - 24}
                    textAnchor="middle"
                    fill="#94A3B8"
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
              fill="#94A3B8"
              fontSize="12"
              fontFamily="Inter, sans-serif"
            >
              Fleet Burns
            </text>

            {/* OrbitGuard Operating Curve */}
            {curvePath && (
              <motion.path
                d={curvePath}
                fill="none"
                stroke="#2BB3A8"
                strokeWidth="3"
                strokeLinecap="round"
                initial={{ clipPath: motionReduced ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }}
                animate={{ clipPath: "inset(0 0% 0 0)" }}
                transition={{ duration: motionReduced ? 0.15 : 0.85, ease: MOTION_EASE_OUT }}
              />
            )}

            {/* Persistence Baseline Diamond */}
            {persistencePoint && (
              <g>
                <polygon
                  points={`${toX(persistencePoint.burn_rate)},${toY(persistencePoint.missed_threat_rate) - 7} ${toX(persistencePoint.burn_rate) + 7},${toY(persistencePoint.missed_threat_rate)} ${toX(persistencePoint.burn_rate)},${toY(persistencePoint.missed_threat_rate) + 7} ${toX(persistencePoint.burn_rate) - 7},${toY(persistencePoint.missed_threat_rate)}`}
                  fill="#F2A93B"
                  stroke="#070C16"
                  strokeWidth="1.5"
                >
                  <title>{`Persistence Baseline: ${(persistencePoint.missed_threat_rate * 100).toFixed(1)}% missed, ${(persistencePoint.burn_rate * 100).toFixed(1)}% burn rate`}</title>
                </polygon>
                <text
                  x={toX(persistencePoint.burn_rate) + 12}
                  y={toY(persistencePoint.missed_threat_rate) + 4}
                  fill="#F2A93B"
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="Inter, sans-serif"
                >
                  Persistence
                </text>
              </g>
            )}

            {/* Active Cost-Ratio Marker on OrbitGuard Curve */}
            {activePoint && (
              <g>
                <circle
                  cx={toX(activePoint.burn_rate)}
                  cy={toY(activePoint.missed_threat_rate)}
                  r="10"
                  fill="#2BB3A8"
                  fillOpacity="0.22"
                  stroke="#2BB3A8"
                  strokeWidth="2"
                />
                <circle
                  cx={toX(activePoint.burn_rate)}
                  cy={toY(activePoint.missed_threat_rate)}
                  r="4.5"
                  fill="#5CC2F2"
                >
                  <title>{`OrbitGuard @ ${activeCostRatio}:1: ${(activePoint.missed_threat_rate * 100).toFixed(1)}% missed, ${(activePoint.burn_rate * 100).toFixed(1)}% burn rate`}</title>
                </circle>
              </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
}
