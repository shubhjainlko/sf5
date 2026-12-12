import { motion } from "framer-motion";
import { CheckCircle2, RotateCcw, ShieldAlert, Unlock } from "lucide-react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps } from "../motion";
import type { EventDetailResponse, EventReplayResponse } from "../types/api";
import { RiskChart } from "./RiskChart";

interface ReplayRevealProps {
  detail: EventDetailResponse;
  replayData: EventReplayResponse | null;
  revealing: boolean;
  error?: string | null;
  showingIllustrative: boolean;
  onReveal: () => void;
  onReset: () => void;
}

function getComparisonBanner(
  detail: EventDetailResponse,
  replayData: EventReplayResponse
): { text: string; tone: "red" | "teal" | "blue" | "amber" } {
  const highRisk = replayData.tca_outcome_label === "HIGH_RISK";
  const ogCall = detail.baseline_comparison.orbitguard_decision;
  const baseCall = detail.baseline_comparison.persistence_decision;

  if (highRisk && ogCall === "MANOEUVRE" && baseCall === "SAFE") {
    return { text: "Baseline would have missed this threat", tone: "red" };
  }
  if (!highRisk && ogCall === "SAFE" && baseCall === "MANOEUVRE") {
    return { text: "OrbitGuard avoided an unnecessary burn", tone: "teal" };
  }
  if (ogCall === baseCall) {
    return {
      text: "Both agreed",
      tone: (highRisk ? ogCall === "MANOEUVRE" : ogCall === "SAFE") ? "blue" : "amber",
    };
  }
  return {
    text: highRisk ? "OrbitGuard caught rising risk" : "Post-cutoff risk cleared",
    tone: "blue",
  };
}

export function ReplayReveal({
  detail,
  replayData,
  revealing,
  error = null,
  showingIllustrative,
  onReveal,
  onReset,
}: ReplayRevealProps) {
  const { motionReduced } = useLiteMode();
  const pressProps = getPressProps(motionReduced);
  const isRevealed = replayData !== null;
  const banner = replayData ? getComparisonBanner(detail, replayData) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface px-5 py-4">
        <div>
          <span className="font-mono text-[11px] font-semibold uppercase tracking-widest text-secondary">
            Mission Replay
          </span>
          <h2 className="mt-0.5 font-mono text-lg font-bold text-ink">{detail.summary.event_id}</h2>
        </div>

        <div className="flex items-center gap-3">
          {!isRevealed ? (
            <motion.button
              type="button"
              data-testid="reveal-final-cdm-btn"
              disabled={revealing}
              {...pressProps}
              onClick={onReveal}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-5 py-2.5 text-sm font-bold text-[#05080F] transition hover:opacity-90 disabled:opacity-50"
            >
              <Unlock className="h-4 w-4" aria-hidden="true" />
              <span>{revealing ? "Revealing..." : "Reveal final CDM"}</span>
            </motion.button>
          ) : (
            <motion.button
              type="button"
              data-testid="replay-reset-btn"
              {...pressProps}
              onClick={onReset}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-4 py-2.5 text-sm font-semibold text-ink transition hover:border-accentCyan/60"
            >
              <RotateCcw className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
              <span>Reset to T-48h</span>
            </motion.button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#E5533D]/60 bg-[#E5533D]/15 px-4 py-3 text-sm text-[#B91C1C] dark:text-[#F87171]">
          {error}
        </div>
      )}

      {banner && replayData && (
        <motion.div
          data-testid="replay-outcome-banner"
          initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={motionReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={{ duration: motionReduced ? 0.14 : 0.32, ease: MOTION_EASE_OUT }}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4 ${
            banner.tone === "red"
              ? "border-[#E5533D] bg-[#E5533D]/15 text-[#B91C1C] dark:text-[#F87171]"
              : banner.tone === "teal"
                ? "border-[#2BB3A8] bg-[#2BB3A8]/15 text-[#0F766E] dark:text-[#2BB3A8]"
                : banner.tone === "amber"
                  ? "border-[#F2A93B] bg-[#F2A93B]/15 text-[#B45309] dark:text-[#F2A93B]"
                  : "border-[#0284C7] bg-[#22D3EE]/12 text-[#0284C7] dark:text-[#22D3EE]"
          }`}
        >
          <div className="flex items-center gap-3">
            {banner.tone === "red" ? (
              <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            )}
            <span className="font-display text-lg font-bold text-ink">{banner.text}</span>
          </div>

          <span className="font-mono text-sm font-bold tabular-nums text-ink">
            Final risk: {replayData.final_risk.toFixed(2)} log10
          </span>
        </motion.div>
      )}

      <RiskChart
        eventId={`${detail.summary.event_id}-replay`}
        cdmHistory={detail.cdm_history}
        predictedFinalRisk={detail.summary.predicted_final_log10_risk}
        confidenceInterval={detail.risk_confidence_interval}
        persistenceLastRisk={detail.baseline_comparison.persistence_last_risk}
        cutoffDays={detail.cutoff_days}
        revealedPostCutoff={replayData?.post_cutoff_cdms ?? null}
        revealedFinalRisk={replayData?.final_risk ?? null}
        lockedOverlay={!isRevealed}
        showingIllustrative={showingIllustrative}
      />
    </div>
  );
}
