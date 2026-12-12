import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RefreshCw, Settings as SettingsIcon } from "lucide-react";
import { FirewallProbe } from "../components/FirewallProbe";
import { useTheme } from "../context/ThemeContext";
import { useLiteMode } from "../context/LiteModeContext";
import { readStoredCallsign } from "./LoginView";
import type {
  AuditLogEntry,
  EvaluationReportResponse,
  EventDetailResponse,
} from "../types/api";
import { formatDecisionLabel } from "../utils/format";

export type ArchiveTab = "audit" | "cdms" | "firewall" | "benchmarks" | "settings";

interface AuditLogViewProps {
  entries: AuditLogEntry[];
  loading: boolean;
  onRefresh: () => void;
  onInspectEvent: (eventId: string) => void;
  detail: EventDetailResponse | null;
  evaluationReport: EvaluationReportResponse | null;
  activeCostRatio: number;
  onCostRatioChange: (next: number) => void;
  apiOnline: boolean;
  isMockMode: boolean;
  onRunEvaluation: () => void;
}

const VALID_TABS: ArchiveTab[] = ["audit", "cdms", "firewall", "benchmarks", "settings"];

export function AuditLogView({
  entries,
  loading,
  onRefresh,
  onInspectEvent,
  detail,
  evaluationReport,
  activeCostRatio,
  onCostRatioChange,
  apiOnline,
  isMockMode,
  onRunEvaluation,
}: AuditLogViewProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialParam = searchParams.get("tab");
  const initialTab: ArchiveTab =
    initialParam && VALID_TABS.includes(initialParam as ArchiveTab)
      ? (initialParam as ArchiveTab)
      : "audit";

  const [activeTab, setActiveTab] = useState<ArchiveTab>(initialTab);
  const { theme, setTheme } = useTheme();
  const { liteMode, toggleLiteMode } = useLiteMode();
  const callsign = readStoredCallsign();

  useEffect(() => {
    const param = searchParams.get("tab");
    if (param && VALID_TABS.includes(param as ArchiveTab)) {
      setActiveTab(param as ArchiveTab);
    }
  }, [searchParams]);

  function selectTab(tab: ArchiveTab) {
    setActiveTab(tab);
    setSearchParams(tab === "audit" ? {} : { tab });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">
            Audit Log &amp; Console Tools
          </h1>
          <p className="mt-1 text-sm text-secondary">
            Operator action records, raw CDM history, firewall verification, benchmarks, and settings.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Operational archive tabs">
          {(
            [
              { id: "audit", label: "Audit Log" },
              { id: "cdms", label: "CDM History" },
              { id: "firewall", label: "Firewall Probe" },
              { id: "benchmarks", label: "Benchmarks" },
              { id: "settings", label: "Settings" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => selectTab(tab.id)}
              className={`min-h-[44px] rounded-xl border px-3.5 font-mono text-xs font-semibold transition ${
                activeTab === tab.id
                  ? "border-accentCyan bg-accentCyan/15 text-ink"
                  : "border-subtle bg-elevated/60 text-secondary hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "audit" && (
        <section className="rounded-2xl border border-subtle bg-surface p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-ink">
                Recorded Operator Decisions ({entries.length})
              </h2>
              <p className="text-xs text-secondary">
                Tamper-evident sign-off history bound to model version and SHA-256 feature hash.
              </p>
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-4 font-mono text-xs font-semibold text-ink transition hover:border-accentCyan/60 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              <span>{loading ? "Refreshing..." : "Refresh Log"}</span>
            </button>
          </div>

          {entries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-subtle p-8 text-center text-sm text-secondary">
              No operator actions recorded yet. Approve or Override an event in the Collision Center.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-subtle">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-elevated text-[11px] uppercase tracking-wider text-secondary">
                  <tr>
                    <th className="px-3.5 py-3">Timestamp</th>
                    <th className="px-3.5 py-3">Event</th>
                    <th className="px-3.5 py-3">Action</th>
                    <th className="px-3.5 py-3">Rec &rarr; Final</th>
                    <th className="px-3.5 py-3">Rationale</th>
                    <th className="px-3.5 py-3">Version · Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {entries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-elevated/45">
                      <td className="whitespace-nowrap px-3.5 py-3 text-secondary">
                        {entry.created_at}
                      </td>
                      <td className="px-3.5 py-3">
                        <button
                          type="button"
                          onClick={() => onInspectEvent(entry.event_id)}
                          className="font-bold text-[#0284C7] hover:underline dark:text-[#22D3EE]"
                        >
                          {entry.event_id}
                        </button>
                      </td>
                      <td className="px-3.5 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            entry.action === "APPROVE"
                              ? "bg-[#2BB3A8]/15 text-[#0F766E] dark:text-[#2BB3A8]"
                              : "bg-[#F2A93B]/15 text-[#B45309] dark:text-[#F2A93B]"
                          }`}
                        >
                          {entry.action}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-ink">
                        {formatDecisionLabel(entry.recommended_decision, true)} &rarr;{" "}
                        <strong>{formatDecisionLabel(entry.final_decision, true)}</strong>
                      </td>
                      <td className="max-w-xs truncate px-3.5 py-3 font-sans text-secondary">
                        {entry.operator_note || "—"}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-secondary">
                        {entry.model_version} · {entry.data_hash.slice(0, 8)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === "cdms" && (
        <section className="rounded-2xl border border-subtle bg-surface p-5">
          <h2 className="font-display text-lg font-bold text-ink">
            Pre-48h CDM Sequence ({detail?.summary.event_id ?? "No event selected"})
          </h2>
          {detail ? (
            <div className="mt-4 overflow-x-auto rounded-xl border border-subtle">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-elevated text-[11px] uppercase tracking-wider text-secondary">
                  <tr>
                    <th className="px-3.5 py-2.5">Days to TCA</th>
                    <th className="px-3.5 py-2.5">log10(risk)</th>
                    <th className="px-3.5 py-2.5">Miss (m)</th>
                    <th className="px-3.5 py-2.5">Rel Speed (m/s)</th>
                    <th className="px-3.5 py-2.5">Mahalanobis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {[...detail.cdm_history]
                    .sort((a, b) => b.time_to_tca - a.time_to_tca)
                    .map((cdm, idx) => (
                      <tr key={`${cdm.time_to_tca}-${idx}`} className="hover:bg-elevated/45">
                        <td className="px-3.5 py-2.5 tabular-nums text-ink">
                          T-{cdm.time_to_tca.toFixed(2)}d
                        </td>
                        <td className="px-3.5 py-2.5 tabular-nums text-ink">
                          {cdm.risk.toFixed(2)}
                        </td>
                        <td className="px-3.5 py-2.5 tabular-nums text-secondary">
                          {cdm.miss_distance.toFixed(1)}
                        </td>
                        <td className="px-3.5 py-2.5 tabular-nums text-secondary">
                          {cdm.relative_speed.toFixed(0)}
                        </td>
                        <td className="px-3.5 py-2.5 tabular-nums text-secondary">
                          {cdm.mahalanobis_distance.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-3 text-sm text-secondary">Select an event to view raw CDMs.</p>
          )}
        </section>
      )}

      {activeTab === "firewall" && <FirewallProbe activeCostRatio={activeCostRatio} />}

      {activeTab === "benchmarks" && (
        <section className="rounded-2xl border border-subtle bg-surface p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-ink">
                Full Model Benchmarks &amp; 95% Bootstrap CIs
              </h2>
              <p className="text-xs text-secondary">
                Metrics computed strictly on held-out conjunction events truncated at T-48h.
              </p>
            </div>
            {!evaluationReport && (
              <button
                type="button"
                onClick={onRunEvaluation}
                className="inline-flex min-h-[44px] items-center rounded-xl bg-[#F2A93B] px-4 font-mono text-xs font-bold text-[#05080F]"
              >
                Run Evaluation
              </button>
            )}
          </div>

          {evaluationReport ? (
            <div className="overflow-x-auto rounded-xl border border-subtle">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-elevated text-[11px] uppercase tracking-wider text-secondary">
                  <tr>
                    <th className="px-3 py-2.5">Model</th>
                    <th className="px-3 py-2.5">F2 [95% CI]</th>
                    <th className="px-3 py-2.5">Recall [95% CI]</th>
                    <th className="px-3 py-2.5">PR-AUC</th>
                    <th className="px-3 py-2.5">Brier</th>
                    <th className="px-3 py-2.5">ESA Score</th>
                    <th className="px-3 py-2.5">TP / FP / FN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {evaluationReport.models.map((row) => (
                    <tr key={row.model} className="hover:bg-elevated/45">
                      <td className="px-3 py-2.5 font-semibold text-ink">{row.model}</td>
                      <td className="px-3 py-2.5 tabular-nums text-ink">
                        {row.f2.toFixed(3)} [{row.f2_ci[0].toFixed(2)}–{row.f2_ci[1].toFixed(2)}]
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-ink">
                        {row.recall.toFixed(3)} [{row.recall_ci[0].toFixed(2)}–{row.recall_ci[1].toFixed(2)}]
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-secondary">
                        {row.pr_auc.toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-secondary">
                        {row.brier.toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-secondary">
                        {row.esa_kelvins_score.toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-ink">
                        {row.tp} / {row.fp} / {row.fn}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-secondary">
              Evaluation has not been executed yet. Click &ldquo;Run Evaluation&rdquo; to load held-out results.
            </p>
          )}
        </section>
      )}

      {activeTab === "settings" && (
        <section className="rounded-2xl border border-subtle bg-surface p-5">
          <div className="mb-4 flex items-center gap-2">
            <SettingsIcon className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-ink">Console Preferences</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-secondary">
                Theme Mode
              </div>
              <div className="mt-3 flex gap-2">
                {(["dark", "light"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTheme(mode)}
                    aria-pressed={theme === mode}
                    className={`min-h-[44px] flex-1 rounded-xl border font-mono text-xs font-semibold uppercase transition ${
                      theme === mode
                        ? "border-accentCyan bg-accentCyan/15 text-ink"
                        : "border-subtle bg-surface text-secondary hover:text-ink"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-secondary">
                3D Graphics &amp; Motion
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-xs text-secondary">
                  Swap WebGL globes for static schematics
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={liteMode}
                  onClick={toggleLiteMode}
                  className={`min-h-[44px] min-w-[76px] rounded-xl border px-3 font-mono text-xs font-semibold ${
                    liteMode
                      ? "border-accentCyan bg-accentCyan/15 text-ink"
                      : "border-subtle bg-surface text-secondary"
                  }`}
                >
                  {liteMode ? "Lite ON" : "3D ON"}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-secondary">
                Default Fuel Cost Ratio (R)
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="font-mono text-lg font-bold tabular-nums text-ink">
                  {activeCostRatio}:1
                </span>
                <button
                  type="button"
                  onClick={() => onCostRatioChange(25)}
                  className="min-h-[44px] rounded-xl border border-subtle bg-surface px-3 font-mono text-xs font-semibold text-ink hover:border-accentCyan/60"
                >
                  Reset 25:1
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-subtle bg-elevated/60 p-4">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-secondary">
                Operator &amp; Backend Status
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-mono font-bold text-ink">Callsign: {callsign}</div>
                  <div className="text-secondary">
                    {apiOnline ? "Live FastAPI Connected" : isMockMode ? "VITE_USE_MOCK Active" : "Backend Offline"}
                  </div>
                </div>
                <Link
                  to="/login"
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-subtle bg-surface px-3 font-mono text-xs font-semibold text-ink hover:border-accentCyan/60"
                >
                  Change Callsign
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
