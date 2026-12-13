import { create } from "zustand";
import { DEMO_CONFIG, loadOutcomeIntoPayload, loadReplayBundle } from "./adapter";
import { applyBurn, extractTcaRelPosMeters } from "./encounterMath";
import { computeTimeWarpRate, deriveCameraShot } from "./geometry";
import { SCENE_CONFIG } from "./sceneConfig";
import { ALL_SHOT_CAPTIONS, resolveCameraShotId, SHOT_CAPTIONS } from "./shots";
import {
  isInFreezeHold,
  isInTcaHold,
  MIN_TDAYS,
  REVIEW_STOP_DAYS,
  toPlaySeconds,
  TOTAL_REPLAY_SECONDS,
  toTDays,
} from "./timeWarp";
import type {
  BurnState,
  CameraShot,
  CelestialBody,
  ReplayCDM,
  ReplayMode,
  ReplayPayload,
  ReplaySceneId,
} from "./types";

export const REVIEW_HOLD_CAPTION = "Decision is fragile. A human reviews.";
export const SAFE_PASS_AFTERMATH_CAPTION = "Safe pass. No fuel spent.";

function resolveContextualShotCaption(
  shot: CameraShot,
  fallbackCaption: string,
  payload: ReplayPayload | null
): string {
  if (
    shot === "aftermath" &&
    payload?.prediction.decision === "NO_MANOEUVRE" &&
    !payload.prediction.review_flag
  ) {
    return SAFE_PASS_AFTERMATH_CAPTION;
  }
  return fallbackCaption;
}

export interface ReplayStoreState {
  eventId: string;
  scene: ReplaySceneId;
  tDays: number;
  startDays: number;
  playSeconds: number;
  playing: boolean;
  speed: number;
  cameraShot: CameraShot;
  caption: string;
  freezeHoldActive: boolean;
  tcaHoldActive: boolean;
  reviewHoldActive: boolean;
  mode: ReplayMode;
  freeOrbit: boolean;
  celestialBody: CelestialBody;
  body: CelestialBody;
  liveMissKm: number | null;
  liveRiskLog10: number | null;
  liveSigmaKm: [number, number, number] | null;
  cdmIndex: number;
  cdmPulseAt: number | null;
  burnSizeScale: number;
  burnApproved: boolean;
  burnState: BurnState;
  missBeforeKm: number | null;
  missAfterKm: number | null;
  outcomeLabel: string | null;
  revealedOutcome: boolean;
  freezePauseRemainingSec: number;
  didFreezeHoldForEvent: boolean;
  didReviewStopForEvent: boolean;
  captionOverride: string | null;
  recordingSceneCardTitle: string | null;
  recordingClosingVisible: boolean;
  payload: ReplayPayload | null;
  loading: boolean;
  error: string | null;

  loadScene: (
    scene: ReplaySceneId,
    options?: { eventIdOverride?: string; autoplay?: boolean; prefetchOutcome?: boolean }
  ) => Promise<void>;
  setPlaySeconds: (sec: number) => void;
  stepClock: (dtSec: number) => void;
  setTDays: (next: number) => void;
  stepPlayback: (dtRealSec: number) => void;
  togglePlay: () => void;
  setPlaying: (next: boolean) => void;
  setSpeed: (next: number) => void;
  setCameraShot: (shot: CameraShot) => void;
  setFreeOrbit: (enabled: boolean) => void;
  setMode: (mode: ReplayMode) => void;
  setBody: (body: CelestialBody) => void;
  toggleCelestialBody: () => void;
  setLiveReadout: (
    missKm: number | null,
    riskLog10: number | null,
    cdmIndex: number,
    sigmaKm?: [number, number, number] | null
  ) => void;
  setShotAndCaption: (cameraShot: CameraShot, caption: string) => void;
  setBurnSizeScale: (scale: number) => void;
  approveBurn: () => void;
  revealFinalOutcome: () => Promise<void>;
  resetReplay: () => void;
  setRecordingOverlay: (
    title: string | null,
    closingVisible: boolean,
    captionOverride?: string | null
  ) => void;
}

function findLastPreCutoffCdm(payload: ReplayPayload | null): ReplayCDM | null {
  if (!payload || payload.cdms.length === 0) return null;
  let best: ReplayCDM | null = null;
  for (let i = 0; i < payload.cdms.length; i += 1) {
    const c = payload.cdms[i];
    if (!c) continue;
    if (!best || c.time_to_tca < best.time_to_tca) {
      best = c;
    }
  }
  return best;
}

function deriveBurnMetrics(
  payload: ReplayPayload | null,
  tDays: number,
  burnApproved: boolean,
  burnSizeScale: number
): {
  burnState: BurnState;
  missBeforeKm: number | null;
  missAfterKm: number | null;
} {
  const refCdm = findLastPreCutoffCdm(payload);
  if (!payload || !refCdm) {
    return { burnState: "none", missBeforeKm: null, missAfterKm: null };
  }

  const missBeforeKm = Number((refCdm.miss_distance / 1000).toFixed(4));
  if (payload.prediction.decision !== "MANOEUVRE") {
    return {
      burnState: "none",
      missBeforeKm,
      missAfterKm: missBeforeKm,
    };
  }

  if (payload.prediction.review_flag && !burnApproved) {
    return {
      burnState: "pending_review",
      missBeforeKm,
      missAfterKm: missBeforeKm,
    };
  }

  const defaultOffsetKm = DEMO_CONFIG.default_burn_offset_km ?? 0.45;
  const effectiveOffsetKm = defaultOffsetKm * burnSizeScale;
  const tcaPosM = extractTcaRelPosMeters(refCdm);
  const relPosKm: [number, number, number] = [
    tcaPosM[0] / 1000,
    tcaPosM[1] / 1000,
    tcaPosM[2] / 1000,
  ];
  const relVelKmS: [number, number, number] = [
    refCdm.rel_vel[0] / 1000,
    refCdm.rel_vel[1] / 1000,
    refCdm.rel_vel[2] / 1000,
  ];
  const burn = applyBurn(relPosKm, relVelKmS, effectiveOffsetKm);
  const missAfterKm = Number(burn.missAfterKm.toFixed(4));

  let burnState: BurnState = "armed";
  if (tDays <= 0.45) {
    burnState = "completed";
  } else if (tDays <= payload.cutoff_days) {
    burnState = "burning";
  }

  return {
    burnState,
    missBeforeKm,
    missAfterKm,
  };
}

export const useReplayStore = create<ReplayStoreState>((set, get) => ({
  eventId: DEMO_CONFIG.scenes.rising_threat.event_id,
  scene: "rising_threat",
  tDays: SCENE_CONFIG.T0_DAYS,
  startDays: SCENE_CONFIG.T0_DAYS,
  playSeconds: 0,
  playing: false,
  speed: 1,
  cameraShot: "establishing",
  caption: SHOT_CAPTIONS.establishing,
  freezeHoldActive: false,
  tcaHoldActive: false,
  reviewHoldActive: false,
  mode: "interactive",
  freeOrbit: false,
  celestialBody: "earth",
  body: "earth",
  liveMissKm: null,
  liveRiskLog10: null,
  liveSigmaKm: null,
  cdmIndex: -1,
  cdmPulseAt: null,
  burnSizeScale: 1.0,
  burnApproved: true,
  burnState: "none",
  missBeforeKm: null,
  missAfterKm: null,
  outcomeLabel: null,
  revealedOutcome: false,
  freezePauseRemainingSec: 0,
  didFreezeHoldForEvent: false,
  didReviewStopForEvent: false,
  captionOverride: null,
  recordingSceneCardTitle: null,
  recordingClosingVisible: false,
  payload: null,
  loading: false,
  error: null,

  loadScene: async (scene, options) => {
    const targetId = options?.eventIdOverride ?? DEMO_CONFIG.scenes[scene].event_id;
    const initialApproved = scene !== "uncertain_fragile";
    set({
      scene,
      eventId: targetId,
      payload: null,
      playing: false,
      loading: true,
      error: null,
      startDays: SCENE_CONFIG.T0_DAYS,
      tDays: SCENE_CONFIG.T0_DAYS,
      playSeconds: 0,
      freezeHoldActive: false,
      tcaHoldActive: false,
      reviewHoldActive: false,
      cameraShot: "establishing",
      caption: SHOT_CAPTIONS.establishing,
      liveMissKm: null,
      liveRiskLog10: null,
      liveSigmaKm: null,
      cdmIndex: -1,
      cdmPulseAt: null,
      burnState: "none",
      missBeforeKm: null,
      missAfterKm: null,
      outcomeLabel: null,
      revealedOutcome: false,
      freezePauseRemainingSec: 0,
      didFreezeHoldForEvent: false,
      didReviewStopForEvent: false,
      captionOverride: null,
      burnApproved: initialApproved,
    });

    try {
      const payload = await loadReplayBundle(
        scene,
        options?.eventIdOverride,
        Boolean(options?.prefetchOutcome)
      );
      const startDays = SCENE_CONFIG.T0_DAYS;
      const burnMetrics = deriveBurnMetrics(
        payload,
        startDays,
        initialApproved,
        get().burnSizeScale
      );
      set({
        payload,
        eventId: payload.event_id,
        startDays,
        tDays: startDays,
        playSeconds: 0,
        freezeHoldActive: false,
        tcaHoldActive: false,
        reviewHoldActive: false,
        cameraShot: "establishing",
        caption: SHOT_CAPTIONS.establishing,
        liveMissKm: null,
        liveRiskLog10: null,
        liveSigmaKm: null,
        cdmIndex: -1,
        cdmPulseAt: null,
        outcomeLabel: null,
        playing: Boolean(options?.autoplay),
        loading: false,
        ...burnMetrics,
      });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : "Failed to load conjunction replay data.",
      });
    }
  },

  setPlaySeconds: (sec) => {
    if (!Number.isFinite(sec)) return;
    const state = get();
    const clamped = Math.max(0, Math.min(TOTAL_REPLAY_SECONDS, sec));
    const nextTDays = toTDays(clamped);
    const nextFreezeHold = isInFreezeHold(clamped);
    const nextTcaHold = isInTcaHold(clamped);
    const resolvedShot = resolveCameraShotId(nextTDays, nextFreezeHold);
    const nextShot = state.freeOrbit ? state.cameraShot : resolvedShot;
    const nextCaption = resolveContextualShotCaption(
      resolvedShot,
      ALL_SHOT_CAPTIONS[resolvedShot],
      state.payload
    );
    const burnMetrics = deriveBurnMetrics(
      state.payload,
      nextTDays,
      state.burnApproved,
      state.burnSizeScale
    );
    const nextOutcomeLabel =
      state.outcomeLabel ??
      (nextTDays <= 0 && state.payload?.outcome ? state.payload.outcome.label : null);

    if (
      state.playSeconds === clamped &&
      state.tDays === nextTDays &&
      state.freezeHoldActive === nextFreezeHold &&
      state.tcaHoldActive === nextTcaHold &&
      !state.reviewHoldActive &&
      state.cameraShot === nextShot &&
      state.caption === nextCaption &&
      state.burnState === burnMetrics.burnState &&
      state.missBeforeKm === burnMetrics.missBeforeKm &&
      state.missAfterKm === burnMetrics.missAfterKm &&
      state.outcomeLabel === nextOutcomeLabel
    ) {
      return;
    }

    set({
      playSeconds: clamped,
      tDays: nextTDays,
      freezeHoldActive: nextFreezeHold,
      tcaHoldActive: nextTcaHold,
      reviewHoldActive: false,
      didReviewStopForEvent: nextTDays > REVIEW_STOP_DAYS ? false : state.didReviewStopForEvent,
      cameraShot: nextShot,
      caption: nextCaption,
      outcomeLabel: nextOutcomeLabel,
      ...burnMetrics,
    });
  },

  stepClock: (dtSec) => {
    const state = get();
    if (!state.playing || !Number.isFinite(dtSec) || dtSec <= 0) return;

    const nextSec = Math.min(
      TOTAL_REPLAY_SECONDS,
      Math.max(0, state.playSeconds + dtSec * state.speed)
    );
    const nextTDays = toTDays(nextSec);

    const shouldStopForReview =
      Boolean(state.payload?.prediction.review_flag) &&
      !state.burnApproved &&
      !state.didReviewStopForEvent &&
      state.tDays > REVIEW_STOP_DAYS &&
      nextTDays <= REVIEW_STOP_DAYS;

    if (shouldStopForReview) {
      const stopSec = toPlaySeconds(REVIEW_STOP_DAYS);
      const resolvedShot = resolveCameraShotId(REVIEW_STOP_DAYS, false);
      const nextShot = state.freeOrbit ? state.cameraShot : resolvedShot;
      const burnMetrics = deriveBurnMetrics(
        state.payload,
        REVIEW_STOP_DAYS,
        state.burnApproved,
        state.burnSizeScale
      );
      set({
        playSeconds: stopSec,
        tDays: REVIEW_STOP_DAYS,
        freezeHoldActive: false,
        tcaHoldActive: false,
        reviewHoldActive: true,
        didReviewStopForEvent: true,
        playing: false,
        cameraShot: nextShot,
        caption: REVIEW_HOLD_CAPTION,
        ...burnMetrics,
      });
      return;
    }

    const nextFreezeHold = isInFreezeHold(nextSec);
    const nextTcaHold = isInTcaHold(nextSec);
    const ended = nextSec >= TOTAL_REPLAY_SECONDS;
    const resolvedShot = resolveCameraShotId(nextTDays, nextFreezeHold);
    const nextShot = state.freeOrbit ? state.cameraShot : resolvedShot;
    const nextCaption = resolveContextualShotCaption(
      resolvedShot,
      ALL_SHOT_CAPTIONS[resolvedShot],
      state.payload
    );
    const burnMetrics = deriveBurnMetrics(
      state.payload,
      nextTDays,
      state.burnApproved,
      state.burnSizeScale
    );
    const nextOutcomeLabel =
      state.outcomeLabel ??
      (nextTDays <= 0 && state.payload?.outcome ? state.payload.outcome.label : null);

    if (
      state.playSeconds === nextSec &&
      state.tDays === nextTDays &&
      state.freezeHoldActive === nextFreezeHold &&
      state.tcaHoldActive === nextTcaHold &&
      !state.reviewHoldActive &&
      state.playing === !ended &&
      state.cameraShot === nextShot &&
      state.caption === nextCaption &&
      state.burnState === burnMetrics.burnState &&
      state.missBeforeKm === burnMetrics.missBeforeKm &&
      state.missAfterKm === burnMetrics.missAfterKm &&
      state.outcomeLabel === nextOutcomeLabel
    ) {
      return;
    }

    set({
      playSeconds: nextSec,
      tDays: nextTDays,
      freezeHoldActive: nextFreezeHold,
      tcaHoldActive: nextTcaHold,
      reviewHoldActive: false,
      playing: !ended,
      cameraShot: nextShot,
      caption: nextCaption,
      outcomeLabel: nextOutcomeLabel,
      ...burnMetrics,
    });
  },

  setTDays: (next) => {
    if (!Number.isFinite(next)) return;
    const state = get();
    const minDays = MIN_TDAYS;
    const maxDays = Math.max(minDays, state.startDays);
    const clamped = Math.max(minDays, Math.min(maxDays, next));
    const nextPlaySeconds = toPlaySeconds(clamped);
    const nextFreezeHold = isInFreezeHold(nextPlaySeconds);
    const nextTcaHold = isInTcaHold(nextPlaySeconds);
    const resolvedShot = resolveCameraShotId(clamped, nextFreezeHold);
    const nextShot = state.freeOrbit ? state.cameraShot : resolvedShot;
    const nextCaption = resolveContextualShotCaption(
      resolvedShot,
      ALL_SHOT_CAPTIONS[resolvedShot],
      state.payload
    );
    const burnMetrics = deriveBurnMetrics(
      state.payload,
      clamped,
      state.burnApproved,
      state.burnSizeScale
    );
    const nextOutcomeLabel =
      state.outcomeLabel ??
      (clamped <= 0 && state.payload?.outcome ? state.payload.outcome.label : null);

    if (
      state.tDays === clamped &&
      state.playSeconds === nextPlaySeconds &&
      state.freezeHoldActive === nextFreezeHold &&
      state.tcaHoldActive === nextTcaHold &&
      !state.reviewHoldActive &&
      state.cameraShot === nextShot &&
      state.caption === nextCaption &&
      state.burnState === burnMetrics.burnState &&
      state.missBeforeKm === burnMetrics.missBeforeKm &&
      state.missAfterKm === burnMetrics.missAfterKm &&
      state.outcomeLabel === nextOutcomeLabel
    ) {
      return;
    }

    set({
      tDays: clamped,
      playSeconds: nextPlaySeconds,
      freezeHoldActive: nextFreezeHold,
      tcaHoldActive: nextTcaHold,
      reviewHoldActive: false,
      didReviewStopForEvent: clamped > REVIEW_STOP_DAYS ? false : state.didReviewStopForEvent,
      cameraShot: nextShot,
      caption: nextCaption,
      outcomeLabel: nextOutcomeLabel,
      ...burnMetrics,
    });
  },

  stepPlayback: (dtRealSec) => {
    const state = get();
    if (!state.playing || !state.payload) return;

    const cutoff = state.payload.cutoff_days;

    if (state.freezePauseRemainingSec > 0) {
      const remaining = Math.max(0, state.freezePauseRemainingSec - dtRealSec);
      set({ freezePauseRemainingSec: remaining });
      return;
    }

    const warpRate = computeTimeWarpRate(state.tDays, cutoff);
    const deltaDays = warpRate * state.speed * Math.min(0.1, Math.max(0.001, dtRealSec));
    const nextT = Math.max(0, state.tDays - deltaDays);

    if (!state.didFreezeHoldForEvent && state.tDays > cutoff && nextT <= cutoff) {
      set({
        tDays: cutoff,
        didFreezeHoldForEvent: true,
        freezePauseRemainingSec: state.mode === "recording" ? 0.85 : 1.0,
        cameraShot: state.freeOrbit ? state.cameraShot : "freeze",
      });
      return;
    }

    const nextShot = state.freeOrbit
      ? state.cameraShot
      : deriveCameraShot(nextT, cutoff);

    if (nextT <= 0.001) {
      set({
        tDays: 0,
        playing: false,
        cameraShot: state.freeOrbit ? state.cameraShot : "aftermath",
        revealedOutcome: state.revealedOutcome || state.mode === "recording",
      });
      return;
    }

    set({
      tDays: nextT,
      cameraShot: nextShot,
    });
  },

  togglePlay: () => {
    const state = get();
    if (!state.playing && state.playSeconds >= TOTAL_REPLAY_SECONDS - 0.001) {
      const burnMetrics = deriveBurnMetrics(
        state.payload,
        state.startDays,
        state.burnApproved,
        state.burnSizeScale
      );
      set({
        tDays: state.startDays,
        playSeconds: 0,
        freezeHoldActive: false,
        tcaHoldActive: false,
        reviewHoldActive: false,
        cameraShot: state.freeOrbit ? state.cameraShot : "establishing",
        caption: SHOT_CAPTIONS.establishing,
        didFreezeHoldForEvent: false,
        didReviewStopForEvent: false,
        freezePauseRemainingSec: 0,
        playing: true,
        ...burnMetrics,
      });
      return;
    }
    set({
      playing: !state.playing,
      reviewHoldActive: !state.playing ? false : state.reviewHoldActive,
    });
  },

  setPlaying: (playing) => {
    const state = get();
    if (state.playing === playing && (!playing || !state.reviewHoldActive)) return;
    set({
      playing,
      reviewHoldActive: playing ? false : state.reviewHoldActive,
    });
  },

  setSpeed: (speed) => {
    if (!Number.isFinite(speed)) return;
    const clamped = Math.max(0.25, Math.min(4, speed));
    if (get().speed === clamped) return;
    set({ speed: clamped });
  },

  setCameraShot: (cameraShot) => {
    const state = get();
    if (state.cameraShot === cameraShot && !state.freeOrbit) return;
    set({ cameraShot, freeOrbit: false });
  },

  setFreeOrbit: (freeOrbit) => {
    if (get().freeOrbit === freeOrbit) return;
    set({ freeOrbit });
  },

  setMode: (mode) =>
    set({
      mode,
      recordingClosingVisible: false,
      recordingSceneCardTitle: null,
      captionOverride: null,
    }),

  setBody: (body) => {
    const state = get();
    if (state.body === body && state.celestialBody === body) return;
    set({ body, celestialBody: body });
  },

  toggleCelestialBody: () =>
    set((s) => {
      const next: CelestialBody = s.celestialBody === "earth" ? "moon" : "earth";
      return { celestialBody: next, body: next };
    }),

  setLiveReadout: (missKm, riskLog10, cdmIndex, sigmaKm) => {
    const state = get();
    const nextSigma = sigmaKm === undefined ? state.liveSigmaKm : sigmaKm;
    const sigmaSame =
      nextSigma === state.liveSigmaKm ||
      (nextSigma !== null &&
        state.liveSigmaKm !== null &&
        nextSigma[0] === state.liveSigmaKm[0] &&
        nextSigma[1] === state.liveSigmaKm[1] &&
        nextSigma[2] === state.liveSigmaKm[2]);

    if (
      state.liveMissKm === missKm &&
      state.liveRiskLog10 === riskLog10 &&
      state.cdmIndex === cdmIndex &&
      sigmaSame
    ) {
      return;
    }

    const nextPulse =
      cdmIndex >= 0 && cdmIndex !== state.cdmIndex
        ? Date.now()
        : cdmIndex < 0
          ? null
          : state.cdmPulseAt;

    set({
      liveMissKm: missKm,
      liveRiskLog10: riskLog10,
      cdmIndex,
      liveSigmaKm: nextSigma,
      cdmPulseAt: nextPulse,
    });
  },

  setShotAndCaption: (cameraShot, caption) => {
    const state = get();
    const nextCaption = resolveContextualShotCaption(cameraShot, caption, state.payload);
    if (state.cameraShot === cameraShot && state.caption === nextCaption) {
      return;
    }
    set({ cameraShot, caption: nextCaption });
  },

  setBurnSizeScale: (scale) => {
    if (!Number.isFinite(scale)) return;
    const state = get();
    const clamped = Math.max(0.25, Math.min(2.5, scale));
    const burnMetrics = deriveBurnMetrics(
      state.payload,
      state.tDays,
      state.burnApproved,
      clamped
    );
    if (
      state.burnSizeScale === clamped &&
      state.burnState === burnMetrics.burnState &&
      state.missBeforeKm === burnMetrics.missBeforeKm &&
      state.missAfterKm === burnMetrics.missAfterKm
    ) {
      return;
    }
    set({ burnSizeScale: clamped, ...burnMetrics });
  },

  approveBurn: () => {
    const state = get();
    const burnMetrics = deriveBurnMetrics(
      state.payload,
      state.tDays,
      true,
      state.burnSizeScale
    );
    const nextCaption =
      state.caption === REVIEW_HOLD_CAPTION
        ? "Operator approves manoeuvre. Thrusters shift orbital ring."
        : state.caption;
    set({
      burnApproved: true,
      reviewHoldActive: false,
      caption: nextCaption,
      ...burnMetrics,
    });
  },

  revealFinalOutcome: async () => {
    const state = get();
    if (!state.payload) return;
    try {
      const withOutcome = await loadOutcomeIntoPayload(state.payload);
      set({
        payload: withOutcome,
        revealedOutcome: true,
        outcomeLabel: withOutcome.outcome?.label ?? null,
      });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to reveal post-cutoff CDMs.",
      });
    }
  },

  resetReplay: () => {
    const state = get();
    const nextApproved = state.scene !== "uncertain_fragile";
    const burnMetrics = deriveBurnMetrics(
      state.payload,
      state.startDays,
      nextApproved,
      state.burnSizeScale
    );
    set({
      tDays: state.startDays,
      playSeconds: 0,
      playing: false,
      freezeHoldActive: false,
      tcaHoldActive: false,
      reviewHoldActive: false,
      revealedOutcome: false,
      outcomeLabel: null,
      freezePauseRemainingSec: 0,
      didFreezeHoldForEvent: false,
      didReviewStopForEvent: false,
      cameraShot: state.freeOrbit ? state.cameraShot : "establishing",
      caption: SHOT_CAPTIONS.establishing,
      liveMissKm: null,
      liveRiskLog10: null,
      liveSigmaKm: null,
      cdmIndex: -1,
      cdmPulseAt: null,
      burnApproved: nextApproved,
      captionOverride: null,
      ...burnMetrics,
    });
  },

  setRecordingOverlay: (title, closingVisible, captionOverride = null) =>
    set({
      recordingSceneCardTitle: title,
      recordingClosingVisible: closingVisible,
      captionOverride,
    }),
}));
