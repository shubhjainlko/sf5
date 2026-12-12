import { describe, expect, it } from "vitest";
import {
  computeBurnDisplacement,
  computeDeltaVMetersPerSec,
  computeTimeWarpRate,
  deriveCameraShot,
  deriveStageFromTime,
  interpolateEncounterState,
  mapSigmaToVisualRadii,
  reconstructRtnVectors,
} from "./geometry";
import { MOCK_REPLAY_BUNDLES } from "../mock/replay";

describe("replay/geometry", () => {
  it("uses explicit CSV RTN vectors verbatim when present", () => {
    const res = reconstructRtnVectors({
      eventId: "EVT-RAW",
      time_to_tca: 3.0,
      miss_distance: 250,
      relative_speed: 12000,
      rel_pos: [120, 450, -30],
      rel_vel: [-12, 11900, 40],
    });
    expect(res.mode).toBe("csv_rtn");
    expect(res.rel_pos).toEqual([120, 450, -30]);
    expect(res.rel_vel).toEqual([-12, 11900, 40]);
  });

  it("reconstructs deterministic orthogonal RTN geometry when columns are absent", () => {
    const a = reconstructRtnVectors({
      eventId: "EVT-09820",
      time_to_tca: 2.265,
      miss_distance: 384.97,
      relative_speed: 14492.24,
    });
    const b = reconstructRtnVectors({
      eventId: "EVT-09820",
      time_to_tca: 2.265,
      miss_distance: 384.97,
      relative_speed: 14492.24,
    });
    expect(a.mode).toBe("reconstructed_from_miss_distance");
    expect(a.rel_pos).toEqual(b.rel_pos);
    expect(a.rel_vel).toEqual(b.rel_vel);
    const speedMag = Math.hypot(a.rel_vel[0], a.rel_vel[1], a.rel_vel[2]);
    expect(speedMag).toBeCloseTo(14492.24, 0);
  });

  it("shrinks ellipsoid visual radii as covariance sigmas tighten", () => {
    const early = mapSigmaToVisualRadii([34, 524, 70]);
    const late = mapSigmaToVisualRadii([10, 145, 22]);
    expect(late[0]).toBeLessThan(early[0]);
    expect(late[1]).toBeLessThan(early[1]);
    expect(late[2]).toBeLessThan(early[2]);
  });

  it("maps time to stages, camera shots, and non-uniform slow-motion near TCA", () => {
    expect(deriveStageFromTime(4.5)).toBe("track");
    expect(deriveStageFromTime(2.0)).toBe("freeze");
    expect(deriveStageFromTime(1.5)).toBe("decide");
    expect(deriveStageFromTime(0.6)).toBe("resolve");

    expect(deriveCameraShot(5.0)).toBe("establishing");
    expect(deriveCameraShot(3.0)).toBe("tracking");
    expect(deriveCameraShot(2.0)).toBe("freeze");
    expect(deriveCameraShot(0.8)).toBe("encounter");
    expect(deriveCameraShot(0.1)).toBe("aftermath");

    expect(computeTimeWarpRate(5.0)).toBeGreaterThan(computeTimeWarpRate(2.0));
    expect(computeTimeWarpRate(2.0)).toBeLessThan(computeTimeWarpRate(1.5));
    expect(computeTimeWarpRate(0.15)).toBeLessThan(computeTimeWarpRate(5.0));
  });

  it("displaces primary satellite after T-48h for approved MANOEUVRE and stays zero for SAFE", () => {
    const beforeFreeze = computeBurnDisplacement(2.5, "MANOEUVRE", 2.0, true, 1.0, false);
    expect(beforeFreeze).toEqual([0, 0, 0]);

    const duringResolve = computeBurnDisplacement(0.5, "MANOEUVRE", 2.0, true, 1.25, false);
    expect(duringResolve[0]).toBeGreaterThan(0.5);

    const noAction = computeBurnDisplacement(0.5, "NO_MANOEUVRE", 2.0, true, 1.25, false);
    expect(noAction).toEqual([0, 0, 0]);

    const heldReview = computeBurnDisplacement(0.5, "MANOEUVRE", 2.0, false, 1.0, true);
    expect(heldReview).toEqual([0, 0, 0]);
  });

  it("interpolates encounter frame cleanly across T-5.5d -> T-0.1d", () => {
    const bundle = MOCK_REPLAY_BUNDLES.rising_threat;
    const early = interpolateEncounterState(bundle, 5.2, {
      burnApproved: true,
      burnSizeScale: 1.0,
      revealedOutcome: false,
    });
    const late = interpolateEncounterState(bundle, 0.3, {
      burnApproved: true,
      burnSizeScale: 1.0,
      revealedOutcome: true,
    });

    expect(early.viewMode).toBe("orbit");
    expect(late.viewMode).toBe("encounter");
    expect(late.burnActive).toBe(true);
    expect(late.currentMissDistanceMeters).toBeLessThan(early.currentMissDistanceMeters);
    expect(late.primaryEllipsoidRadii[1]).toBeLessThan(early.primaryEllipsoidRadii[1]);

    const dv = computeDeltaVMetersPerSec("MANOEUVRE", 1.0, late.currentMissDistanceMeters);
    expect(dv.deltaVms).toBeGreaterThan(0);
    expect(computeDeltaVMetersPerSec("NO_MANOEUVRE", 1.0, 1500)).toEqual({
      deltaVms: 0,
      fuelPercent: 0,
    });
  });
});
