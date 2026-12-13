import { useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Clock, HelpCircle, ShieldAlert } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps, getVerdictPulseAnimation } from "../../motion";
import type { EscalationReason, EventSummary, SelectiveOutcome } from "../../types/api";
import { validateOperatorRationale, type DeferredEventRecord } from "../../utils/audit";
import { computeConfidenceReadout, formatDecisionLabel } from "../../utils/format";
import { ConfidenceExplainer } from "./ConfidenceExplainer";

interface VerdictCardProps {
  summary: EventSummary;
  decisionThreshold: number;
  submitting: boolean;
  deferredRecord?: DeferredEventRecord | null;
  selectiveOutcome?: SelectiveOutcome | null;
  escalationReasons?: EscalationReason[];
  trustScore?: number | null;
  onApprove: (note: string) => Promise<void>;
  onOverride: (note: string) => Promise<void>;
  onDefer?: (note: string) => void;
  onOpenWhy: () => void;
}

export function VerdictCard({
  summary,
  decisionThreshold,
  submitting,
  deferredRecord = null,
  selectiveOutcome = null,
  escalationReasons = [],
  trustScore = null,
  onApprove,
  onOverride,
  onDefer,
  onOpenWhy,
}: VerdictCardProps) {
  const { theme } = useTheme();
  const { allowAmbientMotion, motionReduced } = useLiteMode();
  const isDark = theme === "dark";
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const pressProps = getPressProps(motionReduced);

  const isEscalate = selectiveOutcome === "ESCALATE";
  const isManoeuvre = summary.decision === "MANOEUVRE";
  const confidence = computeConfidenceReadout(
    summary.manoeuvre_probability,
    decisionThreshold,
    summary.stability_passed,
    summary.stability_status
  );
  const displayConfidenceBand = summary.confidence_band ?? confidence.label;
  const isConfidenceDemoted = Boolean(summary.confidence_demoted);
  const totalChecks = summary.stability_total ?? 5;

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
    const check = validateOperatorRationale(note);
    if (!check.valid) {
      setNoteError(check.reason);
      return;
    }
    setNoteError(null);
    const cleaned = note.trim();
    if (kind === "approve") {
      await onApprove(cleaned);
    } else {
      await onOverride(cleaned);
    }
    setNote("");
  }

  function handleDeferClick() {
    if (!onDefer) return;
    setNoteError(null);
    onDefer(note.trim() || "Deferred pending follow-up radar observation");
    setNote("");
  }

  const quickRationales = isManoeuvre
    ? [
        "Confirmed rising trajectory above Bayes cutoff; burn justified.",
        "Deferring burn until next CDM confirms covariance contraction.",
      ]
    : [
        "Confirmed low collision risk & safe separation; no burn needed.",
        "Overriding precautionary watch based on manual screening review.",
      ];

  return (
    <section
      aria-label="Decision Verdict"
      className="flex flex-col justify-between gap-3 rounded-2xl border border-subtle bg-surface p-4"
    >
      <div
        className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 shadow-sm ${
          isEscalate
            ? "bg-gradient-to-r from-[#B45309] to-[#D97706] text-white"
            : isManoeuvre
              ? "bg-gradient-to-r from-[#B91C1C] to-[#DC2626] text-white"
              : "bg-[#0F766E] text-white"
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
            <motion.div
              animate={ringPulse}
              style={{ borderColor: verdictColor }}
              className="absolute inset-0 rounded-full border-2"
              aria-hidden="true"
            />
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/50 bg-white/15 text-white">
              {isEscalate ? (
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              ) : isManoeuvre ? (
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold uppercase tracking-wider text-white/90">
              {isEscalate ? `Selective Outcome · Fallback: ${formatDecisionLabel(summary.decision)}` : "Recommendation"}
            </span>
            <h2
              data-testid="verdict-headline"
              className="font-display text-xl font-bold tracking-tight text-white"
            >
              {isEscalate ? "ESCALATE · human review" : formatDecisionLabel(summary.decision)}
            </h2>
          </div>
        </div>
        {trustScore !== null && (
          <span className="rounded-lg bg-black/20 px-2 py-1 font-mono text-xs text-white/95">
            Trust {(trustScore * 100).toFixed(0)}%
          </span>
        )}
      </div>

      {isEscalate && escalationReasons.length > 0 && (
        <div data-testid="escalate-reason-chips" className="flex flex-wrap gap-1.5">
          {escalationReasons.map((r) => (
            <span
              key={r.code}
              className="rounded-full border border-accentAmber/50 bg-accentAmber/12 px-2.5 py-0.5 text-[11px] font-medium text-ink"
            >
              {r.text}
            </span>
          ))}
        </div>
      )}

      {/* Confidence Ring, P(high risk) & Stability Row */}
      <div className="space-y-2.5 rounded-xl border border-subtle bg-elevated p-3 dark:bg-elevated/65">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
              <svg width="48" height="48" viewBox="0 0 64 64" className="-rotate-90" aria-hidden="true">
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
              <span className="font-display text-sm font-bold text-ink">{displayConfidenceBand}</span>
              {isConfidenceDemoted && (
                <span
                  data-testid="confidence-demotion-note"
                  className="mt-0.5 block text-[11px] font-medium text-[#B45309] dark:text-[#F2A93B]"
                >
                  Lowered 1 level due to stability review flag.
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
            <span
              title="Calibrated probability that final recorded CDM risk reaches or exceeds -6 log10"
              className="rounded-lg border border-subtle bg-surface px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-ink"
            >
              P(risk) {(summary.manoeuvre_probability * 100).toFixed(1)}%
            </span>
            <ConfidenceExplainer compact />
          </div>
        </div>

        <div className="border-t border-subtle pt-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-xs text-secondary">Stability: </span>
              <span
                data-testid="verdict-stability-badge"
                className={`font-mono text-xs font-semibold ${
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
                    className={`h-2.5 w-2.5 rounded-full ${
                      passed
                        ? "bg-[#0D9488] dark:bg-[#2BB3A8]"
                        : "bg-[#DC2626] dark:bg-[#E5533D]"
                    }`}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Primary Human-in-the-Loop Controls */}
      <div className="space-y-2.5">
        {deferredRecord && (
          <div className="flex items-center gap-2 rounded-xl border border-[#F2A93B]/55 bg-[#F2A93B]/15 px-3 py-1.5 text-xs text-[#B45309] dark:text-[#F2A93B]">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Deferred: {deferredRecord.reason}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="verdict-operator-note"
            className="mb-1 block text-xs font-semibold text-secondary"
          >
            Audit Rationale <span className="text-[#B91C1C] dark:text-[#F87171]">(Required for Approve / Override)</span>
          </label>
          <input
            id="verdict-operator-note"
            name="operatorNote"
            type="text"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              if (noteError) setNoteError(null);
            }}
            placeholder="Record physical reasoning for audit trail (min 5 chars)..."
            aria-invalid={Boolean(noteError)}
            className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-sm text-ink placeholder:text-secondary focus:border-accentCyan focus:outline-none"
          />
          {noteError && (
            <p role="alert" className="mt-1 text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
              {noteError}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {quickRationales.slice(0, 1).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setNote(preset);
                  setNoteError(null);
                }}
                className="truncate rounded-lg border border-subtle bg-elevated/70 px-2 py-1 text-xs text-secondary transition hover:border-accentCyan/50 hover:text-ink"
              >
                + Use quick template: &ldquo;{preset.slice(0, 32)}...&rdquo;
              </button>
            ))}
          </div>
        </div>

        <div className={`grid gap-2 ${onDefer ? "grid-cols-3" : "grid-cols-2"}`}>
          <motion.button
            type="button"
            data-testid="approve-btn"
            disabled={submitting}
            {...pressProps}
            onClick={() => void handleAction("approve")}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#0D9488] px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0F766E] disabled:opacity-50 dark:bg-[#2BB3A8] dark:font-bold dark:text-[#05080F] dark:shadow-none dark:hover:opacity-90"
          >
            Approve
          </motion.button>

          <motion.button
            type="button"
            data-testid="override-btn"
            disabled={submitting}
            {...pressProps}
            onClick={() => void handleAction("override")}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border-2 border-[#DC2626]/70 bg-white px-3 py-2 text-sm font-semibold text-[#B91C1C] transition hover:bg-[#FEF2F2] disabled:opacity-50 dark:border dark:border-subtle dark:bg-elevated dark:text-ink dark:hover:border-[#E5533D] dark:hover:text-[#F87171]"
          >
            Override
          </motion.button>

          {onDefer && (
            <button
              type="button"
              data-testid="defer-btn"
              disabled={submitting}
              onClick={handleDeferClick}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#F2A93B]/55 bg-[#F2A93B]/15 px-3 py-2 text-sm font-semibold text-[#B45309] transition hover:bg-[#F2A93B]/25 disabled:opacity-50 dark:text-[#F2A93B]"
            >
              Defer
            </button>
          )}
        </div>

        <button
          type="button"
          data-testid="why-drawer-btn"
          onClick={onOpenWhy}
          className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-subtle bg-elevated/70 px-3 py-1.5 text-xs font-semibold text-[#0284C7] transition hover:border-accentCyan/60 dark:text-[#22D3EE]"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Inspect Reasoning</span>
        </button>
      </div>
    </section>
  );
}
