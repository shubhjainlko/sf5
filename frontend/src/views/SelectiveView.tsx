import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatApiErrorMessage } from "../api/errors";
import { useBackendHealthQuery } from "../api/queries";
import { AlertTriangle, RefreshCw, ShieldQuestion } from "lucide-react";
import { fetchSelectiveCurve, fitSelectiveOperatingPoint } from "../api/client";
import { ChartFrame, type ChartTableData } from "../components/analytics/ChartFrame";
import { usePolicy } from "../context/PolicyContext";
import { useTheme } from "../context/ThemeContext";

interface SelectiveViewProps {
  apiOnline: boolean;
  isMockMode: boolean;
}

function fmtAurc(est: number | null, ci: [number, number] | null): string {
  if (est === null) return "Not enough data";
  const val = (est * 100).toFixed(2) + "%";
  if (!ci) return val;
  return `${val} (${(ci[0] * 100).toFixed(2)}–${(ci[1] * 100).toFixed(2)}%)`;
}

export function SelectiveView({ apiOnline, isMockMode }: SelectiveViewProps) {
  const { activePolicyId, activePolicy } = usePolicy();
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const [coveragePct, setCoveragePct] = useState(80);
  const [maxEscPct, setMaxEscPct] = useState(20);
  const enabled = apiOnline && !isMockMode;
  const health = useBackendHealthQuery();
  const canFit = enabled && health.data?.selective_operating_point_available !== false;
  const curve = useQuery({
    queryKey: ["selective-curve", activePolicyId],
    queryFn: () => fetchSelectiveCurve(activePolicyId),
    enabled,
  });
  const operatingPoint = useQuery({
    queryKey: ["selective-operating-point", activePolicyId, maxEscPct],
    queryFn: () => fitSelectiveOperatingPoint({ policy_id: activePolicyId, max_escalation_rate: maxEscPct / 100 }),
    enabled: canFit,
    retry: false,
  });
  const curveData = curve.data ?? null;
  const opPoint = operatingPoint.data;
  const loading = curve.isFetching;
  const error = curve.error ? formatApiErrorMessage(curve.error)
    : !enabled ? "Selective risk-coverage requires a live SQLite-backed backend." : null;
  const loadSelective = () => {
    if (!enabled) return;
    void curve.refetch();
    if (canFit) void operatingPoint.refetch();
  };

  const oursPts = curveData?.ours_curve ?? [];
  const basePts = curveData?.baseline_curve ?? [];

  const activePoint = useMemo(() => {
    if (coveragePct === 0) return null;
    if (oursPts.length === 0) return null;
    const cov = coveragePct / 100;
    return oursPts.reduce((best, pt) =>
      Math.abs(pt.coverage - cov) < Math.abs(best.coverage - cov) ? pt : best
    );
  }, [oursPts, coveragePct]);

  const maxErr = Math.max(
    0.05,
    ...oursPts.map((p) => p.error_rate),
    ...basePts.map((p) => p.error_rate)
  );
  const width = 660;
  const height = 270;
  const padL = 56;
  const padR = 24;
  const padT = 20;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toX = (c: number) => padL + Math.min(1, Math.max(0, c)) * plotW;
  const toY = (e: number) => padT + (1 - Math.min(1, Math.max(0, e) / maxErr)) * plotH;

  const oursPath = oursPts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${toX(p.coverage).toFixed(1)} ${toY(p.error_rate).toFixed(1)}`)
    .join(" ");
  const basePath = basePts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${toX(p.coverage).toFixed(1)} ${toY(p.error_rate).toFixed(1)}`)
    .join(" ");

  const tableData: ChartTableData | null =
    oursPts.length > 0
      ? {
          caption: "Risk-Coverage Curve Points (Error Rate vs Auto-Decision Coverage)",
          headers: ["Coverage (%)", "Auto-Decided", "Escalated", "Ours Error (%)", "Baseline Error (%)", "Ours Missed (%)"],
          rows: oursPts.map((p, idx) => [
            `${Math.round(p.coverage * 100)}%`,
            p.auto_decided,
            p.escalated,
            `${(p.error_rate * 100).toFixed(2)}%`,
            `${((basePts[idx]?.error_rate ?? 0) * 100).toFixed(2)}%`,
            `${(p.missed_threat_rate * 100).toFixed(2)}%`,
          ]),
        }
      : null;

  const p80 = oursPts.find((p) => Math.round(p.coverage * 100) === 80);
  const p90 = oursPts.find((p) => Math.round(p.coverage * 100) === 90);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldQuestion className="h-5 w-5 text-[#D97706] dark:text-[#F2A93B]" aria-hidden="true" />
            <h1 className="font-display text-xl font-bold text-ink">Selective Decisions (ESCALATE)</h1>
          </div>
          <p className="mt-1 text-xs text-secondary">
            Policy: <strong className="text-ink">{activePolicy?.name ?? activePolicyId}</strong> · Trust score{" "}
            <span className="font-mono">1 - P(error)</span> fitted strictly via cross-fitted validation events.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadSelective()}
          disabled={loading}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-accentCyan/60 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>Refresh Curve</span>
        </button>
      </div>

      {curveData && (!curveData.improvement_observed || health.data?.selective_operating_point_available === false) && (
        <div
          role="status"
          data-testid="selective-honesty-banner"
          className="flex items-start gap-2.5 rounded-xl border border-accentAmber/45 bg-accentAmber/10 px-4 py-3 text-xs text-ink"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
          <div>
            {curveData.honesty_note}
          </div>
        </div>
      )}

      {curveData && (
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-2xl border border-subtle bg-surface p-4 text-xs">
            <div className="font-semibold uppercase tracking-wide text-secondary">AURC (Normalized Error Area)</div>
            <div className="mt-2 space-y-1 font-mono">
              <div data-testid="selective-ours-aurc" className="text-sm font-bold text-[#0F766E] dark:text-[#2BB3A8]">
                Ours: {fmtAurc(curveData.ours_aurc.estimate, curveData.ours_aurc.ci_95)}
              </div>
              <div className="text-secondary">
                Baseline: {fmtAurc(curveData.baseline_aurc.estimate, curveData.baseline_aurc.ci_95)}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-subtle bg-surface p-4 text-xs">
            <div className="font-semibold uppercase tracking-wide text-secondary">Auto-Decided Error @ 80% / 90%</div>
            <div className="mt-2 space-y-1 font-mono text-ink">
              <div>
                80% cov: err {p80 ? `${(p80.error_rate * 100).toFixed(2)}%` : "Not enough data"} · missed{" "}
                {p80 ? `${(p80.missed_threat_rate * 100).toFixed(2)}%` : "Not enough data"}
              </div>
              <div>
                90% cov: err {p90 ? `${(p90.error_rate * 100).toFixed(2)}%` : "Not enough data"} · missed{" "}
                {p90 ? `${(p90.missed_threat_rate * 100).toFixed(2)}%` : "Not enough data"}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-subtle bg-surface p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wide text-secondary">Validation Operating Point</span>
              <label className="flex items-center gap-1 text-[11px] text-secondary">
                Max esc %:
                <input
                  type="number"
                  min={5}
                  max={80}
                  step={5}
                  value={maxEscPct}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 5 && v <= 80) setMaxEscPct(v);
                  }}
                  className="w-14 rounded border border-subtle bg-elevated px-1.5 py-0.5 font-mono text-ink"
                />
              </label>
            </div>
            {opPoint ? (
              <div className="mt-2 space-y-1 font-mono text-ink">
                <div>Cutoff τ_trust = {opPoint.trust_cutoff.toFixed(3)}</div>
                <div className="text-secondary">
                  Val esc: {(opPoint.validation_escalation_rate * 100).toFixed(1)}% · Test esc:{" "}
                  {(opPoint.test_escalation_rate * 100).toFixed(1)}%
                </div>
              </div>
            ) : (
              <div className="mt-2 text-secondary" role={operatingPoint.error ? "status" : undefined}>
                {!canFit ? "Selective error predictor artifact is unavailable."
                  : operatingPoint.error ? formatApiErrorMessage(operatingPoint.error)
                  : operatingPoint.isFetching ? "Fitting on validation data..." : "Not enough data"}
              </div>
            )}
          </div>
        </div>
      )}

      <ChartFrame
        title="Risk-Coverage Curve (Lower Error at Partial Coverage = Better Abstention)"
        subtitle={
          curveData
            ? `Run ${curveData.run_id.slice(0, 8)} · ${curveData.created_at.slice(0, 19).replace("T", " ")} UTC · n=${curveData.n_events} (positives=${curveData.n_positive})`
            : "Loading selective risk-coverage run"
        }
        loading={loading}
        error={error}
        empty={!loading && !error && oursPts.length === 0}
        onRetry={() => void loadSelective()}
        tableData={tableData}
      >
        <div className="space-y-4">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Selective risk-coverage chart comparing OrbitGuard trust vs persistence baseline"
            className="h-64 w-full"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const errVal = t * maxErr;
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    y1={toY(errVal)}
                    x2={width - padR}
                    y2={toY(errVal)}
                    stroke={isDark ? "#243554" : "#E2E8F0"}
                    strokeDasharray="3 3"
                  />
                  <text x={padL - 8} y={toY(errVal) + 4} textAnchor="end" fontSize="11" fill={isDark ? "#CBD5E1" : "#334155"}>
                    {(errVal * 100).toFixed(1)}%
                  </text>
                </g>
              );
            })}
            {[0.2, 0.4, 0.6, 0.8, 1.0].map((c) => (
              <text key={c} x={toX(c)} y={height - padB + 18} textAnchor="middle" fontSize="11" fill={isDark ? "#CBD5E1" : "#334155"}>
                {Math.round(c * 100)}%
              </text>
            ))}

            {basePath && <path d={basePath} fill="none" stroke="#F2A93B" strokeWidth={2.25} />}
            {oursPath && <path d={oursPath} fill="none" stroke="#2BB3A8" strokeWidth={2.75} />}

            <line
              x1={toX(coveragePct / 100)}
              y1={padT}
              x2={toX(coveragePct / 100)}
              y2={height - padB}
              stroke="#E5533D"
              strokeWidth={2}
              strokeDasharray="4 3"
            />
            <text x={padL + plotW / 2} y={height - 8} textAnchor="middle" fontSize="11" fill={isDark ? "#94A3B8" : "#475569"}>
              Auto-decision coverage (%)
            </text>
          </svg>

          <div className="rounded-xl border border-subtle bg-elevated/50 p-4 text-xs">
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="selective-coverage-slider" className="font-semibold text-ink">
                Coverage slider: <span className="font-mono text-accentCyan">{coveragePct}%</span>
              </label>
              <span data-testid="selective-slider-readout" className="font-mono text-ink">
                {coveragePct === 0
                  ? "Auto-decided: 0% · Escalated: 100% · Missed threats among auto-decided: 0.00%"
                  : activePoint
                    ? `Auto-decided: ${coveragePct}% · Escalated: ${100 - coveragePct}% · Missed threats among auto-decided: ${(activePoint.missed_threat_rate * 100).toFixed(2)}%`
                    : "Not enough data"}
              </span>
            </div>
            <input
              id="selective-coverage-slider"
              data-testid="selective-coverage-slider"
              type="range"
              min={0}
              max={100}
              step={10}
              value={coveragePct}
              onChange={(e) => setCoveragePct(Number(e.target.value))}
              className="w-full accent-[#2BB3A8]"
            />
            <div className="mt-2 text-[11px] text-secondary">
              Recommendation only. An operator approves every action.
            </div>
          </div>
        </div>
      </ChartFrame>
    </div>
  );
}
