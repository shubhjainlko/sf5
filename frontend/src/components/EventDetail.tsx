import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  PlayCircle,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { submitAuditAction } from "../api/client";
import type {
  AuditLogEntry,
  ConsoleTab,
  EventDetailResponse,
} from "../types/api";
import { computeConfidenceReadout, formatDecisionLabel } from "../utils/format";
import { RiskTimelineChart } from "./RiskTimelineChart";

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
  const [operatorNote, setOperatorNote] = useState("");
  const [submittingAudit, setSubmittingAudit] = useState(false);
  const [auditReceipt, setAuditReceipt] = useState<AuditLogEntry | null>(null);

  useEffect(() => {
    setAuditReceipt(null);
    setOperatorNote("");
  }, [detail?.summary.event_id]);

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center rounded-xl border border-subtle bg-surface text-sm text-muted">
        Loading T-48h conjunction telemetry...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-96 items-center justify-center rounded-xl border border-subtle bg-surface text-sm text-muted">
        Select a conjunction event from the queue to inspect its T-48h decision workspace.
      </div>
    );
  }

  const {
    summary,
    cdm_history,
    key_drivers,
    risk_confidence_interval,
    baseline_comparison,
    stability,
    cutoff_days,
    decision_threshold,
    dropped_post_cutoff_rows,
    model_version,
    data_hash,
  } = detail;

  const isManoeuvre = summary.decision === "MANOEUVRE";
  const passedChecks = stability.checks.filter((c) => !c.flipped).length;
  const totalChecks = Math.max(1, stability.checks.length);
  const stabilityPct = Math.round((passedChecks / totalChecks) * 100);
  const confidence = computeConfidenceReadout(
    summary.manoeuvre_probability,
    decision_threshold,
    passedChecks
  );
  const maxAbsShap = Math.max(0.1, ...key_drivers.map((d) => Math.abs(d.shap_value)));
  const reviewFlagged = stability.status !== "FIRM";

  const persistenceDiffers =
    baseline_comparison.persistence_decision !== baseline_comparison.orbitguard_decision;
  const baselineAlertWarning =
    baseline_comparison.baseline_missed_threat ||
    (isManoeuvre && baseline_comparison.persistence_decision === "SAFE");

  async function handleAuditSignOff(action: "APPROVE" | "OVERRIDE") {
    if (!apiOnline) return;
    setSubmittingAudit(true);
    try {
      const saved = await submitAuditAction({
        event_id: summary.event_id,
        action,
        cost_ratio: activeCostRatio,
        operator_note: operatorNote.trim(),
      });
      setAuditReceipt(saved);
      onAuditRecorded(saved);
    } finally {
      setSubmittingAudit(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Compact Event Metadata Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-4 py-2.5 shadow-sm dark:shadow-none">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-mono text-lg font-bold tracking-tight text-ink">
            EVENT: {summary.event_id}
          </h2>
          <span className="text-subtle">|</span>
          <span className="font-mono text-xs text-muted">
            CDMs pre-48h: <strong className="text-ink">{summary.cdm_count}</strong>
          </span>
          <span className="text-subtle">|</span>
          <span className="font-mono text-xs text-muted">
            Latest:{" "}
            <strong className="text-[#0369A1] dark:text-[#38BDF8]">
              T-{(summary.latest_time_to_tca * 24).toFixed(1)}h
            </strong>
          </span>
          <span className="text-subtle">|</span>
          <span className="font-mono text-xs text-muted">
            Firewalled &lt;48h:{" "}
            <strong className="text-[#B45309] dark:text-[#F59E0B]">
              {dropped_post_cutoff_rows}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab("replay")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-elevated px-2.5 py-1 text-xs font-semibold text-[#B45309] transition hover:border-[#B45309]/60 dark:text-[#F59E0B] dark:hover:border-[#F59E0B]/60"
          >
            <PlayCircle className="h-3.5 w-3.5" />
            Mission Replay
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab("stability")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-elevated px-2.5 py-1 text-xs font-semibold text-[#0369A1] transition hover:border-[#0369A1]/60 dark:text-[#38BDF8] dark:hover:border-[#38BDF8]/60"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Stability Lab ({passedChecks}/{totalChecks})
          </button>
        </div>
      </div>

      {/* Main Slide-3 Split Workspace: Left Chart + TreeSHAP | Right Decision-First Rail */}
      <div className="grid gap-3 xl:grid-cols-12">
        {/* Left Telemetry & Explainability Column */}
        <div className="space-y-3 xl:col-span-7">
          <RiskTimelineChart
            cdms={cdm_history}
            predictedFinalRisk={summary.predicted_final_log10_risk}
            riskConfidenceInterval={risk_confidence_interval}
            cutoffDays={cutoff_days}
          />

          {/* Top Risk Drivers (TreeSHAP) */}
          <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                Top Risk Drivers (TreeSHAP)
              </h3>
              <span className="font-mono text-[11px] text-muted">
                <span className="font-semibold text-[#B91C1C] dark:text-[#FB7185]">
                  +Risk (Manoeuvre)
                </span>{" "}
                ·{" "}
                <span className="font-semibold text-[#0369A1] dark:text-[#38BDF8]">
                  -Risk (Safe)
                </span>
              </span>
            </div>

            <div className="space-y-2">
              {key_drivers.map((drv) => {
                const positive = drv.shap_value >= 0;
                const widthPct = Math.max(4, Math.min(100, (Math.abs(drv.shap_value) / maxAbsShap) * 100));
                return (
                  <div
                    key={drv.feature}
                    className="rounded-lg border border-subtle/80 bg-canvas/75 px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-xs">
                      <span className="font-semibold text-ink">{drv.feature}</span>
                      <span
                        className={
                          positive
                            ? "font-semibold text-[#B91C1C] dark:text-[#FB7185]"
                            : "font-semibold text-[#0369A1] dark:text-[#38BDF8]"
                        }
                      >
                        {positive ? "+" : ""}
                        {drv.shap_value.toFixed(3)}
                      </span>
                    </div>
                    <div className="my-1.5 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                      <div
                        className={`h-full rounded-full ${
                          positive
                            ? "bg-[#B91C1C] dark:bg-[#FB7185]"
                            : "bg-[#0284C7] dark:bg-[#38BDF8]"
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-muted">{drv.narrative}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pre-48h Audited CDM Table */}
          <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                Pre-48h CDM Records ({cdm_history.length})
              </h3>
              <span className="font-mono text-[11px] text-muted">
                Last Miss Dist: {summary.last_miss_distance.toFixed(0)}m · Max Risk:{" "}
                {summary.max_risk.toFixed(2)}
              </span>
            </div>
            <div className="max-h-44 overflow-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="sticky top-0 bg-elevated text-[10px] uppercase text-muted">
                  <tr>
                    <th className="px-2 py-1.5">Time to TCA</th>
                    <th className="px-2 py-1.5">log10(Risk)</th>
                    <th className="px-2 py-1.5">Miss Dist</th>
                    <th className="px-2 py-1.5">Mahal.</th>
                    <th className="px-2 py-1.5">Sigma T</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle/70 text-ink">
                  {cdm_history.map((cdm, idx) => (
                    <tr key={`${cdm.time_to_tca}-${idx}`} className="hover:bg-elevated/60">
                      <td className="px-2 py-1.5">{cdm.time_to_tca.toFixed(2)}d</td>
                      <td
                        className={`px-2 py-1.5 ${
                          cdm.risk >= -6 ? "font-semibold text-[#B91C1C] dark:text-[#FB7185]" : ""
                        }`}
                      >
                        {cdm.risk.toFixed(2)}
                      </td>
                      <td className="px-2 py-1.5">{cdm.miss_distance.toFixed(1)}m</td>
                      <td className="px-2 py-1.5">{cdm.mahalanobis_distance.toFixed(2)}</td>
                      <td className="px-2 py-1.5">{cdm.c_sigma_t.toFixed(0)}m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Decision-First Operator Rail */}
        <div className="space-y-3 xl:col-span-5">
          <div className="space-y-3.5 rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted">
                Recommendation
              </span>
              <div
                className={`mt-1.5 flex items-center justify-center gap-2.5 rounded-lg border px-4 py-3 ${
                  isManoeuvre
                    ? "border-[#B91C1C]/40 bg-red-700/10 text-[#B91C1C] dark:border-[#FB7185]/60 dark:bg-[#EF4444]/15 dark:text-[#FB7185]"
                    : "border-[#0F766E]/40 bg-teal-700/10 text-[#0F766E] dark:border-[#14B8A6]/60 dark:bg-[#14B8A6]/15 dark:text-[#14B8A6]"
                }`}
              >
                {isManoeuvre ? (
                  <ShieldAlert className="h-6 w-6 shrink-0" />
                ) : (
                  <ShieldCheck className="h-6 w-6 shrink-0" />
                )}
                <span className="text-2xl font-bold tracking-tight">
                  {formatDecisionLabel(summary.decision)}
                </span>
              </div>
            </div>

            {/* Confidence Meter */}
            <div className="rounded-lg border border-subtle bg-canvas/70 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted">Confidence Band</span>
                <span className={`font-mono font-bold ${confidence.textColorClass}`}>
                  {confidence.label} · {confidence.percent}%
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-elevated">
                <div
                  className={`h-full rounded-full transition-all ${confidence.barColorClass}`}
                  style={{ width: `${confidence.percent}%` }}
                />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div>
                  <span className="block text-[10px] text-muted">P(High Risk)</span>
                  <span className="font-semibold text-ink">
                    {(summary.manoeuvre_probability * 100).toFixed(2)}%
                  </span>
                  <span className="ml-1 text-[10px] text-muted">
                    (≥ {(decision_threshold * 100).toFixed(2)}%)
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-muted">Forecast ±90% CI</span>
                  <span className="font-semibold text-[#B45309] dark:text-[#F59E0B]">
                    {summary.predicted_final_log10_risk.toFixed(2)}
                  </span>
                  <span className="ml-1 text-[10px] text-muted">
                    [{risk_confidence_interval[0].toFixed(1)}, {risk_confidence_interval[1].toFixed(1)}]
                  </span>
                </div>
              </div>
            </div>

            {/* Stability Score Bar */}
            <div className="rounded-lg border border-subtle bg-canvas/70 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted">Stability Score</span>
                <span
                  className={`font-mono font-bold ${
                    stability.status === "FIRM"
                      ? "text-[#0F766E] dark:text-[#14B8A6]"
                      : stability.status === "BORDERLINE"
                        ? "text-[#B45309] dark:text-[#F59E0B]"
                        : "text-[#B91C1C] dark:text-[#FB7185]"
                  }`}
                >
                  {passedChecks}/{totalChecks} ({stability.status}) · {stabilityPct}%
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-elevated">
                <div
                  className={`h-full rounded-full transition-all ${
                    stability.status === "FIRM"
                      ? "bg-[#0F766E] dark:bg-[#14B8A6]"
                      : stability.status === "BORDERLINE"
                        ? "bg-[#B45309] dark:bg-[#F59E0B]"
                        : "bg-[#B91C1C] dark:bg-[#FB7185]"
                  }`}
                  style={{ width: `${stabilityPct}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-muted">{stability.summary}</p>
            </div>

            {/* Review Flag */}
            <div
              className={`rounded-lg border px-3 py-2.5 text-xs ${
                reviewFlagged
                  ? "border-[#B91C1C]/40 bg-red-700/10 text-[#B91C1C] dark:border-[#FB7185]/50 dark:bg-[#EF4444]/10 dark:text-[#FB7185]"
                  : "border-[#0F766E]/40 bg-teal-700/10 text-[#0F766E] dark:border-[#14B8A6]/40 dark:bg-[#14B8A6]/10 dark:text-[#14B8A6]"
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-mono font-semibold">
                <span>Review Flag:</span>
                <span>
                  {reviewFlagged ? "⚠ HUMAN REVIEW REQUIRED" : "✓ NONE RAISED"}
                </span>
              </div>
            </div>

            {/* Nested Elevated Baseline Comparison Card */}
            <div className="rounded-lg border border-subtle bg-elevated p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Baseline (Last Pre-48h CDM)
                </span>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                    baseline_comparison.persistence_decision === "MANOEUVRE"
                      ? "bg-red-700/15 text-[#B91C1C] dark:bg-[#FB7185]/20 dark:text-[#FB7185]"
                      : "bg-surface text-ink dark:bg-canvas"
                  }`}
                >
                  {formatDecisionLabel(baseline_comparison.persistence_decision)}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-xs text-muted">
                <span>Latest log10(risk): {baseline_comparison.persistence_last_risk.toFixed(2)}</span>
                {baselineAlertWarning ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-[#B45309] dark:text-[#F59E0B]">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {baseline_comparison.baseline_missed_threat
                      ? "Would miss threat"
                      : "Would stay silent"}
                  </span>
                ) : (
                  <span
                    className={
                      persistenceDiffers
                        ? "font-semibold text-[#B45309] dark:text-[#F59E0B]"
                        : "font-semibold text-[#0F766E] dark:text-[#14B8A6]"
                    }
                  >
                    {persistenceDiffers ? "OrbitGuard escalated" : "Aligned"}
                  </span>
                )}
              </div>
            </div>

            {/* Human-in-the-Loop Approve / Override Audit Controls */}
            <div className="space-y-2 border-t border-subtle pt-3">
              <input
                id="audit-operator-note"
                name="audit-operator-note"
                type="text"
                value={operatorNote}
                onChange={(e) => setOperatorNote(e.target.value)}
                placeholder="Flight Dynamics note (saved with hash & version)"
                className="w-full rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs text-ink placeholder-muted/80 focus:border-[#0369A1] focus:outline-none dark:bg-canvas dark:focus:border-[#38BDF8]"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!apiOnline || submittingAudit}
                  onClick={() => void handleAuditSignOff("APPROVE")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#0D9488] disabled:opacity-40 dark:bg-[#14B8A6] dark:text-[#070C16] dark:hover:bg-[#14B8A6]/90"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve
                </button>
                <button
                  type="button"
                  disabled={!apiOnline || submittingAudit}
                  title={`Flip and log as ${isManoeuvre ? "NO MANOEUVRE" : "MANOEUVRE"}`}
                  onClick={() => void handleAuditSignOff("OVERRIDE")}
                  className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#B91C1C]/50 bg-red-700/10 px-3 py-2 text-xs font-bold text-[#B91C1C] transition hover:bg-red-700/20 disabled:opacity-40 dark:border-[#FB7185]/60 dark:bg-[#FB7185]/15 dark:text-[#FB7185] dark:hover:bg-[#FB7185]/25"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Override
                </button>
              </div>

              {auditReceipt && (
                <div className="rounded-lg border border-[#0369A1]/40 bg-elevated px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#0369A1] dark:border-[#38BDF8]/40 dark:bg-canvas dark:text-[#38BDF8]">
                  Logged #{auditReceipt.id}: {auditReceipt.action} →{" "}
                  {formatDecisionLabel(auditReceipt.final_decision)}
                </div>
              )}

              <div className="flex items-center justify-between pt-1 font-mono text-[11px] text-muted">
                <span>{model_version}</span>
                <span title={data_hash}>hash:{data_hash.slice(0, 8)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
