import { useState } from "react";
import { submitAuditAction } from "../api/client";
import type {
  AuditLogEntry,
  ConsoleTab,
  EventDetailResponse,
} from "../types/api";
import { formatDecisionLabel } from "../utils/format";
import { ConjunctionGlobe } from "./ConjunctionGlobe";
import { RiskChart } from "./RiskChart";
import { VerdictCard } from "./VerdictCard";
import { WhyDrawer } from "./WhyDrawer";

interface EventDetailProps {
  detail: EventDetailResponse | null;
  loading: boolean;
  apiOnline: boolean;
  activeCostRatio: number;
  onAuditRecorded: (entry: AuditLogEntry) => void;
  onNavigateTab: (tab: ConsoleTab) => void;
}

export function EventDetail({
  detail,
  loading,
  apiOnline,
  activeCostRatio,
  onAuditRecorded,
  onNavigateTab,
}: EventDetailProps) {
  const [submitting, setSubmitting] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-[#243554] bg-[#111A2D] text-sm text-[#94A3B8]">
        Loading telemetry...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-[#243554] bg-[#111A2D] text-sm text-[#94A3B8]">
        Select an event to review.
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
      setActionError(err instanceof Error ? err.message : "Failed to save decision");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative space-y-4">
      {/* Focused Workspace: RiskChart (Center) + Compact 3D Close Approach + VerdictCard (Right) */}
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-8">
          <RiskChart
            eventId={summary.event_id}
            cdmHistory={cdm_history}
            predictedFinalRisk={summary.predicted_final_log10_risk}
            confidenceInterval={risk_confidence_interval}
            persistenceLastRisk={baseline_comparison.persistence_last_risk}
            cutoffDays={cutoff_days}
            showingIllustrative={!apiOnline}
          />

          {/* Compact 3-Metric Strip */}
          <div className="grid gap-3 rounded-2xl border border-[#243554] bg-[#111A2D] px-5 py-3.5 sm:grid-cols-3">
            <div>
              <span className="block text-xs text-[#94A3B8]">Selected Event</span>
              <span className="font-mono text-base font-bold text-[#F1F5F9]">
                {summary.event_id}
              </span>
            </div>
            <div>
              <span className="block text-xs text-[#94A3B8]">Latest Observed</span>
              <span
                className="font-mono text-base font-bold text-[#5CC2F2] tabular-nums"
                title="Latest pre-48h log10(risk) message"
              >
                {summary.last_risk.toFixed(2)} log10
              </span>
            </div>
            <div>
              <span className="block text-xs text-[#94A3B8]">Persistence Baseline</span>
              <span className="font-mono text-base font-bold text-[#CBD5E1]">
                {formatDecisionLabel(baseline_comparison.persistence_decision)}
              </span>
            </div>
          </div>

          {actionError && (
            <div className="rounded-xl border border-[#C8412D]/60 bg-[#C8412D]/15 px-4 py-2.5 text-sm text-[#F27D6D]">
              {actionError}
            </div>
          )}
        </div>

        <div className="space-y-3 xl:col-span-4">
          {/* Compact Close-Approach Orbital Preview (matches Event Monitor 3D layout) */}
          <div className="relative h-[136px] overflow-hidden rounded-2xl border border-[#243554] bg-[#0B1324]">
            <ConjunctionGlobe
              eventId={summary.event_id}
              decision={summary.decision}
              missDistanceMeters={summary.last_miss_distance}
            />
            <span className="glass-overlay pointer-events-none absolute left-3 top-2.5 rounded-md border border-[#243554] px-2 py-0.5 text-xs font-semibold text-[#CBD5E1]">
              Close Approach
            </span>
          </div>

          <VerdictCard
            summary={summary}
            decisionThreshold={decision_threshold}
            submitting={submitting}
            onApprove={(note) => recordDecision("APPROVE", note)}
            onOverride={(note) => recordDecision("OVERRIDE", note)}
            onOpenWhy={() => setWhyOpen(true)}
          />
        </div>
      </div>

      <WhyDrawer
        open={whyOpen}
        eventId={summary.event_id}
        drivers={key_drivers}
        showingIllustrative={!apiOnline}
        onClose={() => setWhyOpen(false)}
        onOpenStability={() => onNavigateTab("stability")}
      />
    </div>
  );
}
