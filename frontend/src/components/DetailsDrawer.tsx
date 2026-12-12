import { AnimatePresence, motion } from "framer-motion";
import {
  BarChart3,
  CheckCircle2,
  FileCheck2,
  FlaskConical,
  RefreshCw,
  ShieldAlert,
  TableProperties,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../motion";
import type {
  AuditLogEntry,
  EvaluationReportResponse,
  EventDetailResponse,
} from "../types/api";
import { formatDecisionLabel } from "../utils/format";
import { FirewallProbe } from "./FirewallProbe";

export type DetailsSection = "cdm" | "audit" | "probe" | "benchmarks";

interface DetailsDrawerProps {
  open: boolean;
  initialSection: DetailsSection;
  detail: EventDetailResponse | null;
  auditEntries: AuditLogEntry[];
  loadingAudit: boolean;
  evaluationReport: EvaluationReportResponse | null;
  activeCostRatio: number;
  showingIllustrative: boolean;
  onClose: () => void;
  onRefreshAudit: () => void;
  onInspectEvent: (eventId: string) => void;
}

export function DetailsDrawer({
  open,
  initialSection,
  detail,
  auditEntries,
  loadingAudit,
  evaluationReport,
  activeCostRatio,
  showingIllustrative,
  onClose,
  onRefreshAudit,
  onInspectEvent,
}: DetailsDrawerProps) {
  const { motionReduced } = useLiteMode();
  const [section, setSection] = useState<DetailsSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection, open]);

  const sections: ReadonlyArray<{
    id: DetailsSection;
    label: string;
    icon: typeof TableProperties;
  }> = [
    { id: "cdm", label: "CDM History", icon: TableProperties },
    { id: "audit", label: `Audit Log (${auditEntries.length})`, icon: FileCheck2 },
    { id: "probe", label: "Firewall Probe", icon: FlaskConical },
    { id: "benchmarks", label: "Benchmarks", icon: BarChart3 },
  ];

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#070C16]/75 backdrop-blur-sm">
          <motion.aside
            data-testid="details-drawer"
            initial={motionReduced ? { opacity: 0 } : { opacity: 0, x: 40 }}
            animate={motionReduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={motionReduced ? { opacity: 0 } : { opacity: 0, x: 32 }}
            transition={{ duration: motionReduced ? 0.14 : 0.28, ease: MOTION_EASE_OUT }}
            aria-label="Technical Telemetry & Audit Details"
            className="flex h-full w-full max-w-4xl flex-col border-l border-[#243554] bg-[#0B1324] shadow-2xl"
          >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#243554] bg-[#111A2D] px-6 py-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="font-display text-lg font-bold text-[#F1F5F9]">
                    Details &amp; Telemetry Records
                  </h2>
                  {showingIllustrative && (
                    <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F2A93B]">
                      Illustrative
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  CDM table, operator audit trail, T-48h leakage probe, and held-out benchmarks
                </p>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close details panel"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#243554] text-[#CBD5E1] hover:border-[#5CC2F2] hover:text-[#F1F5F9]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Sub-Navigation Pills */}
            <div className="flex flex-wrap gap-2 border-b border-[#243554] bg-[#070C16] px-6 py-3">
              {sections.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? "border-[#5CC2F2]/60 bg-[#18243D] text-[#5CC2F2]"
                        : "border-[#243554] bg-[#111A2D] text-[#CBD5E1] hover:border-[#354C75]"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Section Body */}
            <div className="flex-1 overflow-y-auto p-6">
              {section === "cdm" && (
                <div className="space-y-4">
                  {detail ? (
                    <div className="overflow-hidden rounded-xl border border-[#243554] bg-[#111A2D]">
                      <div className="flex items-center justify-between border-b border-[#243554] px-4 py-3">
                        <span className="font-mono text-sm font-bold text-[#F1F5F9]">
                          {detail.summary.event_id} · Pre-48h CDMs ({detail.cdm_history.length})
                        </span>
                        <span className="font-mono text-xs text-[#F2A93B]">
                          Post-48h dropped: {detail.dropped_post_cutoff_rows}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left font-mono text-xs">
                          <thead className="border-b border-[#243554] bg-[#0B1324] text-[#94A3B8]">
                            <tr>
                              <th className="px-3 py-2.5">T-TCA (d)</th>
                              <th className="px-3 py-2.5">log10(Risk)</th>
                              <th className="px-3 py-2.5">Miss (m)</th>
                              <th className="px-3 py-2.5">Speed (m/s)</th>
                              <th className="px-3 py-2.5">Max Risk</th>
                              <th className="px-3 py-2.5">Mahalanobis</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#243554]/60 text-[#F1F5F9]">
                            {detail.cdm_history.map((cdm, i) => (
                              <tr key={`${cdm.time_to_tca}-${i}`} className="hover:bg-[#18243D]/60">
                                <td className="px-3 py-2.5 text-[#5CC2F2]">
                                  T-{cdm.time_to_tca.toFixed(2)}
                                </td>
                                <td className="px-3 py-2.5">{cdm.risk.toFixed(2)}</td>
                                <td className="px-3 py-2.5">{cdm.miss_distance.toFixed(0)}</td>
                                <td className="px-3 py-2.5">{cdm.relative_speed.toFixed(0)}</td>
                                <td className="px-3 py-2.5">{cdm.max_risk_estimate.toFixed(2)}</td>
                                <td className="px-3 py-2.5">
                                  {cdm.mahalanobis_distance.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[#243554] p-8 text-center text-sm text-[#94A3B8]">
                      Select an event to inspect its pre-cutoff CDM history table.
                    </div>
                  )}
                </div>
              )}

              {section === "audit" && (
                <div className="rounded-xl border border-[#243554] bg-[#111A2D] p-4">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h3 className="font-display text-base font-bold text-[#F1F5F9]">
                      Operator Decision Audit Log
                    </h3>
                    <button
                      type="button"
                      disabled={loadingAudit}
                      onClick={onRefreshAudit}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#243554] bg-[#0B1324] px-3.5 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#5CC2F2] disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${loadingAudit ? "animate-spin" : ""}`}
                        aria-hidden="true"
                      />
                      <span>Refresh</span>
                    </button>
                  </div>

                  {auditEntries.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#243554] bg-[#0B1324] p-8 text-center text-sm text-[#94A3B8]">
                      No operator sign-offs recorded yet. Use Approve or Override in Event View.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left font-mono text-xs">
                        <thead className="border-b border-[#243554] bg-[#0B1324] text-[#94A3B8]">
                          <tr>
                            <th className="px-3 py-2.5">Timestamp (UTC)</th>
                            <th className="px-3 py-2.5">Event</th>
                            <th className="px-3 py-2.5">Action</th>
                            <th className="px-3 py-2.5">Decision Trail</th>
                            <th className="px-3 py-2.5">Model</th>
                            <th className="px-3 py-2.5">Hash</th>
                            <th className="px-3 py-2.5">Note</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#243554]/60 text-[#F1F5F9]">
                          {auditEntries.map((entry) => {
                            const isApprove = entry.action === "APPROVE";
                            return (
                              <tr key={entry.id} className="hover:bg-[#18243D]/60">
                                <td className="px-3 py-2.5 text-[#94A3B8]">
                                  {new Date(entry.created_at)
                                    .toISOString()
                                    .replace("T", " ")
                                    .slice(0, 19)}
                                </td>
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onInspectEvent(entry.event_id);
                                      onClose();
                                    }}
                                    className="font-semibold text-[#5CC2F2] hover:underline"
                                  >
                                    {entry.event_id}
                                  </button>
                                </td>
                                <td className="px-3 py-2.5">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold ${
                                      isApprove
                                        ? "bg-[#2BB3A8]/15 text-[#2BB3A8]"
                                        : "bg-[#C8412D]/20 text-[#F27D6D]"
                                    }`}
                                  >
                                    {isApprove ? (
                                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                    ) : (
                                      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                                    )}
                                    {entry.action}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5">
                                  {formatDecisionLabel(entry.recommended_decision)} →{" "}
                                  <strong>{formatDecisionLabel(entry.final_decision)}</strong>
                                </td>
                                <td className="px-3 py-2.5 text-[#94A3B8]">
                                  {entry.model_version}
                                </td>
                                <td className="px-3 py-2.5 text-[#94A3B8]" title={entry.data_hash}>
                                  {entry.data_hash.slice(0, 10)}…
                                </td>
                                <td className="px-3 py-2.5 font-sans">
                                  {entry.operator_note || "—"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {section === "probe" && <FirewallProbe activeCostRatio={activeCostRatio} />}

              {section === "benchmarks" && (
                <div className="rounded-xl border border-[#243554] bg-[#111A2D] p-4">
                  {evaluationReport ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-base font-bold text-[#F1F5F9]">
                          Held-Out Benchmark Table ({evaluationReport.test_event_count} events)
                        </h3>
                        <span className="font-mono text-xs text-[#5CC2F2]">
                          {evaluationReport.model_version} · {evaluationReport.bootstrap_resamples}{" "}
                          bootstrap resamples
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left font-mono text-xs">
                          <thead className="border-b border-[#243554] bg-[#0B1324] text-[#94A3B8]">
                            <tr>
                              <th className="px-3 py-2.5">Model</th>
                              <th className="px-3 py-2.5">F2 [95% CI]</th>
                              <th className="px-3 py-2.5">Recall [95% CI]</th>
                              <th className="px-3 py-2.5">Precision</th>
                              <th className="px-3 py-2.5">PR-AUC</th>
                              <th className="px-3 py-2.5">ROC-AUC</th>
                              <th className="px-3 py-2.5">Brier</th>
                              <th className="px-3 py-2.5">Kelvins Score</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#243554]/60 text-[#F1F5F9]">
                            {evaluationReport.models.map((m) => (
                              <tr key={m.model} className="hover:bg-[#18243D]/60">
                                <td className="px-3 py-2.5 font-semibold">{m.model}</td>
                                <td className="px-3 py-2.5 text-[#2BB3A8]">
                                  {m.f2.toFixed(3)}{" "}
                                  <span className="text-[#94A3B8]">
                                    [{m.f2_ci[0].toFixed(2)}, {m.f2_ci[1].toFixed(2)}]
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-[#5CC2F2]">
                                  {(m.recall * 100).toFixed(1)}%
                                </td>
                                <td className="px-3 py-2.5">{(m.precision * 100).toFixed(1)}%</td>
                                <td className="px-3 py-2.5">{m.pr_auc.toFixed(3)}</td>
                                <td className="px-3 py-2.5">{m.roc_auc.toFixed(3)}</td>
                                <td className="px-3 py-2.5">{m.brier.toFixed(4)}</td>
                                <td className="px-3 py-2.5 text-[#F2A93B]">
                                  {m.esa_kelvins_score > 100000
                                    ? m.esa_kelvins_score.toExponential(2)
                                    : m.esa_kelvins_score.toFixed(1)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[#243554] bg-[#0B1324] p-8 text-center text-sm text-[#94A3B8]">
                      Open the Evaluation tab and click &ldquo;Run evaluation&rdquo; to populate
                      multi-model benchmarks.
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
