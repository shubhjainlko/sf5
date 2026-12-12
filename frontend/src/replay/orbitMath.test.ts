import { describe, expect, it } from "vitest";
import { MOCK_REPLAY_BUNDLES } from "../mock/replay";
import {
  compressDistance,
  decompressDistance,
  heroDebrisOrbitPosition,
  orbitPosition,
  thetaOfTDays,
} from "./orbitMath";
import { SCENE_CONFIG } from "./sceneConfig";
import type { ReplayCDM } from "./types";

function distance3(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function norm3(v: readonly [number, number, number]): number {
  return Math.hypot(v[0], v[1], v[2]);
}

describe("replay/orbitMath", () => {
  it("thetaOfTDays completes 3 full revolutions from T-7 to T-0 monotonically", () => {
    expect(thetaOfTDays(7)).toBeCloseTo(0, 12);
    expect(thetaOfTDays(7, 1.25)).toBeCloseTo(1.25, 12);
    expect(thetaOfTDays(0)).toBeCloseTo(Math.PI * 2 * SCENE_CONFIG.TOTAL_REVOLUTIONS, 12);

    let prev = thetaOfTDays(7);
    for (let t = 6.9; t >= 2.0; t -= 0.1) {
      const next = thetaOfTDays(t);
      expect(next).toBeGreaterThan(prev);
      prev = next;
    }
  });

  it("orbitPosition maintains constant radius, orthogonal velocity tangent, and optional zero-alloc tuples", () => {
    const eps = 1e-4;
    for (let t = 7.0; t >= 2.0; t -= 0.25) {
      const state = orbitPosition(t);
      expect(norm3(state.position)).toBeCloseTo(SCENE_CONFIG.ORBIT_RADIUS, 10);

      const dot =
        state.position[0] * state.velocity[0] +
        state.position[1] * state.velocity[1] +
        state.position[2] * state.velocity[2];
      expect(dot).toBeCloseTo(0, 9);

      // Finite difference along forward motion (-tDays direction) aligns with velocity
      const ahead = orbitPosition(t - eps);
      const behind = orbitPosition(t + eps);
      const fdX = (ahead.position[0] - behind.position[0]) / (2 * eps);
      const fdY = (ahead.position[1] - behind.position[1]) / (2 * eps);
      const fdZ = (ahead.position[2] - behind.position[2]) / (2 * eps);
      expect(state.velocity[0]).toBeCloseTo(fdX, 4);
      expect(state.velocity[1]).toBeCloseTo(fdY, 4);
      expect(state.velocity[2]).toBeCloseTo(fdZ, 4);
    }

    const outPos: [number, number, number] = [0, 0, 0];
    const outVel: [number, number, number] = [0, 0, 0];
    const reused = orbitPosition(4.2, 12, 0.3, 0.5, outPos, outVel);
    expect(reused.position).toBe(outPos);
    expect(reused.velocity).toBe(outVel);
    expect(norm3(outPos)).toBeCloseTo(12, 10);
  });

  it("compressDistance has exact odd symmetry and invertibility with decompressDistance", () => {
    expect(compressDistance(0)).toBe(0);
    expect(decompressDistance(0)).toBe(0);

    const samples = [0.001, 0.15, 0.385, 1.965, 5, 25, 120, 1500];
    for (const d of samples) {
      const pos = compressDistance(d);
      const neg = compressDistance(-d);
      expect(neg).toBeCloseTo(-pos, 12);
      expect(pos).toBeGreaterThan(0);

      expect(decompressDistance(pos)).toBeCloseTo(d, 9);
      expect(decompressDistance(neg)).toBeCloseTo(-d, 9);

      // Custom parameters k, d0
      const customU = compressDistance(d, 2.5, 4.0);
      expect(decompressDistance(customU, 2.5, 4.0)).toBeCloseTo(d, 9);
    }

    // Monotonically strictly increasing
    let prevU = compressDistance(-100);
    for (let d = -90; d <= 100; d += 10) {
      const u = compressDistance(d);
      expect(u).toBeGreaterThan(prevU);
      prevU = u;
    }
  });

  it("heroDebrisOrbitPosition is deterministic, reuses outPos, enters outside orbit, and closes smoothly to T-2.0", () => {
    const bundle = MOCK_REPLAY_BUNDLES.rising_threat;
    const firstCdm = bundle.cdms[0] ?? null;
    const lastPreCdm = bundle.cdms[bundle.cdms.length - 1] ?? null;

    const a = heroDebrisOrbitPosition(firstCdm, 6.2, bundle.event_id);
    const b = heroDebrisOrbitPosition(firstCdm, 6.2, bundle.event_id);
    expect(a).toEqual(b);

    const nullA = heroDebrisOrbitPosition(null, 6.8, bundle.event_id);
    const nullB = heroDebrisOrbitPosition(null, 6.8, bundle.event_id);
    expect(nullA).toEqual(nullB);
    expect(norm3(nullA)).toBeGreaterThan(SCENE_CONFIG.ORBIT_RADIUS + 3);

    const outTuple: [number, number, number] = [0, 0, 0];
    const ret = heroDebrisOrbitPosition(lastPreCdm, 2.0, bundle.event_id, outTuple);
    expect(ret).toBe(outTuple);

    // Enters far outside orbit at T-7..T-5 and closes steadily toward near-orbit gap by T-2.0
    const sat7 = orbitPosition(7.0).position;
    const sat5 = orbitPosition(5.0).position;
    const sat2 = orbitPosition(2.0).position;
    const deb7 = heroDebrisOrbitPosition(null, 7.0, bundle.event_id);
    const deb5 = heroDebrisOrbitPosition(firstCdm, 5.0, bundle.event_id);
    const deb2 = heroDebrisOrbitPosition(lastPreCdm, 2.0, bundle.event_id);

    expect(norm3(deb7)).toBeGreaterThan(SCENE_CONFIG.ORBIT_RADIUS + 4);
    expect(norm3(deb5)).toBeGreaterThan(SCENE_CONFIG.ORBIT_RADIUS + 3);

    const gap7 = distance3(deb7, sat7);
    const gap5 = distance3(deb5, sat5);
    const gap2 = distance3(deb2, sat2);
    expect(gap7).toBeGreaterThan(gap5);
    expect(gap5).toBeGreaterThan(gap2);
    expect(gap2).toBeLessThan(4.5);

    // Bounded step continuity across [7.0 -> 2.0] including real CDM arrival transitions
    const sortedCdms = [...bundle.cdms].sort((x, y) => y.time_to_tca - x.time_to_tca);
    const activeCdmAt = (t: number): ReplayCDM | null => {
      let current: ReplayCDM | null = null;
      for (const c of sortedCdms) {
        if (c.time_to_tca >= t - 1e-6) {
          current = c;
        }
      }
      return current;
    };

    const toRtn = (
      t: number,
      pos: readonly [number, number, number]
    ): [number, number, number] => {
      const sat = orbitPosition(t);
      const rMag = norm3(sat.position) || 1;
      const eR: [number, number, number] = [
        sat.position[0] / rMag,
        sat.position[1] / rMag,
        sat.position[2] / rMag,
      ];
      const vMag = norm3(sat.velocity) || 1;
      const eT: [number, number, number] = [
        sat.velocity[0] / vMag,
        sat.velocity[1] / vMag,
        sat.velocity[2] / vMag,
      ];
      const eN: [number, number, number] = [
        eR[1] * eT[2] - eR[2] * eT[1],
        eR[2] * eT[0] - eR[0] * eT[2],
        eR[0] * eT[1] - eR[1] * eT[0],
      ];
      const dx = pos[0] - sat.position[0];
      const dy = pos[1] - sat.position[1];
      const dz = pos[2] - sat.position[2];
      return [
        dx * eR[0] + dy * eR[1] + dz * eR[2],
        dx * eT[0] + dy * eT[1] + dz * eT[2],
        dx * eN[0] + dy * eN[1] + dz * eN[2],
      ];
    };

    let prevPos = heroDebrisOrbitPosition(activeCdmAt(7.0), 7.0, bundle.event_id);
    let prevRtn = toRtn(7.0, prevPos);
    for (let t = 6.95; t >= 2.0; t -= 0.05) {
      const nextPos = heroDebrisOrbitPosition(activeCdmAt(t), t, bundle.event_id);
      const nextRtn = toRtn(t, nextPos);
      const worldStep = distance3(prevPos, nextPos);
      const rtnStep = distance3(prevRtn, nextRtn);
      expect(Number.isFinite(worldStep)).toBe(true);
      expect(worldStep).toBeLessThan(3.5);
      expect(rtnStep).toBeLessThan(0.45);
      expect(norm3(nextPos)).toBeGreaterThan(SCENE_CONFIG.PLANET_RADIUS + 1.5);
      prevPos = nextPos;
      prevRtn = nextRtn;
    }

    // Responds to CDM miss distance separation (rising_threat 385m < harmless_pass 1965m)
    const harmless = MOCK_REPLAY_BUNDLES.harmless_pass;
    const harmlessLast = harmless.cdms[harmless.cdms.length - 1] ?? null;
    const harmlessDeb2 = heroDebrisOrbitPosition(harmlessLast, 2.0, harmless.event_id);
    expect(distance3(harmlessDeb2, sat2)).toBeGreaterThan(gap2);
  });
});
