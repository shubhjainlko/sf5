import { useState } from "react";
import { motion } from "framer-motion";
import { CheckCircle2, HelpCircle, ShieldAlert } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps, getVerdictPulseAnimation } from "../../motion";
import type { EventSummary } from "../../types/api";
import { computeConfidenceReadout, formatDecisionLabel } from "../../utils/format";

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
  const { theme } = useTheme();
  const { allowAmbientMotion, motionReduced } = useLiteMode();
  const isDark = theme === "dark";
  const [note, setNote] = useState("");
  const pressProps = getPressProps(motionReduced);

  const isManoeuvre = summary.decision === "MANOEUVRE";
  const confidence = computeConfidenceReadout(
    summary.manoeuvre_probability,
    decisionThreshold,
    summary.stability_passed
  );

  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference * (1 - confidence.percent / 100);
  const gaugeStroke =
    confidence.label === "HIGH"
      ? isDark
        ? "#2BB3A8"
        : "#0D9488"
      : confidence.label === "MEDIUM"
        ? isDark
          ? "#F2A93B"
          : "#D97706"
        : isDark
          ? "#E5533D"
          : "#DC2626";

  const verdictColor = isDark
    ? isManoeuvre
      ? "#E5533D"
      : "#2BB3A8"
    : "#FFFFFF";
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
      className="flex flex-col justify-between gap-4 rounded-2xl border border-subtle bg-surface p-5"
    >
      <div
        className={`flex flex-col items-center rounded-xl px-4 py-4 text-center shadow-sm dark:rounded-none dark:bg-none dark:px-0 dark:pb-0 dark:pt-1 dark:shadow-none ${
          isManoeuvre
            ? "bg-gradient-to-r from-[#B91C1C] to-[#DC2626] text-white"
            : "bg-[#0F766E] text-white"
        }`}
      >
        <div className="relative flex h-20 w-20 items-center justify-center">
          <motion.div
            animate={ringPulse}
            style={{ borderColor: verdictColor }}
            className="absolute inset-0 rounded-full border-2"
            aria-hidden="true"
          />
          <div
            className={`flex h-16 w-16 items-center justify-center rounded-full border ${
              isManoeuvre
                ? "border-white/50 bg-white/15 text-white dark:border-[#E5533D] dark:bg-[#E5533D]/15 dark:text-[#F87171]"
                : "border-white/50 bg-white/15 text-white dark:border-[#2BB3A8] dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]"
            }`}
          >
            {isManoeuvre ? (
              <ShieldAlert className="h-7 w-7" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
            )}
          </div>
        </div>

        <span className="mt-3 font-mono text-[11px] font-semibold uppercase tracking-widest text-white/85 dark:text-secondary">
          Recommendation
        </span>
        <h2
          data-testid="verdict-headline"
          className={`mt-1 font-display text-2xl font-bold tracking-tight text-white ${
            isManoeuvre ? "dark:text-[#F87171]" : "dark:text-[#2BB3A8]"
          }`}
        >
          {formatDecisionLabel(summary.decision)}
        </h2>
      </div>

      {/* Confidence Ring, Bar & Stability Row */}
      <div className="space-y-3 rounded-xl border border-subtle bg-elevated p-4 dark:bg-elevated/65">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
              <svg width="56" height="56" viewBox="0 0 64 64" className="-rotate-90" aria-hidden="true">
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="5"
                />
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
              <span className="absolute font-mono text-xs font-bold tabular-nums text-ink">
                {confidence.percent}%
              </span>
            </div>

            <div>
              <span className="block text-xs text-secondary">Confidence</span>
              <span className="font-display text-sm font-bold text-ink">{confidence.label}</span>
            </div>
          </div>

          <span className="rounded-lg border border-subtle bg-surface px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-ink">
            P {(summary.manoeuvre_probability * 100).toFixed(1)}%
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-canvas/80">
          <div
            style={{ width: `${confidence.percent}%` }}
            className={`h-full rounded-full transition-all ${confidence.barColorClass}`}
          />
        </div>

        <div className="space-y-2 border-t border-subtle pt-3">
          {(() => {
            const totalChecks = Math.max(
              5,
              summary.stability_score > 0 && summary.stability_passed > 0
                ? Math.round(summary.stability_passed / summary.stability_score)
                : summary.stability_passed
            );
            const stabilityPct = Math.round(
              Math.max(0, Math.min(100, (summary.stability_passed / totalChecks) * 100))
            );
            const stabilityBarColor =
              summary.stability_status === "FIRM"
                ? "bg-[#0D9488] dark:bg-[#2BB3A8]"
                : summary.stability_status === "BORDERLINE"
                  ? "bg-[#D97706] dark:bg-[#F2A93B]"
                  : "bg-[#DC2626] dark:bg-[#E5533D]";
            return (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="block text-xs text-secondary">Stability</span>
                    <span
                      className={`mt-0.5 block font-mono text-xs font-semibold ${
                        summary.stability_status === "FIRM"
                          ? "text-[#0F766E] dark:text-[#2BB3A8]"
                          : summary.stability_status === "BORDERLINE"
                            ? "text-[#B45309] dark:text-[#F2A93B]"
                            : "text-[#B91C1C] dark:text-[#F87171]"
                      }`}
                    >
                      {summary.stability_passed}/{totalChecks} {summary.stability_status}
                    </span>
                  </div>

                  <div
                    className="flex items-center gap-1.5"
                    title={`${summary.stability_passed} of ${totalChecks} perturbation checks held (${summary.stability_status})`}
                  >
                    {Array.from({ length: totalChecks }, (_, index) => {
                      const passed = index < summary.stability_passed;
                      return (
                        <span
                          key={index}
                          className={`h-3 w-3 rounded-full ${
                            passed
                              ? "bg-[#0D9488] dark:bg-[#2BB3A8]"
                              : "bg-[#DC2626] dark:bg-[#E5533D]"
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-canvas/80">
                  <div
                    style={{ width: `${stabilityPct}%` }}
                    className={`h-full rounded-full transition-all ${stabilityBarColor}`}
                  />
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* Primary Human-in-the-Loop Controls */}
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
            placeholder="Optional audit rationale..."
            className="min-h-[44px] w-full rounded-xl border border-subtle bg-elevated px-3.5 py-2 text-sm text-ink placeholder:text-secondary focus:border-accentCyan focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <motion.button
            type="button"
            data-testid="approve-btn"
            disabled={submitting}
            {...pressProps}
            onClick={() => void handleAction("approve")}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#0D9488] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0F766E] disabled:opacity-50 dark:bg-[#2BB3A8] dark:font-bold dark:text-[#05080F] dark:shadow-none dark:hover:opacity-90"
          >
            Approve
          </motion.button>

          <motion.button
            type="button"
            data-testid="override-btn"
            disabled={submitting}
            {...pressProps}
            onClick={() => void handleAction("override")}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border-2 border-[#DC2626]/70 bg-white px-4 py-2.5 text-sm font-semibold text-[#B91C1C] transition hover:bg-[#FEF2F2] disabled:opacity-50 dark:border dark:border-subtle dark:bg-elevated dark:text-ink dark:hover:border-[#E5533D] dark:hover:text-[#F87171]"
          >
            Override
          </motion.button>
        </div>

        <button
          type="button"
          data-testid="why-drawer-btn"
          onClick={onOpenWhy}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-subtle bg-elevated/70 px-4 py-2 text-sm font-semibold text-[#0284C7] transition hover:border-accentCyan/60 dark:text-[#22D3EE]"
        >
          <HelpCircle className="h-4 w-4" aria-hidden="true" />
          <span>Inspect Reasoning</span>
        </button>
      </div>
    </section>
  );
}
