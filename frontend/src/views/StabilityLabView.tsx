import { useEffect, useState } from "react";
import { RefreshCw, ShieldAlert } from "lucide-react";
import { runStabilityLab } from "../api/client";
import { StabilityChips } from "../components/analytics/StabilityChips";
import type {
  EvaluationReportResponse,
  EventDetailResponse,
  StabilityReport,
} from "../types/api";
import { formatDecisionLabel, getStabilityBadgeClasses } from "../utils/format";

interface StabilityLabViewProps {
  detail: EventDetailResponse | null;
  evaluationReport: EvaluationReportResponse | null;
  loading: boolean;
  error?: string | null;
  apiOnline: boolean;
  isMockMode: boolean;
  activeCostRatio: number;
}

export function StabilityLabView({
  detail,
  evaluationReport,
  loading,
  error,
  apiOnline,
  isMockMode,
  activeCostRatio,
}: StabilityLabViewProps) {
  const [liveReport, setLiveReport] = useState<StabilityReport | null>(null);
  const [running, setRunning] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);

  useEffect(() => {
    setLiveReport(null);
    setProbeError(null);
  }, [detail?.summary.event_id, activeCostRatio]);

  if (loading) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-subtle bg-surface text-sm text-secondary">
        Running stability perturbation probes...
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-subtle bg-surface text-sm text-secondary">
        {error ?? "Select an event from the timeline to inspect perturbation stability."}
      </div>
    );
  }

  const report = liveReport ?? detail.stability;
  const empirical = evaluationReport?.empirical_stability ?? null;
  const auditP1 = evaluationReport?.phase1_evaluation?.stability_lab_audit ?? null;
  const showingIllustrative = isMockMode;
  const keptCount = report.kept_count ?? detail.summary.stability_passed;
  const totalScenarios = report.total_scenarios ?? Math.max(report.checks.length, 5);

  async function handleReprobeLive() {
    if (!detail) return;
    setRunning(true);
    setProbeError(null);
    try {
      const fresh = await runStabilityLab({
        event_id: detail.summary.event_id,
        cost_ratio: activeCostRatio,
      });
      setLiveReport(fresh);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Live stability probe failed");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-subtle bg-surface p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-ink">Decision Stability Lab</h1>
            <span
              className={`rounded-full border px-3 py-0.5 font-mono text-xs font-semibold ${getStabilityBadgeClasses(
                report.status,
                true
              )}`}
            >
              {keptCount}/{totalScenarios} {report.status}
            </span>
            {detail.telemetry_quality && (
              <span
                title={detail.telemetry_quality.note}
                className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${
                  detail.telemetry_quality.status === "ROBUST"
                    ? "border-[#0D9488]/45 bg-[#0D9488]/12 text-[#0F766E] dark:border-[#2BB3A8]/45 dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]"
                    : detail.telemetry_quality.status === "DILUTION_WATCH"
                      ? "border-[#D97706]/50 bg-[#D97706]/15 text-[#B45309] dark:border-[#F2A93B]/50 dark:bg-[#F2A93B]/15 dark:text-[#F2A93B]"
                      : "border-[#DC2626]/50 bg-[#DC2626]/12 text-[#B91C1C] dark:border-[#E5533D]/55 dark:bg-[#E5533D]/15 dark:text-[#F87171]"
                }`}
              >
                OD: {detail.telemetry_quality.status}
              </span>
            )}
            {showingIllustrative && (
              <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#B45309] dark:text-[#F2A93B]">
                Illustrative
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-secondary">
            Event <span className="font-mono font-semibold text-ink">{detail.summary.event_id}</span>{" "}
            · Base recommendation:{" "}
            <strong className="text-ink">{formatDecisionLabel(detail.summary.decision)}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleReprobeLive()}
          disabled={running || (!apiOnline && !isMockMode)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-4 font-mono text-xs font-semibold text-ink transition hover:border-accentCyan/60 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>{running ? "Testing Probes..." : "Re-run Stability Probes"}</span>
        </button>
      </div>

      {probeError && (
        <div className="rounded-xl border border-[#E5533D]/60 bg-[#E5533D]/15 px-4 py-2.5 text-sm text-[#B91C1C] dark:text-[#F87171]">
          {probeError}
        </div>
      )}

      <div className="rounded-2xl border border-subtle bg-surface p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Perturbation Stress Matrix ({report.checks.length} Scenarios)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-secondary">
              {report.summary} Every probe replays T-48h inference after dropping recent radar
              updates, shifting thresholds, or perturbing covariance to confirm whether the advisory
              call holds.
            </p>
          </div>
          <span className="font-mono text-xs font-bold tabular-nums text-[#0284C7] dark:text-[#22D3EE]">
            Stability Score: {(report.score * 100).toFixed(0)}%
          </span>
        </div>

        <StabilityChips eventId={detail.summary.event_id} checks={report.checks} />

        {report.cross_model_agreement && (
          <div
            data-testid="stability-cross-model-box"
            className={`mt-4 rounded-xl border p-3.5 text-xs ${
              report.cross_model_agreement.agrees
                ? "border-[#0D9488]/40 bg-[#0D9488]/10 text-ink"
                : "border-[#F2A93B]/55 bg-[#F2A93B]/12 text-ink"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
              <span>
                Cross-Model Check: XGBoost ({report.cross_model_agreement.xgb_action}) vs LightGBM (
                {report.cross_model_agreement.lgbm_action})
              </span>
              <span className="font-mono tabular-nums text-secondary">
                LGBM Forecast: {report.cross_model_agreement.lgbm_predicted_log10.toFixed(2)} log10 (90% upper:{" "}
                {report.cross_model_agreement.lgbm_upper_90_log10.toFixed(2)})
              </span>
            </div>
            <p className="mt-1 text-secondary">{report.cross_model_agreement.note}</p>
          </div>
        )}
      </div>

      {empirical && (
        <div className="rounded-2xl border border-subtle bg-surface p-5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-ink">
              Why Flagged Events Require Human Review
            </h2>
          </div>
          <p className="mt-1 text-xs text-secondary">
            Held-out empirical error rates grouped by stability review flag.
            {empirical.error_rate_ratio !== null
              ? ` Flagged-to-unflagged error-rate ratio: ${empirical.error_rate_ratio.toFixed(1)}x.`
              : " Error-rate ratio unavailable."}
            {auditP1?.error_rate_difference_95_ci &&
              ` Error difference 95% CI: [${(auditP1.error_rate_difference_95_ci[0] * 100).toFixed(1)}%, ${(
                auditP1.error_rate_difference_95_ci[1] * 100
              ).toFixed(1)}%].`}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Flagged Cohort Error
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#B45309] dark:text-[#F2A93B]">
                {(empirical.flagged_error_rate * 100).toFixed(1)}%
              </div>
              <span className="text-xs text-secondary">{empirical.flagged_count} events flagged</span>
            </div>

            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Firm Cohort Error
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F766E] dark:text-[#2BB3A8]">
                {(empirical.firm_error_rate * 100).toFixed(1)}%
              </div>
              <span className="text-xs text-secondary">{empirical.firm_count} firm events</span>
            </div>

            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                Flagged vs. Firm Ratio
              </span>
              <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ink">
                {empirical.error_rate_ratio === null ? "Unavailable" : `${empirical.error_rate_ratio.toFixed(1)}x`}
              </div>
              <span className="text-xs text-secondary">Empirical error separation</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
