import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT, MOTION_TIMINGS } from "../../motion";
import type { StabilityCheck } from "../../types/api";
import { formatDecisionLabel } from "../../utils/format";

interface StabilityChipsProps {
  eventId: string;
  checks: StabilityCheck[];
}

function shortCheckLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("two") || lower.includes("2 cdm")) return "Drop 2 CDMs";
  if (lower.includes("latest") || lower.includes("last") || lower.includes("1 cdm")) {
    return "Drop 1 CDM";
  }
  if (lower.includes("-5.5") || lower.includes("5.5")) return "Cutoff -5.5";
  if (lower.includes("-6.5") || lower.includes("6.5")) return "Cutoff -6.5";
  if (lower.includes("lightgbm") || lower.includes("lgbm")) return "LightGBM Only";
  return name.slice(0, 18);
}

export function StabilityChips({ eventId, checks }: StabilityChipsProps) {
  const { motionReduced } = useLiteMode();

  return (
    <div
      key={eventId}
      data-testid="stability-chips-grid"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
    >
      {checks.slice(0, 5).map((check, idx) => {
        const flipped = check.flipped;
        return (
          <motion.div
            key={check.name}
            initial={
              motionReduced
                ? { opacity: 0 }
                : { opacity: 0, rotateX: -60, y: 10, scale: 0.96 }
            }
            animate={
              motionReduced
                ? { opacity: 1 }
                : { opacity: 1, rotateX: 0, y: 0, scale: 1 }
            }
            transition={{
              delay: motionReduced ? 0 : idx * MOTION_TIMINGS.chipStaggerSec,
              duration: motionReduced ? 0.14 : 0.4,
              ease: MOTION_EASE_OUT,
            }}
            style={{ transformOrigin: "top center" }}
            title={check.detail}
            className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 ${
              flipped
                ? "border-[#E5533D]/70 bg-[#E5533D]/12"
                : "border-subtle bg-elevated/60"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="font-display text-sm font-bold text-ink">
                {shortCheckLabel(check.name)}
              </span>
              {flipped ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#B91C1C] dark:text-[#F87171]" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#2BB3A8]" aria-hidden="true" />
              )}
            </div>

            <div>
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                  flipped
                    ? "bg-[#E5533D] text-white"
                    : "bg-[#2BB3A8]/15 text-[#0F766E] dark:text-[#2BB3A8]"
                }`}
              >
                {flipped ? "FLIPPED" : "HELD"}
              </span>
              <p className="mt-2 font-mono text-xs tabular-nums text-ink">
                {formatDecisionLabel(check.perturbed_decision)}
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-secondary">
                delta {check.delta_probability * 100 >= 0 ? "+" : ""}
                {(check.delta_probability * 100).toFixed(1)}%
              </p>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
