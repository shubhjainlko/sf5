import { AnimatePresence, motion } from "framer-motion";
import { BarChart3, RotateCcw } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../../motion";
import type { EvaluationReportResponse, EventSummary, TradeoffPoint } from "../../types/api";
import { formatDecisionLabel } from "../../utils/format";

interface TradeoffSliderProps {
  activeCostRatio: number;
  defaultCostRatio: number;
  onCostRatioChange: (next: number) => void;
  selectedEvent: EventSummary | null;
  evaluationReport: EvaluationReportResponse | null;
  loadingEvaluation: boolean;
  showingIllustrative: boolean;
  onRunEvaluation: () => void;
}

function interpolatePoint(pts: TradeoffPoint[], costRatio: number): TradeoffPoint | null {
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
        missed_threat_rate:
          lo.missed_threat_rate + t * (hi.missed_threat_rate - lo.missed_threat_rate),
        burn_rate: lo.burn_rate + t * (hi.burn_rate - lo.burn_rate),
        missed_threats: Math.round(lo.missed_threats + t * (hi.missed_threats - lo.missed_threats)),
        false_positives: Math.round(
          lo.false_positives + t * (hi.false_positives - lo.false_positives)
        ),
        f2: lo.f2 + t * (hi.f2 - lo.f2),
      };
    }
  }
  return first;
}

export function TradeoffSlider({
  activeCostRatio,
  defaultCostRatio,
  onCostRatioChange,
  selectedEvent,
  evaluationReport,
  loadingEvaluation,
  showingIllustrative,
  onRunEvaluation,
}: TradeoffSliderProps) {
  const { theme } = useTheme();
  const { motionReduced } = useLiteMode();
  const isDark = theme === "dark";

  const curveStroke = isDark ? "#2BB3A8" : "#0F766E";
  const markerColor = isDark ? "#F2A93B" : "#B45309";

  const threshold = 1 / (1 + activeCostRatio);
  const liveDecision =
    selectedEvent !== null
      ? selectedEvent.manoeuvre_probability >= threshold
        ? "MANOEUVRE"
        : "SAFE"
      : null;

  const xgbPoints = evaluationReport
    ? evaluationReport.tradeoff_curve
        .filter((p) => p.model === "XGBoost (Calibrated)")
        .sort((a, b) => a.burn_rate - b.burn_rate)
    : [];
  const activePoint = interpolatePoint(xgbPoints, activeCostRatio);

  const width = 640;
  const height = 280;
  const padL = 56;
  const padR = 24;
  const padT = 20;
  const padB = 52;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxBurn = Math.max(0.28, ...xgbPoints.map((p) => p.burn_rate)) * 1.1;
  const toX = (burn: number) => padL + (Math.min(maxBurn, burn) / maxBurn) * plotW;
  const toY = (missed: number) => padT + (1 - Math.min(1, Math.max(0, missed))) * plotH;

  const pathD = xgbPoints
    .map(
      (pt, idx) =>
        `${idx === 0 ? "M" : "L"} ${toX(pt.burn_rate).toFixed(1)} ${toY(pt.missed_threat_rate).toFixed(1)}`
    )
    .join(" ");

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-subtle bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold text-ink">Fuel vs. Risk Trade-off</h1>
              {showingIllustrative && (
                <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#B45309] dark:text-[#F2A93B]">
                  Illustrative
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-secondary">
              Adjust missed-threat cost ratio relative to an unnecessary manoeuvre.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onCostRatioChange(defaultCostRatio)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-3.5 py-2 font-mono text-xs font-semibold text-ink transition hover:border-accentCyan/60"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
            <span>Reset ({defaultCostRatio}:1)</span>
          </button>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-12 lg:items-center">
          <div className="space-y-2 lg:col-span-7">
            <div className="flex items-baseline justify-between">
              <label
                htmlFor="tradeoff-cost-slider"
                className="font-mono text-xs font-semibold uppercase tracking-wider text-secondary"
              >
                Cost Ratio
              </label>
              <span className="rounded-xl bg-[#0B1528] px-3 py-1 font-display text-2xl font-bold tabular-nums text-white shadow-sm dark:bg-transparent dark:px-0 dark:py-0 dark:text-3xl dark:text-[#F2A93B] dark:shadow-none">
                {activeCostRatio}:1
              </span>
            </div>

            <input
              id="tradeoff-cost-slider"
              name="tradeoffCostRatio"
              data-testid="tradeoff-slider"
              type="range"
              min={10}
              max={100}
              step={5}
              value={activeCostRatio}
              onChange={(e) => onCostRatioChange(Number(e.target.value))}
              className="cost-slider h-11 w-full cursor-pointer"
            />

            <div className="flex justify-between font-mono text-xs text-secondary">
              <span>10:1 Save fuel</span>
              <span
                title="Bayes optimal trigger threshold: P(high-risk) >= 1 / (1 + R)"
                className="text-[#0284C7] dark:text-[#22D3EE]"
              >
                Trigger P &ge; {(threshold * 100).toFixed(1)}%
              </span>
              <span>100:1 Protect spacecraft</span>
            </div>
          </div>

          <div className="rounded-xl border border-subtle bg-elevated/65 p-4 lg:col-span-5">
            {selectedEvent && liveDecision ? (
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="block font-mono text-xs text-[#0284C7] dark:text-[#22D3EE]">
                    {selectedEvent.event_id}
                  </span>
                  <span className="mt-0.5 block text-xs tabular-nums text-secondary">
                    Model P {(selectedEvent.manoeuvre_probability * 100).toFixed(1)}%
                  </span>
                </div>

                <AnimatePresence mode="popLayout">
                  <motion.span
                    key={liveDecision}
                    data-testid="tradeoff-live-decision"
                    initial={motionReduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                    animate={motionReduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: motionReduced ? 0.12 : 0.22, ease: MOTION_EASE_OUT }}
                    className={`rounded-xl px-4 py-2 font-display text-sm font-bold shadow-sm dark:shadow-none ${
                      liveDecision === "MANOEUVRE"
                        ? "bg-[#C81E1E] text-white dark:bg-[#E5533D]"
                        : "bg-[#0F766E] text-white dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]"
                    }`}
                  >
                    {formatDecisionLabel(liveDecision)}
                  </motion.span>
                </AnimatePresence>
              </div>
            ) : (
              <span className="text-sm text-secondary">Select an event to inspect flip threshold.</span>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-subtle bg-surface p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-ink">Operating Curve</h2>
          {activePoint && (
            <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums text-ink">
              <span>
                Burn:{" "}
                <strong className="text-[#0284C7] dark:text-[#22D3EE]">
                  {(activePoint.burn_rate * 100).toFixed(1)}%
                </strong>
              </span>
              <span>
                Missed:{" "}
                <strong className="text-[#B45309] dark:text-[#F2A93B]">
                  {(activePoint.missed_threat_rate * 100).toFixed(1)}%
                </strong>
              </span>
            </div>
          )}
        </div>

        {xgbPoints.length > 0 ? (
          <div
            style={{ backgroundColor: "var(--chart-bg)" }}
            className="overflow-hidden rounded-xl border border-subtle"
          >
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="block h-auto w-full select-none"
              role="img"
              aria-label="OrbitGuard operating trade-off curve showing missed threats vs fleet burn rate"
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
                Fleet Burns
              </text>

              <path d={pathD} fill="none" stroke={curveStroke} strokeWidth="3" strokeLinecap="round" />

              {activePoint && (
                <g>
                  <line
                    x1={toX(activePoint.burn_rate)}
                    x2={toX(activePoint.burn_rate)}
                    y1={padT}
                    y2={padT + plotH}
                    stroke={markerColor}
                    strokeDasharray="4 4"
                    strokeOpacity="0.6"
                  />
                  <motion.g
                    initial={false}
                    animate={{
                      x: toX(activePoint.burn_rate),
                      y: toY(activePoint.missed_threat_rate),
                    }}
                    transition={{ duration: motionReduced ? 0.1 : 0.22, ease: MOTION_EASE_OUT }}
                  >
                    <circle
                      cx={0}
                      cy={0}
                      r="11"
                      fill={markerColor}
                      fillOpacity="0.22"
                      stroke={markerColor}
                      strokeWidth="2"
                    />
                    <circle cx={0} cy={0} r="5" fill={markerColor} />
                  </motion.g>
                </g>
              )}
            </svg>
          </div>
        ) : (
          <div className="flex h-56 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-subtle bg-elevated/45 p-6 text-center">
            <p className="text-sm text-secondary">
              Run held-out evaluation to plot live operating trade-off points.
            </p>
            <button
              type="button"
              disabled={loadingEvaluation}
              onClick={onRunEvaluation}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-5 py-2 text-sm font-semibold text-[#05080F] hover:opacity-90 disabled:opacity-50"
            >
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              <span>{loadingEvaluation ? "Running..." : "Run evaluation"}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
