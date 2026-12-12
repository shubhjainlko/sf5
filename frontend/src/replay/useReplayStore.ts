import { create } from "zustand";
import { DEMO_CONFIG, loadOutcomeIntoPayload, loadReplayBundle } from "./adapter";
import { computeTimeWarpRate, deriveCameraShot } from "./geometry";
import type {
  CameraShot,
  CelestialBody,
  ReplayMode,
  ReplayPayload,
  ReplaySceneId,
} from "./types";

interface ReplayStoreState {
  eventId: string;
  scene: ReplaySceneId;
  tDays: number;
  startDays: number;
  playing: boolean;
  speed: number;
  cameraShot: CameraShot;
  mode: ReplayMode;
  freeOrbit: boolean;
  celestialBody: CelestialBody;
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
  setTDays: (next: number) => void;
  stepPlayback: (dtRealSec: number) => void;
  togglePlay: () => void;
  setPlaying: (next: boolean) => void;
  setSpeed: (next: number) => void;
  setCameraShot: (shot: CameraShot) => void;
  setFreeOrbit: (enabled: boolean) => void;
  setMode: (mode: ReplayMode) => void;
  toggleCelestialBody: () => void;
  setBurnSizeScale: (scale: number) => void;
  approveBurn: () => void;
  revealFinalOutcome: () => Promise<void>;
  resetReplay: () => void;
  setRecordingOverlay: (title: string | null, closingVisible: boolean, captionOverride?: string | null) => void;
}

function computeStartDays(payload: ReplayPayload): number {
  const firstPre = payload.cdms[0];
  if (!firstPre) return 6.0;
  return Number(Math.max(4.5, Math.min(7.5, firstPre.time_to_tca + 0.15)).toFixed(2));
}

export const useReplayStore = create<ReplayStoreState>((set, get) => ({
  eventId: DEMO_CONFIG.scenes.rising_threat.event_id,
  scene: "rising_threat",
  tDays: 5.8,
  startDays: 5.8,
  playing: false,
  speed: 1,
  cameraShot: "establishing",
  mode: "interactive",
  freeOrbit: false,
  celestialBody: "earth",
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
      const startDays = computeStartDays(payload);
      set({
        payload,
        eventId: payload.event_id,
        startDays,
        tDays: startDays,
        cameraShot: "establishing",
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

  setTDays: (next) => {
    const { payload, freeOrbit } = get();
    const clamped = Math.max(0, Math.min(get().startDays, next));
    set({
      tDays: clamped,
      cameraShot: freeOrbit ? get().cameraShot : deriveCameraShot(clamped, payload?.cutoff_days ?? 2.0),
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

    // Pause briefly (~0.9s) cleanly right at the T-48h boundary to emphasize the freeze decision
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
    if (!state.playing && state.tDays <= 0.02) {
      set({
        tDays: state.startDays,
        didFreezeHoldForEvent: false,
        freezePauseRemainingSec: 0,
        playing: true,
      });
      return;
    }
    set({ playing: !state.playing });
  },

  setPlaying: (playing) => set({ playing }),

  setSpeed: (speed) => set({ speed: Math.max(0.25, Math.min(4, speed)) }),

  setCameraShot: (cameraShot) => set({ cameraShot, freeOrbit: false }),

  setFreeOrbit: (freeOrbit) => set({ freeOrbit }),

  setMode: (mode) =>
    set({
      mode,
      recordingClosingVisible: false,
      recordingSceneCardTitle: null,
      captionOverride: null,
    }),

  toggleCelestialBody: () =>
    set((s) => ({ celestialBody: s.celestialBody === "earth" ? "moon" : "earth" })),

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
      playing: false,
      revealedOutcome: false,
      freezePauseRemainingSec: 0,
      didFreezeHoldForEvent: false,
      cameraShot: "establishing",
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
