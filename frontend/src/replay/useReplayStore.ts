import { create } from "zustand";
import { DEMO_CONFIG, loadOutcomeIntoPayload, loadReplayBundle } from "./adapter";
import { computeTimeWarpRate, deriveCameraShot } from "./geometry";
import { SCENE_CONFIG } from "./sceneConfig";
import { resolvePhaseCShotId, SHOT_CAPTIONS } from "./shots";
import {
  isInFreezeHold,
  PHASE_C_TOTAL_SECONDS,
  toPlaySeconds,
  toTDays,
} from "./timeWarp";
import type {
  CameraShot,
  CelestialBody,
  ReplayMode,
  ReplayPayload,
  ReplaySceneId,
} from "./types";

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
  mode: ReplayMode;
  freeOrbit: boolean;
  celestialBody: CelestialBody;
  body: CelestialBody;
  liveMissKm: number | null;
  liveRiskLog10: number | null;
  cdmIndex: number;
  burnSizeScale: number;
  burnApproved: boolean;
  revealedOutcome: boolean;
  freezePauseRemainingSec: number;
  didFreezeHoldForEvent: boolean;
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
  setLiveReadout: (missKm: number | null, riskLog10: number | null, cdmIndex: number) => void;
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
  mode: "interactive",
  freeOrbit: false,
  celestialBody: "earth",
  body: "earth",
  liveMissKm: null,
  liveRiskLog10: null,
  cdmIndex: -1,
  burnSizeScale: 1.0,
  burnApproved: true,
  revealedOutcome: false,
  freezePauseRemainingSec: 0,
  didFreezeHoldForEvent: false,
  captionOverride: null,
  recordingSceneCardTitle: null,
  recordingClosingVisible: false,
  payload: null,
  loading: false,
  error: null,

  loadScene: async (scene, options) => {
    const targetId = options?.eventIdOverride ?? DEMO_CONFIG.scenes[scene].event_id;
    set({
      scene,
      eventId: targetId,
      loading: true,
      error: null,
      startDays: SCENE_CONFIG.T0_DAYS,
      tDays: SCENE_CONFIG.T0_DAYS,
      playSeconds: 0,
      freezeHoldActive: false,
      cameraShot: "establishing",
      caption: SHOT_CAPTIONS.establishing,
      liveMissKm: null,
      liveRiskLog10: null,
      cdmIndex: -1,
      revealedOutcome: false,
      freezePauseRemainingSec: 0,
      didFreezeHoldForEvent: false,
      captionOverride: null,
      burnApproved: scene !== "uncertain_fragile",
    });

    try {
      const payload = await loadReplayBundle(
        scene,
        options?.eventIdOverride,
        Boolean(options?.prefetchOutcome)
      );
      const startDays = SCENE_CONFIG.T0_DAYS;
      set({
        payload,
        eventId: payload.event_id,
        startDays,
        tDays: startDays,
        playSeconds: 0,
        freezeHoldActive: false,
        cameraShot: "establishing",
        caption: SHOT_CAPTIONS.establishing,
        liveMissKm: null,
        liveRiskLog10: null,
        cdmIndex: -1,
        playing: Boolean(options?.autoplay),
        loading: false,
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
    const clamped = Math.max(0, Math.min(PHASE_C_TOTAL_SECONDS, sec));
    const nextTDays = toTDays(clamped);
    const nextHold = isInFreezeHold(clamped);
    const resolvedShot = resolvePhaseCShotId(nextTDays, nextHold);
    const nextShot = state.freeOrbit ? state.cameraShot : resolvedShot;
    const nextCaption = SHOT_CAPTIONS[resolvedShot];

    if (
      state.playSeconds === clamped &&
      state.tDays === nextTDays &&
      state.freezeHoldActive === nextHold &&
      state.cameraShot === nextShot &&
      state.caption === nextCaption
    ) {
      return;
    }

    set({
      playSeconds: clamped,
      tDays: nextTDays,
      freezeHoldActive: nextHold,
      cameraShot: nextShot,
      caption: nextCaption,
    });
  },

  stepClock: (dtSec) => {
    const state = get();
    if (!state.playing || !Number.isFinite(dtSec) || dtSec <= 0) return;

    const nextSec = Math.min(
      PHASE_C_TOTAL_SECONDS,
      Math.max(0, state.playSeconds + dtSec * state.speed)
    );
    const nextTDays = toTDays(nextSec);
    const nextHold = isInFreezeHold(nextSec);
    const ended = nextSec >= PHASE_C_TOTAL_SECONDS;
    const resolvedShot = resolvePhaseCShotId(nextTDays, nextHold);
    const nextShot = state.freeOrbit ? state.cameraShot : resolvedShot;
    const nextCaption = SHOT_CAPTIONS[resolvedShot];

    if (
      state.playSeconds === nextSec &&
      state.tDays === nextTDays &&
      state.freezeHoldActive === nextHold &&
      state.playing === !ended &&
      state.cameraShot === nextShot &&
      state.caption === nextCaption
    ) {
      return;
    }

    set({
      playSeconds: nextSec,
      tDays: nextTDays,
      freezeHoldActive: nextHold,
      playing: !ended,
      cameraShot: nextShot,
      caption: nextCaption,
    });
  },

  setTDays: (next) => {
    if (!Number.isFinite(next)) return;
    const state = get();
    const minDays = SCENE_CONFIG.FREEZE_DAYS;
    const maxDays = Math.max(minDays, state.startDays);
    const clamped = Math.max(minDays, Math.min(maxDays, next));
    const nextPlaySeconds = toPlaySeconds(clamped);
    const nextHold = isInFreezeHold(nextPlaySeconds);
    const resolvedShot = resolvePhaseCShotId(clamped, nextHold);
    const nextShot = state.freeOrbit ? state.cameraShot : resolvedShot;
    const nextCaption = SHOT_CAPTIONS[resolvedShot];

    if (
      state.tDays === clamped &&
      state.playSeconds === nextPlaySeconds &&
      state.freezeHoldActive === nextHold &&
      state.cameraShot === nextShot &&
      state.caption === nextCaption
    ) {
      return;
    }

    set({
      tDays: clamped,
      playSeconds: nextPlaySeconds,
      freezeHoldActive: nextHold,
      cameraShot: nextShot,
      caption: nextCaption,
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
    if (!state.playing && state.playSeconds >= PHASE_C_TOTAL_SECONDS - 0.001) {
      set({
        tDays: state.startDays,
        playSeconds: 0,
        freezeHoldActive: false,
        cameraShot: state.freeOrbit ? state.cameraShot : "establishing",
        caption: SHOT_CAPTIONS.establishing,
        didFreezeHoldForEvent: false,
        freezePauseRemainingSec: 0,
        playing: true,
      });
      return;
    }
    set({ playing: !state.playing });
  },

  setPlaying: (playing) => {
    if (get().playing === playing) return;
    set({ playing });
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

  setLiveReadout: (missKm, riskLog10, cdmIndex) => {
    const state = get();
    if (
      state.liveMissKm === missKm &&
      state.liveRiskLog10 === riskLog10 &&
      state.cdmIndex === cdmIndex
    ) {
      return;
    }
    set({ liveMissKm: missKm, liveRiskLog10: riskLog10, cdmIndex });
  },

  setShotAndCaption: (cameraShot, caption) => {
    const state = get();
    if (state.cameraShot === cameraShot && state.caption === caption) {
      return;
    }
    set({ cameraShot, caption });
  },

  setBurnSizeScale: (scale) => set({ burnSizeScale: Math.max(0.25, Math.min(2.5, scale)) }),

  approveBurn: () => set({ burnApproved: true }),

  revealFinalOutcome: async () => {
    const state = get();
    if (!state.payload) return;
    try {
      const withOutcome = await loadOutcomeIntoPayload(state.payload);
      set({
        payload: withOutcome,
        revealedOutcome: true,
      });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to reveal post-cutoff CDMs.",
      });
    }
  },

  resetReplay: () => {
    const state = get();
    set({
      tDays: state.startDays,
      playSeconds: 0,
      playing: false,
      freezeHoldActive: false,
      revealedOutcome: false,
      freezePauseRemainingSec: 0,
      didFreezeHoldForEvent: false,
      cameraShot: state.freeOrbit ? state.cameraShot : "establishing",
      caption: SHOT_CAPTIONS.establishing,
      liveMissKm: null,
      liveRiskLog10: null,
      cdmIndex: -1,
      burnApproved: state.scene !== "uncertain_fragile",
      captionOverride: null,
    });
  },

  setRecordingOverlay: (title, closingVisible, captionOverride = null) =>
    set({
      recordingSceneCardTitle: title,
      recordingClosingVisible: closingVisible,
      captionOverride,
    }),
}));
