import { AnimatePresence, motion } from "framer-motion";
import { Lock } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../../motion";
import { useReplayStore } from "../../replay/useReplayStore";

const WIDTH = 920;
const HEIGHT = 188;
const PAD_L = 50;
const PAD_R = 24;
const PAD_T = 22;
const PAD_B = 34;
const Y_MIN = -12;
const Y_MAX = -2;

export function RiskTimeline() {
  const { motionReduced } = useLiteMode();
  const payload = useReplayStore((s) => s.payload);
  const tDays = useReplayStore((s) => s.tDays);
  const startDays = useReplayStore((s) => s.startDays);
  const revealedOutcome = useReplayStore((s) => s.revealedOutcome);
  const setTDays = useReplayStore((s) => s.setTDays);

  if (!payload) return null;

  const plotW = WIDTH - PAD_L - PAD_R;
  const plotH = HEIGHT - PAD_T - PAD_B;
  const xMax = Math.max(6.5, startDays);

  const toX = (days: number) =>
    PAD_L + Math.max(0, Math.min(1, (xMax - days) / xMax)) * plotW;
  const toY = (risk: number) => {
    const clamped = Math.max(Y_MIN, Math.min(Y_MAX, risk));
    return PAD_T + (1 - (clamped - Y_MIN) / (Y_MAX - Y_MIN)) * plotH;
  };

  const preVisible = payload.cdms
    .filter((c) => c.time_to_tca >= tDays - 0.001)
    .sort((a, b) => b.time_to_tca - a.time_to_tca);

  const postVisible = revealedOutcome
    ? payload.post_cutoff_cdms
        .filter((c) => c.time_to_tca >= tDays - 0.001)
        .sort((a, b) => b.time_to_tca - a.time_to_tca)
    : [];

  const prePoints = preVisible
    .map((c) => `${toX(c.time_to_tca).toFixed(1)},${toY(c.risk_log10).toFixed(1)}`)
    .join(" ");

  const lastPre = payload.cdms[payload.cdms.length - 1];
  const lastPreX = lastPre ? toX(lastPre.time_to_tca) : toX(payload.cutoff_days);
  const lastPreY = lastPre ? toY(lastPre.risk_log10) : toY(payload.baseline.last_risk);

  const postPoints =
    revealedOutcome && payload.outcome && lastPre
      ? [
          `${lastPreX.toFixed(1)},${lastPreY.toFixed(1)}`,
          ...postVisible.map(
            (c) => `${toX(c.time_to_tca).toFixed(1)},${toY(c.risk_log10).toFixed(1)}`
          ),
          `${toX(0).toFixed(1)},${toY(payload.outcome.final_log10).toFixed(1)}`,
        ].join(" ")
      : postVisible.length > 0 && lastPre
        ? [
            `${lastPreX.toFixed(1)},${lastPreY.toFixed(1)}`,
            ...postVisible.map(
              (c) => `${toX(c.time_to_tca).toFixed(1)},${toY(c.risk_log10).toFixed(1)}`
            ),
          ].join(" ")
        : "";

  const xCutoff = toX(payload.cutoff_days);
  const xZero = toX(0);
  const xPlayhead = toX(tDays);
  const yPred = toY(payload.prediction.final_log10);
  const yCiLow = toY(payload.prediction.interval[0]);
  const yCiHigh = toY(payload.prediction.interval[1]);
  const yBaseline = toY(payload.baseline.last_risk);

  let outcomeBanner: { text: string; toneClass: string } | null = null;
  if (revealedOutcome && payload.outcome) {
    const isHigh = payload.outcome.final_log10 >= -6.0;
    if (isHigh && payload.prediction.decision === "MANOEUVRE" && payload.baseline.decision === "NO_MANOEUVRE") {
      outcomeBanner = {
        text: "Baseline would have missed this threat",
        toneClass: "border-[#E5533D] bg-[#E5533D]/15 text-[#F87171]",
      };
    } else if (payload.prediction.review_flag) {
      outcomeBanner = {
        text: `Escalated call verified (${payload.outcome.final_log10.toFixed(2)} log10)`,
        toneClass: "border-[#F2A93B] bg-[#F2A93B]/15 text-[#F2A93B]",
      };
    } else {
      outcomeBanner = {
        text: "Both agreed",
        toneClass: "border-[#2BB3A8] bg-[#2BB3A8]/15 text-[#2BB3A8]",
      };
    }
  }

  return (
    <section
      aria-label="Synchronized Risk History Timeline"
      className="rounded-2xl border border-[#1B2A44] bg-[#0C1424] p-4"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h3 className="font-display text-sm font-bold text-[#F1F5F9]">
            Risk History vs. Days to TCA
          </h3>
          <span className="font-mono text-[11px] text-[#94A3B8]">
            Click anywhere on chart to scrub
          </span>
        </div>

        {outcomeBanner && (
          <div
            data-testid="timeline-reveal-banner"
            className={`rounded-full border px-3 py-0.5 font-mono text-xs font-bold ${outcomeBanner.toneClass}`}
          >
            {outcomeBanner.text} · Final {payload.outcome?.final_log10.toFixed(2)} log10
          </div>
        )}
      </div>

      <div className="relative overflow-hidden rounded-xl border border-[#1B2A44] bg-[#05080F]">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left - (PAD_L / WIDTH) * rect.width) / ((plotW / WIDTH) * rect.width)));
            setTDays(Math.max(0, xMax * (1 - ratio)));
          }}
          className="block h-auto w-full cursor-pointer select-none"
          role="img"
          aria-label="Collision probability timeline with live playback head"
        >
          {[-2, -6, -10, -12].map((yt) => {
            const y = toY(yt);
            const isHigh = yt === -6;
            return (
              <g key={yt}>
                <line
                  x1={PAD_L}
                  x2={WIDTH - PAD_R}
                  y1={y}
                  y2={y}
                  stroke={isHigh ? "#E5533D" : "#1B2A44"}
                  strokeDasharray={isHigh ? "5 4" : undefined}
                  strokeOpacity={isHigh ? 0.8 : 0.65}
                />
                <text
                  x={PAD_L - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill={isHigh ? "#F87171" : "#94A3B8"}
                  fontSize="11"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {yt === -12 ? "<=-12" : yt}
                </text>
              </g>
            );
          })}

          <rect
            x={xCutoff}
            y={PAD_T}
            width={Math.max(0, xZero - xCutoff)}
            height={plotH}
            fill="rgba(34, 211, 238, 0.08)"
          />

          {/* Baseline Persistence Ghost */}
          <line
            x1={lastPreX}
            y1={yBaseline}
            x2={xZero}
            y2={yBaseline}
            stroke="#94A3B8"
            strokeDasharray="4 4"
            strokeOpacity="0.65"
            strokeWidth="1.6"
          />

          {/* Observed Pre-Cutoff Polyline */}
          {prePoints && (
            <polyline
              fill="none"
              stroke="#22D3EE"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={prePoints}
            />
          )}

          {preVisible.map((c, idx) => (
            <circle
              key={`${c.time_to_tca}-${idx}`}
              cx={toX(c.time_to_tca)}
              cy={toY(c.risk_log10)}
              r="3.8"
              fill="#22D3EE"
            />
          ))}

          {/* Forecast Diamond & Interval after Cutoff */}
          {tDays <= payload.cutoff_days + 0.05 && (
            <g>
              <line
                x1={lastPreX}
                y1={lastPreY}
                x2={xZero}
                y2={yPred}
                stroke="#F2A93B"
                strokeWidth="2"
                strokeDasharray="5 4"
              />
              <line x1={xZero} y1={yCiLow} x2={xZero} y2={yCiHigh} stroke="#F2A93B" strokeWidth="2" />
              <polygon
                points={`${xZero},${yPred - 5} ${xZero + 5},${yPred} ${xZero},${yPred + 5} ${xZero - 5},${yPred}`}
                fill="#F2A93B"
              />
            </g>
          )}

          {/* Post-Cutoff Revealed Trajectory */}
          {postPoints && (
            <polyline
              fill="none"
              stroke={
                payload.outcome && payload.outcome.final_log10 >= -6.0
                  ? "#E5533D"
                  : "#2BB3A8"
              }
              strokeWidth="2.6"
              points={postPoints}
            />
          )}
          {revealedOutcome && payload.outcome && (
            <circle
              cx={xZero}
              cy={toY(payload.outcome.final_log10)}
              r="5.5"
              fill={payload.outcome.final_log10 >= -6.0 ? "#E5533D" : "#2BB3A8"}
              stroke="#0C1424"
              strokeWidth="1.8"
            />
          )}

          {/* T-48h Cutoff Line */}
          <line
            x1={xCutoff}
            y1={PAD_T}
            x2={xCutoff}
            y2={HEIGHT - PAD_B}
            stroke="#F2A93B"
            strokeDasharray="6 4"
            strokeWidth="1.8"
          />
          <text
            x={xCutoff}
            y={PAD_T - 6}
            textAnchor="middle"
            fill="#F2A93B"
            fontSize="11"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            T-48h
          </text>

          {/* Synchronized Playhead Cursor */}
          <line
            x1={xPlayhead}
            y1={PAD_T}
            x2={xPlayhead}
            y2={HEIGHT - PAD_B}
            stroke="#F1F5F9"
            strokeWidth="1.6"
            strokeOpacity="0.9"
          />
          <circle cx={xPlayhead} cy={PAD_T} r="3.5" fill="#F1F5F9" />

          {[Math.round(xMax), 4, 2, 1, 0].map((d) => (
            <text
              key={d}
              x={toX(d)}
              y={HEIGHT - 12}
              textAnchor="middle"
              fill="#94A3B8"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
            >
              {d === 0 ? "TCA" : `T-${d}d`}
            </text>
          ))}
        </svg>

        <AnimatePresence>
          {!revealedOutcome && (
            <motion.div
              key="timeline-curtain"
              initial={{ opacity: 1, clipPath: "inset(0 0 0 0%)" }}
              exit={
                motionReduced
                  ? { opacity: 0 }
                  : { opacity: 0, clipPath: "inset(0 0 0 100%)" }
              }
              transition={{ duration: motionReduced ? 0.14 : 0.6, ease: MOTION_EASE_OUT }}
              style={{
                left: `${(xCutoff / WIDTH) * 100}%`,
                width: `${((xZero - xCutoff + PAD_R) / WIDTH) * 100}%`,
              }}
              className="glass-overlay pointer-events-none absolute bottom-0 top-0 flex items-center justify-center border-l border-[#F2A93B]/60 px-2"
            >
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#F1F5F9]">
                <Lock className="h-3.5 w-3.5 text-[#F2A93B]" aria-hidden="true" />
                Hidden &lt; 48h
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
