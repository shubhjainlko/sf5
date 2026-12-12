import type { DecisionType, StabilityStatusType } from "../types/api";

export interface ConfidenceReadout {
  label: "HIGH" | "MEDIUM" | "LOW";
  percent: number;
  barColorClass: string;
  textColorClass: string;
}

/**
 * Map backend DecisionType ("MANOEUVRE" | "SAFE") to UI-facing label ("MANOEUVRE" | "NO MANOEUVRE").
 */
export function formatDecisionLabel(decision: DecisionType, compact = false): string {
  if (decision === "MANOEUVRE") {
    return "MANOEUVRE";
  }
  return compact ? "NO MANOEUV" : "NO MANOEUVRE";
}

/**
 * Return stability pill label per design.md wireframe (`FIRM`, `BORDERL.`, `FRAGILE`).
 */
export function formatStabilityBadge(status: StabilityStatusType, compact = false): string {
  if (status === "FIRM") return "FIRM";
  if (status === "BORDERLINE") return compact ? "BORDERL." : "BORDERLINE";
  return "FRAGILE";
}

/**
 * Shared WCAG AA dual-theme badge styling for decision states (MANOEUVRE / NO MANOEUVRE).
 */
export function getDecisionBadgeClasses(decision: DecisionType): string {
  return decision === "MANOEUVRE"
    ? "bg-red-700/15 text-[#B91C1C] dark:bg-[#FB7185]/20 dark:text-[#FB7185]"
    : "bg-teal-700/15 text-[#0F766E] dark:bg-[#14B8A6]/15 dark:text-[#14B8A6]";
}

/**
 * Shared WCAG AA dual-theme badge styling for Decision Stability Lab verdicts.
 */
export function getStabilityBadgeClasses(status: StabilityStatusType, outlined = false): string {
  if (status === "FRAGILE") {
    return outlined
      ? "border-[#B91C1C]/45 bg-red-700/15 text-[#B91C1C] dark:border-[#FB7185]/50 dark:bg-[#EF4444]/15 dark:text-[#FB7185]"
      : "bg-red-700/15 text-[#B91C1C] dark:bg-[#EF4444]/20 dark:text-[#FB7185]";
  }
  if (status === "BORDERLINE") {
    return outlined
      ? "border-[#B45309]/40 bg-amber-700/15 text-[#B45309] dark:border-[#F59E0B]/40 dark:bg-[#F59E0B]/15 dark:text-[#F59E0B]"
      : "bg-amber-700/15 text-[#B45309] dark:bg-[#F59E0B]/20 dark:text-[#F59E0B]";
  }
  return outlined
    ? "border-[#0F766E]/40 bg-teal-700/15 text-[#0F766E] dark:border-[#14B8A6]/40 dark:bg-[#14B8A6]/15 dark:text-[#14B8A6]"
    : "bg-teal-700/15 text-[#0F766E] dark:bg-[#14B8A6]/15 dark:text-[#14B8A6]";
}

/**
 * Derive an intuitive decision confidence score from separation to the Bayes decision boundary
 * combined with Stability Lab agreement, avoiding overconfident readouts on borderline calls.
 */
export function computeConfidenceReadout(
  probability: number,
  threshold: number,
  stabilityPassed: number
): ConfidenceReadout {
  const safeThreshold = Math.max(0.001, Math.min(0.99, threshold));
  const separationRatio =
    probability >= safeThreshold
      ? (probability - safeThreshold) / Math.max(0.02, 1.0 - safeThreshold)
      : (safeThreshold - probability) / safeThreshold;
  const stabilityWeight = Math.max(0, Math.min(5, stabilityPassed)) / 5;
  const rawScore = 0.55 * Math.min(1, Math.sqrt(Math.max(0, separationRatio))) + 0.45 * stabilityWeight;
  const percent = Math.round(Math.max(35, Math.min(99, rawScore * 100)));

  if (percent >= 80 && stabilityPassed >= 4) {
    return {
      label: "HIGH",
      percent,
      barColorClass: "bg-[#0F766E] dark:bg-[#14B8A6]",
      textColorClass: "text-[#0F766E] dark:text-[#14B8A6]",
    };
  }
  if (percent >= 60) {
    return {
      label: "MEDIUM",
      percent,
      barColorClass: "bg-[#B45309] dark:bg-[#F59E0B]",
      textColorClass: "text-[#B45309] dark:text-[#F59E0B]",
    };
  }
  return {
    label: "LOW",
    percent,
    barColorClass: "bg-[#B91C1C] dark:bg-[#FB7185]",
    textColorClass: "text-[#B91C1C] dark:text-[#FB7185]",
  };
}
