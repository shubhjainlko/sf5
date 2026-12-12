import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, Search, ShieldAlert } from "lucide-react";
import type { EventQueueFilter, EventSummary } from "../types/api";
import {
  formatDecisionLabel,
  formatStabilityBadge,
  getDecisionBadgeClasses,
  getStabilityBadgeClasses,
} from "../utils/format";

interface EventListProps {
  events: EventSummary[];
  selectedEventId: string | null;
  filter: EventQueueFilter;
  search: string;
  manoeuvreCount: number;
  flaggedCount: number;
  totalCount: number;
  onSelect: (eventId: string) => void;
  onFilterChange: (next: EventQueueFilter) => void;
  onSearchChange: (next: string) => void;
}

export function EventList({
  events,
  selectedEventId,
  filter,
  search,
  manoeuvreCount,
  flaggedCount,
  totalCount,
  onSelect,
  onFilterChange,
  onSearchChange,
}: EventListProps) {
  const selectedButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    selectedButtonRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedEventId]);

  return (
    <aside className="flex h-full flex-col rounded-xl border border-subtle bg-surface shadow-sm dark:shadow-none">
      <div className="border-b border-subtle p-3.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
            Event Queue (n={totalCount})
          </h2>
          <div className="flex items-center gap-1">
            <span className="rounded-full bg-red-700/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B91C1C] dark:bg-[#FB7185]/15 dark:text-[#FB7185]">
              {manoeuvreCount} alerts
            </span>
            <span className="rounded-full bg-amber-700/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B45309] dark:bg-[#F59E0B]/15 dark:text-[#F59E0B]">
              {flaggedCount} flag
            </span>
          </div>
        </div>

        <div className="relative mb-2.5">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted" />
          <input
            id="event-search"
            name="event-search"
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search ID (e.g. EVT-00042)"
            className="w-full rounded-lg border border-subtle bg-surface py-1.5 pl-8 pr-3 font-mono text-xs text-ink placeholder-muted/80 focus:border-[#0369A1] focus:outline-none dark:bg-canvas dark:focus:border-[#38BDF8]"
          />
        </div>

        <div className="grid grid-cols-4 gap-1 rounded-lg border border-subtle bg-canvas p-1">
          {(
            [
              { id: "all", label: "All" },
              { id: "flagged", label: "Flagged" },
              { id: "manoeuvre", label: "Alert" },
              { id: "safe", label: "Safe" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onFilterChange(tab.id)}
              className={`whitespace-nowrap rounded-md px-1.5 py-1 text-[11px] font-semibold transition ${
                filter === tab.id
                  ? tab.id === "flagged"
                    ? "bg-amber-700/15 text-[#B45309] ring-1 ring-[#B45309]/40 dark:bg-[#F59E0B]/20 dark:text-[#F59E0B] dark:ring-[#F59E0B]/50"
                    : "bg-sky-700/15 text-[#0369A1] ring-1 ring-[#0369A1]/40 dark:bg-[#38BDF8]/20 dark:text-[#38BDF8] dark:ring-[#38BDF8]/50"
                  : "text-muted hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 divide-y divide-subtle/70 overflow-y-auto">
        {events.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted">
            No conjunction events match the current filter.
          </div>
        ) : (
          events.map((ev) => {
            const isSelected = ev.event_id === selectedEventId;
            const isManoeuvre = ev.decision === "MANOEUVRE";
            const isFragile = ev.stability_status === "FRAGILE";
            return (
              <button
                key={ev.event_id}
                ref={isSelected ? selectedButtonRef : null}
                type="button"
                onClick={() => onSelect(ev.event_id)}
                className={`w-full px-3.5 py-2.5 text-left transition ${
                  isSelected
                    ? "border-l-2 border-l-[#0369A1] bg-elevated dark:border-l-[#38BDF8]"
                    : "hover:bg-elevated/65"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-xs font-semibold text-ink">
                    {ev.event_id}
                  </span>
                  <div className="flex items-center gap-1">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getDecisionBadgeClasses(
                        ev.decision
                      )}`}
                    >
                      {isManoeuvre ? (
                        <ShieldAlert className="h-2.5 w-2.5" />
                      ) : (
                        <CheckCircle2 className="h-2.5 w-2.5" />
                      )}
                      {formatDecisionLabel(ev.decision, true)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getStabilityBadgeClasses(
                        ev.stability_status
                      )}`}
                    >
                      {formatStabilityBadge(ev.stability_status, true)}
                      {isFragile && <AlertTriangle className="h-2.5 w-2.5" />}
                    </span>
                  </div>
                </div>

                <div className="mt-1.5 grid grid-cols-3 gap-2 font-mono text-[11px] text-muted">
                  <div>
                    <span className="block text-[9px] uppercase text-muted/85">P(Risk)</span>
                    <span
                      className={
                        isManoeuvre
                          ? "font-semibold text-[#B91C1C] dark:text-[#FB7185]"
                          : "text-ink"
                      }
                    >
                      {(ev.manoeuvre_probability * 100).toFixed(2)}%
                    </span>
                  </div>
                  <div>
                    <span className="block text-[9px] uppercase text-muted/85">LGBM</span>
                    <span
                      className={
                        ev.predicted_final_log10_risk >= -6
                          ? "font-semibold text-[#B91C1C] dark:text-[#FB7185]"
                          : "text-ink"
                      }
                    >
                      {ev.predicted_final_log10_risk.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[9px] uppercase text-muted/85">Stab</span>
                    <span className="text-ink">{ev.stability_passed}/5</span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
