import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useState } from "react";
import { submitAuditAction } from "../api/client";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../motion";
import type {
  AuditLogEntry,
  ConsoleTab,
  EventDetailResponse,
} from "../types/api";
import { formatDecisionLabel } from "../utils/format";
import { RiskChart } from "./RiskChart";
import { VerdictCard } from "./VerdictCard";

interface EventDetailProps {
  detail: EventDetailResponse | null;
  loading: boolean;
  apiOnline: boolean;
  activeCostRatio: number;
  onAuditRecorded: (entry: AuditLogEntry) => void;
  onNavigateTab: (tab: ConsoleTab) => void;
}

function toPlainEnglishDriver(featureName: string): string {
  const key = featureName.toLowerCase();
  if (key === "last_miss_distance") return "Latest miss distance";
  if (key === "min_miss_distance") return "Closest miss distance";
  if (key === "miss_distance_delta") return "Miss distance narrowing";
  if (key === "risk_delta") return "Recent risk change";
  if (key.includes("slope")) return "Risk trend rising";
  if (key.includes("mahalanobis")) return "Uncertainty bubble overlap";
  if (key === "last_max_risk_estimate") return "Worst-case risk estimate";
  if (key.includes("max_risk")) return "Peak observed risk";
  if (key === "last_risk") return "Latest CDM risk";
  if (key.includes("cdm_count")) return "Radar update count";
  return featureName.replace(/_/g, " ");
}

export function EventDetail({
  detail,
  loading,
  apiOnline,
  activeCostRatio,
  onAuditRecorded,
  onNavigateTab,
}: EventDetailProps) {
  const { motionReduced } = useLiteMode();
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

  const maxMagnitude = Math.max(
    0.05,
    ...key_drivers.slice(0, 5).map((d) => Math.abs(d.shap_value))
  );

  return (
    <div className="relative space-y-4">
      {/* Focused 2-Pane Hero: Animated RiskChart (Center) + Giant VerdictCard (Right) */}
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
              <span className="block text-xs text-[#94A3B8]">Pre-48h Forecast</span>
              <span className="font-mono text-base font-bold text-[#F2A93B] tabular-nums">
                {summary.predicted_final_log10_risk.toFixed(2)} log10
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

        <div className="xl:col-span-4">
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

      {/* Plain-English "Why?" Slide-Over (Expanded cleanly in Phase E) */}
      <AnimatePresence>
        {whyOpen && (
          <div className="fixed inset-0 z-50 flex justify-end bg-[#070C16]/70 backdrop-blur-sm">
            <motion.aside
              data-testid="why-slideover"
              initial={motionReduced ? { opacity: 0 } : { opacity: 0, x: 32 }}
              animate={motionReduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
              exit={motionReduced ? { opacity: 0 } : { opacity: 0, x: 24 }}
              transition={{ duration: motionReduced ? 0.14 : 0.28, ease: MOTION_EASE_OUT }}
              aria-label="Why OrbitGuard recommended this action"
              className="flex h-full w-full max-w-md flex-col justify-between border-l border-[#243554] bg-[#111A2D] p-6 shadow-2xl"
            >
              <div className="space-y-5 overflow-y-auto">
                <div className="flex items-center justify-between border-b border-[#243554] pb-4">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#F1F5F9]">
                      Why This Decision
                    </h3>
                    <p className="font-mono text-xs text-[#5CC2F2]">{summary.event_id}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWhyOpen(false)}
                    aria-label="Close explanation drawer"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#243554] text-[#CBD5E1] hover:text-[#F1F5F9]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-3">
                  {key_drivers.slice(0, 5).map((driver) => {
                    const pushesManoeuvre = driver.shap_value >= 0;
                    const widthPct = Math.round((Math.abs(driver.shap_value) / maxMagnitude) * 100);
                    return (
                      <div
                        key={driver.feature}
                        className="rounded-xl border border-[#243554] bg-[#0B1324] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[#F1F5F9]">
                            {toPlainEnglishDriver(driver.feature)}
                          </span>
                          <span
                            className={`font-mono text-xs font-bold tabular-nums ${
                              pushesManoeuvre ? "text-[#F27D6D]" : "text-[#2BB3A8]"
                            }`}
                          >
                            {pushesManoeuvre ? "+Risk" : "-Risk"} ({driver.shap_value >= 0 ? "+" : ""}
                            {driver.shap_value.toFixed(2)})
                          </span>
                        </div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#18243D]">
                          <div
                            style={{ width: `${Math.max(8, widthPct)}%` }}
                            className={`h-full rounded-full ${
                              pushesManoeuvre ? "bg-[#C8412D]" : "bg-[#2BB3A8]"
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-[#243554] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setWhyOpen(false);
                    onNavigateTab("stability");
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#5CC2F2]/50 bg-[#18243D] px-4 py-2 text-sm font-semibold text-[#5CC2F2] hover:bg-[#5CC2F2]/15"
                >
                  Open Stability Lab
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
