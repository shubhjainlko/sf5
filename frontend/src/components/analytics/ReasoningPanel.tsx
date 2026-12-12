import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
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
  if (key === "last_risk" || key.includes("max_risk")) {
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
  const { motionReduced } = useLiteMode();
  const [showRawShap, setShowRawShap] = useState(false);

  const visibleDrivers = drivers.slice(0, 4);

  const derivedLines = useMemo(() => {
    const lines = visibleDrivers.map((d) => toPlainEnglishReason(d));
    if (baselineComparison.orbitguard_decision !== baselineComparison.persistence_decision) {
      lines.push(
        `Model forecast (${summary.predicted_final_log10_risk.toFixed(
          2
        )} log10) diverges from static baseline (${baselineComparison.persistence_last_risk.toFixed(
          2
        )} log10).`
      );
    }
    return lines;
  }, [
    visibleDrivers,
    baselineComparison.orbitguard_decision,
    baselineComparison.persistence_decision,
    baselineComparison.persistence_last_risk,
    summary.predicted_final_log10_risk,
  ]);

  const fullStreamText = derivedLines.join(" ");
  const [revealedCount, setRevealedCount] = useState<number>(
    motionReduced ? fullStreamText.length : 0
  );

  useEffect(() => {
    if (motionReduced) {
      setRevealedCount(fullStreamText.length);
      return;
    }
    setRevealedCount(0);
    let current = 0;
    const stepSize = 3;
    const interval = window.setInterval(() => {
      current = Math.min(fullStreamText.length, current + stepSize);
      setRevealedCount(current);
      if (current >= fullStreamText.length) {
        window.clearInterval(interval);
      }
    }, 16);

    return () => {
      window.clearInterval(interval);
    };
  }, [eventId, fullStreamText, motionReduced]);

  const maxMagnitude = Math.max(
    0.05,
    ...visibleDrivers.map((d) => Math.abs(d.shap_value))
  );

  const streamFinished = revealedCount >= fullStreamText.length;

  return (
    <section
      id="reasoning-panel"
      aria-label="TreeSHAP Reasoning Panel"
      className="rounded-2xl border border-subtle bg-surface p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <h3 className="font-display text-base font-bold text-ink">
            Reasoning Stream
          </h3>
          <span className="rounded-full border border-subtle bg-elevated px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-secondary">
            TreeSHAP Derived
          </span>
          {showingIllustrative && (
            <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#B45309] dark:text-[#F2A93B]">
              Illustrative
            </span>
          )}
        </div>

        <Link
          to="/dashboard/stability"
          className="inline-flex min-h-[36px] items-center gap-1.5 font-mono text-xs font-semibold text-[#0284C7] hover:underline dark:text-[#22D3EE]"
        >
          <span>Check 5 Stability Probes</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Live Typed Summary Derived Strictly From SHAP Outputs */}
      <div className="mt-3.5 rounded-xl border border-subtle bg-elevated/60 p-4">
        <p
          data-testid="reasoning-stream-text"
          className="text-sm leading-relaxed text-ink"
        >
          {fullStreamText.slice(0, revealedCount)}
          {!streamFinished && (
            <span
              aria-hidden="true"
              className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-[#0284C7] align-middle dark:bg-[#22D3EE]"
            />
          )}
        </p>
      </div>

      {/* Plain-English SHAP Attribution Rows (Hairline Telemetry in Light Mode) */}
      <div className="mt-4 divide-y divide-[#E2E8F0] overflow-hidden rounded-xl border border-[#D5DFEC] bg-white dark:grid dark:gap-2.5 dark:divide-none dark:border-none dark:bg-transparent sm:dark:grid-cols-2">
        {visibleDrivers.map((driver) => {
          const pushesManoeuvre = driver.shap_value >= 0;
          const widthPct = Math.round((Math.abs(driver.shap_value) / maxMagnitude) * 100);
          return (
            <div
              key={driver.feature}
              className="px-3.5 py-3 dark:rounded-xl dark:border dark:border-subtle dark:bg-elevated/45 dark:p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-secondary">
                    {driver.feature}
                  </span>
                  <span className="mt-0.5 block text-xs font-semibold text-ink">
                    {toPlainEnglishReason(driver)}
                  </span>
                </div>
                <span
                  className={`shrink-0 font-mono text-xs font-bold tabular-nums ${
                    pushesManoeuvre
                      ? "text-[#DC2626] dark:text-[#F87171]"
                      : "text-[#0284C7] dark:text-[#2BB3A8]"
                  }`}
                >
                  {driver.shap_value >= 0 ? "+" : ""}
                  {driver.shap_value.toFixed(2)}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-canvas">
                <div
                  style={{ width: `${Math.max(8, widthPct)}%` }}
                  className={`h-full rounded-full ${
                    pushesManoeuvre
                      ? "bg-[#DC2626] dark:bg-[#E5533D]"
                      : "bg-[#0284C7] dark:bg-[#22D3EE]"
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
        className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 font-mono text-xs text-secondary hover:text-ink"
      >
        {showRawShap ? (
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{showRawShap ? "Hide technical feature values" : "Show technical feature values"}</span>
      </button>

      {showRawShap && (
        <div className="mt-2 rounded-xl border border-subtle bg-canvas/70 p-3 font-mono text-xs text-secondary">
          {visibleDrivers.map((d) => (
            <div
              key={d.feature}
              className="flex items-center justify-between border-b border-subtle/50 py-1.5 last:border-none"
            >
              <span>{d.feature}</span>
              <span className="tabular-nums text-ink">
                val={d.value.toFixed(3)} · phi={d.shap_value.toFixed(3)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
