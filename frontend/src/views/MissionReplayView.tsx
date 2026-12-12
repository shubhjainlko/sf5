import { useEffect, useState } from "react";
import { fetchEventReplay } from "../api/client";
import { ReplayReveal } from "../components/ReplayReveal";
import { MOCK_REPLAY } from "../mocks/sampleEvents";
import type { EventDetailResponse, EventReplayResponse } from "../types/api";

interface MissionReplayViewProps {
  detail: EventDetailResponse | null;
  loading: boolean;
  apiOnline: boolean;
  isMockMode: boolean;
  onReplayRevealed: (eventId: string, finalRisk: number, modelVersion: string) => void;
}

export function MissionReplayView({
  detail,
  loading,
  apiOnline,
  isMockMode,
  onReplayRevealed,
}: MissionReplayViewProps) {
  const [replayData, setReplayData] = useState<EventReplayResponse | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReplayData(null);
    setError(null);
  }, [detail?.summary.event_id]);

  if (loading) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-subtle bg-surface text-sm text-secondary">
        Loading replay telemetry...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-subtle bg-surface text-sm text-secondary">
        Select an event from the queue to launch Mission Replay.
      </div>
    );
  }

  async function handleReveal() {
    if (!detail || replayData) return;
    setError(null);

    if (!apiOnline && !isMockMode) {
      const mock = MOCK_REPLAY[detail.summary.event_id] ?? null;
      if (mock) {
        setReplayData(mock);
        onReplayRevealed(detail.summary.event_id, mock.final_risk, detail.model_version);
      } else {
        setError("Backend offline — pick a preset event or start FastAPI for replay.");
      }
      return;
    }

    setRevealing(true);
    try {
      const res = await fetchEventReplay(detail.summary.event_id);
      setReplayData(res);
      onReplayRevealed(detail.summary.event_id, res.final_risk, detail.model_version);
    } catch (err) {
      const fallback = MOCK_REPLAY[detail.summary.event_id] ?? null;
      if (fallback) {
        setReplayData(fallback);
        onReplayRevealed(detail.summary.event_id, fallback.final_risk, detail.model_version);
      } else {
        setError(err instanceof Error ? err.message : "Failed to load replay outcome.");
      }
    } finally {
      setRevealing(false);
    }
  }

  return (
    <ReplayReveal
      detail={detail}
      replayData={replayData}
      revealing={revealing}
      error={error}
      showingIllustrative={isMockMode || !apiOnline}
      onReveal={() => void handleReveal()}
      onReset={() => {
        setReplayData(null);
        setError(null);
      }}
    />
  );
}
