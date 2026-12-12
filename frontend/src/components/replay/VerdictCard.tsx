import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, HelpCircle, ShieldAlert, Unlock } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps, getVerdictPulseAnimation } from "../../motion";
import { useReplayStore } from "../../replay/useReplayStore";
import { BaselineCompare } from "./BaselineCompare";

interface VerdictCardProps {
  onOpenWhy: () => void;
  largeType?: boolean;
}

export function VerdictCard({ onOpenWhy, largeType = false }: VerdictCardProps) {
  const { allowAmbientMotion, motionReduced } = useLiteMode();
  const pressProps = getPressProps(motionReduced);

  const payload = useReplayStore((s) => s.payload);
  const tDays = useReplayStore((s) => s.tDays);
  const burnApproved = useReplayStore((s) => s.burnApproved);
  const revealedOutcome = useReplayStore((s) => s.revealedOutcome);
  const approveBurn = useReplayStore((s) => s.approveBurn);
  const revealFinalOutcome = useReplayStore((s) => s.revealFinalOutcome);

  if (!payload) {
    return (
      <aside className="rounded-2xl border border-[#1B2A44] bg-[#0C1424] p-4 text-sm text-[#94A3B8]">
        Loading decision verdict...
      </aside>
    );
  }

  const beforeCutoff = tDays > payload.cutoff_days + 0.05;
  const isReviewEscalated = payload.prediction.review_flag && !burnApproved;
  const isManoeuvre = !isReviewEscalated && payload.prediction.decision === "MANOEUVRE";

  const verdictLabel = isReviewEscalated
    ? "HUMAN REVIEW"
    : payload.prediction.decision === "MANOEUVRE"
      ? "MANOEUVRE"
      : "NO MANOEUVRE";

  const accentHex = isReviewEscalated
    ? "#F2A93B"
    : isManoeuvre
      ? "#E5533D"
      : "#2BB3A8";

  const ringPulse = getVerdictPulseAnimation(isManoeuvre && !beforeCutoff, allowAmbientMotion);

  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - payload.prediction.confidence_percent / 100);

  return (
    <aside
      aria-label="Replay Decision Verdict"
      className="flex h-full flex-col justify-between gap-3.5 rounded-2xl border border-[#1B2A44] bg-[#0C1424] p-4"
    >
      {/* OrbitGuard Verdict Hero */}
      <div className="flex flex-col items-center text-center">
        <div className="relative flex h-16 w-16 items-center justify-center">
          <motion.div
            animate={ringPulse}
            style={{ borderColor: accentHex }}
            className="absolute inset-0 rounded-full border-2"
            aria-hidden="true"
          />
          <div
            style={{
              borderColor: accentHex,
              backgroundColor: `${accentHex}22`,
              color: accentHex,
            }}
            className="flex h-12 w-12 items-center justify-center rounded-full border"
          >
            {isReviewEscalated ? (
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            ) : isManoeuvre ? (
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            )}
          </div>
        </div>

        <span className="mt-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#94A3B8]">
          {beforeCutoff ? "Pre-Cutoff Forecast" : "T-48h OrbitGuard Decision"}
        </span>

        <h2
          data-testid="replay-verdict-headline"
          style={{ color: isReviewEscalated ? "#F2A93B" : isManoeuvre ? "#F87171" : "#2BB3A8" }}
          className={`mt-0.5 font-display font-bold tracking-tight ${
            largeType ? "text-2xl" : "text-xl"
          }`}
        >
          {verdictLabel}
        </h2>

        {payload.prediction.review_flag && (
          <span
            data-testid="replay-review-badge"
            className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-[#F2A93B]/60 bg-[#F2A93B]/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#F2A93B]"
          >
            Review Flag Raised
          </span>
        )}
      </div>

      {/* Confidence Gauge & 5 Stability Pips */}
      <div className="space-y-3 rounded-xl border border-[#1B2A44] bg-[#070D19] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
              <svg width="48" height="48" viewBox="0 0 60 60" className="-rotate-90" aria-hidden="true">
                <circle cx="30" cy="30" r={radius} fill="none" stroke="#1B2A44" strokeWidth="5" />
                <motion.circle
                  cx="30"
                  cy="30"
                  r={radius}
                  fill="none"
                  stroke={accentHex}
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  initial={false}
                  animate={{ strokeDashoffset: offset }}
                  transition={{ duration: motionReduced ? 0.12 : 0.6, ease: MOTION_EASE_OUT }}
                />
              </svg>
              <span className="absolute font-mono text-[11px] font-bold tabular-nums text-[#F1F5F9]">
                {payload.prediction.confidence_percent}%
              </span>
            </div>

            <div>
              <div className="text-[11px] text-[#94A3B8]">Confidence</div>
              <div className="font-display text-sm font-bold text-[#F1F5F9]">
                {payload.prediction.confidence}
              </div>
            </div>
          </div>

          <span className="rounded-lg border border-[#1B2A44] bg-[#0C1424] px-2 py-1 font-mono text-xs tabular-nums text-[#CBD5E1]">
            P {(payload.prediction.p_high * 100).toFixed(1)}%
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[#1B2A44] pt-2.5">
          <div>
            <div className="text-[11px] text-[#94A3B8]">Stability</div>
            <div
              className={`font-mono text-xs font-bold ${
                payload.prediction.stability.status === "FIRM"
                  ? "text-[#2BB3A8]"
                  : payload.prediction.stability.status === "BORDERLINE"
                    ? "text-[#F2A93B]"
                    : "text-[#F87171]"
              }`}
            >
              {payload.prediction.stability.passed}/{payload.prediction.stability.total}{" "}
              {payload.prediction.stability.status}
            </div>
          </div>

          <div
            className="flex items-center gap-1"
            title={`${payload.prediction.stability.passed} of ${payload.prediction.stability.total} perturbation probes held`}
          >
            {Array.from({ length: payload.prediction.stability.total }).map((_, idx) => {
              const held = idx < payload.prediction.stability.passed;
              return (
                <span
                  key={idx}
                  className={`h-2.5 w-2.5 rounded-full ${held ? "bg-[#2BB3A8]" : "bg-[#E5533D]"}`}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Baseline Side-by-Side Comparison */}
      <BaselineCompare payload={payload} />

      {/* Operator Controls */}
      <div className="space-y-2">
        {isReviewEscalated && (
          <motion.button
            type="button"
            {...pressProps}
            onClick={approveBurn}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#F2A93B] px-3 text-xs font-bold text-[#05080F] transition hover:opacity-90"
          >
            Operator: Approve Manual Burn
          </motion.button>
        )}

        <motion.button
          type="button"
          data-testid="verdict-reveal-btn"
          {...pressProps}
          disabled={revealedOutcome}
          onClick={() => void revealFinalOutcome()}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-3 text-xs font-bold text-[#05080F] transition hover:opacity-90 disabled:opacity-50"
        >
          <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{revealedOutcome ? "Final CDM Revealed" : "Reveal final CDM"}</span>
        </motion.button>

        <button
          type="button"
          data-testid="replay-why-btn"
          onClick={onOpenWhy}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#1B2A44] bg-[#070D19] px-3 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE]/60"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Why? (Top SHAP Drivers)</span>
        </button>

        <p className="pt-1 text-center font-mono text-[10px] text-[#94A3B8]">
          Recommendation only. An operator approves every action.
        </p>
      </div>
    </aside>
  );
}
