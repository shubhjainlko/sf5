import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { predictCustomEvent } from "../../api/client";
import type { PredictResponse } from "../../types/api";
import { formatDecisionLabel } from "../../utils/format";

interface FirewallProbeProps {
  activeCostRatio: number;
}

export function FirewallProbe({ activeCostRatio }: FirewallProbeProps) {
  const [probeResult, setProbeResult] = useState<PredictResponse | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);

  async function runLeakageGuardProbe() {
    setProbing(true);
    setProbeError(null);
    try {
      const result = await predictCustomEvent({
        event_id: "PROBE-T48H-DEMO",
        cost_ratio: activeCostRatio,
        cdms: [
          {
            time_to_tca: 5.2,
            risk: -7.9,
            miss_distance: 420,
            relative_speed: 10800,
            c_sigma_r: 25,
            c_sigma_t: 310,
            c_sigma_n: 45,
            t_sigma_r: 20,
            t_sigma_t: 260,
            t_sigma_n: 35,
            max_risk_estimate: -7.1,
            mahalanobis_distance: 1.9,
          },
          {
            time_to_tca: 2.35,
            risk: -6.9,
            miss_distance: 210,
            relative_speed: 10810,
            c_sigma_r: 14,
            c_sigma_t: 185,
            c_sigma_n: 28,
            t_sigma_r: 12,
            t_sigma_t: 150,
            t_sigma_n: 22,
            max_risk_estimate: -6.1,
            mahalanobis_distance: 1.1,
          },
          {
            time_to_tca: 0.9,
            risk: -24.0,
            miss_distance: 8500,
            relative_speed: 10805,
            c_sigma_r: 6,
            c_sigma_t: 75,
            c_sigma_n: 10,
            t_sigma_r: 5,
            t_sigma_t: 65,
            t_sigma_n: 9,
            max_risk_estimate: -23.0,
            mahalanobis_distance: 11.2,
          },
        ],
      });
      setProbeResult(result);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Prediction probe failed");
    } finally {
      setProbing(false);
    }
  }

  return (
    <div className="rounded-2xl border border-subtle bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-display text-base font-bold text-ink">
            <FlaskConical className="h-4 w-4 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
            T-48h Firewall API Probe
          </h3>
          <p className="mt-1 text-sm text-secondary">
            Sends two pre-48h CDMs plus one post-48h row (T-0.9d) to confirm runtime truncation.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runLeakageGuardProbe()}
          disabled={probing}
          className="inline-flex min-h-[44px] items-center rounded-xl border border-accentCyan/50 bg-elevated px-4 py-2 font-mono text-xs font-semibold text-[#0284C7] transition hover:bg-accentCyan/12 dark:text-[#22D3EE] disabled:opacity-50"
        >
          {probing ? "Probing POST /api/predict..." : "Run Firewall Probe"}
        </button>
      </div>

      {probeError && (
        <div className="mt-3 rounded-xl border border-[#E5533D]/60 bg-[#E5533D]/15 px-4 py-3 text-sm text-[#B91C1C] dark:text-[#F87171]">
          {probeError}
        </div>
      )}

      {probeResult && (
        <div className="mt-3 grid gap-3 rounded-xl border border-subtle bg-elevated p-4 font-mono text-xs sm:grid-cols-3">
          <div>
            <span className="text-secondary">CDMs Used</span>
            <p className="mt-1 text-sm font-bold text-ink">{probeResult.cdm_count_used}</p>
          </div>
          <div>
            <span className="text-secondary">Post-48h Stripped</span>
            <p className="mt-1 text-sm font-bold text-[#B45309] dark:text-[#F2A93B]">
              {probeResult.dropped_post_cutoff_rows}
            </p>
          </div>
          <div>
            <span className="text-secondary">Firewall Verdict</span>
            <p
              className={`mt-1 text-sm font-bold ${
                probeResult.decision === "MANOEUVRE"
                  ? "text-[#B91C1C] dark:text-[#F87171]"
                  : "text-[#0F766E] dark:text-[#2BB3A8]"
              }`}
            >
              {formatDecisionLabel(probeResult.decision)} (
              {(probeResult.manoeuvre_probability * 100).toFixed(1)}%)
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
