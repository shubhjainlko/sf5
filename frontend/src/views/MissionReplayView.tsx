import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Lock, RotateCcw, Unlock, XCircle } from "lucide-react";
import { fetchEventReplay } from "../api/client";
import { MOCK_REPLAY } from "../mocks/sampleEvents";
import type { DecisionType, EventDetailResponse, EventReplayResponse } from "../types/api";
import { formatDecisionLabel, getDecisionBadgeClasses } from "../utils/format";
import { RiskTimelineChart } from "../components/RiskTimelineChart";

interface MissionReplayViewProps {
  detail: EventDetailResponse | null;
  loading: boolean;
  apiOnline: boolean;
}

type ReplayStep = 1 | 2 | 3;

function evaluateOutcomeVerdict(decision: DecisionType, isHighRisk: boolean): {
  label: string;
  passed: boolean;
} {
  if (isHighRisk && decision === "MANOEUVRE") {
    return { label: "✓ Threat Caught", passed: true };
  }
  if (isHighRisk && decision === "SAFE") {
    return { label: "✕ Missed Threat", passed: false };
  }
  if (!isHighRisk && decision === "SAFE") {
    return { label: "✓ Fuel Saved (Safe)", passed: true };
  }
  return { label: "✕ Unnecessary Burn", passed: false };
}

export function MissionReplayView({ detail, loading, apiOnline }: MissionReplayViewProps) {
  const [replayStep, setReplayStep] = useState<ReplayStep>(2);
  const [replayData, setReplayData] = useState<EventReplayResponse | null>(null);
  const [revealing, setRevealing] = useState(false);

  useEffect(() => {
    setReplayData(null);
    setReplayStep(2);
  }, [detail?.summary.event_id]);

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center rounded-xl border border-subtle bg-surface text-sm text-muted">
        Loading Mission Replay telemetry...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-96 items-center justify-center rounded-xl border border-subtle bg-surface text-sm text-muted">
        Select an event from the queue to launch Mission Replay.
      </div>
    );
  }

  const {
    summary,
    cdm_history,
    risk_confidence_interval,
    baseline_comparison,
    cutoff_days,
    dropped_post_cutoff_rows,
  } = detail;

  async function handleRevealOutcome() {
    if (replayData !== null) {
      setReplayStep(3);
      return;
    }
    if (!apiOnline) {
      setReplayData(MOCK_REPLAY[summary.event_id] ?? null);
      setReplayStep(3);
      return;
    }
    setRevealing(true);
    try {
      const res = await fetchEventReplay(summary.event_id);
      setReplayData(res);
      setReplayStep(3);
    } finally {
      setRevealing(false);
    }
  }

  function handleResetToFreeze() {
    setReplayData(null);
    setReplayStep(2);
  }

  function handleStepClick(step: ReplayStep) {
    if (step === 1) {
      setReplayData(null);
      setReplayStep(1);
    } else if (step === 2) {
      setReplayData(null);
      setReplayStep(2);
    } else {
      void handleRevealOutcome();
    }
  }

  const isRevealed = replayStep === 3 && replayData !== null;
  const revealedHighRisk = replayData?.tca_outcome_label === "HIGH_RISK";
  const orbitguardVerdict =
    isRevealed && replayData !== null
      ? evaluateOutcomeVerdict(baseline_comparison.orbitguard_decision, revealedHighRisk)
      : null;
  const persistenceVerdict =
    isRevealed && replayData !== null
      ? evaluateOutcomeVerdict(baseline_comparison.persistence_decision, revealedHighRisk)
      : null;

  return (
    <div className="space-y-3">
      {/* Header + 3-Step Mission Replay Progression Bar */}
      <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-base font-bold tracking-tight text-ink">
            MISSION REPLAY MODE — EVENT {summary.event_id}
          </h2>
          <span className="font-mono text-xs text-muted">
            Pre-48h CDMs: <strong className="text-ink">{summary.cdm_count}</strong> · Post-cutoff
            locked:{" "}
            <strong className="text-[#B45309] dark:text-[#F59E0B]">
              {dropped_post_cutoff_rows}
            </strong>
          </span>
        </div>

        {/* 3-Step Interactive Progress Flow */}
        <div className="mt-3 flex flex-wrap items-center gap-2 font-mono text-xs">
          <button
            type="button"
            onClick={() => handleStepClick(1)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition ${
              replayStep === 1
                ? "border-[#0369A1] bg-sky-700/15 text-[#0369A1] dark:border-[#38BDF8] dark:bg-[#38BDF8]/20 dark:text-[#38BDF8]"
                : "border-[#0F766E]/40 bg-teal-700/10 text-[#0F766E] dark:border-[#14B8A6]/40 dark:bg-[#14B8A6]/10 dark:text-[#14B8A6]"
            }`}
          >
            <span>{replayStep === 1 ? "●" : "✓"}</span>
            Step 1: Frozen at T-48h
          </button>

          <ArrowRight className="h-3.5 w-3.5 text-muted" />

          <button
            type="button"
            onClick={() => handleStepClick(2)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition ${
              replayStep === 2
                ? "border-[#B45309] bg-amber-700/15 text-[#B45309] dark:border-[#F59E0B] dark:bg-[#F59E0B]/20 dark:text-[#F59E0B]"
                : replayStep === 3
                  ? "border-[#0F766E]/40 bg-teal-700/10 text-[#0F766E] dark:border-[#14B8A6]/40 dark:bg-[#14B8A6]/10 dark:text-[#14B8A6]"
                  : "border-subtle bg-canvas text-muted hover:text-ink"
            }`}
          >
            <span>{replayStep === 2 ? "●" : replayStep === 3 ? "✓" : "○"}</span>
            Step 2: Model Decision
          </button>

          <ArrowRight className="h-3.5 w-3.5 text-muted" />

          <button
            type="button"
            disabled={revealing}
            onClick={() => handleStepClick(3)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition ${
              replayStep === 3
                ? "border-[#0F766E] bg-teal-700/15 text-[#0F766E] dark:border-[#14B8A6] dark:bg-[#14B8A6]/20 dark:text-[#14B8A6]"
                : "border-subtle bg-canvas text-muted hover:border-[#B45309]/60 hover:text-[#B45309] dark:hover:border-[#F59E0B]/60 dark:hover:text-[#F59E0B]"
            }`}
          >
            <span>{replayStep === 3 ? "●" : "○"}</span>
            Step 3: Reveal TCA
          </button>
        </div>
      </div>

      {/* Side-by-Side Risk History Chart + REPLAY SCORECARD */}
      <div className="grid gap-3 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-8">
          <RiskTimelineChart
            cdms={cdm_history}
            predictedFinalRisk={summary.predicted_final_log10_risk}
            riskConfidenceInterval={risk_confidence_interval}
            cutoffDays={cutoff_days}
            revealedPostCdms={isRevealed ? replayData.post_cutoff_cdms : null}
            hideForecast={replayStep === 1}
            lockedBadgeText="🔒 HIDDEN"
          />

          <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-subtle bg-surface px-4 py-3 shadow-sm dark:shadow-none">
            {!isRevealed ? (
              <>
                {replayStep === 1 && (
                  <button
                    type="button"
                    onClick={() => setReplayStep(2)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#0369A1]/50 bg-elevated px-4 py-2 text-xs font-bold text-[#0369A1] transition hover:bg-sky-700/15 dark:border-[#38BDF8]/60 dark:text-[#38BDF8] dark:hover:bg-[#38BDF8]/20"
                  >
                    Lock T-48h Model Prediction
                  </button>
                )}
                <button
                  type="button"
                  disabled={revealing}
                  onClick={() => void handleRevealOutcome()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#B45309] px-5 py-2 text-xs font-bold text-white transition hover:bg-[#92400E] disabled:opacity-50 dark:bg-[#F59E0B] dark:text-[#070C16] dark:hover:bg-[#F59E0B]/90"
                >
                  <Unlock className="h-4 w-4" />
                  {revealing ? "Revealing Final TCA..." : "Reveal Final TCA Outcome"}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleResetToFreeze}
                className="inline-flex items-center gap-2 rounded-lg border border-[#0369A1]/50 bg-elevated px-5 py-2 text-xs font-bold text-[#0369A1] transition hover:bg-sky-700/15 dark:border-[#38BDF8]/60 dark:text-[#38BDF8] dark:hover:bg-[#38BDF8]/20"
              >
                <RotateCcw className="h-4 w-4" />
                Reset to T-48h
              </button>
            )}
          </div>
        </div>

        {/* Right: REPLAY SCORECARD */}
        <div className="flex flex-col justify-between space-y-3 rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none xl:col-span-4">
          <div className="space-y-3">
            <div className="border-b border-subtle pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                Replay Scorecard
              </h3>
            </div>

            {/* Locked Prediction (T-48h) */}
            <div className="space-y-2 rounded-lg border border-subtle bg-elevated p-3">
              <span className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-muted">
                Locked Prediction (T-48h):
              </span>

              {replayStep === 1 ? (
                <div className="py-2 font-mono text-xs text-muted">
                  Awaiting Step 2 model lock — click{" "}
                  <strong className="text-[#0369A1] dark:text-[#38BDF8]">
                    Step 2: Model Decision
                  </strong>{" "}
                  or{" "}
                  <strong className="text-[#B45309] dark:text-[#F59E0B]">Reveal Final TCA</strong>.
                </div>
              ) : (
                <div className="space-y-2 font-mono text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">OrbitGuard:</span>
                    <span
                      className={`rounded px-2 py-0.5 font-bold ${getDecisionBadgeClasses(
                        baseline_comparison.orbitguard_decision
                      )}`}
                    >
                      {formatDecisionLabel(baseline_comparison.orbitguard_decision)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                    <span>Calibrated P / Forecast:</span>
                    <span className="text-ink">
                      {(summary.manoeuvre_probability * 100).toFixed(2)}% (
                      {summary.predicted_final_log10_risk.toFixed(2)})
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-subtle/80 pt-2">
                    <span className="text-muted">Baseline:</span>
                    <span
                      className={`rounded px-2 py-0.5 font-bold ${
                        baseline_comparison.persistence_decision === "MANOEUVRE"
                          ? "bg-red-700/15 text-[#B91C1C] dark:bg-[#FB7185]/20 dark:text-[#FB7185]"
                          : "bg-surface text-ink dark:bg-canvas"
                      }`}
                    >
                      {formatDecisionLabel(baseline_comparison.persistence_decision)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                    <span>Last T-48h Risk:</span>
                    <span className="text-ink">
                      {baseline_comparison.persistence_last_risk.toFixed(2)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Ground Truth & Final Scoring */}
            <div className="space-y-2 rounded-lg border border-subtle bg-canvas/80 p-3 font-mono text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Actual Final Risk:</span>
                {isRevealed ? (
                  <span
                    className={`font-bold ${
                      revealedHighRisk
                        ? "text-[#B91C1C] dark:text-[#FB7185]"
                        : "text-[#0F766E] dark:text-[#14B8A6]"
                    }`}
                  >
                    {replayData.final_risk.toFixed(2)} {revealedHighRisk ? "HIGH" : "SAFE"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-elevated px-2 py-0.5 text-[11px] font-semibold text-[#B45309] dark:text-[#F59E0B]">
                    <Lock className="h-3 w-3" />
                    [LOCKED]
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Outcome:</span>
                {isRevealed ? (
                  <span className="text-ink">
                    {revealedHighRisk ? "HIGH RISK (≥ -6)" : "SAFE (< -6)"} @ T-
                    {replayData.final_time_to_tca.toFixed(2)}d
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-elevated px-2 py-0.5 text-[11px] font-semibold text-[#B45309] dark:text-[#F59E0B]">
                    <Lock className="h-3 w-3" />
                    [LOCKED]
                  </span>
                )}
              </div>

              {isRevealed && orbitguardVerdict && persistenceVerdict && (
                <div className="space-y-1.5 border-t border-subtle pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">OrbitGuard:</span>
                    <span
                      className={`inline-flex items-center gap-1 font-bold ${
                        orbitguardVerdict.passed
                          ? "text-[#0F766E] dark:text-[#14B8A6]"
                          : "text-[#B45309] dark:text-[#F59E0B]"
                      }`}
                    >
                      {orbitguardVerdict.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {orbitguardVerdict.label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">Baseline:</span>
                    <span
                      className={`inline-flex items-center gap-1 font-bold ${
                        persistenceVerdict.passed
                          ? "text-[#0F766E] dark:text-[#14B8A6]"
                          : "text-[#B91C1C] dark:text-[#FB7185]"
                      }`}
                    >
                      {persistenceVerdict.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {persistenceVerdict.label}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <p className="text-[11px] text-muted">
            {isRevealed
              ? `Retrospective audit verified across ${replayData.post_cutoff_cdms.length} post-48h CDMs.`
              : "Predictions are cryptographically bound to pre-cutoff telemetry before TCA truth is unmasked."}
          </p>
        </div>
      </div>

      {/* Post-Cutoff CDM Reveal Table */}
      <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink">
          Post-Cutoff Telemetry (&lt; 2.0 days to TCA)
        </h3>
        {isRevealed ? (
          <div className="max-h-48 overflow-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="sticky top-0 bg-elevated text-[10px] uppercase text-muted">
                <tr>
                  <th className="px-3 py-1.5">Time to TCA</th>
                  <th className="px-3 py-1.5">log10(Risk)</th>
                  <th className="px-3 py-1.5">Miss Distance</th>
                  <th className="px-3 py-1.5">Relative Speed</th>
                  <th className="px-3 py-1.5">Mahalanobis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle/70 text-ink">
                {replayData.post_cutoff_cdms.map((cdm, idx) => (
                  <tr key={`${cdm.time_to_tca}-${idx}`} className="hover:bg-elevated/60">
                    <td className="px-3 py-1.5 font-semibold text-[#0F766E] dark:text-[#14B8A6]">
                      {cdm.time_to_tca.toFixed(2)}d
                    </td>
                    <td
                      className={`px-3 py-1.5 ${
                        cdm.risk >= -6 ? "font-bold text-[#B91C1C] dark:text-[#FB7185]" : ""
                      }`}
                    >
                      {cdm.risk.toFixed(2)}
                    </td>
                    <td className="px-3 py-1.5">{cdm.miss_distance.toFixed(1)}m</td>
                    <td className="px-3 py-1.5">{cdm.relative_speed.toFixed(0)} m/s</td>
                    <td className="px-3 py-1.5">{cdm.mahalanobis_distance.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-subtle bg-canvas/70 p-5 text-center text-xs text-muted">
            🔒 Post-48h CDMs ({dropped_post_cutoff_rows} rows) are masked under the T-48h firewall
            until{" "}
            <strong className="text-[#B45309] dark:text-[#F59E0B]">
              Reveal Final TCA Outcome
            </strong>{" "}
            is clicked.
          </div>
        )}
      </div>
    </div>
  );
}
