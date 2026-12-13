import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, RotateCcw, Scale, Unlock } from "lucide-react";
import { fetchEventPolicyDecision, fetchEventReplay, submitAuditAction } from "../../api/client";
import { useOptionalPolicy } from "../../context/PolicyContext";
import { formatApiErrorMessage } from "../../api/errors";
import { readStoredCallsign } from "../../views/LoginView";
import type {
  AuditLogEntry,
  EventDetailResponse,
  EventPolicyDecisionResponse,
  EventReplayResponse,
} from "../../types/api";
import {
  clearDeferredEvent,
  deferEventDecision,
  readDeferredEvents,
  type DeferredEventRecord,
} from "../../utils/audit";
import { formatDecisionLabel } from "../../utils/format";
import { OrbitalEncounterWidget } from "../globe/OrbitalEncounterWidget";
import { RiskChart } from "./RiskChart";
import { DecisionRibbon } from "./DecisionRibbon";
import { HistoricalForecast } from "./ForecastPanel";
import { VerdictCard } from "./VerdictCard";
import { ReasoningPanel } from "./ReasoningPanel";

interface EventDetailProps {
  detail: EventDetailResponse | null;
  loading: boolean;
  error?: string | null;
  apiOnline: boolean;
  isMockMode: boolean;
  activeCostRatio: number;
  onAuditRecorded: (entry: AuditLogEntry) => void;
  onDeferred?: (record: DeferredEventRecord) => void;
  onReplayRevealed?: (eventId: string, finalRisk: number, modelVersion: string) => void;
}

export function EventDetail({
  detail,
  loading,
  error,
  apiOnline,
  isMockMode,
  activeCostRatio,
  onAuditRecorded,
  onDeferred,
  onReplayRevealed,
}: EventDetailProps) {
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cdmExpanded, setCdmExpanded] = useState(false);
  const [deferredRecord, setDeferredRecord] = useState<DeferredEventRecord | null>(null);

  const [replayData, setReplayData] = useState<EventReplayResponse | null>(null);
  const [revealing, setRevealing] = useState(false);
  const { activePolicyId, customRedLog10, customWatchLog10 } = useOptionalPolicy();
  const [policyDecision, setPolicyDecision] = useState<EventPolicyDecisionResponse | null>(null);
  const [kelvinsCompare, setKelvinsCompare] = useState<EventPolicyDecisionResponse | null>(null);
  const [nasaCompare, setNasaCompare] = useState<EventPolicyDecisionResponse | null>(null);

  useEffect(() => {
    setReplayData(null);
    setActionError(null);
    const id = detail?.summary.event_id;
    setDeferredRecord(id ? (readDeferredEvents()[id] ?? null) : null);
  }, [detail?.summary.event_id]);

  useEffect(() => {
    const id = detail?.summary.event_id;
    if (!id) {
      setPolicyDecision(null);
      setKelvinsCompare(null);
      setNasaCompare(null);
      return;
    }
    let active = true;
    setPolicyDecision(null);
    setKelvinsCompare(null);
    setNasaCompare(null);
    const kelvins = fetchEventPolicyDecision(id, "kelvins_esa", activeCostRatio);
    const nasa = fetchEventPolicyDecision(id, "nasa_cara", activeCostRatio);
    const selected = activePolicyId === "custom"
      ? fetchEventPolicyDecision(id, "custom", activeCostRatio, customRedLog10, customWatchLog10)
      : activePolicyId === "kelvins_esa" ? kelvins : nasa;
    void Promise.allSettled([selected, kelvins, nasa]).then(([current, esa, cara]) => {
      if (!active) return;
      if (current.status === "fulfilled") setPolicyDecision(current.value);
      if (esa.status === "fulfilled") setKelvinsCompare(esa.value);
      if (cara.status === "fulfilled") setNasaCompare(cara.value);
    });
    return () => {
      active = false;
    };
  }, [detail?.summary.event_id, activePolicyId, activeCostRatio, customRedLog10, customWatchLog10]);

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
        {error ?? "Select an event to open the Collision Center."}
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
        operator_note: `[${readStoredCallsign()}] ${note}`,
      });
      clearDeferredEvent(summary.event_id);
      setDeferredRecord(null);
      onAuditRecorded(entry);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to save operator decision");
    } finally {
      setSubmitting(false);
    }
  }

  function handleDefer(note: string) {
    const rec = deferEventDecision(summary.event_id, note);
    setDeferredRecord(rec);
    onDeferred?.(rec);
  }

  async function handleInlineReveal() {
    if (replayData) {
      setReplayData(null);
      return;
    }
    setActionError(null);

    setRevealing(true);
    try {
      const res = await fetchEventReplay(summary.event_id);
      setReplayData(res);
      onReplayRevealed?.(summary.event_id, res.final_risk, detail?.model_version ?? "v1");
    } catch (err) {
      setActionError(formatApiErrorMessage(err, "Failed to reveal final recorded CDM risk."));
    } finally {
      setRevealing(false);
    }
  }

  function handleFocusReasoning() {
    const el = document.getElementById("reasoning-panel");
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-subtle bg-surface px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <span className="block text-xs font-semibold uppercase tracking-wider text-secondary">
              Collision Center
            </span>
            <h1 className="font-mono text-lg font-bold text-ink">{summary.event_id}</h1>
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

          {detail.telemetry_quality && (
            <div
              data-testid="telemetry-quality-pill"
              title={detail.telemetry_quality.note}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                detail.telemetry_quality.status === "ROBUST"
                  ? "border-[#0D9488]/45 bg-[#0D9488]/12 text-[#0F766E] dark:border-[#2BB3A8]/45 dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]"
                  : detail.telemetry_quality.status === "DILUTION_WATCH"
                    ? "border-[#D97706]/50 bg-[#D97706]/15 text-[#B45309] dark:border-[#F2A93B]/50 dark:bg-[#F2A93B]/15 dark:text-[#F2A93B]"
                    : "border-[#DC2626]/50 bg-[#DC2626]/12 text-[#B91C1C] dark:border-[#E5533D]/55 dark:bg-[#E5533D]/15 dark:text-[#F87171]"
              }`}
            >
              <span className="font-mono">{detail.telemetry_quality.status}</span>
              {detail.telemetry_quality.deferral_reason !== "NONE" && (
                <span className="font-mono text-[10px] opacity-85">
                  ({detail.telemetry_quality.deferral_reason})
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleInlineReveal()}
            disabled={revealing}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-4 text-xs font-semibold text-ink transition hover:border-accentAmber/70 disabled:opacity-50"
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

      {actionError && (
        <div className="rounded-xl border border-[#E5533D]/60 bg-[#E5533D]/15 px-4 py-2.5 text-sm text-[#B91C1C] dark:text-[#F87171]">
          {actionError}
        </div>
      )}

      {detail.stability.cross_model_agreement && !detail.stability.cross_model_agreement.agrees && (
        <div
          data-testid="cross-model-disagreement-banner"
          className="rounded-xl border border-[#F2A93B]/55 bg-[#F2A93B]/12 px-4 py-2 text-xs text-ink"
        >
          <strong className="font-semibold text-[#B45309] dark:text-[#F2A93B]">
            Cross-model check ({detail.stability.cross_model_agreement.xgb_action} vs LightGBM{" "}
            {detail.stability.cross_model_agreement.lgbm_action}):
          </strong>{" "}
          <span className="text-secondary">{detail.stability.cross_model_agreement.note}</span>
        </div>
      )}

      {(policyDecision || (kelvinsCompare && nasaCompare && (kelvinsCompare.tier !== nasaCompare.tier || kelvinsCompare.decision !== nasaCompare.decision))) && (
        <div className="flex flex-wrap items-center gap-2">
          {policyDecision && activePolicyId !== "kelvins_esa" && (
            <div
              data-testid="active-policy-verdict-chip"
              className="inline-flex items-center gap-1.5 rounded-full border border-accentCyan/40 bg-accentCyan/10 px-3 py-1 text-xs font-medium text-ink"
            >
              <Scale className="h-3.5 w-3.5 text-accentCyan" aria-hidden="true" />
              <span>
                {policyDecision.policy_name}:{" "}
                <strong className="font-mono">{policyDecision.tier.replace("_", " ")}</strong> · P=
                {(policyDecision.p_high * 100).toFixed(1)}% ({policyDecision.estimation_label})
              </span>
            </div>
          )}
          {kelvinsCompare &&
            nasaCompare &&
            (kelvinsCompare.tier !== nasaCompare.tier || kelvinsCompare.decision !== nasaCompare.decision) && (
              <div
                data-testid="policy-comparison-chip"
                className="inline-flex items-center gap-1.5 rounded-full border border-accentAmber/45 bg-accentAmber/12 px-3 py-1 text-xs font-medium text-ink"
              >
                <span>
                  Under NASA-style rules:{" "}
                  <strong className="font-mono">{nasaCompare.tier.replace("_", " ")}</strong> / Under Kelvins rules:{" "}
                  <strong className="font-mono">{kelvinsCompare.tier.replace("_", " ")}</strong>
                </span>
              </div>
            )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7 xl:col-span-8">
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

          <DecisionRibbon
            eventId={summary.event_id}
            apiOnline={apiOnline}
            isMockMode={isMockMode}
          />

          <ReasoningPanel
            eventId={summary.event_id}
            summary={summary}
            drivers={key_drivers}
            baselineComparison={baseline_comparison}
            showingIllustrative={isMockMode || !apiOnline}
          />

          <OrbitalEncounterWidget
            selectedEvent={summary}
            selectedDetail={detail}
            defaultExpanded={false}
            heightClassName="h-[280px] sm:h-[320px]"
            testId="event-toggle-3d"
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
                            {row.miss_distance?.toFixed(1) ?? "Unavailable"}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-secondary">
                            {row.relative_speed?.toFixed(0) ?? "Unavailable"}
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

        <div className="lg:col-span-5 lg:sticky lg:top-20 lg:self-start xl:col-span-4">
          <VerdictCard
            summary={summary}
            decisionThreshold={decision_threshold}
            submitting={submitting}
            deferredRecord={deferredRecord}
            selectiveOutcome={policyDecision?.outcome ?? null}
            escalationReasons={policyDecision?.reasons ?? []}
            trustScore={policyDecision?.trust ?? null}
            onApprove={(note) => recordDecision("APPROVE", note)}
            onOverride={(note) => recordDecision("OVERRIDE", note)}
            onDefer={handleDefer}
            onOpenWhy={handleFocusReasoning}
          />
        </div>
      </div>
      {!isMockMode && apiOnline && <HistoricalForecast key={summary.event_id} eventId={summary.event_id} />}
    </div>
  );
}
