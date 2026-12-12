import { describe, expect, it } from "vitest";
import { MOCK_REPLAY_BUNDLES } from "../mock/replay";
import { heroDebrisOrbitPosition, orbitPosition } from "./orbitMath";
import { SCENE_CONFIG } from "./sceneConfig";
import {
  PHASE_C_SHOTS,
  SHOT_CAPTIONS,
  resolvePhaseCShotId,
  selectCameraShot,
  type CameraShotOutput,
} from "./shots";

function dist3(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

describe("replay/shots", () => {
  it("covers [7, 2] cleanly with 3 unique shots and exact captions", () => {
    expect(PHASE_C_SHOTS.map((s) => s.id)).toEqual(["establishing", "tracking", "freeze"]);
    expect(PHASE_C_SHOTS[0]?.tStart).toBe(7);
    expect(PHASE_C_SHOTS[0]?.tEnd).toBe(5);
    expect(PHASE_C_SHOTS[1]?.tStart).toBe(5);
    expect(PHASE_C_SHOTS[1]?.tEnd).toBe(2.5);
    expect(PHASE_C_SHOTS[2]?.tStart).toBe(2.5);
    expect(PHASE_C_SHOTS[2]?.tEnd).toBe(2);

    expect(resolvePhaseCShotId(7.0, false)).toBe("establishing");
    expect(resolvePhaseCShotId(5.01, false)).toBe("establishing");
    expect(resolvePhaseCShotId(5.0, false)).toBe("tracking");
    expect(resolvePhaseCShotId(3.5, false)).toBe("tracking");
    expect(resolvePhaseCShotId(2.51, false)).toBe("tracking");
    expect(resolvePhaseCShotId(2.5, false)).toBe("freeze");
    expect(resolvePhaseCShotId(2.0, false)).toBe("freeze");
    expect(resolvePhaseCShotId(2.0, true)).toBe("freeze");

    const sat = orbitPosition(6.0);
    const debris = heroDebrisOrbitPosition(null, 6.0, "EVT-09820");
    const est = selectCameraShot(6.0, false, {
      satPos: sat.position,
      satVel: sat.velocity,
      debrisPos: debris,
    });
    expect(est.id).toBe("establishing");
    expect(est.caption).toBe(SHOT_CAPTIONS.establishing);
    expect(est.desaturate).toBe(0);

    const trk = selectCameraShot(3.5, false, {
      satPos: sat.position,
      satVel: sat.velocity,
      debrisPos: debris,
    });
    expect(trk.id).toBe("tracking");
    expect(trk.caption).toBe(SHOT_CAPTIONS.tracking);
    expect(trk.desaturate).toBe(0);

    const frz = selectCameraShot(2.0, true, {
      satPos: sat.position,
      satVel: sat.velocity,
      debrisPos: debris,
    });
    expect(frz.id).toBe("freeze");
    expect(frz.caption).toBe(SHOT_CAPTIONS.freeze);
    expect(frz.desaturate).toBeCloseTo(0.45, 10);
  });

  it("maintains smooth boundary easing, planet clearance, and zero-alloc buffers across [7, 2]", () => {
    const bundle = MOCK_REPLAY_BUNDLES.rising_threat;
    const firstCdm = bundle.cdms[0] ?? null;

    let prevPos: [number, number, number] | null = null;
    let prevLook: [number, number, number] | null = null;
    let prevFov: number | null = null;
    let prevDesat: number | null = null;

    for (let t = 7.0; t >= 2.0 - 1e-9; t -= 0.025) {
      const clampedT = Math.max(2.0, t);
      const sat = orbitPosition(clampedT);
      const debris = heroDebrisOrbitPosition(firstCdm, clampedT, bundle.event_id);
      const shot = selectCameraShot(clampedT, false, {
        satPos: sat.position,
        satVel: sat.velocity,
        debrisPos: debris,
      });

      // Camera stays safely outside planet across all shots
      const camRadius = Math.hypot(shot.position[0], shot.position[1], shot.position[2]);
      expect(camRadius).toBeGreaterThan(SCENE_CONFIG.PLANET_RADIUS + 2);
      expect(shot.desaturate).toBeGreaterThanOrEqual(0);
      expect(shot.desaturate).toBeLessThanOrEqual(0.45);

      if (prevPos && prevLook && prevFov !== null && prevDesat !== null) {
        // Bounded step continuity even across t=5.0 and t=2.5 transitions
        expect(dist3(prevPos, shot.position)).toBeLessThan(2.0);
        expect(dist3(prevLook, shot.lookAt)).toBeLessThan(1.2);
        expect(Math.abs(prevFov - shot.fov)).toBeLessThan(1.0);
        expect(Math.abs(prevDesat - shot.desaturate)).toBeLessThan(0.05);
      }

      prevPos = shot.position;
      prevLook = shot.lookAt;
      prevFov = shot.fov;
      prevDesat = shot.desaturate;
    }

    // Zero-allocation buffer reuse check
    const outPos: [number, number, number] = [0, 0, 0];
    const outLookAt: [number, number, number] = [0, 0, 0];
    const outResult: CameraShotOutput = {
      id: "establishing",
      position: outPos,
      lookAt: outLookAt,
      fov: 42,
      caption: "",
      desaturate: 0,
    };
    const sat = orbitPosition(2.0);
    const debris = heroDebrisOrbitPosition(firstCdm, 2.0, bundle.event_id);
    const res = selectCameraShot(
      2.0,
      true,
      { satPos: sat.position, satVel: sat.velocity, debrisPos: debris },
      outPos,
      outLookAt,
      outResult
    );
    expect(res).toBe(outResult);
    expect(res.position).toBe(outPos);
    expect(res.lookAt).toBe(outLookAt);
    expect(res.desaturate).toBe(0.45);
  });
});
