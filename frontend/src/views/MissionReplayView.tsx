import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { interpolateEncounterState } from "../replay/geometry";
import { MIN_TDAYS } from "../replay/timeWarp";
import { useReplayStore } from "../replay/useReplayStore";
import { CaptionBar } from "../components/replay/CaptionBar";
import { ReasonDrawer } from "../components/replay/ReasonDrawer";
import { RecordingController } from "../components/replay/RecordingController";
import { ReplayStage } from "../components/replay/ReplayStage";
import { RiskTimeline } from "../components/replay/RiskTimeline";
import { SceneSwitcher } from "../components/replay/SceneSwitcher";
import { StageRail } from "../components/replay/StageRail";
import { VerdictCard } from "../components/replay/VerdictCard";
import { DecisionRibbon } from "../components/analytics/DecisionRibbon";
import type { CuratedDemos, EventDetailResponse } from "../types/api";
import type { ReplaySceneId } from "../replay/types";

interface MissionReplayViewProps {
  detail?: EventDetailResponse | null;
  curatedDemos?: CuratedDemos | null;
  loading?: boolean;
  apiOnline?: boolean;
  isMockMode?: boolean;
  onSelectEvent?: (eventId: string) => void;
  onReplayRevealed?: (eventId: string, finalRisk: number, modelVersion: string) => void;
}

function resolveSceneForEvent(
  eventId: string,
  detail: EventDetailResponse | null,
  curatedDemos: CuratedDemos | null
): ReplaySceneId {
  if (eventId === curatedDemos?.low_risk_event_id) return "harmless_pass";
  if (eventId === curatedDemos?.fragile_event_id) return "uncertain_fragile";
  if (eventId === curatedDemos?.rising_risk_event_id) return "rising_threat";
  if (detail && detail.summary.stability_status !== "FIRM") return "uncertain_fragile";
  if (detail && detail.summary.decision === "MANOEUVRE") return "rising_threat";
  return "harmless_pass";
}

export function MissionReplayView({
  detail = null,
  curatedDemos = null,
  loading: _loading = false,
  apiOnline: _apiOnline = false,
  isMockMode: _isMockMode = false,
  onSelectEvent,
  onReplayRevealed,
}: MissionReplayViewProps) {
  const [searchParams] = useSearchParams();
  const isRecordingParam = searchParams.get("record") === "1";

  const payload = useReplayStore((s) => s.payload);
  const storeEventId = useReplayStore((s) => s.eventId);
  const storeLoading = useReplayStore((s) => s.loading);
  const tDays = useReplayStore((s) => s.tDays);
  const mode = useReplayStore((s) => s.mode);
  const burnApproved = useReplayStore((s) => s.burnApproved);
  const burnSizeScale = useReplayStore((s) => s.burnSizeScale);
  const revealedOutcome = useReplayStore((s) => s.revealedOutcome);
  const error = useReplayStore((s) => s.error);

  const loadScene = useReplayStore((s) => s.loadScene);
  const togglePlay = useReplayStore((s) => s.togglePlay);
  const setTDays = useReplayStore((s) => s.setTDays);
  const playing = useReplayStore((s) => s.playing);
  const setPlaying = useReplayStore((s) => s.setPlaying);

  const [reasonOpen, setReasonOpen] = useState(false);
  const [escalatePaused, setEscalatePaused] = useState(false);

  const isEscalatedScene = Boolean(payload?.prediction.review_flag);
  useEffect(() => {
    if (isEscalatedScene && payload && tDays <= payload.cutoff_days) {
      if (playing) setPlaying(false);
      setEscalatePaused(true);
    } else {
      setEscalatePaused(false);
    }
  }, [isEscalatedScene, payload, tDays, playing, setPlaying]);

  // Fire toast callback cleanly when user reveals post-48h outcome interactively
  useEffect(() => {
    if (!isRecordingParam && revealedOutcome && payload?.outcome) {
      onReplayRevealed?.(payload.event_id, payload.outcome.final_log10, payload.model_version);
    }
  }, [isRecordingParam, revealedOutcome, payload, onReplayRevealed]);

  // Keep Replay synced to active selected event or fallback curated rising-risk demo
  useEffect(() => {
    if (isRecordingParam || storeLoading) return;
    const activeEventId = detail?.summary.event_id ?? curatedDemos?.rising_risk_event_id ?? null;
    if (activeEventId && storeEventId !== activeEventId) {
      const targetScene = resolveSceneForEvent(activeEventId, detail, curatedDemos);
      void loadScene(targetScene, {
        eventIdOverride: activeEventId,
        autoplay: false,
      });
      return;
    }
    if (!payload && _isMockMode && !activeEventId) {
      void loadScene("rising_threat", { autoplay: false });
    }
  }, [isRecordingParam, storeLoading, storeEventId, detail, curatedDemos, payload, _isMockMode, loadScene]);

  // Keep Presentation keyboard shortcuts active (Space, Arrows bounded [7.0, MIN_TDAYS], 1/2/3)
  useEffect(() => {
    if (isRecordingParam) return;
    function onKeyDown(event: KeyboardEvent) {
      const tag = document.activeElement?.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        const state = useReplayStore.getState();
        setTDays(Math.min(state.startDays, state.tDays + 0.35));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        const state = useReplayStore.getState();
        setTDays(Math.max(MIN_TDAYS, state.tDays - 0.35));
      } else if (event.key === "1") {
        const id = curatedDemos?.low_risk_event_id;
        if (id) onSelectEvent?.(id);
        void loadScene("harmless_pass", { eventIdOverride: id ?? undefined, autoplay: true });
      } else if (event.key === "2") {
        const id = curatedDemos?.rising_risk_event_id;
        if (id) onSelectEvent?.(id);
        void loadScene("rising_threat", { eventIdOverride: id ?? undefined, autoplay: true });
      } else if (event.key === "3") {
        const id = curatedDemos?.fragile_event_id;
        if (id) onSelectEvent?.(id);
        void loadScene("uncertain_fragile", { eventIdOverride: id ?? undefined, autoplay: true });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isRecordingParam, togglePlay, setTDays, loadScene, curatedDemos, onSelectEvent]);

  const frame = useMemo(() => {
    if (!payload) return null;
    return interpolateEncounterState(payload, tDays, {
      burnApproved,
      burnSizeScale,
      revealedOutcome,
    });
  }, [payload, tDays, burnApproved, burnSizeScale, revealedOutcome]);

  if (isRecordingParam) {
    return <RecordingController />;
  }

  const isPresentation = mode === "presentation";

  return (
    <div className="space-y-4">
      <SceneSwitcher curatedDemos={curatedDemos} onSelectEvent={onSelectEvent} />

      {escalatePaused && (
        <div
          role="status"
          data-testid="replay-escalate-pause"
          className="rounded-xl border border-[#F2A93B]/60 bg-[#F2A93B]/15 px-4 py-2.5 text-sm font-semibold text-[#FCD34D]"
        >
          Decision is fragile. A human reviews.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#E5533D]/60 bg-[#E5533D]/15 px-4 py-3 text-sm text-[#F87171]">
          {error}
        </div>
      )}

      {!frame || !payload ? (
        <div className="flex h-[520px] items-center justify-center rounded-2xl border border-[#1B2A44] bg-[#0C1424] text-sm text-[#94A3B8]">
          Loading 3D Conjunction Replay {detail ? `for ${detail.summary.event_id}` : ""}...
        </div>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-12">
            {/* Left Stage Rail */}
            <div className="xl:col-span-3">
              <StageRail largeType={isPresentation} />
            </div>

            {/* Center 3D Orbit -> Encounter Stage + Subtitles */}
            <div className="space-y-3 xl:col-span-6">
              <ReplayStage frame={frame} />
              <CaptionBar largeType={isPresentation} />
            </div>

            {/* Right Decision Verdict & Baseline Side-by-Side */}
            <div className="xl:col-span-3">
              <VerdictCard largeType={isPresentation} onOpenWhy={() => setReasonOpen(true)} />
            </div>
          </div>

          {/* Bottom Synchronized Risk Timeline */}
          <RiskTimeline />

          {/* Decision Evolution Ribbon synced with replay playhead */}
          <DecisionRibbon
            eventId={payload.event_id}
            apiOnline={_apiOnline && !payload.provenance.is_illustrative}
            isMockMode={_isMockMode}
            activeDaysToTca={tDays}
          />
        </>
      )}

      <ReasonDrawer open={reasonOpen} onClose={() => setReasonOpen(false)} />
    </div>
  );
}
