import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { RotateCcw } from "lucide-react";
import { evaluatePolicy } from "../../api/client";
import { useOptionalPolicy } from "../../context/PolicyContext";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../../motion";
import type { EvaluationReportResponse, EventSummary, PolicyEvaluateResponse, TradeoffPoint } from "../../types/api";
import { computeAdaptiveRateScale, formatRatePercentLabel } from "../../utils/chartScale";
import { formatDecisionLabel } from "../../utils/format";
import { ChartFrame, type ChartTableData } from "./ChartFrame";
import { ConfidenceExplainer } from "./ConfidenceExplainer";

interface TradeoffSliderProps {
  activeCostRatio: number;
  defaultCostRatio: number;
  onCostRatioChange: (next: number) => void;
  selectedEvent: EventSummary | null;
  evaluationReport: EvaluationReportResponse | null;
  loadingEvaluation: boolean;
  evaluationError?: string | null;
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
        is_primary: lo.is_primary,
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
  evaluationError = null,
  showingIllustrative,
  onRunEvaluation,
}: TradeoffSliderProps) {
  const { theme } = useTheme();
  const { motionReduced } = useLiteMode();
  const { activePolicyId, activePolicy, customRedLog10, customWatchLog10 } = useOptionalPolicy();
  const [policyEval, setPolicyEval] = useState<PolicyEvaluateResponse | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const isDark = theme === "dark";

  useEffect(() => {
    if (activePolicyId === "kelvins_esa" || showingIllustrative) {
      setPolicyEval(null);
      return;
    }
    let active = true;
    evaluatePolicy({
      policy_id: activePolicyId,
      split: "test",
      cost_ratio: activeCostRatio,
      red_log10: activePolicyId === "custom" ? customRedLog10 : undefined,
      watch_log10: activePolicyId === "custom" ? customWatchLog10 : undefined,
    })
      .then((res) => {
        if (active) setPolicyEval(res);
      })
      .catch(() => {
        if (active) setPolicyEval(null);
      });
    return () => {
      active = false;
    };
  }, [activePolicyId, activeCostRatio, customRedLog10, customWatchLog10, showingIllustrative]);

  const curveStroke = isDark ? "#2BB3A8" : "#0F766E";
  const markerColor = isDark ? "#F2A93B" : "#B45309";

  const threshold = 1 / (1 + activeCostRatio);
  const liveDecision =
    selectedEvent !== null
      ? selectedEvent.manoeuvre_probability >= threshold
        ? "MANOEUVRE"
        : "SAFE"
      : null;

  const xgbPoints = useMemo(() => {
    if (policyEval && activePolicyId !== "kelvins_esa") {
      const nNeg = Math.max(1, policyEval.n_events - policyEval.n_positive);
      const nPos = Math.max(1, policyEval.n_positive);
      return policyEval.curve
        .map<TradeoffPoint>((pt) => ({
          model: `${activePolicy?.name ?? activePolicyId} (${policyEval.estimation_label})`,
          cost_ratio: pt.cost_ratio,
          threshold: pt.threshold,
          missed_threat_rate: policyEval.n_positive > 0 ? pt.model_missed / nPos : 0,
          burn_rate: pt.model_unnecessary / nNeg,
          missed_threats: pt.model_missed,
          false_positives: pt.model_unnecessary,
          f2: 0,
          is_primary: true,
        }))
        .sort((a, b) => a.burn_rate - b.burn_rate);
    }
    if (!evaluationReport) return [];
    const primaryName =
      evaluationReport.models.find((m) => m.is_primary)?.model ??
      evaluationReport.models.find((m) => !m.model.toLowerCase().includes("persistence"))?.model;
    return evaluationReport.tradeoff_curve
      .filter((p) => {
        if (p.is_primary) return true;
        if (primaryName) return p.model === primaryName;
        return p.model === "XGBoost (Calibrated)";
      })
      .sort((a, b) => a.burn_rate - b.burn_rate);
  }, [evaluationReport, policyEval, activePolicyId, activePolicy?.name]);

  const activePoint = useMemo(
    () => interpolatePoint(xgbPoints, activeCostRatio),
    [xgbPoints, activeCostRatio]
  );

  const baselinePoint = useMemo(
    () =>
      evaluationReport?.tradeoff_curve.find((p) => p.cost_ratio === 20) ??
      interpolatePoint(xgbPoints, defaultCostRatio),
    [evaluationReport, xgbPoints, defaultCostRatio]
  );

  const xScale = useMemo(
    () =>
      computeAdaptiveRateScale(
        [
          ...xgbPoints.map((p) => p.burn_rate),
          activePoint?.burn_rate ?? 0,
        ],
        { minUpper: 0.04, maxUpper: 1.0, tickCount: 5, headroom: 1.15 }
      ),
    [xgbPoints, activePoint]
  );

  const yScale = useMemo(
    () =>
      computeAdaptiveRateScale(
        [
          ...xgbPoints.map((p) => p.missed_threat_rate),
          activePoint?.missed_threat_rate ?? 0,
        ],
        { minUpper: 0.1, maxUpper: 1.0, tickCount: 5, headroom: 1.15 }
      ),
    [xgbPoints, activePoint]
  );

  const width = 660;
  const height = 296;
  const padL = 66;
  const padR = 28;
  const padT = 24;
  const padB = 54;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toX = (burn: number) =>
    padL + (Math.min(xScale.max, Math.max(0, burn)) / Math.max(0.001, xScale.max)) * plotW;
  const toY = (missed: number) =>
    padT + (1 - Math.min(yScale.max, Math.max(0, missed)) / Math.max(0.001, yScale.max)) * plotH;

  const pathD = xgbPoints
    .map(
      (pt, idx) =>
        `${idx === 0 ? "M" : "L"} ${toX(pt.burn_rate).toFixed(1)} ${toY(pt.missed_threat_rate).toFixed(1)}`
    )
    .join(" ");

  const hoveredPoint = hoveredIdx !== null ? xgbPoints[hoveredIdx] ?? null : null;

  const tableData: ChartTableData | null =
    xgbPoints.length > 0
      ? {
          caption: "Operating Trade-off Curve Points",
          headers: ["Cost Ratio", "Trigger P", "Burn Rate", "Missed Threats", "False Burns", "F2"],
          rows: xgbPoints.map((pt) => [
            `${pt.cost_ratio}:1`,
            `${(pt.threshold * 100).toFixed(1)}%`,
            `${(pt.burn_rate * 100).toFixed(2)}%`,
            `${pt.missed_threats} (${(pt.missed_threat_rate * 100).toFixed(1)}%)`,
            pt.false_positives,
            pt.f2.toFixed(3),
          ]),
        }
      : null;

  const fuelDeltaSummary = (() => {
    if (!activePoint) return null;
    const burnPct = (activePoint.burn_rate * 100).toFixed(1);
    const missedPct = (activePoint.missed_threat_rate * 100).toFixed(1);
    if (!baselinePoint) {
      return `At ${activeCostRatio}:1 (trigger P ≥ ${(threshold * 100).toFixed(1)}%), fleet burn is ${burnPct}% (${activePoint.false_positives} proxy false burns) with ${missedPct}% missed threats (${activePoint.missed_threats}).`;
    }
    const burnSaved = baselinePoint.false_positives - activePoint.false_positives;
    const missedAdded = activePoint.missed_threats - baselinePoint.missed_threats;
    const fuelText =
      burnSaved > 0
        ? `${burnSaved} fewer unnecessary burns`
        : burnSaved < 0
          ? `${Math.abs(burnSaved)} extra precautionary burns`
          : "identical burn count";
    const riskText =
      missedAdded > 0
        ? `${missedAdded} additional missed threats`
        : missedAdded < 0
          ? `${Math.abs(missedAdded)} fewer missed threats`
          : "identical missed-threat count";
    return `Compared to the default 20:1 policy, ${activeCostRatio}:1 yields ${fuelText} and ${riskText} (${burnPct}% burn, ${missedPct}% missed).`;
  })();

  const eventMarginSentence =
    selectedEvent && liveDecision
      ? selectedEvent.manoeuvre_probability >= threshold
        ? `Calibrated P ${(selectedEvent.manoeuvre_probability * 100).toFixed(1)}% exceeds trigger ≥ ${(threshold * 100).toFixed(1)}% -> MANOEUVRE`
        : `Calibrated P ${(selectedEvent.manoeuvre_probability * 100).toFixed(1)}% stays below trigger ≥ ${(threshold * 100).toFixed(1)}% -> NO MANOEUVRE`
      : null;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-subtle bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold text-ink">Fuel vs. Risk Trade-off</h1>
              {showingIllustrative && (
                <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#B45309] dark:text-[#F2A93B]">
                  Illustrative
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-secondary">
              Adjust how strongly an unmitigated collision outweighs an unnecessary thruster burn.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <ConfidenceExplainer compact />
            <button
              type="button"
              onClick={() => onCostRatioChange(defaultCostRatio)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-accentCyan/60"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
              <span>Reset ({defaultCostRatio}:1)</span>
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-12 lg:items-center">
          <div className="space-y-2 lg:col-span-7">
            <div className="flex items-baseline justify-between">
              <label
                htmlFor="tradeoff-cost-slider"
                className="text-xs font-semibold uppercase tracking-wider text-secondary"
              >
                Cost Ratio (Miss vs. Fuel Burn)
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

            <div className="flex justify-between text-xs text-secondary">
              <span>10:1 Save fuel</span>
              <span
                title="Bayes decision rule: recommend manoeuvre when P(high risk) >= 1 / (1 + R)"
                className="font-mono font-semibold text-[#0284C7] dark:text-[#22D3EE]"
              >
                Trigger P &ge; {(threshold * 100).toFixed(1)}%
              </span>
              <span>100:1 Protect spacecraft</span>
            </div>
          </div>

          <div className="rounded-xl border border-subtle bg-elevated/65 p-4 lg:col-span-5">
            {selectedEvent && liveDecision ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="block font-mono text-xs font-semibold text-[#0284C7] dark:text-[#22D3EE]">
                      Event {selectedEvent.event_id}
                    </span>
                    <span className="mt-0.5 block font-mono text-xs tabular-nums text-ink">
                      P {(selectedEvent.manoeuvre_probability * 100).toFixed(1)}%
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
                {eventMarginSentence && (
                  <p className="text-xs text-secondary">{eventMarginSentence}</p>
                )}
              </div>
            ) : (
              <span className="text-sm text-secondary">Select an event to inspect flip threshold.</span>
            )}
          </div>
        </div>
      </div>

      <ChartFrame
        title="Operating Curve (Validation Frontier)"
        subtitle={
          evaluationReport?.validation_event_count
            ? `Evaluated on ${evaluationReport.validation_event_count.toLocaleString()} validation events across cost policies R = 10:1 to 100:1.`
            : "Fleet unnecessary burn rate vs. missed high-risk threat rate across operating thresholds."
        }
        loading={loadingEvaluation && xgbPoints.length === 0}
        error={xgbPoints.length === 0 ? evaluationError : null}
        empty={!loadingEvaluation && !evaluationError && xgbPoints.length === 0}
        emptyMessage="Validation operating curve points are not loaded yet."
        emptyActionLabel="Run evaluation"
        onRetry={onRunEvaluation}
        tableData={tableData}
        summarySentence={fuelDeltaSummary}
        headerRight={
          activePoint && (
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
          )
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
            aria-label="OrbitGuard operating trade-off curve showing missed threats vs unnecessary burn rate"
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

            {pathD && (
              <path
                d={pathD}
                fill="none"
                stroke={curveStroke}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {xgbPoints.map((pt, idx) => {
              const cx = toX(pt.burn_rate);
              const cy = toY(pt.missed_threat_rate);
              const isHovered = hoveredIdx === idx;
              return (
                <g
                  key={`${pt.threshold}-${idx}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`Threshold ${(pt.threshold * 100).toFixed(1)} percent: ${(pt.burn_rate * 100).toFixed(1)} percent burn rate, ${(pt.missed_threat_rate * 100).toFixed(1)} percent missed`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  className="cursor-pointer focus:outline-none"
                >
                  <circle cx={cx} cy={cy} r="10" fill="transparent" />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 5.5 : 3.5}
                    fill={curveStroke}
                    stroke="var(--chart-bg)"
                    strokeWidth="1.5"
                  />
                </g>
              );
            })}

            {activePoint && (
              <g>
                <line
                  x1={toX(activePoint.burn_rate)}
                  x2={toX(activePoint.burn_rate)}
                  y1={padT}
                  y2={padT + plotH}
                  stroke={markerColor}
                  strokeDasharray="4 4"
                  strokeOpacity="0.65"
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
                <text
                  x={Math.min(width - padR - 112, Math.max(padL + 8, toX(activePoint.burn_rate) + 12))}
                  y={Math.max(padT + 16, toY(activePoint.missed_threat_rate) - 10)}
                  fill={markerColor}
                  fontSize="12"
                  fontWeight="700"
                  fontFamily="Inter, sans-serif"
                >
                  Current ({activeCostRatio}:1)
                </text>
              </g>
            )}
          </svg>

          {hoveredPoint && (
            <div className="glass-overlay pointer-events-none absolute right-3 top-3 rounded-xl border border-subtle px-3 py-2 text-xs text-ink shadow-lg">
              <div className="font-mono font-bold text-[#0284C7] dark:text-[#22D3EE]">
                Policy R = {hoveredPoint.cost_ratio}:1 · Trigger &ge;{" "}
                {(hoveredPoint.threshold * 100).toFixed(1)}%
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-secondary">
                Burn {(hoveredPoint.burn_rate * 100).toFixed(2)}% ({hoveredPoint.false_positives}) ·
                Missed {(hoveredPoint.missed_threat_rate * 100).toFixed(1)}% ({hoveredPoint.missed_threats}) ·
                F2 {hoveredPoint.f2.toFixed(3)}
              </div>
            </div>
          )}
        </div>
      </ChartFrame>
    </div>
  );
}

