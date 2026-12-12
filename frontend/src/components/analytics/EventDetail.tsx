import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Orbit, RotateCcw, Unlock } from "lucide-react";
import { fetchEventReplay, submitAuditAction } from "../../api/client";
import { MOCK_REPLAY } from "../../mocks/sampleEvents";
import type {
  AuditLogEntry,
  EventDetailResponse,
  EventReplayResponse,
} from "../../types/api";
import { formatDecisionLabel } from "../../utils/format";
import { OrbitalGlobe3D } from "../globe/OrbitalGlobe3D";
import { RiskChart } from "./RiskChart";
import { VerdictCard } from "./VerdictCard";
import { ReasoningPanel } from "./ReasoningPanel";

interface EventDetailProps {
  detail: EventDetailResponse | null;
  loading: boolean;
  apiOnline: boolean;
  isMockMode: boolean;
  activeCostRatio: number;
  onAuditRecorded: (entry: AuditLogEntry) => void;
  onReplayRevealed?: (eventId: string, finalRisk: number, modelVersion: string) => void;
}

export function EventDetail({
  detail,
  loading,
  apiOnline,
  isMockMode,
  activeCostRatio,
  onAuditRecorded,
  onReplayRevealed,
}: EventDetailProps) {
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cdmExpanded, setCdmExpanded] = useState(false);
  const [viewerExpanded, setViewerExpanded] = useState(true);

  const [replayData, setReplayData] = useState<EventReplayResponse | null>(null);
  const [revealing, setRevealing] = useState(false);

  useEffect(() => {
    setReplayData(null);
    setActionError(null);
  }, [detail?.summary.event_id]);

  if (loading) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-subtle bg-surface text-sm text-secondary">
        Loading conjunction telemetry...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-subtle bg-surface text-sm text-secondary">
        Select an event to open the Collision Center.
      </div>
    );
  }

  const {
    summary,
    cdm_history,
    key_drivers,
    risk_confidence_interval,
    baseline_comparison,
    cutoff_days,
    decision_threshold,
  } = detail;

  async function recordDecision(action: "APPROVE" | "OVERRIDE", note: string) {
    setSubmitting(true);
    setActionError(null);
    try {
      const entry = await submitAuditAction({
        event_id: summary.event_id,
        action,
        cost_ratio: activeCostRatio,
        operator_note: note,
      });
      onAuditRecorded(entry);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to save operator decision");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInlineReveal() {
    if (replayData) {
      setReplayData(null);
      return;
    }
    setActionError(null);

    if (!apiOnline && !isMockMode) {
      const mock = MOCK_REPLAY[summary.event_id] ?? null;
      if (mock) {
        setReplayData(mock);
        onReplayRevealed?.(summary.event_id, mock.final_risk, detail?.model_version ?? "v1");
      } else {
        setActionError("Backend offline — open Mission Replay or choose a curated demo event.");
      }
      return;
    }

    setRevealing(true);
    try {
      const res = await fetchEventReplay(summary.event_id);
      setReplayData(res);
      onReplayRevealed?.(summary.event_id, res.final_risk, detail?.model_version ?? "v1");
    } catch (err) {
      const fallback = MOCK_REPLAY[summary.event_id] ?? null;
      if (fallback) {
        setReplayData(fallback);
        onReplayRevealed?.(summary.event_id, fallback.final_risk, detail?.model_version ?? "v1");
      } else {
        setActionError(err instanceof Error ? err.message : "Failed to reveal post-cutoff outcome");
      }
    } finally {
      setRevealing(false);
    }
  }

  function handleFocusReasoning() {
    const el = document.getElementById("reasoning-panel");
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <span className="block font-mono text-[10px] uppercase tracking-widest text-secondary">
              Collision Center
            </span>
            <h2 className="font-mono text-lg font-bold text-ink">{summary.event_id}</h2>
          </div>

          <span className="hidden h-7 w-px bg-subtle sm:block" aria-hidden="true" />

          <div className="text-xs text-secondary">
            <span>Pre-48h Latest: </span>
            <span className="font-mono font-semibold text-ink">
              {summary.last_risk.toFixed(2)} log10
            </span>
            <span className="mx-2">·</span>
            <span>Baseline: </span>
            <span className="font-mono font-semibold text-ink">
              {formatDecisionLabel(baseline_comparison.persistence_decision)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewerExpanded((prev) => !prev)}
            data-testid="event-toggle-3d"
            aria-expanded={viewerExpanded}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-3.5 font-mono text-xs font-medium text-ink transition hover:border-accentCyan/60"
          >
            <Orbit className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#5CC2F2]" aria-hidden="true" />
            <span>{viewerExpanded ? "Collapse 3D View" : "Expand 3D View"}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleInlineReveal()}
            disabled={revealing}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-4 font-mono text-xs font-semibold text-ink transition hover:border-accentAmber/70 disabled:opacity-50"
          >
            {replayData ? (
              <>
                <RotateCcw className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
                <span>Re-freeze at T-48h</span>
              </>
            ) : (
              <>
                <Unlock className="h-3.5 w-3.5 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
                <span>{revealing ? "Revealing..." : "Reveal final CDM"}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {viewerExpanded && (
        <OrbitalGlobe3D
          mode="encounter"
          selectedEvent={summary}
          selectedDetail={detail}
          heightClassName="h-[270px] sm:h-[310px]"
        />
      )}

      {actionError && (
        <div className="rounded-xl border border-[#E5533D]/60 bg-[#E5533D]/15 px-4 py-2.5 text-sm text-[#B91C1C] dark:text-[#F87171]">
          {actionError}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          <RiskChart
            eventId={summary.event_id}
            cdmHistory={cdm_history}
            predictedFinalRisk={summary.predicted_final_log10_risk}
            confidenceInterval={risk_confidence_interval}
            persistenceLastRisk={baseline_comparison.persistence_last_risk}
            cutoffDays={cutoff_days}
            revealedPostCutoff={replayData?.post_cutoff_cdms ?? null}
            revealedFinalRisk={replayData?.final_risk ?? null}
            lockedOverlay={false}
            showingIllustrative={isMockMode || !apiOnline}
          />

          <ReasoningPanel
            eventId={summary.event_id}
            summary={summary}
            drivers={key_drivers}
            baselineComparison={baseline_comparison}
            showingIllustrative={isMockMode || !apiOnline}
          />

          {/* Collapsible Pre-Cutoff CDM History Table */}
          <div className="rounded-2xl border border-subtle bg-surface p-4">
            <button
              type="button"
              onClick={() => setCdmExpanded((prev) => !prev)}
              aria-expanded={cdmExpanded}
              className="flex min-h-[44px] w-full items-center justify-between text-left"
            >
              <div>
                <span className="font-display text-sm font-bold text-ink">
                  Pre-48h CDM Sequence
                </span>
                <span className="ml-2 font-mono text-xs text-secondary">
                  ({cdm_history.length} frozen messages)
                </span>
              </div>
              {cdmExpanded ? (
                <ChevronUp className="h-4 w-4 text-secondary" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-secondary" aria-hidden="true" />
              )}
            </button>

            {cdmExpanded && (
              <div className="mt-3 overflow-x-auto rounded-xl border border-subtle">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="bg-elevated text-[11px] uppercase tracking-wider text-secondary">
                    <tr>
                      <th className="px-3 py-2.5">Days to TCA</th>
                      <th className="px-3 py-2.5">log10(risk)</th>
                      <th className="px-3 py-2.5">Miss (m)</th>
                      <th className="px-3 py-2.5">Rel Speed (m/s)</th>
                      <th className="px-3 py-2.5">Mahalanobis</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {[...cdm_history]
                      .sort((a, b) => b.time_to_tca - a.time_to_tca)
                      .map((row, idx) => (
                        <tr key={`${row.time_to_tca}-${idx}`} className="hover:bg-elevated/45">
                          <td className="px-3 py-2 tabular-nums text-ink">
                            T-{row.time_to_tca.toFixed(2)}d
                          </td>
                          <td className="px-3 py-2 tabular-nums text-ink">
                            {row.risk.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-secondary">
                            {row.miss_distance.toFixed(1)}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-secondary">
                            {row.relative_speed.toFixed(0)}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-secondary">
                            {row.mahalanobis_distance.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="xl:col-span-4">
          <VerdictCard
            summary={summary}
            decisionThreshold={decision_threshold}
            submitting={submitting}
            onApprove={(note) => recordDecision("APPROVE", note)}
            onOverride={(note) => recordDecision("OVERRIDE", note)}
            onOpenWhy={handleFocusReasoning}
          />
        </div>
      </div>
    </div>
  );
}
