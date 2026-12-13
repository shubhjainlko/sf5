import { Fragment, useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import {
  ArrowDownUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  deduplicateAuditEntries,
  formatShortTimestamp,
  verifyAuditHashShape,
} from "../utils/audit";
import type {
  AuditLogEntry,
  EvaluationReportResponse,
  EventDetailResponse,
} from "../types/api";
import { formatDecisionLabel } from "../utils/format";

type AuditSortCol = "created_at" | "event_id" | "action";
type AuditActionFilter = "completed" | "APPROVE" | "OVERRIDE" | "all_grouped";
type DateWindowFilter = "all" | "24h" | "7d" | "30d";

const PAGE_SIZE = 15;

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number): string {
  const literal = String(value);
  const s = typeof value === "string" && /^\s*[=+@-]/.test(value) ? `'${literal}` : literal;
  if (s.includes(",") || s.includes('"') || /[\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function formatRangeCi(ci: [number, number] | null): string {
  if (!ci) return "";
  return ` [${ci[0].toFixed(2)}–${ci[1].toFixed(2)}]`;
}

export type ArchiveTab = "audit" | "cdms" | "benchmarks";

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

const VALID_TABS: ArchiveTab[] = ["audit", "cdms", "benchmarks"];

export function AuditLogView({
  entries,
  loading,
  onRefresh,
  onInspectEvent,
  detail,
  evaluationReport,
  activeCostRatio: _activeCostRatio,
  onCostRatioChange: _onCostRatioChange,
  apiOnline: _apiOnline,
  isMockMode: _isMockMode,
  onRunEvaluation,
}: AuditLogViewProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialParam = searchParams.get("tab");
  const initialTab: ArchiveTab =
    initialParam && VALID_TABS.includes(initialParam as ArchiveTab)
      ? (initialParam as ArchiveTab)
      : "audit";

  const [activeTab, setActiveTab] = useState<ArchiveTab>(initialTab);
  const [actionFilter, setActionFilter] = useState<AuditActionFilter>("completed");
  const [dateFilter, setDateFilter] = useState<DateWindowFilter>("all");
  const [eventSearch, setEventSearch] = useState("");
  const [sortCol, setSortCol] = useState<AuditSortCol>("created_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [expandedRowId, setExpandedRowId] = useState<number | null>(null);
  const [verifiedHashes, setVerifiedHashes] = useState<
    Record<number, { validFormat: boolean; algorithm: string; prefix: string }>
  >({});

  const auditGroups = useMemo(() => deduplicateAuditEntries(entries), [entries]);

  const filteredEntries = useMemo(() => {
    const base =
      actionFilter === "completed"
        ? auditGroups.completed
        : actionFilter === "all_grouped"
          ? auditGroups.combined
          : auditGroups.completed.filter((e) => e.action === actionFilter);

    const q = eventSearch.trim().toLowerCase();
    const nowMs = Date.now();
    const maxAgeMs =
      dateFilter === "24h"
        ? 86_400_000
        : dateFilter === "7d"
          ? 7 * 86_400_000
          : dateFilter === "30d"
            ? 30 * 86_400_000
            : null;

    const filtered = base.filter((entry) => {
      if (q) {
        const matchId = entry.event_id.toLowerCase().includes(q);
        const matchNote = entry.operator_note.toLowerCase().includes(q);
        if (!matchId && !matchNote) return false;
      }
      if (maxAgeMs !== null) {
        const parsed = Date.parse(entry.created_at);
        if (Number.isFinite(parsed) && nowMs - parsed > maxAgeMs) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortCol === "created_at") {
        cmp = (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0);
      } else if (sortCol === "event_id") {
        cmp = a.event_id.localeCompare(b.event_id);
      } else {
        cmp = a.action.localeCompare(b.action);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return sorted;
  }, [auditGroups, actionFilter, dateFilter, eventSearch, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedEntries = useMemo(
    () => filteredEntries.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredEntries, safePage]
  );

  function toggleSort(col: AuditSortCol) {
    if (sortCol === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir("desc");
    }
    setPage(1);
  }

  async function handleVerifyRowHash(entry: AuditLogEntry) {
    const res = await verifyAuditHashShape(entry.data_hash);
    setVerifiedHashes((prev) => ({ ...prev, [entry.id]: res }));
  }

  function handleExportCsv() {
    const headers = [
      "audit_id",
      "created_at_utc",
      "event_id",
      "action",
      "recommended_decision",
      "final_decision",
      "operator_note",
      "model_version",
      "sha256_hash",
    ];
    const lines = [
      headers.join(","),
      ...filteredEntries.map((row) =>
        [
          row.id,
          row.created_at,
          row.event_id,
          row.action,
          row.recommended_decision,
          row.final_decision,
          row.operator_note,
          row.model_version,
          row.data_hash,
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];
    downloadTextFile("orbitguard-audit-trail.csv", lines.join("\n"), "text/csv;charset=utf-8");
  }

  function handleExportJson() {
    downloadTextFile(
      "orbitguard-audit-trail.json",
      JSON.stringify(filteredEntries, null, 2),
      "application/json;charset=utf-8"
    );
  }

  useEffect(() => {
    const param = searchParams.get("tab");
    if (param && VALID_TABS.includes(param as ArchiveTab)) {
      setActiveTab(param as ArchiveTab);
    }
  }, [searchParams]);

  if (initialParam === "settings") {
    return <Navigate to="/dashboard/settings" replace />;
  }

  function selectTab(tab: ArchiveTab) {
    setActiveTab(tab);
    setSearchParams(tab === "audit" ? {} : { tab });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-5 sm:p-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">
            Operator Audit Trail &amp; Model Benchmarks
          </h1>
          <p className="mt-1 text-sm text-secondary">
            Tamper-evident operator approvals, overrides, pre-cutoff snapshots, and held-out benchmark CIs.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Audit archive tabs">
          {(
            [
              { id: "audit", label: "Audit Log" },
              { id: "cdms", label: "Active CDM Snapshot" },
              { id: "benchmarks", label: "Benchmarks & CIs" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => selectTab(tab.id)}
              className={`min-h-[44px] rounded-xl border px-3.5 text-xs font-semibold transition ${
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
        <section className="space-y-4 rounded-2xl border border-subtle bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-ink">
                Recorded Operator Decisions ({filteredEntries.length})
              </h2>
              <p className="text-xs text-secondary">
                Tamper-evident sign-off ledger bound to model version and SHA-256 feature hash.
                {auditGroups.rawPendingCount > 0 && (
                  <>
                    {" "}
                    {auditGroups.rawPendingCount} unactioned assessment rows collapsed across{" "}
                    {auditGroups.pendingGrouped.length} events.
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="audit-export-csv"
                onClick={handleExportCsv}
                disabled={filteredEntries.length === 0}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 text-xs font-semibold text-ink transition hover:border-accentCyan/60 disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
                <span>CSV</span>
              </button>

              <button
                type="button"
                data-testid="audit-export-json"
                onClick={handleExportJson}
                disabled={filteredEntries.length === 0}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 text-xs font-semibold text-ink transition hover:border-accentCyan/60 disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#2BB3A8]" aria-hidden="true" />
                <span>JSON</span>
              </button>

              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-subtle bg-elevated px-3.5 text-xs font-semibold text-ink transition hover:border-accentCyan/60 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
                <span>{loading ? "Refreshing..." : "Refresh"}</span>
              </button>
            </div>
          </div>

          {/* Filter & Date Toolbar */}
          <div className="grid gap-2.5 sm:grid-cols-12">
            <div className="relative sm:col-span-5">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary"
                aria-hidden="true"
              />
              <input
                type="search"
                value={eventSearch}
                onChange={(e) => {
                  setEventSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search event ID or operator rationale..."
                aria-label="Filter audit records by event ID or rationale"
                className="h-11 w-full rounded-xl border border-subtle bg-elevated pl-9 pr-3 text-xs text-ink placeholder:text-secondary focus:border-accentCyan focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="audit-action-filter" className="sr-only">
                Filter by action type
              </label>
              <select
                id="audit-action-filter"
                value={actionFilter}
                onChange={(e) => {
                  setActionFilter(e.target.value as AuditActionFilter);
                  setPage(1);
                }}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-xs font-medium text-ink focus:border-accentCyan focus:outline-none"
              >
                <option value="completed">Completed Actions ({auditGroups.completed.length})</option>
                <option value="APPROVE">Approved Only</option>
                <option value="OVERRIDE">Overrides Only</option>
                <option value="all_grouped">
                  All + Grouped Pending ({auditGroups.combined.length})
                </option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="audit-date-filter" className="sr-only">
                Filter by date window
              </label>
              <select
                id="audit-date-filter"
                value={dateFilter}
                onChange={(e) => {
                  setDateFilter(e.target.value as DateWindowFilter);
                  setPage(1);
                }}
                className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-xs font-medium text-ink focus:border-accentCyan focus:outline-none"
              >
                <option value="all">All dates</option>
                <option value="24h">Last 24 hours</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
              </select>
            </div>
          </div>

          {pagedEntries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-subtle p-8 text-center text-sm text-secondary">
              No operator actions match the current filters. Select an event in Mission Control or
              Collision Center, provide rationale, and click Approve or Override.
            </div>
          ) : (
            <>
              {/* Mobile Responsive Cards (< md) */}
              <div className="space-y-2.5 md:hidden">
                {pagedEntries.map((entry) => {
                  const ts = formatShortTimestamp(entry.created_at);
                  const repeats = entry.repeat_count ?? 1;
                  const verified = verifiedHashes[entry.id];
                  return (
                    <article
                      key={entry.id}
                      className="rounded-xl border border-subtle bg-elevated/50 p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectEvent(entry.event_id)}
                          className="font-mono text-sm font-bold text-[#0284C7] hover:underline dark:text-[#22D3EE]"
                        >
                          {entry.event_id}
                        </button>
                        <span className="rounded-full bg-surface px-2.5 py-0.5 font-mono text-xs font-bold text-ink">
                          {entry.action}
                          {repeats > 1 ? ` ×${repeats}` : ""}
                        </span>
                      </div>
                      <div className="mt-1 text-secondary">
                        {ts.relative} · {ts.absoluteUtc}
                      </div>
                      <p className="mt-2 text-ink">{entry.operator_note || "—"}</p>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-subtle pt-2">
                        <span className="font-mono text-secondary">
                          {entry.model_version} · {entry.data_hash.slice(0, 10)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleVerifyRowHash(entry)}
                          className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface px-2.5 py-1 text-xs font-semibold text-[#0F766E] dark:text-[#2BB3A8]"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{verified ? "Valid SHA-256 format" : "Check hash format"}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Desktop Sortable Table with Expandable Snapshot Rows (>= md) */}
              <div className="hidden overflow-x-auto rounded-xl border border-subtle md:block">
                <table className="w-full text-left text-xs">
                  <thead className="bg-elevated text-xs font-semibold text-secondary">
                    <tr>
                      <th className="w-10 px-3 py-3">
                        <span className="sr-only">Expand row</span>
                      </th>
                      <th className="px-3.5 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort("created_at")}
                          className="inline-flex items-center gap-1 hover:text-ink"
                        >
                          <span>Timestamp</span>
                          <ArrowDownUp className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="px-3.5 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort("event_id")}
                          className="inline-flex items-center gap-1 hover:text-ink"
                        >
                          <span>Event</span>
                          <ArrowDownUp className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="px-3.5 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort("action")}
                          className="inline-flex items-center gap-1 hover:text-ink"
                        >
                          <span>Action</span>
                          <ArrowDownUp className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="px-3.5 py-3">Rec &rarr; Final</th>
                      <th className="px-3.5 py-3">Rationale</th>
                      <th className="px-3.5 py-3">Integrity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle">
                    {pagedEntries.map((entry) => {
                      const repeats = entry.repeat_count ?? 1;
                      const ts = formatShortTimestamp(entry.created_at);
                      const isExpanded = expandedRowId === entry.id;
                      const verified = verifiedHashes[entry.id];
                      return (
                        <Fragment key={entry.id}>
                          <tr className="hover:bg-elevated/45">
                            <td className="px-2 py-3 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedRowId((prev) => (prev === entry.id ? null : entry.id))
                                }
                                aria-expanded={isExpanded}
                                aria-label={`Expand feature snapshot for audit #${entry.id}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary hover:bg-elevated hover:text-ink"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                                )}
                              </button>
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-3">
                              <div className="font-semibold text-ink">{ts.relative}</div>
                              <div className="font-mono text-xs text-secondary">{ts.absoluteUtc}</div>
                            </td>
                            <td className="px-3.5 py-3">
                              <button
                                type="button"
                                onClick={() => onInspectEvent(entry.event_id)}
                                className="font-mono font-bold text-[#0284C7] hover:underline dark:text-[#22D3EE]"
                              >
                                {entry.event_id}
                              </button>
                            </td>
                            <td className="px-3.5 py-3">
                              <span
                                className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                                  entry.action === "APPROVE"
                                    ? "bg-[#2BB3A8]/15 text-[#0F766E] dark:text-[#2BB3A8]"
                                    : entry.action === "OVERRIDE"
                                      ? "bg-[#F2A93B]/15 text-[#B45309] dark:text-[#F2A93B]"
                                      : "border border-subtle bg-elevated text-secondary"
                                }`}
                              >
                                {entry.action}
                                {repeats > 1 ? ` ×${repeats}` : ""}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-3 text-ink">
                              {formatDecisionLabel(entry.recommended_decision)} &rarr;{" "}
                              {entry.action === "PENDING" ? (
                                <span className="text-secondary">Awaiting sign-off</span>
                              ) : (
                                <strong>{formatDecisionLabel(entry.final_decision)}</strong>
                              )}
                            </td>
                            <td className="max-w-sm whitespace-normal break-words px-3.5 py-3 text-secondary">
                              {entry.operator_note || "—"}
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-secondary">
                                  {entry.data_hash.slice(0, 8)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleVerifyRowHash(entry)}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-subtle bg-elevated px-2.5 text-xs font-semibold text-ink hover:border-accentCyan/60"
                                >
                                  <ShieldCheck
                                    className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#2BB3A8]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {verified
                                      ? verified.validFormat
                                        ? "Valid format"
                                        : "Non-canonical"
                                      : "Check hash format"}
                                  </span>
                                </button>
                              </div>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-elevated/35">
                              <td colSpan={7} className="px-6 py-3.5">
                                <div className="grid gap-3 text-xs sm:grid-cols-3">
                                  <div>
                                    <span className="block text-secondary">Model Version</span>
                                    <span className="font-mono font-semibold text-ink">
                                      {entry.model_version}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="block text-secondary">Threshold / Ratio</span>
                                    <span className="font-mono text-ink">
                                      {entry.decision_threshold === null ? "Unavailable" : `${(entry.decision_threshold * 100).toFixed(1)}%`}
                                      {entry.cost_ratio !== null && ` (${entry.cost_ratio}:1)`}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="block text-secondary">Full SHA-256 Digest</span>
                                    <span className="break-all font-mono text-ink">
                                      {entry.data_hash}
                                    </span>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 text-xs text-secondary">
                  <span>
                    Page {safePage} of {totalPages} ({filteredEntries.length} rows)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-subtle bg-elevated px-3 font-medium text-ink disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-subtle bg-elevated px-3 font-medium text-ink disabled:opacity-40"
                    >
                      <span>Next</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </>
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
                          {cdm.miss_distance?.toFixed(1) ?? "Unavailable"}
                        </td>
                        <td className="px-3.5 py-2.5 tabular-nums text-secondary">
                          {cdm.relative_speed?.toFixed(0) ?? "Unavailable"}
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
                        {row.f2.toFixed(3)}
                        {formatRangeCi(row.f2_ci)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-ink">
                        {row.recall.toFixed(3)}
                        {formatRangeCi(row.recall_ci)}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-secondary">
                        {row.pr_auc?.toFixed(3) ?? "Unavailable"}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-secondary">
                        {row.brier?.toFixed(3) ?? "Unavailable"}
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

    </div>
  );
}
