import { beforeEach, describe, expect, it } from "vitest";
import { MOCK_REPLAY_BUNDLES } from "../mock/replay";
import {
  FREEZE_HOLD_END_SEC,
  FREEZE_HOLD_START_SEC,
  MIN_TDAYS,
  NORMAL_RATE_DAYS_PER_SEC,
  PHASE_C_TOTAL_SECONDS,
  REVIEW_STOP_DAYS,
  TCA_HOLD_END_SEC,
  TCA_HOLD_START_SEC,
  TOTAL_REPLAY_SECONDS,
  isInFreezeHold,
  isInTcaHold,
  tauTimeScale,
  toPlaySeconds,
  toTDays,
} from "./timeWarp";
import {
  REVIEW_HOLD_CAPTION,
  SAFE_PASS_AFTERMATH_CAPTION,
  useReplayStore,
} from "./useReplayStore";
import { ALL_SHOT_CAPTIONS } from "./shots";

describe("replay/timeWarp", () => {
  beforeEach(() => {
    useReplayStore.setState({
      payload: null,
      scene: "rising_threat",
      burnApproved: true,
      didReviewStopForEvent: false,
      reviewHoldActive: false,
      tcaHoldActive: false,
      outcomeLabel: null,
      liveSigmaKm: null,
      cdmPulseAt: null,
    });
    useReplayStore.getState().setSpeed(1);
    useReplayStore.getState().setFreeOrbit(false);
    useReplayStore.getState().setBody("earth");
    useReplayStore.getState().setPlaying(false);
    useReplayStore.getState().resetReplay();
  });

  it("preserves [0..17] Phase C landmarks and extends through Encounter, TCA hold, and Aftermath", () => {
    expect(PHASE_C_TOTAL_SECONDS).toBe(17);
    expect(FREEZE_HOLD_START_SEC).toBe(15);
    expect(FREEZE_HOLD_END_SEC).toBe(17);
    expect(NORMAL_RATE_DAYS_PER_SEC).toBe(0.38);
    expect(MIN_TDAYS).toBe(-0.025);
    expect(REVIEW_STOP_DAYS).toBe(0.85);

    // Phase C: 0..10s -> 7.0..2.5, 10..15s -> 2.5..2.0, 15..17s hold at 2.0
    expect(toTDays(0)).toBeCloseTo(7.0, 12);
    expect(toTDays(5)).toBeCloseTo(4.75, 12);
    expect(toTDays(10)).toBeCloseTo(2.5, 12);
    expect(toTDays(12.5)).toBeCloseTo(2.25, 12);
    expect(toTDays(15)).toBeCloseTo(2.0, 12);
    expect(toTDays(16)).toBeCloseTo(2.0, 12);
    expect(toTDays(17)).toBeCloseTo(2.0, 12);

    // Encounter normal segment: 17..22s -> 2.0..0.1 at 0.38 d/s
    expect(toTDays(22)).toBeCloseTo(0.1, 12);

    // tauTimeScale clamping
    expect(tauTimeScale(0.5)).toBe(1);
    expect(tauTimeScale(0.1)).toBe(1);
    expect(tauTimeScale(0.05)).toBeCloseTo(0.5, 12);
    expect(tauTimeScale(0.002)).toBeCloseTo(0.02, 12);
    expect(tauTimeScale(0)).toBe(0.02);

    // C1 slope continuity at T-0.1d (s = 22)
    const eps = 1e-5;
    const leftSlope = (toTDays(22) - toTDays(22 - eps)) / eps;
    const rightSlope = (toTDays(22 + eps) - toTDays(22)) / eps;
    expect(leftSlope).toBeCloseTo(-NORMAL_RATE_DAYS_PER_SEC, 5);
    expect(rightSlope).toBeCloseTo(-NORMAL_RATE_DAYS_PER_SEC, 4);

    // TCA hold of 0.6s at tau = 0
    expect(TCA_HOLD_END_SEC - TCA_HOLD_START_SEC).toBeCloseTo(0.6, 12);
    expect(toTDays(TCA_HOLD_START_SEC)).toBeCloseTo(0, 12);
    expect(toTDays((TCA_HOLD_START_SEC + TCA_HOLD_END_SEC) / 2)).toBe(0);
    expect(toTDays(TCA_HOLD_END_SEC)).toBe(0);
    expect(TOTAL_REPLAY_SECONDS).toBeGreaterThan(TCA_HOLD_END_SEC);
    expect(toTDays(TOTAL_REPLAY_SECONDS)).toBeCloseTo(MIN_TDAYS, 12);

    // Hold predicates & clamping
    expect(isInFreezeHold(14.99)).toBe(false);
    expect(isInFreezeHold(15)).toBe(true);
    expect(isInFreezeHold(17)).toBe(true);
    expect(isInFreezeHold(17.1)).toBe(false);

    expect(isInTcaHold(TCA_HOLD_START_SEC - 0.01)).toBe(false);
    expect(isInTcaHold(TCA_HOLD_START_SEC)).toBe(true);
    expect(isInTcaHold(TCA_HOLD_END_SEC)).toBe(true);
    expect(isInTcaHold(TCA_HOLD_END_SEC + 0.01)).toBe(false);

    expect(toTDays(-2)).toBe(7.0);
    expect(toTDays(99)).toBe(MIN_TDAYS);
    expect(toTDays(Number.NaN)).toBe(7.0);
  });

  it("is monotonically non-increasing and exact inverse across all non-hold ranges", () => {
    let prevT = toTDays(0);
    for (let s = 0.025; s <= TOTAL_REPLAY_SECONDS; s += 0.025) {
      const nextT = toTDays(s);
      expect(nextT).toBeLessThanOrEqual(prevT);
      const inFreeze = s >= FREEZE_HOLD_START_SEC && s <= FREEZE_HOLD_END_SEC;
      const inTca = s >= TCA_HOLD_START_SEC && s <= TCA_HOLD_END_SEC;
      if (!inFreeze && !inTca) {
        expect(nextT).toBeLessThan(prevT);
        expect(toPlaySeconds(nextT)).toBeCloseTo(s, 9);
      }
      prevT = nextT;
    }

    for (let t = MIN_TDAYS; t <= 7.0 + 1e-9; t += 0.025) {
      const clampedT = Math.min(7.0, t);
      const s = toPlaySeconds(clampedT);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(TOTAL_REPLAY_SECONDS);
      expect(toTDays(s)).toBeCloseTo(clampedT, 9);
    }

    expect(toPlaySeconds(7.0)).toBeCloseTo(0, 12);
    expect(toPlaySeconds(2.5)).toBeCloseTo(10, 12);
    expect(toPlaySeconds(2.0)).toBeCloseTo(15, 12);
    expect(toPlaySeconds(0.1)).toBeCloseTo(22, 12);
    expect(toPlaySeconds(0)).toBeCloseTo(TCA_HOLD_START_SEC, 12);
    expect(toPlaySeconds(MIN_TDAYS)).toBeCloseTo(TOTAL_REPLAY_SECONDS, 12);
  });

  it("runs Phase D store clock through TCA/aftermath, syncs burn & sigma readouts, and pauses fragile events at REVIEW_STOP_DAYS", () => {
    const store = useReplayStore.getState();
    expect(store.startDays).toBe(7.0);
    expect(store.body).toBe("earth");

    store.setBody("moon");
    expect(useReplayStore.getState().celestialBody).toBe("moon");
    store.toggleCelestialBody();
    expect(useReplayStore.getState().body).toBe("earth");

    // stepClock ignored when paused
    store.stepClock(5);
    expect(useReplayStore.getState().playSeconds).toBe(0);

    // Advance past 17s into Encounter & TCA hold & end
    store.setPlaying(true);
    store.setSpeed(2);
    store.stepClock(5); // +10s
    expect(useReplayStore.getState().tDays).toBeCloseTo(2.5, 10);

    store.stepClock(2.5); // +5s -> 15s (freeze hold)
    expect(useReplayStore.getState().freezeHoldActive).toBe(true);

    store.stepClock(1.0); // +2s -> 17s (end of freeze hold)
    expect(useReplayStore.getState().tDays).toBeCloseTo(2.0, 10);

    store.stepClock(1.5); // +3s -> 20s (encounter at 0.86d)
    expect(useReplayStore.getState().freezeHoldActive).toBe(false);
    expect(useReplayStore.getState().tDays).toBeCloseTo(0.86, 6);
    expect(useReplayStore.getState().cameraShot).toBe("encounter");

    // Hit TCA hold
    useReplayStore.getState().setSpeed(1);
    const toMidTca = (TCA_HOLD_START_SEC + TCA_HOLD_END_SEC) / 2 - useReplayStore.getState().playSeconds;
    useReplayStore.getState().stepClock(toMidTca);
    expect(useReplayStore.getState().tcaHoldActive).toBe(true);
    expect(useReplayStore.getState().tDays).toBe(0);

    // Clamp at TOTAL_REPLAY_SECONDS and finish
    useReplayStore.getState().stepClock(10);
    expect(useReplayStore.getState().playSeconds).toBeCloseTo(TOTAL_REPLAY_SECONDS, 10);
    expect(useReplayStore.getState().tDays).toBeCloseTo(MIN_TDAYS, 10);
    expect(useReplayStore.getState().playing).toBe(false);
    expect(useReplayStore.getState().cameraShot).toBe("aftermath");

    // Equality guards with sigmaKm & cdmPulseAt
    let notifications = 0;
    const unsub = useReplayStore.subscribe(() => {
      notifications += 1;
    });
    useReplayStore.getState().setLiveReadout(0.385, -11.27, 5, [0.016, 0.312, 0.04]);
    useReplayStore.getState().setLiveReadout(0.385, -11.27, 5, [0.016, 0.312, 0.04]);
    useReplayStore.getState().setShotAndCaption("tracking", "Debris approaches. Each warning updates the risk.");
    useReplayStore.getState().setShotAndCaption("tracking", "Debris approaches. Each warning updates the risk.");
    unsub();
    expect(notifications).toBe(2);
    expect(useReplayStore.getState().liveSigmaKm).toEqual([0.016, 0.312, 0.04]);
    expect(useReplayStore.getState().cdmPulseAt).not.toBeNull();

    // Fragile event automatic pause at REVIEW_STOP_DAYS = 0.85 when review_flag && !burnApproved
    const fragile = MOCK_REPLAY_BUNDLES.uncertain_fragile;
    useReplayStore.setState({
      payload: fragile,
      scene: "uncertain_fragile",
      burnApproved: false,
      didReviewStopForEvent: false,
    });
    useReplayStore.getState().resetReplay();
    expect(useReplayStore.getState().burnState).toBe("pending_review");
    expect(useReplayStore.getState().missAfterKm).toBe(useReplayStore.getState().missBeforeKm);

    useReplayStore.getState().setTDays(1.1);
    useReplayStore.getState().setPlaying(true);
    useReplayStore.getState().stepClock(2.0); // crosses 0.85
    expect(useReplayStore.getState().tDays).toBeCloseTo(REVIEW_STOP_DAYS, 10);
    expect(useReplayStore.getState().playing).toBe(false);
    expect(useReplayStore.getState().reviewHoldActive).toBe(true);
    expect(useReplayStore.getState().caption).toBe(REVIEW_HOLD_CAPTION);

    // Operator approves burn -> reviewHoldActive clears and missAfterKm strictly increases
    useReplayStore.getState().approveBurn();
    expect(useReplayStore.getState().reviewHoldActive).toBe(false);
    expect(useReplayStore.getState().burnState).toBe("burning");
    const before = useReplayStore.getState().missBeforeKm ?? 0;
    const after = useReplayStore.getState().missAfterKm ?? 0;
    expect(after).toBeGreaterThan(before);

    // Harmless pass aftermath caption across setTDays, setPlaySeconds, stepClock & setShotAndCaption
    const harmless = MOCK_REPLAY_BUNDLES.harmless_pass;
    useReplayStore.setState({
      payload: harmless,
      scene: "harmless_pass",
      burnApproved: true,
      didReviewStopForEvent: false,
    });
    useReplayStore.getState().resetReplay();
    useReplayStore.getState().setTDays(-0.01);
    expect(useReplayStore.getState().cameraShot).toBe("aftermath");
    expect(useReplayStore.getState().caption).toBe(SAFE_PASS_AFTERMATH_CAPTION);

    useReplayStore.getState().setPlaySeconds(TOTAL_REPLAY_SECONDS);
    expect(useReplayStore.getState().caption).toBe(SAFE_PASS_AFTERMATH_CAPTION);

    useReplayStore.getState().setShotAndCaption("aftermath", ALL_SHOT_CAPTIONS.aftermath);
    expect(useReplayStore.getState().caption).toBe(SAFE_PASS_AFTERMATH_CAPTION);

    useReplayStore.getState().setTDays(0.05);
    useReplayStore.getState().setPlaying(true);
    useReplayStore.getState().stepClock(5);
    expect(useReplayStore.getState().caption).toBe(SAFE_PASS_AFTERMATH_CAPTION);
  });
});
