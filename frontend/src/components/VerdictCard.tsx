import { motion } from "framer-motion";
import { CheckCircle2, HelpCircle, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps, getVerdictPulseAnimation } from "../motion";
import type { EventSummary } from "../types/api";
import { computeConfidenceReadout, formatDecisionLabel } from "../utils/format";

interface VerdictCardProps {
  summary: EventSummary;
  decisionThreshold: number;
  submitting: boolean;
  onApprove: (note: string) => Promise<void>;
  onOverride: (note: string) => Promise<void>;
  onOpenWhy: () => void;
}

export function VerdictCard({
  summary,
  decisionThreshold,
  submitting,
  onApprove,
  onOverride,
  onOpenWhy,
}: VerdictCardProps) {
  const { allowAmbientMotion, motionReduced } = useLiteMode();
  const [note, setNote] = useState("");
  const pressProps = getPressProps(motionReduced);

  const isManoeuvre = summary.decision === "MANOEUVRE";
  const confidence = computeConfidenceReadout(
    summary.manoeuvre_probability,
    decisionThreshold,
    summary.stability_passed
  );

  // Circular SVG progress ring math
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - confidence.percent / 100);
  const gaugeStroke =
    confidence.label === "HIGH"
      ? "#2BB3A8"
      : confidence.label === "MEDIUM"
        ? "#F2A93B"
        : "#F27D6D";

  const verdictColor = isManoeuvre ? "#C8412D" : "#2BB3A8";
  const ringPulse = getVerdictPulseAnimation(isManoeuvre, allowAmbientMotion);

  async function handleAction(kind: "approve" | "override") {
    const cleaned = note.trim();
    if (kind === "approve") {
      await onApprove(cleaned);
    } else {
      await onOverride(cleaned);
    }
    setNote("");
  }

  return (
    <section
      aria-label="Decision Verdict"
      className="flex h-full flex-col justify-between gap-5 rounded-2xl border border-[#243554] bg-[#111A2D] p-5"
    >
      {/* Top Giant Verdict with Conditional Pulsing Ring */}
      <div className="flex flex-col items-center pt-2 text-center">
        <div className="relative flex h-24 w-24 items-center justify-center">
          <motion.div
            animate={ringPulse}
            style={{ borderColor: verdictColor }}
            className="absolute inset-0 rounded-full border-2"
            aria-hidden="true"
          />
          <div
            className={`flex h-20 w-20 items-center justify-center rounded-full border ${
              isManoeuvre
                ? "border-[#C8412D] bg-[#C8412D]/20 text-[#F27D6D]"
                : "border-[#2BB3A8] bg-[#2BB3A8]/15 text-[#2BB3A8]"
            }`}
          >
            {isManoeuvre ? (
              <ShieldAlert className="h-9 w-9" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
            )}
          </div>
        </div>

        <span className="mt-4 text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
          Recommendation
        </span>
        <h2
          data-testid="verdict-headline"
          className={`mt-1 font-display text-2xl font-bold tracking-tight sm:text-3xl ${
            isManoeuvre ? "text-[#F27D6D]" : "text-[#2BB3A8]"
          }`}
        >
          {formatDecisionLabel(summary.decision)}
        </h2>
      </div>

      {/* Circular Confidence Gauge + 5-Pip Stability Row */}
      <div className="space-y-3 rounded-xl border border-[#243554] bg-[#0B1324] p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
              <svg width="56" height="56" viewBox="0 0 64 64" className="-rotate-90" aria-hidden="true">
                <circle cx="32" cy="32" r={radius} fill="none" stroke="#243554" strokeWidth="5" />
                <motion.circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  stroke={gaugeStroke}
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  initial={{ strokeDashoffset: motionReduced ? targetOffset : circumference }}
                  animate={{ strokeDashoffset: targetOffset }}
                  transition={{ duration: motionReduced ? 0.15 : 0.75, ease: MOTION_EASE_OUT }}
                />
              </svg>
              <span className="absolute font-mono text-xs font-bold text-[#F1F5F9] tabular-nums">
                {confidence.percent}%
              </span>
            </div>

            <div>
              <span className="block text-xs text-[#94A3B8]">Confidence</span>
              <span className="font-display text-sm font-bold text-[#F1F5F9]">
                {confidence.label}
              </span>
            </div>
          </div>

          <span className="rounded-lg border border-[#243554] bg-[#111A2D] px-2.5 py-1 font-mono text-xs text-[#CBD5E1] tabular-nums">
            P {(summary.manoeuvre_probability * 100).toFixed(1)}%
          </span>
        </div>

        {/* 5-Dot Stability Pip Row */}
        <div className="flex items-center justify-between gap-3 border-t border-[#243554] pt-3">
          <div>
            <span className="block text-xs text-[#94A3B8]">Stability</span>
            <span
              className={`mt-0.5 block font-mono text-xs font-semibold ${
                summary.stability_status === "FIRM"
                  ? "text-[#2BB3A8]"
                  : summary.stability_status === "BORDERLINE"
                    ? "text-[#F2A93B]"
                    : "text-[#F27D6D]"
              }`}
            >
              {summary.stability_passed}/5 {summary.stability_status}
            </span>
          </div>

          <div
            className="flex items-center gap-1.5"
            title={`${summary.stability_passed} of 5 perturbation checks held (${summary.stability_status})`}
          >
            {[0, 1, 2, 3, 4].map((index) => {
              const passed = index < summary.stability_passed;
              return (
                <span
                  key={index}
                  className={`h-3 w-3 rounded-full ${
                    passed ? "bg-[#2BB3A8]" : "bg-[#C8412D]"
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Primary Actions: Approve / Override / Why? */}
      <div className="space-y-3">
        <div>
          <label htmlFor="verdict-operator-note" className="sr-only">
            Optional rationale note
          </label>
          <input
            id="verdict-operator-note"
            name="operatorNote"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note..."
            className="min-h-[44px] w-full rounded-xl border border-[#243554] bg-[#070C16] px-3.5 py-2 text-sm text-[#F1F5F9] placeholder:text-[#94A3B8] focus:border-[#5CC2F2] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <motion.button
            type="button"
            data-testid="approve-btn"
            disabled={submitting}
            {...pressProps}
            onClick={() => void handleAction("approve")}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#2BB3A8] px-4 py-2.5 text-sm font-bold text-[#070C16] hover:bg-[#38c7bc] disabled:opacity-50"
          >
            Approve
          </motion.button>

          <motion.button
            type="button"
            data-testid="override-btn"
            disabled={submitting}
            {...pressProps}
            onClick={() => void handleAction("override")}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#354C75] bg-[#0B1324] px-4 py-2.5 text-sm font-semibold text-[#F1F5F9] hover:border-[#F27D6D] hover:text-[#F27D6D] disabled:opacity-50"
          >
            Override
          </motion.button>
        </div>

        <button
          type="button"
          data-testid="why-drawer-btn"
          onClick={onOpenWhy}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#243554] bg-[#0B1324]/70 px-4 py-2 text-sm font-semibold text-[#5CC2F2] hover:border-[#5CC2F2]/60"
        >
          <HelpCircle className="h-4 w-4" aria-hidden="true" />
          <span>Why?</span>
        </button>
      </div>
    </section>
  );
}
