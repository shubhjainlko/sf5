export const PHASE_C_TOTAL_SECONDS = 17;
export const FREEZE_HOLD_START_SEC = 15;
export const FREEZE_HOLD_END_SEC = 17;

const T0_DAYS = 7.0;
const TRACK_END_DAYS = 2.5;
const FREEZE_DAYS = 2.0;

const FAST_END_SEC = 10.0;
const FAST_RATE_DAYS_PER_SEC = 0.45;
const SLOW_RATE_DAYS_PER_SEC = 0.1;

/**
 * Piecewise-linear monotonic clock mapping Phase C playback time [0..17 s]
 * to countdown days [7.0..2.0]:
 * - 0..10 s: 7.0 -> 2.5 (0.45 d/s)
 * - 10..15 s: 2.5 -> 2.0 (0.10 d/s)
 * - 15..17 s: 2.0 s HOLD at tDays = 2.0
 */
export function toTDays(playSeconds: number): number {
  if (!Number.isFinite(playSeconds)) return T0_DAYS;
  const s = Math.max(0, Math.min(PHASE_C_TOTAL_SECONDS, playSeconds));
  if (s <= FAST_END_SEC) {
    return T0_DAYS - FAST_RATE_DAYS_PER_SEC * s;
  }
  if (s <= FREEZE_HOLD_START_SEC) {
    return TRACK_END_DAYS - SLOW_RATE_DAYS_PER_SEC * (s - FAST_END_SEC);
  }
  return FREEZE_DAYS;
}

/**
 * Exact inverse mapping countdown days [2.0..7.0] back to Phase C playSeconds [0..15].
 * Satisfies toTDays(toPlaySeconds(tDays)) === tDays across [2, 7].
 */
export function toPlaySeconds(tDays: number): number {
  if (!Number.isFinite(tDays)) return 0;
  const t = Math.max(FREEZE_DAYS, Math.min(T0_DAYS, tDays));
  if (t >= TRACK_END_DAYS) {
    return (T0_DAYS - t) / FAST_RATE_DAYS_PER_SEC;
  }
  return FAST_END_SEC + (TRACK_END_DAYS - t) / SLOW_RATE_DAYS_PER_SEC;
}

/**
 * Returns true when playSeconds is inside the 2-second T-48h freeze hold [15..17 s].
 */
export function isInFreezeHold(playSeconds: number): boolean {
  if (!Number.isFinite(playSeconds)) return false;
  return playSeconds >= FREEZE_HOLD_START_SEC && playSeconds <= FREEZE_HOLD_END_SEC;
}
