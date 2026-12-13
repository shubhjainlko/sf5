import type { EventSummary } from "../types/api";

export type TriageSortKey = "urgency" | "priority" | "probability" | "tca" | "stability";
export type SavedTriagePreset = "all" | "urgent_review" | "alerts" | "safe_firm";

const STABILITY_RANK: Record<EventSummary["stability_status"], number> = {
  FRAGILE: 3,
  BORDERLINE: 2,
  FIRM: 1,
};

/**
 * Prioritize queue rows by risk probability weighted by shrinking time to TCA.
 */
export function computeEventUrgency(ev: EventSummary): number {
  const safeTcaDays = Math.max(0.5, ev.latest_time_to_tca);
  const instabilityBoost = ev.stability_status === "FRAGILE" ? 1.25 : ev.stability_status === "BORDERLINE" ? 1.1 : 1.0;
  return ev.manoeuvre_probability * (10 / safeTcaDays) * instabilityBoost;
}

export function sortQueueEvents(
  events: ReadonlyArray<EventSummary>,
  sortBy: TriageSortKey
): EventSummary[] {
  const list = [...events];
  list.sort((a, b) => {
    if (sortBy === "priority") {
      const ra = a.priority_rank ?? Number.MAX_SAFE_INTEGER;
      const rb = b.priority_rank ?? Number.MAX_SAFE_INTEGER;
      return ra !== rb ? ra - rb : b.manoeuvre_probability - a.manoeuvre_probability;
    }
    if (sortBy === "probability") {
      return b.manoeuvre_probability - a.manoeuvre_probability;
    }
    if (sortBy === "tca") {
      return a.latest_time_to_tca - b.latest_time_to_tca;
    }
    if (sortBy === "stability") {
      const rankDiff = STABILITY_RANK[b.stability_status] - STABILITY_RANK[a.stability_status];
      return rankDiff !== 0 ? rankDiff : b.manoeuvre_probability - a.manoeuvre_probability;
    }
    return computeEventUrgency(b) - computeEventUrgency(a);
  });
  return list;
}

/**
 * Only non-manoeuvre events whose perturbation stability held cleanly are
 * permitted for batch operator sign-off.
 */
export function isBulkSafeEligible(ev: EventSummary): boolean {
  return ev.stability_evaluated !== false && ev.decision === "SAFE" && ev.stability_status === "FIRM";
}

export function formatTcaCountdown(daysToTca: number): {
  label: string;
  urgency: "critical" | "warning" | "nominal";
} {
  const safeDays = Math.max(0, daysToTca);
  const hours = safeDays * 24;
  const label = hours < 72 ? `T-${hours.toFixed(0)}h` : `T-${safeDays.toFixed(1)}d`;
  if (safeDays <= 2.15) {
    return { label, urgency: "critical" };
  }
  if (safeDays <= 3.5) {
    return { label, urgency: "warning" };
  }
  return { label, urgency: "nominal" };
}
