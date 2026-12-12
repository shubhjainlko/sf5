import { AnimatePresence, motion } from "framer-motion";
import { Lock } from "lucide-react";
import { useState } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT, MOTION_TIMINGS } from "../motion";
import type { CDMRecord } from "../types/api";

interface RiskChartProps {
  eventId: string;
  cdmHistory: CDMRecord[];
  predictedFinalRisk: number;
  confidenceInterval: [number, number];
  persistenceLastRisk: number;
  cutoffDays: number;
  revealedPostCutoff?: CDMRecord[] | null;
  revealedFinalRisk?: number | null;
  lockedOverlay?: boolean;
  showingIllustrative?: boolean;
}

const CHART_WIDTH = 680;
const CHART_HEIGHT = 270;
const PAD_LEFT = 54;
const PAD_RIGHT = 24;
const PAD_TOP = 24;
const PAD_BOTTOM = 40;
const Y_MIN = -12;
const Y_MAX = -2;

function clampYValue(val: number): number {
  return Math.max(Y_MIN, Math.min(Y_MAX, val));
}

export function RiskChart({
  eventId,
  cdmHistory,
  predictedFinalRisk,
  confidenceInterval,
  persistenceLastRisk,
  cutoffDays,
  revealedPostCutoff = null,
  revealedFinalRisk = null,
  lockedOverlay = false,
  showingIllustrative = false,
}: RiskChartProps) {
  const { motionReduced } = useLiteMode();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const sortedPre = [...cdmHistory].sort((a, b) => b.time_to_tca - a.time_to_tca);
  const sortedPost = revealedPostCutoff
    ? [...revealedPostCutoff].sort((a, b) => b.time_to_tca - a.time_to_tca)
    : [];

  const maxDayObserved = sortedPre.reduce(
    (acc, cdm) => Math.max(acc, cdm.time_to_tca),
    7
  );
  const xMaxDays = Math.max(7, Math.ceil(maxDayObserved));

  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const toX = (days: number): number => {
    const ratio = Math.max(0, Math.min(1, (xMaxDays - days) / xMaxDays));
    return PAD_LEFT + ratio * plotWidth;
  };

  const toY = (risk: number): number => {
    const clamped = clampYValue(risk);
    const ratio = (clamped - Y_MIN) / (Y_MAX - Y_MIN);
    return PAD_TOP + (1 - ratio) * plotHeight;
  };

  const xCutoff = toX(cutoffDays);
  const xZero = toX(0);
  const yThreshold = toY(-6);
  const yPredicted = toY(predictedFinalRisk);
  const yCiLow = toY(confidenceInterval[0]);
  const yCiHigh = toY(confidenceInterval[1]);
  const yPersistence = toY(persistenceLastRisk);

  const prePoints = sortedPre
    .map((cdm) => `${toX(cdm.time_to_tca).toFixed(1)},${toY(cdm.risk).toFixed(1)}`)
    .join(" ");

  const firstPre = sortedPre[0];
  const lastPre = sortedPre[sortedPre.length - 1];
  const preAreaPolygon =
    firstPre && lastPre && sortedPre.length > 1
      ? `${toX(firstPre.time_to_tca).toFixed(1)},${(PAD_TOP + plotHeight).toFixed(1)} ${prePoints} ${toX(lastPre.time_to_tca).toFixed(1)},${(PAD_TOP + plotHeight).toFixed(1)}`
      : "";
  const lastPreX = lastPre ? toX(lastPre.time_to_tca) : xCutoff;
  const lastPreY = lastPre ? toY(lastPre.risk) : yPersistence;

  const forecastPath = `M ${lastPreX.toFixed(1)} ${lastPreY.toFixed(1)} L ${xZero.toFixed(1)} ${yPredicted.toFixed(1)}`;
  const baselinePath = `M ${lastPreX.toFixed(1)} ${yPersistence.toFixed(1)} L ${xZero.toFixed(1)} ${yPersistence.toFixed(1)}`;

  const lastPost = sortedPost[sortedPost.length - 1];
  const needsBridgeToTca =
    revealedFinalRisk !== null && (!lastPost || lastPost.time_to_tca > 0.05);

  const revealedPoints =
    lastPre && (sortedPost.length > 0 || revealedFinalRisk !== null)
      ? [
          `${lastPreX.toFixed(1)},${lastPreY.toFixed(1)}`,
          ...sortedPost.map(
            (cdm) => `${toX(cdm.time_to_tca).toFixed(1)},${toY(cdm.risk).toFixed(1)}`
          ),
          ...(needsBridgeToTca && revealedFinalRisk !== null
            ? [`${xZero.toFixed(1)},${toY(revealedFinalRisk).toFixed(1)}`]
            : []),
        ].join(" ")
      : "";

  const hoveredCdm = hoveredIdx !== null ? sortedPre[hoveredIdx] ?? null : null;
  const yTicks = [-2, -4, -6, -8, -10, -12];
  const xTicks = [xMaxDays, 5, 3, cutoffDays, 1, 0].filter(
    (v, i, arr) => v <= xMaxDays && arr.indexOf(v) === i
  );

  const hasClampedPoints =
    sortedPre.some((c) => c.risk < Y_MIN) ||
    predictedFinalRisk < Y_MIN ||
    (revealedFinalRisk !== null && revealedFinalRisk < Y_MIN);

  return (
    <div className="rounded-2xl border border-[#243554] bg-[#111A2D] p-4 sm:p-5">
      {/* Compact Header (<= 3-word label per visual card) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h3 className="font-display text-base font-bold text-[#F1F5F9]">Risk History</h3>
          {showingIllustrative && (
            <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F2A93B]">
              Illustrative
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[#CBD5E1]">
          <span className="inline-flex items-center gap-1.5" title="Observed pre-cutoff collision messages">
            <span className="h-2.5 w-2.5 rounded-full bg-[#5CC2F2]" aria-hidden="true" />
            Observed
          </span>
          <span className="inline-flex items-center gap-1.5" title="Model forecast with 90% prediction band">
            <span className="h-2.5 w-2.5 rotate-45 bg-[#F2A93B]" aria-hidden="true" />
            Forecast
          </span>
          <span className="inline-flex items-center gap-1.5" title="Assumes latest risk at T-48h never changes">
            <span className="w-3 border-t-2 border-dashed border-[#94A3B8]" aria-hidden="true" />
            Baseline
          </span>
        </div>
      </div>

      {/* SVG Plot Area */}
      <div className="relative overflow-hidden rounded-xl border border-[#243554] bg-[#0B1324]">
        <svg
          key={eventId}
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="block h-auto w-full select-none"
          role="img"
          aria-label={`Risk history chart for ${eventId}`}
        >
          <defs>
            <linearGradient id={`riskArea-${eventId}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#5CC2F2" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#5CC2F2" stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* Horizontal log10 Grid & Y Ticks */}
          {yTicks.map((tick) => {
            const y = toY(tick);
            const isDangerThreshold = tick === -6;
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={CHART_WIDTH - PAD_RIGHT}
                  y2={y}
                  stroke={isDangerThreshold ? "#C8412D" : "#243554"}
                  strokeWidth={isDangerThreshold ? 1.4 : 1}
                  strokeDasharray={isDangerThreshold ? "5 4" : undefined}
                  strokeOpacity={isDangerThreshold ? 0.85 : 0.75}
                />
                <text
                  x={PAD_LEFT - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill={isDangerThreshold ? "#F27D6D" : "#94A3B8"}
                  fontSize="12"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tick === -12 ? "≤-12" : tick}
                </text>
              </g>
            );
          })}

          {/* Danger Threshold Tag */}
          <text
            x={PAD_LEFT + 8}
            y={yThreshold - 7}
            fill="#F27D6D"
            fontSize="12"
            fontWeight="600"
            fontFamily="Inter, sans-serif"
          >
            <title>High-risk collision benchmark threshold: 1 in 1,000,000 (log10 = -6)</title>
            High risk (-6)
          </text>

          {/* Post-Cutoff Shaded Zone (< 2.0d) */}
          <rect
            x={xCutoff}
            y={PAD_TOP}
            width={Math.max(0, xZero - xCutoff)}
            height={plotHeight}
            fill="rgba(30, 58, 138, 0.30)"
          />

          {/* Ghost Persistence Baseline */}
          {lastPre && (
            <motion.path
              d={baselinePath}
              fill="none"
              stroke="#94A3B8"
              strokeOpacity={0.6}
              strokeWidth="1.8"
              strokeDasharray="4 4"
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.6 }}
              transition={{ delay: motionReduced ? 0 : 0.45, duration: motionReduced ? 0.12 : 0.35 }}
            />
          )}

          {/* Subtle Gradient Fill Under Pre-Cutoff Observed Trajectory */}
          {preAreaPolygon && (
            <motion.polygon
              points={preAreaPolygon}
              fill={`url(#riskArea-${eventId})`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: motionReduced ? 0.15 : 0.65, ease: MOTION_EASE_OUT }}
            />
          )}

          {/* Animated Pre-Cutoff Observed Risk Trajectory (900ms draw) */}
          {prePoints && (
            <motion.polyline
              fill="none"
              stroke="#5CC2F2"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={prePoints}
              initial={{ clipPath: motionReduced ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }}
              animate={{ clipPath: "inset(0 0% 0 0)" }}
              transition={{
                duration: motionReduced ? 0.15 : MOTION_TIMINGS.chartDrawSec,
                ease: MOTION_EASE_OUT,
              }}
            />
          )}

          {/* Forecast Line & Fading Confidence Band + Predicted Diamond */}
          {lastPre && (
            <motion.g
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{
                delay: motionReduced ? 0 : 0.65,
                duration: motionReduced ? 0.15 : 0.35,
                ease: MOTION_EASE_OUT,
              }}
            >
              <path
                d={forecastPath}
                fill="none"
                stroke="#F2A93B"
                strokeWidth="2.4"
                strokeDasharray="6 4"
              />
              {/* ±90% Uncertainty Whisker */}
              <line
                x1={xZero}
                y1={yCiLow}
                x2={xZero}
                y2={yCiHigh}
                stroke="#F2A93B"
                strokeWidth="2.2"
                strokeOpacity={0.85}
              />
              <line x1={xZero - 5} y1={yCiLow} x2={xZero + 5} y2={yCiLow} stroke="#F2A93B" strokeWidth="2" />
              <line x1={xZero - 5} y1={yCiHigh} x2={xZero + 5} y2={yCiHigh} stroke="#F2A93B" strokeWidth="2" />
              <polygon
                points={`${xZero},${yPredicted - 6} ${xZero + 6},${yPredicted} ${xZero},${yPredicted + 6} ${xZero - 6},${yPredicted}`}
                fill="#F2A93B"
                stroke="#070C16"
                strokeWidth="1.5"
              />
            </motion.g>
          )}

          {/* True Post-Cutoff Trajectory When Revealed */}
          {revealedPoints && (
            <motion.polyline
              fill="none"
              stroke={revealedFinalRisk !== null && revealedFinalRisk >= -6 ? "#F27D6D" : "#2BB3A8"}
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={revealedPoints}
              initial={{ clipPath: motionReduced ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }}
              animate={{ clipPath: "inset(0 0% 0 0)" }}
              transition={{ duration: motionReduced ? 0.15 : 0.65, ease: MOTION_EASE_OUT }}
            />
          )}

          {revealedFinalRisk !== null && (
            <motion.circle
              cx={xZero}
              cy={toY(revealedFinalRisk)}
              r="6.5"
              fill={revealedFinalRisk >= -6 ? "#C8412D" : "#2BB3A8"}
              stroke="#F1F5F9"
              strokeWidth="2"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: motionReduced ? 0 : 0.45, duration: 0.25 }}
            />
          )}

          {/* Observed CDM Interactive Dots */}
          {sortedPre.map((cdm, idx) => {
            const cx = toX(cdm.time_to_tca);
            const cy = toY(cdm.risk);
            const active = hoveredIdx === idx;
            return (
              <g
                key={`${cdm.time_to_tca}-${idx}`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <circle cx={cx} cy={cy} r="12" fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={active ? 6 : 4}
                  fill="#5CC2F2"
                  stroke="#0B1324"
                  strokeWidth="1.5"
                />
              </g>
            );
          })}

          {/* T-48h Cutoff Snap Line */}
          <motion.line
            x1={xCutoff}
            y1={PAD_TOP}
            x2={xCutoff}
            y2={CHART_HEIGHT - PAD_BOTTOM}
            stroke="#F2A93B"
            strokeWidth="2"
            strokeDasharray="6 4"
            initial={{ clipPath: motionReduced ? "inset(0 0 0% 0)" : "inset(0 0 100% 0)" }}
            animate={{ clipPath: "inset(0 0 0% 0)" }}
            transition={{ delay: motionReduced ? 0 : 0.25, duration: motionReduced ? 0.12 : 0.4, ease: MOTION_EASE_OUT }}
          />
          <text
            x={xCutoff}
            y={PAD_TOP - 7}
            textAnchor="middle"
            fill="#F2A93B"
            fontSize="12"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            <title>Strict T-48h horizon: post-cutoff radar messages are blocked before inference.</title>
            T-48h Cutoff
          </text>

          {/* X Axis Ticks */}
          <line
            x1={PAD_LEFT}
            y1={CHART_HEIGHT - PAD_BOTTOM}
            x2={CHART_WIDTH - PAD_RIGHT}
            y2={CHART_HEIGHT - PAD_BOTTOM}
            stroke="#243554"
            strokeWidth="1.2"
          />
          {xTicks.map((day) => {
            const x = toX(day);
            return (
              <text
                key={day}
                x={x}
                y={CHART_HEIGHT - 16}
                textAnchor="middle"
                fill="#94A3B8"
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
              >
                {day === 0 ? "TCA" : `${day}d`}
              </text>
            );
          })}
        </svg>

        {/* Replay Locked Curtain Overlay (wipes cleanly away on Reveal) */}
        <AnimatePresence>
          {lockedOverlay && (
            <motion.div
              key="replay-curtain"
              initial={{ opacity: 1, clipPath: "inset(0 0 0 0%)" }}
              exit={
                motionReduced
                  ? { opacity: 0 }
                  : { opacity: 0, clipPath: "inset(0 0 0 100%)" }
              }
              transition={{ duration: motionReduced ? 0.16 : 0.72, ease: MOTION_EASE_OUT }}
              style={{
                left: `${(xCutoff / CHART_WIDTH) * 100}%`,
                width: `${((xZero - xCutoff + PAD_RIGHT) / CHART_WIDTH) * 100}%`,
              }}
              className="glass-overlay absolute bottom-0 top-0 flex flex-col items-center justify-center border-l border-[#F2A93B]/60 px-3 text-center"
            >
              <Lock className="h-5 w-5 text-[#F2A93B]" aria-hidden="true" />
              <span className="mt-1.5 font-mono text-xs font-semibold text-[#F1F5F9]">
                Hidden &lt; 48h
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Hover Point Readout */}
        {hoveredCdm && (
          <div className="glass-overlay pointer-events-none absolute left-4 top-3 rounded-lg border border-[#243554] px-3 py-1.5 font-mono text-xs text-[#F1F5F9]">
            T-{hoveredCdm.time_to_tca.toFixed(1)}d · log10 risk {hoveredCdm.risk.toFixed(2)} ·
            miss {hoveredCdm.miss_distance.toFixed(0)}m
          </div>
        )}
      </div>

      {hasClampedPoints && (
        <p className="mt-2 text-xs text-[#94A3B8]">
          Plot scaled to [-12, -2] log10 risk; points below -12 are pinned to baseline.
        </p>
      )}
    </div>
  );
}
