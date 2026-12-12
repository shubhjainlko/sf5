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
      {/* Focused Replay Chart Stage */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#243554] bg-[#111A2D] px-5 py-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Mission Replay
          </span>
          <h2 className="font-mono text-lg font-bold text-[#F1F5F9]">
            {detail.summary.event_id}
          </h2>
        </div>

        <div className="flex items-center gap-3">
          {!isRevealed ? (
            <motion.button
              type="button"
              data-testid="reveal-final-cdm-btn"
              disabled={revealing}
              {...pressProps}
              onClick={onReveal}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-5 py-2.5 text-sm font-bold text-[#070C16] hover:bg-[#f5b656] disabled:opacity-50"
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
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#354C75] bg-[#0B1324] px-4 py-2.5 text-sm font-semibold text-[#F1F5F9] hover:border-[#5CC2F2]"
            >
              <RotateCcw className="h-4 w-4 text-[#5CC2F2]" aria-hidden="true" />
              <span>Reset to T-48h</span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Outcome Banner Upon Reveal */}
      {error && (
        <div className="rounded-xl border border-[#C8412D]/60 bg-[#C8412D]/15 px-4 py-3 text-sm text-[#F27D6D]">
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
              ? "border-[#C8412D] bg-[#C8412D]/15 text-[#F27D6D]"
              : banner.tone === "teal"
                ? "border-[#2BB3A8] bg-[#2BB3A8]/15 text-[#2BB3A8]"
                : banner.tone === "amber"
                  ? "border-[#F2A93B] bg-[#F2A93B]/15 text-[#F2A93B]"
                  : "border-[#5CC2F2] bg-[#5CC2F2]/15 text-[#5CC2F2]"
          }`}
        >
          <div className="flex items-center gap-3">
            {banner.tone === "red" ? (
              <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            )}
            <span className="font-display text-lg font-bold text-[#F1F5F9]">{banner.text}</span>
          </div>

          <span className="font-mono text-sm font-bold text-[#F1F5F9] tabular-nums">
            Final risk: {replayData.final_risk.toFixed(2)} log10
          </span>
        </motion.div>
      )}

      {/* Interactive Chart with Animated T-48h Curtain */}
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
