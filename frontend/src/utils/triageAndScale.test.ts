import { describe, expect, it } from "vitest";
import { computeAdaptiveRateScale, formatRatePercentLabel } from "./chartScale";
import {
  deduplicateAuditEntries,
  formatShortTimestamp,
  validateOperatorRationale,
  verifyAuditHashShape,
} from "./audit";
import {
  computeEventUrgency,
  formatTcaCountdown,
  isBulkSafeEligible,
  sortQueueEvents,
} from "./triage";
import type { AuditLogEntry, EventSummary } from "../types/api";

describe("chartScale utilities", () => {
  it("adapts X bounds tightly to low burn rates instead of wasting 25%+ blank space", () => {
    const scale = computeAdaptiveRateScale([0.0075, 0.0211, 0.0384, 0.0915], {
      minUpper: 0.04,
      headroom: 1.15,
      tickCount: 5,
    });
    expect(scale.max).toBeLessThanOrEqual(0.15);
    expect(scale.max).toBeGreaterThanOrEqual(0.0915);
    expect(scale.ticks[0]).toBe(0);
    expect(formatRatePercentLabel(0.03)).toBe("3%");
    expect(formatRatePercentLabel(0.005)).toBe("0.5%");
  });
});

describe("audit trail helpers", () => {
  it("collapses repeated PENDING assessments per event while keeping every operator action", () => {
    const makeEntry = (overrides: Partial<AuditLogEntry>): AuditLogEntry => ({
      id: 1,
      event_id: "11953",
      action: "PENDING",
      recommended_decision: "MANOEUVRE",
      final_decision: "MANOEUVRE",
      manoeuvre_probability: 0.78,
      predicted_final_log10_risk: -5.2,
      decision_threshold: 0.0476,
      cost_ratio: 20,
      model_version: "og-phase4c-6bcce1e51daf-48h",
      data_hash: "a".repeat(64),
      operator_note: "Pending operator sign-off.",
      created_at: "2026-12-13T00:00:00Z",
      ...overrides,
    });

    const entries: AuditLogEntry[] = [
      makeEntry({ id: 101, event_id: "11953", created_at: "2026-12-13T00:01:00Z" }),
      makeEntry({ id: 102, event_id: "11953", created_at: "2026-12-13T00:02:00Z" }),
      makeEntry({ id: 103, event_id: "11953", created_at: "2026-12-13T00:03:00Z" }),
      makeEntry({
        id: 104,
        event_id: "6124",
        action: "APPROVE",
        recommended_decision: "SAFE",
        final_decision: "SAFE",
        operator_note: "Confirmed wide miss separation and nominal covariance.",
        created_at: "2026-12-13T00:04:00Z",
      }),
    ];

    const grouped = deduplicateAuditEntries(entries);
    expect(grouped.rawPendingCount).toBe(3);
    expect(grouped.completed).toHaveLength(1);
    expect(grouped.pendingGrouped).toHaveLength(1);
    expect(grouped.pendingGrouped[0]?.id).toBe(103);
    expect(grouped.pendingGrouped[0]?.repeat_count).toBe(3);
  });

  it("enforces substantive rationale >= 5 chars and rejects placeholder text", () => {
    expect(validateOperatorRationale("").valid).toBe(false);
    expect(validateOperatorRationale("ok").valid).toBe(false);
    expect(validateOperatorRationale("Pending operator sign-off.").valid).toBe(false);
    expect(validateOperatorRationale("Trajectory climbing past -6; burn prudent.").valid).toBe(true);
  });

  it("shortens ISO timestamps cleanly and validates 64-hex SHA-256 digests", async () => {
    const formatted = formatShortTimestamp("2026-12-12T20:01:02.123456+00:00");
    expect(formatted.absoluteUtc).toBe("2026-12-12 20:01:02 UTC");

    const ok = await verifyAuditHashShape("f".repeat(64));
    expect(ok.validFormat).toBe(true);
    const bad = await verifyAuditHashShape("sha256:short");
    expect(bad.validFormat).toBe(false);
  });
});

describe("triage queue sorting and bulk guardrails", () => {
  const sample: EventSummary[] = [
    {
      event_id: "SAFE-FIRM",
      cdm_count: 10,
      latest_time_to_tca: 4.5,
      last_risk: -11,
      max_risk: -10.5,
      last_miss_distance: 4500,
      manoeuvre_probability: 0.01,
      predicted_final_log10_risk: -12,
      decision: "SAFE",
      risk_tier: "NOMINAL",
      stability_status: "FIRM",
      stability_score: 1,
      stability_passed: 5,
      actual_final_risk: null,
    },
    {
      event_id: "FRAGILE-SAFE",
      cdm_count: 3,
      latest_time_to_tca: 2.1,
      last_risk: -6.3,
      max_risk: -6.1,
      last_miss_distance: 420,
      manoeuvre_probability: 0.04,
      predicted_final_log10_risk: -6.2,
      decision: "SAFE",
      risk_tier: "ELEVATED",
      stability_status: "FRAGILE",
      stability_score: 0.4,
      stability_passed: 2,
      actual_final_risk: null,
    },
    {
      event_id: "HIGH-URGENT",
      cdm_count: 16,
      latest_time_to_tca: 2.02,
      last_risk: -4.4,
      max_risk: -4.2,
      last_miss_distance: 210,
      manoeuvre_probability: 0.88,
      predicted_final_log10_risk: -4.5,
      decision: "MANOEUVRE",
      risk_tier: "HIGH",
      stability_status: "FIRM",
      stability_score: 1,
      stability_passed: 5,
      actual_final_risk: null,
    },
  ];

  it("restricts bulk safe approval strictly to SAFE + FIRM items", () => {
    expect(isBulkSafeEligible(sample[0]!)).toBe(true);
    expect(isBulkSafeEligible(sample[1]!)).toBe(false);
    expect(isBulkSafeEligible(sample[2]!)).toBe(false);
  });

  it("sorts by urgency (risk / TCA) and formats critical countdowns", () => {
    const sorted = sortQueueEvents(sample, "urgency");
    expect(sorted[0]?.event_id).toBe("HIGH-URGENT");
    expect(computeEventUrgency(sample[2]!)).toBeGreaterThan(computeEventUrgency(sample[0]!));
    expect(formatTcaCountdown(2.02).urgency).toBe("critical");
    expect(formatTcaCountdown(4.5).urgency).toBe("nominal");
  });
});
