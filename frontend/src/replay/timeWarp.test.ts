import { beforeEach, describe, expect, it } from "vitest";
import {
  FREEZE_HOLD_END_SEC,
  FREEZE_HOLD_START_SEC,
  PHASE_C_TOTAL_SECONDS,
  isInFreezeHold,
  toPlaySeconds,
  toTDays,
} from "./timeWarp";
import { useReplayStore } from "./useReplayStore";

describe("replay/timeWarp", () => {
  beforeEach(() => {
    useReplayStore.getState().setSpeed(1);
    useReplayStore.getState().setFreeOrbit(false);
    useReplayStore.getState().setBody("earth");
    useReplayStore.getState().setPlaying(false);
    useReplayStore.getState().resetReplay();
  });

  it("matches exact piecewise Phase C landmarks and freeze hold bounds", () => {
    expect(PHASE_C_TOTAL_SECONDS).toBe(17);
    expect(FREEZE_HOLD_START_SEC).toBe(15);
    expect(FREEZE_HOLD_END_SEC).toBe(17);

    // 0..10s: 7.0 -> 2.5 at 0.45 d/s
    expect(toTDays(0)).toBeCloseTo(7.0, 12);
    expect(toTDays(5)).toBeCloseTo(4.75, 12);
    expect(toTDays(10)).toBeCloseTo(2.5, 12);

    // 10..15s: 2.5 -> 2.0 at 0.10 d/s
    expect(toTDays(12.5)).toBeCloseTo(2.25, 12);
    expect(toTDays(15)).toBeCloseTo(2.0, 12);

    // 15..17s: 2.0s hold at tDays = 2.0
    expect(toTDays(16)).toBeCloseTo(2.0, 12);
    expect(toTDays(17)).toBeCloseTo(2.0, 12);

    // Out of bounds clamping and non-finite guards
    expect(toTDays(-2)).toBe(7.0);
    expect(toTDays(25)).toBe(2.0);
    expect(toTDays(Number.NaN)).toBe(7.0);

    expect(isInFreezeHold(14.99)).toBe(false);
    expect(isInFreezeHold(15)).toBe(true);
    expect(isInFreezeHold(16)).toBe(true);
    expect(isInFreezeHold(17)).toBe(true);
    expect(isInFreezeHold(17.1)).toBe(false);
    expect(isInFreezeHold(Number.NaN)).toBe(false);
  });

  it("is monotonically non-increasing on [0..17] and round-trips cleanly across [2..7]", () => {
    let prevT = toTDays(0);
    for (let s = 0.05; s <= PHASE_C_TOTAL_SECONDS; s += 0.05) {
      const nextT = toTDays(s);
      expect(nextT).toBeLessThanOrEqual(prevT);
      if (s <= FREEZE_HOLD_START_SEC) {
        expect(nextT).toBeLessThan(prevT);
        expect(toPlaySeconds(nextT)).toBeCloseTo(s, 10);
      }
      prevT = nextT;
    }

    // Round-trip inverse for every tDays in [2, 7]
    for (let t = 2.0; t <= 7.0 + 1e-9; t += 0.05) {
      const clampedT = Math.min(7.0, t);
      const s = toPlaySeconds(clampedT);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(FREEZE_HOLD_START_SEC);
      expect(toTDays(s)).toBeCloseTo(clampedT, 10);
    }

    expect(toPlaySeconds(7.0)).toBeCloseTo(0, 12);
    expect(toPlaySeconds(2.5)).toBeCloseTo(10, 12);
    expect(toPlaySeconds(2.0)).toBeCloseTo(15, 12);
    expect(toPlaySeconds(9.0)).toBe(0);
    expect(toPlaySeconds(1.0)).toBe(15);
  });

  it("syncs useReplayStore clock, setTDays, body alias, and equality guards", () => {
    const store = useReplayStore.getState();
    expect(store.startDays).toBe(7.0);
    expect(store.tDays).toBe(7.0);
    expect(store.playSeconds).toBe(0);
    expect(store.body).toBe("earth");
    expect(store.celestialBody).toBe("earth");

    store.setBody("moon");
    expect(useReplayStore.getState().body).toBe("moon");
    expect(useReplayStore.getState().celestialBody).toBe("moon");
    store.toggleCelestialBody();
    expect(useReplayStore.getState().body).toBe("earth");
    expect(useReplayStore.getState().celestialBody).toBe("earth");

    // stepClock ignored when paused
    store.stepClock(5);
    expect(useReplayStore.getState().playSeconds).toBe(0);

    // stepClock advances through fast/slow/freeze segments and clamps at 17
    store.setPlaying(true);
    store.setSpeed(2);
    store.stepClock(5); // +10s
    expect(useReplayStore.getState().playSeconds).toBeCloseTo(10, 10);
    expect(useReplayStore.getState().tDays).toBeCloseTo(2.5, 10);
    expect(useReplayStore.getState().freezeHoldActive).toBe(false);

    store.stepClock(2.5); // +5s -> 15s (enters freeze hold)
    expect(useReplayStore.getState().playSeconds).toBeCloseTo(15, 10);
    expect(useReplayStore.getState().tDays).toBeCloseTo(2.0, 10);
    expect(useReplayStore.getState().freezeHoldActive).toBe(true);
    expect(useReplayStore.getState().playing).toBe(true);

    store.stepClock(5); // clamps at 17 and pauses
    expect(useReplayStore.getState().playSeconds).toBe(17);
    expect(useReplayStore.getState().tDays).toBe(2.0);
    expect(useReplayStore.getState().freezeHoldActive).toBe(true);
    expect(useReplayStore.getState().playing).toBe(false);

    // setTDays syncs playSeconds consistently
    store.setTDays(4.75);
    expect(useReplayStore.getState().tDays).toBeCloseTo(4.75, 10);
    expect(useReplayStore.getState().playSeconds).toBeCloseTo(5.0, 10);
    expect(useReplayStore.getState().freezeHoldActive).toBe(false);

    // Equality guards avoid redundant setState emissions
    let notifications = 0;
    const unsub = useReplayStore.subscribe(() => {
      notifications += 1;
    });
    useReplayStore.getState().setLiveReadout(0.385, -11.27, 5);
    useReplayStore.getState().setLiveReadout(0.385, -11.27, 5);
    useReplayStore.getState().setShotAndCaption("freeze", "T-48 h: data frozen. The model decides.");
    useReplayStore.getState().setShotAndCaption("freeze", "T-48 h: data frozen. The model decides.");
    unsub();
    expect(notifications).toBe(2);
  });
});
