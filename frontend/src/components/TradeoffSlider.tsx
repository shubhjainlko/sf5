import { AnimatePresence, motion } from "framer-motion";
import { BarChart3, RotateCcw } from "lucide-react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../motion";
import type { EvaluationReportResponse, EventSummary, TradeoffPoint } from "../types/api";
import { formatDecisionLabel } from "../utils/format";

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
  const { motionReduced } = useLiteMode();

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
  const toY = (missed: number) =>
    padT + (1 - Math.min(1, Math.max(0, missed))) * plotH;

  const pathD = xgbPoints
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${toX(pt.burn_rate).toFixed(1)} ${toY(pt.missed_threat_rate).toFixed(1)}`)
    .join(" ");

  return (
    <div className="space-y-4">
      {/* One Big Slider Card with Live Decision Flip */}
      <div className="rounded-2xl border border-[#243554] bg-[#111A2D] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-lg font-bold text-[#F1F5F9]">Fuel vs. Risk</h2>
              {showingIllustrative && (
                <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F2A93B]">
                  Illustrative
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-[#94A3B8]">
              Adjust missed-threat cost ratio relative to an unnecessary manoeuvre.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onCostRatioChange(defaultCostRatio)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#243554] bg-[#0B1324] px-3.5 py-2 font-mono text-xs font-semibold text-[#CBD5E1] hover:border-[#5CC2F2]"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#5CC2F2]" aria-hidden="true" />
            <span>Reset ({defaultCostRatio}:1)</span>
          </button>
        </div>

        {/* Big Tactile Range Slider + Live Verdict Flip */}
        <div className="mt-5 grid gap-5 lg:grid-cols-12 lg:items-center">
          <div className="space-y-2 lg:col-span-7">
            <div className="flex items-baseline justify-between">
              <label htmlFor="tradeoff-cost-slider" className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Cost Ratio
              </label>
              <span className="font-display text-3xl font-bold text-[#F2A93B] tabular-nums">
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

            <div className="flex justify-between font-mono text-xs text-[#94A3B8]">
              <span>10:1 Save fuel</span>
              <span
                title="Bayes optimal trigger threshold: P(high-risk) >= 1 / (1 + R)"
                className="text-[#5CC2F2]"
              >
                Trigger P ≥ {(threshold * 100).toFixed(1)}%
              </span>
              <span>100:1 Protect spacecraft</span>
            </div>
          </div>

          {/* Live Event Decision Flip Display */}
          <div className="rounded-xl border border-[#243554] bg-[#0B1324] p-4 lg:col-span-5">
            {selectedEvent && liveDecision ? (
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="block font-mono text-xs text-[#5CC2F2]">
                    {selectedEvent.event_id}
                  </span>
                  <span className="mt-0.5 block text-xs text-[#94A3B8] tabular-nums">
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
                    className={`rounded-xl px-4 py-2 font-display text-sm font-bold ${
                      liveDecision === "MANOEUVRE"
                        ? "bg-[#C8412D] text-white"
                        : "bg-[#2BB3A8]/20 text-[#2BB3A8]"
                    }`}
                  >
                    {formatDecisionLabel(liveDecision)}
                  </motion.span>
                </AnimatePresence>
              </div>
            ) : (
              <span className="text-sm text-[#94A3B8]">Select an event to inspect flip threshold.</span>
            )}
          </div>
        </div>
      </div>

      {/* Curve View (No Table) */}
      <div className="rounded-2xl border border-[#243554] bg-[#111A2D] p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#F1F5F9]">Operating Curve</h3>
          {activePoint && (
            <div className="flex flex-wrap items-center gap-4 font-mono text-xs text-[#CBD5E1] tabular-nums">
              <span>
                Burn:{" "}
                <strong className="text-[#5CC2F2]">
                  {(activePoint.burn_rate * 100).toFixed(1)}%
                </strong>
              </span>
              <span>
                Missed:{" "}
                <strong className="text-[#F2A93B]">
                  {(activePoint.missed_threat_rate * 100).toFixed(1)}%
                </strong>
              </span>
            </div>
          )}
        </div>

        {xgbPoints.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-[#243554] bg-[#0B1324]">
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
                    stroke="#243554"
                    strokeOpacity="0.65"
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

              <path d={pathD} fill="none" stroke="#2BB3A8" strokeWidth="3" strokeLinecap="round" />

              {activePoint && (
                <g>
                  <line
                    x1={toX(activePoint.burn_rate)}
                    x2={toX(activePoint.burn_rate)}
                    y1={padT}
                    y2={padT + plotH}
                    stroke="#F2A93B"
                    strokeDasharray="4 4"
                    strokeOpacity="0.55"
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
                      fill="#F2A93B"
                      fillOpacity="0.22"
                      stroke="#F2A93B"
                      strokeWidth="2"
                    />
                    <circle cx={0} cy={0} r="5" fill="#F2A93B" />
                  </motion.g>
                </g>
              )}
            </svg>
          </div>
        ) : (
          <div className="flex h-56 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#243554] bg-[#0B1324] p-6 text-center">
            <p className="text-sm text-[#94A3B8]">
              Connect to the backend evaluation endpoint to map live operating points.
            </p>
            <button
              type="button"
              disabled={loadingEvaluation}
              onClick={onRunEvaluation}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-5 py-2 text-sm font-semibold text-[#070C16] hover:bg-[#f5b656] disabled:opacity-50"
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
