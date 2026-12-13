import type { DecisionType, RiskTierType, StabilityStatusType } from "../types/api";

export interface ConfidenceReadout {
  label: "HIGH" | "MEDIUM" | "LOW";
  percent: number;
  barColorClass: string;
  textColorClass: string;
}

export type RiskClassKey = "manoeuvre" | "review" | "watch" | "safe";

/**
 * Classify an event summary into one of 4 orbital risk classes used across the 3D globe & legend.
 */
export function classifyEventRisk(
  decision: DecisionType,
  stabilityStatus: StabilityStatusType,
  riskTier: RiskTierType
): RiskClassKey {
  if (decision === "MANOEUVRE") return "manoeuvre";
  if (stabilityStatus !== "FIRM") return "review";
  if (riskTier === "ELEVATED" || riskTier === "HIGH") return "watch";
  return "safe";
}

export function formatDecisionLabel(decision: DecisionType, compact = false): string {
  if (decision === "MANOEUVRE") {
    return "MANOEUVRE";
  }
  return compact ? "NO MANOEUV" : "NO MANOEUVRE";
}

export function formatStabilityBadge(status: StabilityStatusType, compact = false): string {
  if (status === "FIRM") return "FIRM";
  if (status === "BORDERLINE") return compact ? "BORDERL." : "BORDERLINE";
  return "FRAGILE";
}

export function getDecisionBadgeClasses(decision: DecisionType): string {
  return decision === "MANOEUVRE"
    ? "bg-red-700/15 text-[#B91C1C] dark:bg-[#E5533D]/20 dark:text-[#F87171]"
    : "bg-teal-700/15 text-[#0F766E] dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]";
}

export function getStabilityBadgeClasses(status: StabilityStatusType, outlined = false): string {
  if (status === "FRAGILE") {
    return outlined
      ? "border-[#B91C1C]/45 bg-red-700/15 text-[#B91C1C] dark:border-[#E5533D]/55 dark:bg-[#E5533D]/15 dark:text-[#F87171]"
      : "bg-red-700/15 text-[#B91C1C] dark:bg-[#E5533D]/20 dark:text-[#F87171]";
  }
  if (status === "BORDERLINE") {
    return outlined
      ? "border-[#B45309]/40 bg-amber-700/15 text-[#B45309] dark:border-[#F2A93B]/50 dark:bg-[#F2A93B]/15 dark:text-[#F2A93B]"
      : "bg-amber-700/15 text-[#B45309] dark:bg-[#F2A93B]/20 dark:text-[#F2A93B]";
  }
  return outlined
    ? "border-[#0F766E]/40 bg-teal-700/15 text-[#0F766E] dark:border-[#2BB3A8]/45 dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]"
    : "bg-teal-700/15 text-[#0F766E] dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]";
}

export function computeConfidenceReadout(
  probability: number,
  threshold: number,
  stabilityPassed: number,
  stabilityStatus?: StabilityStatusType
): ConfidenceReadout {
  const safeThreshold = Math.max(0.001, Math.min(0.99, threshold));
  const separationRatio =
    probability >= safeThreshold
      ? (probability - safeThreshold) / Math.max(0.02, 1.0 - safeThreshold)
      : (safeThreshold - probability) / safeThreshold;
  const stabilityWeight = Math.max(0, Math.min(5, stabilityPassed)) / 5;
  const rawScore = 0.55 * Math.min(1, Math.sqrt(Math.max(0, separationRatio))) + 0.45 * stabilityWeight;
  let percent = Math.round(Math.max(35, Math.min(99, rawScore * 100)));

  let band: "HIGH" | "MEDIUM" | "LOW" =
    percent >= 80 && stabilityPassed >= 4 ? "HIGH" : percent >= 60 ? "MEDIUM" : "LOW";

  if (stabilityStatus === "FRAGILE" || stabilityStatus === "BORDERLINE") {
    if (band === "HIGH") {
      band = "MEDIUM";
      percent = Math.min(percent, 74);
    } else if (band === "MEDIUM") {
      band = "LOW";
      percent = Math.min(percent, 55);
    }
  }

  if (band === "HIGH") {
    return {
      label: "HIGH",
      percent,
      barColorClass: "bg-[#0D9488] dark:bg-[#2BB3A8]",
      textColorClass: "text-[#0F766E] dark:text-[#2BB3A8]",
    };
  }
  if (band === "MEDIUM") {
    return {
      label: "MEDIUM",
      percent,
      barColorClass: "bg-[#D97706] dark:bg-[#F2A93B]",
      textColorClass: "text-[#B45309] dark:text-[#F2A93B]",
    };
  }
  return {
    label: "LOW",
    percent,
    barColorClass: "bg-[#DC2626] dark:bg-[#F87171]",
    textColorClass: "text-[#B91C1C] dark:text-[#F87171]",
  };
}
