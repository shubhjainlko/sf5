import { describe, expect, it } from "vitest";
import { MOCK_EVENT_DETAILS, MOCK_EVENT_SUMMARIES } from "../mocks/sampleEvents";
import {
  buildEncounterTelemetrySnapshot,
  computeAssemblyDockFactor,
  computeCovarianceEllipsoidScale,
  resolveEncounterVisualState,
} from "./orbitalGeometry";

describe("orbitalGeometry", () => {
  it("maps decisions and fragility states into distinct high-contrast visual states", () => {
    const manoeuvre = resolveEncounterVisualState("MANOEUVRE", "FIRM");
    expect(manoeuvre.badgeLabel).toBe("MANOEUVRE");
    expect(manoeuvre.colorHex).toBe("#EF4444");
    expect(manoeuvre.shouldPulse).toBe(true);

    const fragile = resolveEncounterVisualState("SAFE", "FRAGILE");
    expect(fragile.badgeLabel).toBe("REVIEW FLAGGED");
    expect(fragile.colorHex).toBe("#F2A93B");
    expect(fragile.shouldPulse).toBe(false);

    const safe = resolveEncounterVisualState("SAFE", "FIRM");
    expect(safe.badgeLabel).toBe("NO MANOEUVRE");
    expect(safe.colorHex).toBe("#2BB3A8");
    expect(safe.shouldPulse).toBe(false);
  });

  it("bounds covariance ellipsoid radii safely with or without explicit sigmas", () => {
    const detail = MOCK_EVENT_DETAILS["EVT-00042"];
    const cdm = detail?.cdm_history[detail.cdm_history.length - 1] ?? null;

    const withSigmas = computeCovarianceEllipsoidScale({
      missDistanceMeters: 185,
      cdm,
      probability: 0.88,
    });
    expect(withSigmas.rx).toBeGreaterThanOrEqual(0.24);
    expect(withSigmas.rx).toBeLessThanOrEqual(0.74);
    expect(withSigmas.rz).toBeGreaterThanOrEqual(0.28);
    expect(withSigmas.rz).toBeLessThanOrEqual(0.85);

    const withoutSigmas = computeCovarianceEllipsoidScale({
      missDistanceMeters: null,
      cdm: null,
      probability: 0.15,
    });
    expect(withoutSigmas.rx).toBeGreaterThan(0.2);
    expect(withoutSigmas.rz).toBeLessThan(0.9);
  });

  it("returns bounded smooth assembly docking progress in [0, 1]", () => {
    expect(computeAssemblyDockFactor(0)).toBeCloseTo(0, 5);
    expect(computeAssemblyDockFactor(3.5)).toBeCloseTo(1, 5);
    expect(computeAssemblyDockFactor(7.7)).toBeGreaterThan(0);
    expect(computeAssemblyDockFactor(7.7)).toBeLessThan(1);
    expect(computeAssemblyDockFactor(-3)).toBeGreaterThanOrEqual(0);
  });

  it("extracts authentic CDM telemetry without fabricating missing fields", () => {
    const summary = MOCK_EVENT_SUMMARIES[0] ?? null;
    const detail = summary ? MOCK_EVENT_DETAILS[summary.event_id] ?? null : null;
    const snap = buildEncounterTelemetrySnapshot(summary, detail);
    expect(snap).not.toBeNull();
    expect(snap?.eventId).toBe(summary?.event_id);
    expect(snap?.missDistanceMeters).not.toBeNull();
    expect(snap?.relativeSpeedMps).not.toBeNull();
  });
});
