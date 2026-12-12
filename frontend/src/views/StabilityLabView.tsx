import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { runStabilityLab } from "../api/client";
import { StabilityChips } from "../components/StabilityChips";
import type {
  EvaluationReportResponse,
  EventDetailResponse,
  StabilityReport,
} from "../types/api";
import { formatDecisionLabel } from "../utils/format";

interface StabilityLabViewProps {
  detail: EventDetailResponse | null;
  evaluationReport: EvaluationReportResponse | null;
  loading: boolean;
  apiOnline: boolean;
  isMockMode: boolean;
  activeCostRatio: number;
}

export function StabilityLabView({
  detail,
  evaluationReport,
  loading,
  apiOnline,
  isMockMode,
  activeCostRatio,
}: StabilityLabViewProps) {
  const [liveReport, setLiveReport] = useState<StabilityReport | null>(null);
  const [retesting, setRetesting] = useState(false);
  const [showEmpirical, setShowEmpirical] = useState(false);

  useEffect(() => {
    setLiveReport(null);
  }, [detail?.summary.event_id, activeCostRatio]);

  if (loading) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-[#243554] bg-[#111A2D] text-sm text-[#94A3B8]">
        Running perturbation suite...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-[#243554] bg-[#111A2D] text-sm text-[#94A3B8]">
        Select an event from the queue to test decision stability.
      </div>
    );
  }

  const activeStability = liveReport ?? detail.stability;
  const passedCount = activeStability.checks.filter((c) => !c.flipped).length;
  const totalCount = Math.max(1, activeStability.checks.length);
  const emp = evaluationReport?.empirical_stability;

  async function handleRerun() {
    if (!apiOnline || !detail) return;
    setRetesting(true);
    try {
      const report = await runStabilityLab({
        event_id: detail.summary.event_id,
        cost_ratio: activeCostRatio,
      });
      setLiveReport(report);
    } finally {
      setRetesting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-5 rounded-2xl border border-[#243554] bg-[#111A2D] p-5">
        {/* Clean Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-lg font-bold text-[#F1F5F9]">Stability Lab</h2>
              <span className="font-mono text-sm font-semibold text-[#5CC2F2]">
                {detail.summary.event_id}
              </span>
              {(isMockMode || !apiOnline) && (
                <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F2A93B]">
                  Illustrative
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-[#CBD5E1]">
              Base verdict:{" "}
              <strong className="text-[#F1F5F9]">
                {formatDecisionLabel(detail.summary.decision)}
              </strong>{" "}
              · Held{" "}
              <strong
                className={
                  activeStability.status === "FIRM"
                    ? "text-[#2BB3A8]"
                    : activeStability.status === "BORDERLINE"
                      ? "text-[#F2A93B]"
                      : "text-[#F27D6D]"
                }
              >
                {passedCount}/{totalCount} ({activeStability.status})
              </strong>
            </p>
          </div>

          {apiOnline && (
            <button
              type="button"
              disabled={retesting}
              onClick={() => void handleRerun()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#243554] bg-[#0B1324] px-4 py-2 text-xs font-semibold text-[#5CC2F2] hover:border-[#5CC2F2]/60 disabled:opacity-40"
            >
              <RefreshCw className={`h-4 w-4 ${retesting ? "animate-spin" : ""}`} aria-hidden="true" />
              <span>Re-run checks</span>
            </button>
          )}
        </div>

        {/* 5 Staggered Flip Chips */}
        <StabilityChips eventId={detail.summary.event_id} checks={activeStability.checks} />

        {/* Collapsible Empirical Error-Rate Proof */}
        {emp && (
          <div className="border-t border-[#243554] pt-4">
            <button
              type="button"
              onClick={() => setShowEmpirical((prev) => !prev)}
              className="inline-flex min-h-[44px] w-full items-center justify-between rounded-xl border border-[#243554] bg-[#0B1324] px-4 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#354C75]"
            >
              <span>Held-out validation summary ({emp.firm_count + emp.flagged_count} events)</span>
              {showEmpirical ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {showEmpirical && (
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-[#243554] bg-[#0B1324] p-3.5">
                  <span className="block text-xs text-[#94A3B8]">Flagged Error Rate</span>
                  <span className="mt-1 block font-mono text-xl font-bold text-[#F27D6D] tabular-nums">
                    {(emp.flagged_error_rate * 100).toFixed(2)}%
                  </span>
                </div>
                <div className="rounded-xl border border-[#243554] bg-[#0B1324] p-3.5">
                  <span className="block text-xs text-[#94A3B8]">Firm Error Rate</span>
                  <span className="mt-1 block font-mono text-xl font-bold text-[#2BB3A8] tabular-nums">
                    {(emp.firm_error_rate * 100).toFixed(2)}%
                  </span>
                </div>
                <div className="rounded-xl border border-[#243554] bg-[#0B1324] p-3.5">
                  <span className="block text-xs text-[#94A3B8]">Risk Multiplier</span>
                  <span className="mt-1 block font-mono text-xl font-bold text-[#F2A93B] tabular-nums">
                    {emp.error_rate_ratio.toFixed(1)}×
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
