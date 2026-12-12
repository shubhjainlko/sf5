export const PHASE_C_TOTAL_SECONDS = 17;
export const FREEZE_HOLD_START_SEC = 15;
export const FREEZE_HOLD_END_SEC = 17;

export const NORMAL_RATE_DAYS_PER_SEC = 0.38;
export const MIN_TDAYS = -0.025;
export const REVIEW_STOP_DAYS = 0.85;

const T0_DAYS = 7.0;
const TRACK_END_DAYS = 2.5;
const FREEZE_DAYS = 2.0;

const FAST_END_SEC = 10.0;
const FAST_RATE_DAYS_PER_SEC = 0.45;
const SLOW_RATE_DAYS_PER_SEC = 0.1;

const TAU_KNEE_DAYS = 0.1;
const TAU_MIN_SCALE = 0.02;
const TAU_FLOOR_DAYS = TAU_KNEE_DAYS * TAU_MIN_SCALE;
const TCA_HOLD_DURATION_SEC = 0.6;

const ENCOUNTER_NORMAL_END_SEC =
  FREEZE_HOLD_END_SEC + (FREEZE_DAYS - TAU_KNEE_DAYS) / NORMAL_RATE_DAYS_PER_SEC;
const K_EXP = NORMAL_RATE_DAYS_PER_SEC / TAU_KNEE_DAYS;
const FLOOR_RATE_DAYS_PER_SEC = NORMAL_RATE_DAYS_PER_SEC * TAU_MIN_SCALE;

const S_PRE_FLOOR =
  ENCOUNTER_NORMAL_END_SEC + Math.log(TAU_KNEE_DAYS / TAU_FLOOR_DAYS) / K_EXP;

export const TCA_HOLD_START_SEC =
  S_PRE_FLOOR + TAU_FLOOR_DAYS / FLOOR_RATE_DAYS_PER_SEC;
export const TCA_HOLD_END_SEC = TCA_HOLD_START_SEC + TCA_HOLD_DURATION_SEC;

const S_POST_FLOOR =
  TCA_HOLD_END_SEC + TAU_FLOOR_DAYS / FLOOR_RATE_DAYS_PER_SEC;

export const TOTAL_REPLAY_SECONDS =
  S_POST_FLOOR + Math.log(Math.abs(MIN_TDAYS) / TAU_FLOOR_DAYS) / K_EXP;

/**
 * Smooth slow-motion time scaling factor near TCA: clamp(|tauDays| / 0.1, 0.02, 1).
 */
export function tauTimeScale(tauDays: number): number {
  if (!Number.isFinite(tauDays)) return 1;
  return Math.max(TAU_MIN_SCALE, Math.min(1, Math.abs(tauDays) / TAU_KNEE_DAYS));
}

/**
 * Piecewise analytical clock mapping full replay playSeconds [0..TOTAL_REPLAY_SECONDS]
 * to countdown days [7.0..MIN_TDAYS]:
 * - 0..10 s: 7.0 -> 2.5 (0.45 d/s)
 * - 10..15 s: 2.5 -> 2.0 (0.10 d/s)
 * - 15..17 s: 2.0 s freeze hold at tDays = 2.0
 * - 17..22 s: 2.0 -> 0.1 (0.38 d/s)
 * - 22..TCA_HOLD_START_SEC: exact analytical integral of -0.38 * tauTimeScale(t) (C1 at T-0.1d)
 * - TCA_HOLD_START_SEC..TCA_HOLD_END_SEC: 0.6 s hold at tDays = 0
 * - TCA_HOLD_END_SEC..TOTAL_REPLAY_SECONDS: exact post-TCA slow aftermath down to MIN_TDAYS (-0.025)
 */
export function toTDays(playSeconds: number): number {
  if (!Number.isFinite(playSeconds)) return T0_DAYS;
  const s = Math.max(0, Math.min(TOTAL_REPLAY_SECONDS, playSeconds));

  if (s <= FAST_END_SEC) {
    return T0_DAYS - FAST_RATE_DAYS_PER_SEC * s;
  }
  if (s <= FREEZE_HOLD_START_SEC) {
    return TRACK_END_DAYS - SLOW_RATE_DAYS_PER_SEC * (s - FAST_END_SEC);
  }
  if (s <= FREEZE_HOLD_END_SEC) {
    return FREEZE_DAYS;
  }
  if (s <= ENCOUNTER_NORMAL_END_SEC) {
    return FREEZE_DAYS - NORMAL_RATE_DAYS_PER_SEC * (s - FREEZE_HOLD_END_SEC);
  }
  if (s <= S_PRE_FLOOR) {
    return TAU_KNEE_DAYS * Math.exp(-K_EXP * (s - ENCOUNTER_NORMAL_END_SEC));
  }
  if (s <= TCA_HOLD_START_SEC) {
    return Math.max(0, TAU_FLOOR_DAYS - FLOOR_RATE_DAYS_PER_SEC * (s - S_PRE_FLOOR));
  }
  if (s <= TCA_HOLD_END_SEC) {
    return 0;
  }
  if (s <= S_POST_FLOOR) {
    return -FLOOR_RATE_DAYS_PER_SEC * (s - TCA_HOLD_END_SEC);
  }
  return Math.max(
    MIN_TDAYS,
    -TAU_FLOOR_DAYS * Math.exp(K_EXP * (s - S_POST_FLOOR))
  );
}

/**
 * Exact inverse mapping countdown days [MIN_TDAYS..7.0] back to playSeconds.
 * Satisfies toTDays(toPlaySeconds(tDays)) === tDays across [MIN_TDAYS, 7.0].
 */
export function toPlaySeconds(tDays: number): number {
  if (!Number.isFinite(tDays)) return 0;
  const t = Math.max(MIN_TDAYS, Math.min(T0_DAYS, tDays));

  if (t >= TRACK_END_DAYS) {
    return (T0_DAYS - t) / FAST_RATE_DAYS_PER_SEC;
  }
  if (t >= FREEZE_DAYS) {
    return FAST_END_SEC + (TRACK_END_DAYS - t) / SLOW_RATE_DAYS_PER_SEC;
  }
  if (t >= TAU_KNEE_DAYS) {
    return FREEZE_HOLD_END_SEC + (FREEZE_DAYS - t) / NORMAL_RATE_DAYS_PER_SEC;
  }
  if (t >= TAU_FLOOR_DAYS) {
    return ENCOUNTER_NORMAL_END_SEC - Math.log(t / TAU_KNEE_DAYS) / K_EXP;
  }
  if (t > 0) {
    return S_PRE_FLOOR + (TAU_FLOOR_DAYS - t) / FLOOR_RATE_DAYS_PER_SEC;
  }
  if (t === 0) {
    return TCA_HOLD_START_SEC;
  }
  if (t >= -TAU_FLOOR_DAYS) {
    return TCA_HOLD_END_SEC + -t / FLOOR_RATE_DAYS_PER_SEC;
  }
  return S_POST_FLOOR + Math.log(-t / TAU_FLOOR_DAYS) / K_EXP;
}

/**
 * Returns true when playSeconds is inside the 2-second T-48h freeze hold [15..17 s].
 */
export function isInFreezeHold(playSeconds: number): boolean {
  if (!Number.isFinite(playSeconds)) return false;
  return playSeconds >= FREEZE_HOLD_START_SEC && playSeconds <= FREEZE_HOLD_END_SEC;
}

/**
 * Returns true when playSeconds is inside the 0.6-second TCA hold at tDays = 0.
 */
export function isInTcaHold(playSeconds: number): boolean {
  if (!Number.isFinite(playSeconds)) return false;
  return playSeconds >= TCA_HOLD_START_SEC && playSeconds <= TCA_HOLD_END_SEC;
}
