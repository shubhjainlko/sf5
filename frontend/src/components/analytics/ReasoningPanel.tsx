import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import type { BaselineComparison, EventSummary, FeatureDriver } from "../../types/api";

interface ReasoningPanelProps {
  eventId: string;
  summary: EventSummary;
  drivers: FeatureDriver[];
  baselineComparison: BaselineComparison;
  showingIllustrative?: boolean;
}

function toPlainEnglishReason(driver: FeatureDriver): string {
  const key = driver.feature.toLowerCase();
  const pushesManoeuvre = driver.shap_value >= 0;
  const val = driver.value;
  if (val === null) return driver.narrative;

  if (key.includes("slope")) {
    return pushesManoeuvre
      ? "Risk trend is rising across pre-cutoff messages."
      : "Risk trajectory is stabilizing or flat ahead of T-48h.";
  }
  if (key === "last_miss_distance" || key === "min_miss_distance") {
    return pushesManoeuvre
      ? `Objects pass very close (${Math.round(val).toLocaleString()} m projected miss).`
      : `Projected miss separation remains wide (${Math.round(val).toLocaleString()} m).`;
  }
  if (key === "miss_distance_delta") {
    return pushesManoeuvre
      ? "Miss distance narrowed on recent radar updates."
      : "Miss distance separation held or widened over time.";
  }
  if (key.includes("mahalanobis")) {
    return pushesManoeuvre
      ? "Covariance uncertainty ellipses show tight positional overlap."
      : "Positional uncertainty stays separated from target ellipsoid.";
  }
  if (key === "last_risk" || key.includes("max_risk") || key === "risk_latest") {
    return pushesManoeuvre
      ? `Observed collision risk sits elevated (${val.toFixed(2)} log10).`
      : `Observed collision risk stays subdued (${val.toFixed(2)} log10).`;
  }
  if (key.includes("cdm_count")) {
    return pushesManoeuvre
      ? `Sparse update cadence (${Math.round(val)} CDMs before cutoff) leaves residual uncertainty.`
      : `${Math.round(val)} radar updates provide consistent orbital tracking.`;
  }
  return `${driver.feature.replace(/_/g, " ")} (${val.toFixed(2)}) shifts risk ${
    pushesManoeuvre ? "upward" : "downward"
  }.`;
}

export function ReasoningPanel({
  eventId,
  summary,
  drivers,
  baselineComparison,
  showingIllustrative = false,
}: ReasoningPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [showRawShap, setShowRawShap] = useState(false);

  const visibleDrivers = drivers.slice(0, 5);

  const summarySentence = useMemo(() => {
    const primary = visibleDrivers[0];
    const divergence =
      baselineComparison.orbitguard_decision !== baselineComparison.persistence_decision
        ? ` Model forecast (${summary.predicted_final_log10_risk.toFixed(
            2
          )} log10) diverges from static persistence (${baselineComparison.persistence_last_risk.toFixed(
            2
          )} log10).`
        : "";
    if (!primary) {
      return `No SHAP attribution array returned for ${eventId}.${divergence}`;
    }
    return `${toPlainEnglishReason(primary)}${divergence}`;
  }, [
    visibleDrivers,
    eventId,
    baselineComparison.orbitguard_decision,
    baselineComparison.persistence_decision,
    baselineComparison.persistence_last_risk,
    summary.predicted_final_log10_risk,
  ]);

  const maxMagnitude = Math.max(
    0.05,
    ...visibleDrivers.map((d) => Math.abs(d.shap_value))
  );

  return (
    <section
      id="reasoning-panel"
      aria-label="Why? Top SHAP Drivers"
      className="rounded-2xl border border-subtle bg-surface p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex min-h-[40px] items-center gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
        >
          <Sparkles className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <h3 className="font-display text-base font-bold text-ink">
            Why? (Top SHAP Drivers)
          </h3>
          <span className="rounded-full border border-subtle bg-elevated px-2.5 py-0.5 text-xs font-medium text-secondary">
            {visibleDrivers.length} factors
          </span>
          {showingIllustrative && (
            <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#B45309] dark:text-[#F2A93B]">
              Illustrative
            </span>
          )}
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-secondary" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-secondary" aria-hidden="true" />
          )}
        </button>

        <Link
          to="/dashboard/stability"
          className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#0284C7] hover:underline dark:text-[#22D3EE]"
        >
          <span>Check Stability Probes</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <p data-testid="reasoning-stream-text" className="mt-2.5 text-sm leading-relaxed text-ink">
        {summarySentence}
      </p>

      {expanded && visibleDrivers.length > 0 && (
        <div className="mt-4 space-y-3 border-t border-subtle pt-4">
          {/* Inline Horizontal SHAP Contribution Chart */}
          <div className="space-y-2.5">
            {visibleDrivers.map((driver) => {
              const pushesManoeuvre = driver.shap_value >= 0;
              const widthPct = Math.round((Math.abs(driver.shap_value) / maxMagnitude) * 100);
              return (
                <div
                  key={driver.feature}
                  className="rounded-xl border border-subtle bg-elevated/45 p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink">
                        {toPlainEnglishReason(driver)}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-secondary">
                        {driver.feature} = {driver.value?.toFixed(2) ?? "Unavailable"}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${
                        pushesManoeuvre
                          ? "bg-[#DC2626]/12 text-[#B91C1C] dark:bg-[#E5533D]/15 dark:text-[#F87171]"
                          : "bg-[#0D9488]/12 text-[#0F766E] dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]"
                      }`}
                    >
                      {driver.shap_value >= 0 ? "+" : ""}
                      {driver.shap_value.toFixed(2)}{" "}
                      {pushesManoeuvre ? "(+risk)" : "(-risk)"}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-canvas">
                    <div
                      style={{ width: `${Math.max(8, widthPct)}%` }}
                      className={`h-full rounded-full ${
                        pushesManoeuvre
                          ? "bg-[#DC2626] dark:bg-[#E5533D]"
                          : "bg-[#0D9488] dark:bg-[#2BB3A8]"
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowRawShap((prev) => !prev)}
            className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-medium text-secondary hover:text-ink"
          >
            {showRawShap ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{showRawShap ? "Hide raw feature vector" : "Show raw feature vector"}</span>
          </button>

          {showRawShap && (
            <div className="rounded-xl border border-subtle bg-canvas/70 p-3 font-mono text-xs text-secondary">
              {visibleDrivers.map((d) => (
                <div
                  key={d.feature}
                  className="flex items-center justify-between border-b border-subtle/50 py-1.5 last:border-none"
                >
                  <span>{d.feature}</span>
                  <span className="tabular-nums text-ink">
                    val={d.value?.toFixed(3) ?? "Unavailable"} · phi={d.shap_value.toFixed(3)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

