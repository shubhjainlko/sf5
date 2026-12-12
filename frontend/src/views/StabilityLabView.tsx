import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FlaskConical, RefreshCw, ShieldAlert } from "lucide-react";
import { runStabilityLab } from "../api/client";
import type {
  EvaluationReportResponse,
  EventDetailResponse,
  StabilityReport,
} from "../types/api";
import {
  formatDecisionLabel,
  getDecisionBadgeClasses,
  getStabilityBadgeClasses,
} from "../utils/format";

interface StabilityLabViewProps {
  detail: EventDetailResponse | null;
  evaluationReport: EvaluationReportResponse | null;
  loading: boolean;
  apiOnline: boolean;
  activeCostRatio: number;
}

function formatDeltaProbability(delta: number): string {
  if (Math.abs(delta) < 0.0005) {
    return delta < 0 ? "-0.000" : "+0.000";
  }
  return `${delta >= 0 ? "+" : ""}${delta.toFixed(3)}`;
}

export function StabilityLabView({
  detail,
  evaluationReport,
  loading,
  apiOnline,
  activeCostRatio,
}: StabilityLabViewProps) {
  const [liveReport, setLiveReport] = useState<StabilityReport | null>(null);
  const [retesting, setRetesting] = useState(false);

  useEffect(() => {
    setLiveReport(null);
  }, [detail?.summary.event_id, activeCostRatio]);

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center rounded-xl border border-subtle bg-surface text-sm text-muted">
        Running 5-scenario Decision Stability Lab...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-96 items-center justify-center rounded-xl border border-subtle bg-surface text-sm text-muted">
        Select an event from the queue to run its 5-scenario stress-test suite.
      </div>
    );
  }

  const activeStability = liveReport ?? detail.stability;
  const passedCount = activeStability.checks.filter((c) => !c.flipped).length;
  const totalCount = Math.max(1, activeStability.checks.length);
  const baseLabel = formatDecisionLabel(detail.summary.decision);
  const isFlagged = activeStability.status !== "FIRM";
  const emp = evaluationReport?.empirical_stability;
  const empTotal = emp ? emp.firm_count + emp.flagged_count : 0;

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
    <div className="space-y-3">
      {/* Main Unified Decision Stability Lab Telemetry Card */}
      <div className="overflow-hidden rounded-xl border border-subtle bg-surface shadow-sm dark:shadow-none">
        {/* Wireframe Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle bg-elevated/75 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <FlaskConical className="h-4 w-4 shrink-0 text-[#B45309] dark:text-[#F59E0B]" />
            <h2 className="font-mono text-sm font-bold tracking-tight text-ink sm:text-base">
              DECISION STABILITY LAB — {detail.summary.event_id}
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 font-mono text-xs font-bold ${getStabilityBadgeClasses(
                activeStability.status,
                true
              )}`}
            >
              Base: {baseLabel} | Stability: {passedCount}/{totalCount} {activeStability.status}{" "}
              {isFlagged ? "⚠ HUMAN REVIEW" : "✓ FIRM"}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-muted">
              Base P = {(detail.summary.manoeuvre_probability * 100).toFixed(2)}% (
              {activeCostRatio.toFixed(0)}:1)
            </span>
            <button
              type="button"
              disabled={!apiOnline || retesting}
              onClick={() => void handleRerun()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0369A1]/45 bg-canvas px-3 py-1.5 text-xs font-semibold text-[#0369A1] transition hover:bg-sky-700/10 disabled:opacity-40 dark:border-[#38BDF8]/50 dark:text-[#38BDF8] dark:hover:bg-[#38BDF8]/15"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${retesting ? "animate-spin" : ""}`} />
              Re-run Live Lab
            </button>
          </div>
        </div>

        {/* 4-Column Wireframe Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-subtle bg-canvas/70 font-mono text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2.5">Stress Scenario</th>
                <th className="px-4 py-2.5">Scenario Action</th>
                <th className="px-4 py-2.5">Flipped?</th>
                <th className="px-4 py-2.5 text-right">Δ Probability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle/70">
              {activeStability.checks.map((chk) => {
                const delta =
                  chk.delta_probability ??
                  chk.perturbed_probability - detail.summary.manoeuvre_probability;
                const actionLabel = formatDecisionLabel(chk.perturbed_decision);
                return (
                  <tr
                    key={chk.name}
                    className={
                      chk.flipped
                        ? "bg-red-700/10 hover:bg-red-700/15 dark:bg-[#EF4444]/10 dark:hover:bg-[#EF4444]/15"
                        : "hover:bg-elevated/55"
                    }
                  >
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-semibold text-ink">{chk.name}</div>
                      <div className="mt-0.5 text-[11px] text-muted">{chk.detail}</div>
                    </td>

                    <td className="px-4 py-3 font-mono">
                      <span
                        className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-bold ${getDecisionBadgeClasses(
                          chk.perturbed_decision
                        )}`}
                      >
                        {actionLabel}
                      </span>
                    </td>

                    <td className="px-4 py-3 font-mono">
                      {chk.flipped ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#B91C1C]/45 bg-red-700/15 px-2 py-0.5 text-[11px] font-bold text-[#B91C1C] dark:border-[#FB7185]/50 dark:bg-[#EF4444]/20 dark:text-[#FB7185]">
                          <AlertTriangle className="h-3 w-3" />
                          YES (Flip)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-semibold text-[#0F766E] dark:text-[#14B8A6]">
                          <CheckCircle2 className="h-3 w-3" />
                          No
                        </span>
                      )}
                    </td>

                    <td
                      className="px-4 py-3 text-right font-mono text-xs font-bold"
                      title={`Perturbed P: ${(chk.perturbed_probability * 100).toFixed(2)}%`}
                    >
                      <span
                        className={
                          chk.flipped
                            ? "text-[#B91C1C] dark:text-[#FB7185]"
                            : delta > 0.0005
                              ? "text-[#B45309] dark:text-[#F59E0B]"
                              : delta < -0.0005
                                ? "text-[#0369A1] dark:text-[#38BDF8]"
                                : "text-muted"
                        }
                      >
                        {formatDeltaProbability(delta)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Bottom Empirical Validation Bar matching Wireframe */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle bg-elevated px-4 py-3 font-mono text-xs">
          {emp ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-ink">
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#B45309] dark:text-[#F59E0B]" />
                <span>
                  <strong className="text-[#B45309] dark:text-[#F59E0B]">
                    EMPIRICAL VALIDATION:
                  </strong>{" "}
                  Error rate on{" "}
                  <strong className="text-[#B91C1C] dark:text-[#FB7185]">
                    Flagged events = {(emp.flagged_error_rate * 100).toFixed(2)}%
                  </strong>{" "}
                  vs{" "}
                  <strong className="text-[#0F766E] dark:text-[#14B8A6]">
                    Unflagged = {(emp.firm_error_rate * 100).toFixed(2)}%
                  </strong>{" "}
                  (n={empTotal})
                </span>
              </div>
              <span className="text-[11px] text-muted">
                {emp.flagged_count} flagged · {emp.firm_count} firm ·{" "}
                <strong className="text-[#B45309] dark:text-[#F59E0B]">
                  {emp.error_rate_ratio.toFixed(1)}× error multiplier
                </strong>
              </span>
            </>
          ) : (
            <span className="text-muted">
              EMPIRICAL VALIDATION: Unavailable offline — connect to FastAPI to inspect held-out
              flagged vs. unflagged error rates.
            </span>
          )}
        </div>
      </div>

      {/* Diagnostic Guidance Strip */}
      <div className="rounded-xl border border-subtle bg-surface px-4 py-2.5 text-xs text-muted shadow-sm dark:shadow-none">
        <strong className="text-ink">Interpretation:</strong> {activeStability.summary} Shifts in
        probability reflect calibrated exceedance probabilities at stricter (-5.5) and looser (-6.5)
        risk thresholds alongside LightGBM regression vs. calibrated XGBoost agreement.
      </div>
    </div>
  );
}
