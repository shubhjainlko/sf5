import { CheckCircle2, FileCheck2, RefreshCw, ShieldAlert } from "lucide-react";
import { FirewallProbe } from "../components/FirewallProbe";
import type { AuditLogEntry } from "../types/api";
import { formatDecisionLabel } from "../utils/format";

interface AuditLogViewProps {
  entries: AuditLogEntry[];
  loading: boolean;
  activeCostRatio: number;
  onRefresh: () => void;
  onInspectEvent: (eventId: string) => void;
}

export function AuditLogView({
  entries,
  loading,
  activeCostRatio,
  onRefresh,
  onInspectEvent,
}: AuditLogViewProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <FileCheck2 className="h-4 w-4 text-[#0369A1] dark:text-[#38BDF8]" />
            Operator Decision Audit Log
          </h2>
          <p className="text-xs text-muted">
            Tamper-evident chronological trail of Approve / Override sign-offs, model version, and
            SHA-256 hash of pre-48h CDMs.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-elevated px-3 py-1.5 text-xs font-semibold text-ink hover:border-[#0369A1] disabled:opacity-40 dark:hover:border-[#38BDF8]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Log
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-subtle bg-canvas/70 p-8 text-center text-xs text-muted">
          No operator sign-offs recorded yet. Open an event in <strong>Event View</strong> and click{" "}
          <strong className="text-[#0F766E] dark:text-[#14B8A6]">Approve</strong> or{" "}
          <strong className="text-[#B91C1C] dark:text-[#FB7185]">Override</strong> to record an
          auditable decision.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead className="border-b border-subtle bg-elevated text-[10px] uppercase text-muted">
              <tr>
                <th className="px-3 py-2">Timestamp (UTC)</th>
                <th className="px-3 py-2">Event</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Decision Trail</th>
                <th className="px-3 py-2">P(Risk) / Ratio</th>
                <th className="px-3 py-2">Model Version</th>
                <th className="px-3 py-2">Pre-48h SHA-256</th>
                <th className="px-3 py-2">Operator Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle/70 text-ink">
              {entries.map((entry) => {
                const isApprove = entry.action === "APPROVE";
                return (
                  <tr key={entry.id} className="hover:bg-elevated/65">
                    <td className="px-3 py-2.5 text-muted">
                      {new Date(entry.created_at).toISOString().replace("T", " ").slice(0, 19)}
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onInspectEvent(entry.event_id)}
                        className="font-semibold text-[#0369A1] hover:underline dark:text-[#38BDF8]"
                      >
                        {entry.event_id}
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${
                          isApprove
                            ? "bg-teal-700/15 text-[#0F766E] dark:bg-[#14B8A6]/20 dark:text-[#14B8A6]"
                            : "bg-red-700/15 text-[#B91C1C] dark:bg-[#FB7185]/20 dark:text-[#FB7185]"
                        }`}
                      >
                        {isApprove ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <ShieldAlert className="h-3 w-3" />
                        )}
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {formatDecisionLabel(entry.recommended_decision, true)} →{" "}
                      <span className="font-semibold text-ink">
                        {formatDecisionLabel(entry.final_decision, true)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {(entry.manoeuvre_probability * 100).toFixed(2)}% ({entry.cost_ratio.toFixed(0)}
                      :1)
                    </td>
                    <td className="px-3 py-2.5 text-muted">{entry.model_version}</td>
                    <td className="px-3 py-2.5 text-muted" title={entry.data_hash}>
                      {entry.data_hash.slice(0, 12)}…
                    </td>
                    <td className="px-3 py-2.5 font-sans text-ink">
                      {entry.operator_note || "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>

      <FirewallProbe activeCostRatio={activeCostRatio} />
    </div>
  );
}
