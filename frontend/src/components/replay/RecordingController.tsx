import { useEffect, useMemo, useState } from "react";
import { DEMO_CONFIG } from "../../replay/adapter";
import { interpolateEncounterState } from "../../replay/geometry";
import type { ReplaySceneId } from "../../replay/types";
import { useReplayStore } from "../../replay/useReplayStore";
import { CaptionBar } from "./CaptionBar";
import { ReplayStage } from "./ReplayStage";

const RECORD_SEQUENCE: ReadonlyArray<{
  scene: ReplaySceneId;
  cardTitle: string;
  cardSubtitle: string;
  titleSec: number;
  playSec: number;
}> = [
  {
    scene: "rising_threat",
    cardTitle: `Scene 1 · Rising Threat (${DEMO_CONFIG.scenes.rising_threat.event_id})`,
    cardSubtitle: "Naive baseline misses risk surge. OrbitGuard forecasts MANOEUVRE at T-48h.",
    titleSec: 2.2,
    playSec: 21.0,
  },
  {
    scene: "harmless_pass",
    cardTitle: `Scene 2 · Harmless Pass (${DEMO_CONFIG.scenes.harmless_pass.event_id})`,
    cardSubtitle: "Covariance shrinks cleanly. Both agree NO MANOEUVRE — fuel conserved.",
    titleSec: 2.0,
    playSec: 20.5,
  },
  {
    scene: "uncertain_fragile",
    cardTitle: `Scene 3 · Uncertain / Fragile (${DEMO_CONFIG.scenes.uncertain_fragile.event_id})`,
    cardSubtitle: "1/5 stability score triggers human review flag instead of auto-verdict.",
    titleSec: 2.0,
    playSec: 20.5,
  },
];

// Total duration = (2.2+21.0) + (2.0+20.5) + (2.0+20.5) + 5.0 closing = 73.2s
const CLOSING_CARD_SEC = 5.0;

export function RecordingController() {
  const payload = useReplayStore((s) => s.payload);
  const tDays = useReplayStore((s) => s.tDays);
  const burnApproved = useReplayStore((s) => s.burnApproved);
  const burnSizeScale = useReplayStore((s) => s.burnSizeScale);
  const revealedOutcome = useReplayStore((s) => s.revealedOutcome);
  const recordingSceneCardTitle = useReplayStore((s) => s.recordingSceneCardTitle);
  const recordingClosingVisible = useReplayStore((s) => s.recordingClosingVisible);

  const loadScene = useReplayStore((s) => s.loadScene);
  const setMode = useReplayStore((s) => s.setMode);
  const setTDays = useReplayStore((s) => s.setTDays);
  const setPlaying = useReplayStore((s) => s.setPlaying);
  const setRecordingOverlay = useReplayStore((s) => s.setRecordingOverlay);

  const [activeCardSub, setActiveCardSub] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    setMode("recording");

    async function runDirectorTimeline() {
      const waitMs = (ms: number) =>
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, ms);
        });

      for (const item of RECORD_SEQUENCE) {
        if (cancelled) return;
        setActiveCardSub(item.cardSubtitle);
        setRecordingOverlay(item.cardTitle, false, null);
        await loadScene(item.scene, { autoplay: false, prefetchOutcome: true });
        if (cancelled) return;

        await waitMs(item.titleSec * 1000);
        if (cancelled) return;

        setRecordingOverlay(null, false, null);

        const loadedStart = useReplayStore.getState().startDays;
        const startTimeMs = performance.now();
        const playDurationMs = item.playSec * 1000;

        await new Promise<void>((resolve) => {
          function stepRecordClock(now: number) {
            if (cancelled) {
              resolve();
              return;
            }
            const progress = Math.min(1, (now - startTimeMs) / playDurationMs);
            // Non-uniform smooth ease so early tracking advances quickly & close approach slows dramatically
            const easedProgress =
              progress < 0.45
                ? progress * 1.2
                : progress < 0.72
                  ? 0.54 + (progress - 0.45) * 0.65
                  : 0.7155 + (progress - 0.72) * 1.016;
            const nextT = Math.max(0, loadedStart * (1 - Math.min(1, easedProgress)));
            setTDays(nextT);
            if (nextT <= 0.15) {
              useReplayStore.setState({ revealedOutcome: true });
            }

            if (progress < 1) {
              window.requestAnimationFrame(stepRecordClock);
            } else {
              resolve();
            }
          }
          window.requestAnimationFrame(stepRecordClock);
        });
      }

      if (cancelled) return;
      setPlaying(false);
      setRecordingOverlay(null, true, null);
      await waitMs(CLOSING_CARD_SEC * 1000);
    }

    void runDirectorTimeline();
    return () => {
      cancelled = true;
    };
  }, [loadScene, setMode, setPlaying, setRecordingOverlay, setTDays]);

  const frame = useMemo(() => {
    if (!payload) return null;
    return interpolateEncounterState(payload, tDays, {
      burnApproved,
      burnSizeScale,
      revealedOutcome,
    });
  }, [payload, tDays, burnApproved, burnSizeScale, revealedOutcome]);

  return (
    <div
      data-testid="recording-stage-root"
      className="fixed inset-0 z-50 flex h-screen w-screen flex-col items-center justify-center bg-[#05080F] text-[#F1F5F9]"
    >
      {frame && (
        <div className="relative h-full w-full max-h-[1080px] max-w-[1920px]">
          <ReplayStage frame={frame} compactHeightClass="h-full" />

          {/* Clean unobtrusive bottom caption bar */}
          {!recordingClosingVisible && !recordingSceneCardTitle && (
            <div className="pointer-events-none absolute bottom-10 left-1/2 w-full max-w-3xl -translate-x-1/2 px-6">
              <CaptionBar largeType />
            </div>
          )}

          {/* Scene Title Card */}
          {recordingSceneCardTitle && (
            <div
              data-testid="recording-scene-card"
              className="glass-overlay absolute inset-0 flex flex-col items-center justify-center bg-[#05080F]/85 px-8 text-center"
            >
              <span className="font-mono text-xs uppercase tracking-[0.25em] text-[#22D3EE]">
                OrbitGuard AI · Held-Out Case
              </span>
              <h1 className="mt-3 font-display text-4xl font-bold tracking-tight sm:text-5xl">
                {recordingSceneCardTitle}
              </h1>
              <p className="mt-3 max-w-2xl text-lg text-[#94A3B8]">{activeCardSub}</p>
            </div>
          )}

          {/* Final Closing Card */}
          {recordingClosingVisible && (
            <div
              data-testid="recording-complete"
              className="glass-overlay absolute inset-0 flex flex-col items-center justify-center bg-[#05080F]/92 px-8 text-center"
            >
              <span className="font-mono text-xs uppercase tracking-[0.28em] text-[#22D3EE]">
                Neural Knights · StarForge SW-5
              </span>
              <h1 className="mt-4 max-w-3xl font-display text-4xl font-bold tracking-tight sm:text-6xl">
                Predict early. Decide intelligently. Preserve satellites.
              </h1>
              <p className="mt-4 font-mono text-sm text-[#94A3B8]">
                Recommendation only. An operator approves every action.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
