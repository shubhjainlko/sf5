import { describe, expect, it } from "vitest";
import { MOCK_REPLAY_BUNDLES } from "../mock/replay";
import {
  ENCOUNTER_VIEW_RADIUS,
  applyBurn,
  combineSigmas,
  computeAutoScale,
  computeScaleBarSpec,
  estimateIllustrativeDeltaV,
  extractTcaRelPosMeters,
  riskToColorHex,
  rtnToScene,
  secondaryPositionAtTau,
} from "./encounterMath";
import { SCENE_CONFIG } from "./sceneConfig";
import type { ReplayCDM } from "./types";

function makeSyntheticCdm(overrides: Partial<ReplayCDM>): ReplayCDM {
  return {
    time_to_tca: 2.0,
    risk_log10: -5.5,
    miss_distance: 400,
    relative_speed: 12000,
    rel_pos: [300, 200, 173.205],
    rel_vel: [500, 11800, 2100],
    sigma_primary: [20, 250, 35],
    sigma_secondary: [15, 180, 25],
    mahalanobis_distance: 3.1,
    max_risk_estimate: -5.0,
    ...overrides,
  };
}

describe("replay/encounterMath", () => {
  it("maps RTN [R, T, N] to LVLH scene [X=R, Y=N, Z=T] with optional zero-alloc out", () => {
    const mapped = rtnToScene([12, 340, -56]);
    expect(mapped).toEqual([12, -56, 340]);

    const buf: [number, number, number] = [1, 2, 3];
    const reused = rtnToScene(buf, buf);
    expect(reused).toBe(buf);
    expect(buf).toEqual([1, 3, 2]);
  });

  it("combines primary and secondary diagonal sigmas via quadrature", () => {
    const out: [number, number, number] = [0, 0, 0];
    const combined = combineSigmas([3, 40, 6], [4, 30, 8], out);
    expect(combined).toBe(out);
    expect(combined[0]).toBeCloseTo(5, 10);
    expect(combined[1]).toBeCloseTo(50, 10);
    expect(combined[2]).toBeCloseTo(10, 10);
  });

  it("extracts TCA relPos verbatim when close to miss_distance and strips velocity lead otherwise", () => {
    const exact = makeSyntheticCdm({
      miss_distance: 500,
      rel_pos: [300, 0, 400],
      rel_vel: [0, 12000, 0],
    });
    const outExact: [number, number, number] = [0, 0, 0];
    const resExact = extractTcaRelPosMeters(exact, outExact);
    expect(resExact).toBe(outExact);
    expect(resExact).toEqual([300, 0, 400]);

    // Real mock CDM includes time_to_tca * 900 along-velocity lead
    const rising = MOCK_REPLAY_BUNDLES.rising_threat;
    const cdm = rising.cdms[rising.cdms.length - 1];
    expect(cdm).toBeDefined();
    if (!cdm) return;
    const tcaVec = extractTcaRelPosMeters(cdm);
    const mag = Math.hypot(tcaVec[0], tcaVec[1], tcaVec[2]);
    expect(mag).toBeCloseTo(cdm.miss_distance, 6);

    // Stripped vector is orthogonal to rel_vel
    const dot =
      tcaVec[0] * cdm.rel_vel[0] +
      tcaVec[1] * cdm.rel_vel[1] +
      tcaVec[2] * cdm.rel_vel[2];
    const vMag = Math.hypot(cdm.rel_vel[0], cdm.rel_vel[1], cdm.rel_vel[2]);
    expect(Math.abs(dot) / (mag * vMag)).toBeLessThan(1e-6);
  });

  it("computes secondaryPositionAtTau linearly with p(0) === relPos", () => {
    const relPos: [number, number, number] = [150, -300, 80];
    const relVel: [number, number, number] = [10, 11000, -40];
    const out: [number, number, number] = [0, 0, 0];
    const atZero = secondaryPositionAtTau(relPos, relVel, 0, out);
    expect(atZero).toBe(out);
    expect(atZero).toEqual(relPos);

    const atMinusTwo = secondaryPositionAtTau(relPos, relVel, -2);
    const atPlusTwo = secondaryPositionAtTau(relPos, relVel, 2);
    expect(atMinusTwo).toEqual([130, -22300, 160]);
    expect(atPlusTwo).toEqual([170, 21700, 0]);
  });

  it("applyBurn shifts primary perpendicular to relVel away from relPosKm and strictly increases miss distance", () => {
    const relPosKm: [number, number, number] = [0.25, 0.12, 0.27];
    const relVel: [number, number, number] = [1.2, 13.8, -0.9];

    const zeroBurn = applyBurn(relPosKm, relVel, 0);
    expect(zeroBurn.primaryOffsetKm).toEqual([0, 0, 0]);
    expect(zeroBurn.newRelPosKm).toEqual(relPosKm);
    expect(zeroBurn.missAfterKm).toBe(zeroBurn.missBeforeKm);

    const activeBurn = applyBurn(relPosKm, relVel, 0.45);
    expect(activeBurn.missAfterKm).toBeGreaterThan(activeBurn.missBeforeKm);
    const offsetMag = Math.hypot(
      activeBurn.primaryOffsetKm[0],
      activeBurn.primaryOffsetKm[1],
      activeBurn.primaryOffsetKm[2]
    );
    expect(offsetMag).toBeCloseTo(0.45, 10);

    // Strictly perpendicular to relVel
    const dotVel =
      activeBurn.primaryOffsetKm[0] * relVel[0] +
      activeBurn.primaryOffsetKm[1] * relVel[1] +
      activeBurn.primaryOffsetKm[2] * relVel[2];
    expect(dotVel).toBeCloseTo(0, 9);

    // Primary shifts away from secondary (negative dot with relPosKm)
    const dotPos =
      activeBurn.primaryOffsetKm[0] * relPosKm[0] +
      activeBurn.primaryOffsetKm[1] * relPosKm[1] +
      activeBurn.primaryOffsetKm[2] * relPosKm[2];
    expect(dotPos).toBeLessThan(0);

    // Delta-v estimate
    expect(estimateIllustrativeDeltaV(0, zeroBurn.missBeforeKm)).toEqual({
      deltaVms: 0,
      fuelPercent: 0,
    });
    const dvSmall = estimateIllustrativeDeltaV(0.25, activeBurn.missBeforeKm);
    const dvLarge = estimateIllustrativeDeltaV(0.65, activeBurn.missBeforeKm);
    expect(dvSmall.deltaVms).toBeGreaterThan(0);
    expect(dvLarge.deltaVms).toBeGreaterThan(dvSmall.deltaVms);
    expect(dvLarge.fuelPercent).toBeGreaterThan(dvSmall.fuelPercent);
  });

  it("computeAutoScale keeps tiny (~1m), huge (~50km sigma), and large miss inside ENCOUNTER_VIEW_RADIUS", () => {
    const tiny = [
      makeSyntheticCdm({
        miss_distance: 1.0,
        rel_pos: [0.8, 0.4, 0.44],
        sigma_primary: [0.2, 0.35, 0.2],
        sigma_secondary: [0.15, 0.3, 0.15],
      }),
    ];
    const tinyScale = computeAutoScale(tiny, 1.2);
    expect(tinyScale).toBeGreaterThan(1);
    expect(1.2 * tinyScale).toBeLessThanOrEqual(ENCOUNTER_VIEW_RADIUS);

    const hugeSigma = [
      makeSyntheticCdm({
        miss_distance: 500,
        rel_pos: [300, 400, 0],
        sigma_primary: [50000, 50000, 50000],
        sigma_secondary: [50000, 50000, 50000],
      }),
    ];
    const hugeScale = computeAutoScale(hugeSigma);
    const sigRel = combineSigmas([50000, 50000, 50000], [50000, 50000, 50000]);
    expect(3 * sigRel[0] * hugeScale).toBeLessThanOrEqual(ENCOUNTER_VIEW_RADIUS);

    const largeMiss = [
      makeSyntheticCdm({
        miss_distance: 28000,
        rel_pos: [28000, 0, 0],
        sigma_primary: [30, 300, 40],
        sigma_secondary: [25, 250, 30],
      }),
    ];
    const largeScale = computeAutoScale(largeMiss);
    expect(28000 * largeScale).toBeLessThanOrEqual(ENCOUNTER_VIEW_RADIUS);

    // Scale bar produces clean 1/2/5 * 10^k metric steps
    const barTiny = computeScaleBarSpec(tinyScale);
    expect(barTiny.meters).toBeLessThanOrEqual(2);
    expect(barTiny.label.endsWith("m")).toBe(true);
    expect(barTiny.widthPx).toBeGreaterThanOrEqual(24);

    const barHuge = computeScaleBarSpec(hugeScale);
    expect(barHuge.meters).toBeGreaterThanOrEqual(10000);
    expect(barHuge.label.endsWith("km")).toBe(true);

    const barLarge = computeScaleBarSpec(largeScale);
    expect(barLarge.meters).toBeGreaterThanOrEqual(1000);
    expect(barLarge.label.endsWith("km")).toBe(true);
  });

  it("riskToColorHex maps thresholds <-7, -7..-6, >=-6 to teal, amber, red", () => {
    expect(riskToColorHex(-12)).toBe(SCENE_CONFIG.COLORS.teal);
    expect(riskToColorHex(-7.01)).toBe(SCENE_CONFIG.COLORS.teal);
    expect(riskToColorHex(-7.0)).toBe(SCENE_CONFIG.COLORS.amber);
    expect(riskToColorHex(-6.5)).toBe(SCENE_CONFIG.COLORS.amber);
    expect(riskToColorHex(-6.0)).toBe(SCENE_CONFIG.COLORS.red);
    expect(riskToColorHex(-4.2)).toBe(SCENE_CONFIG.COLORS.red);
  });
});
