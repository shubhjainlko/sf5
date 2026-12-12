import { LayoutGroup, motion } from "framer-motion";
import { Search } from "lucide-react";
import { useId } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../motion";
import type { EventQueueFilter, EventSummary } from "../types/api";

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

function clampRiskY(riskLog10: number): number {
  // Map -10 (bottom y=16) .. -3 (top y=2) cleanly for 48x18 sparkline
  const clamped = Math.max(-10, Math.min(-3, riskLog10));
  const ratio = (clamped - -10) / 7;
  return Number((16 - ratio * 14).toFixed(1));
}

function MiniSparkline({ event }: { event: EventSummary }) {
  const early = Math.max(-10, event.last_risk - (event.predicted_final_log10_risk - event.last_risk) * 0.45);
  const mid = event.max_risk;
  const last = event.last_risk;
  const forecast = event.predicted_final_log10_risk;

  const points = `2,${clampRiskY(early)} 16,${clampRiskY(mid)} 31,${clampRiskY(last)} 46,${clampRiskY(forecast)}`;
  const stroke =
    event.decision === "MANOEUVRE"
      ? "#F27D6D"
      : event.stability_status !== "FIRM"
        ? "#F2A93B"
        : "#2BB3A8";

  return (
    <svg
      width="48"
      height="18"
      viewBox="0 0 48 18"
      className="shrink-0"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
      <circle cx="46" cy={clampRiskY(forecast)} r="2.2" fill={stroke} />
    </svg>
  );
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
  const { motionReduced } = useLiteMode();
  const instanceId = useId();

  const filters: ReadonlyArray<{ id: EventQueueFilter; label: string; count?: number }> = [
    { id: "all", label: "All", count: totalCount },
    { id: "manoeuvre", label: "Alerts", count: manoeuvreCount },
    { id: "flagged", label: "Review", count: flaggedCount },
    { id: "safe", label: "Safe" },
  ];

  return (
    <aside
      aria-label="Conjunction Queue"
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#243554] bg-[#111A2D]"
    >
      <div className="border-b border-[#243554] p-3.5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-sm font-bold tracking-tight text-[#F1F5F9]">
            Event Queue
          </h2>
          <span className="font-mono text-xs text-[#94A3B8] tabular-nums">{events.length}</span>
        </div>

        {/* Properly labeled Search Box */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
            aria-hidden="true"
          />
          <label htmlFor="event-queue-search" className="sr-only">
            Filter events by ID
          </label>
          <input
            id="event-queue-search"
            name="eventQueueSearch"
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search ID..."
            className="min-h-[44px] w-full rounded-xl border border-[#243554] bg-[#070C16] py-2 pl-9 pr-3 font-mono text-sm text-[#F1F5F9] placeholder:text-[#94A3B8] focus:border-[#5CC2F2] focus:outline-none"
          />
        </div>

        {/* Compact Filter Pills (>= 44px height) */}
        <div className="mt-2.5 grid grid-cols-4 gap-1">
          {filters.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onFilterChange(item.id)}
                title={item.count !== undefined ? `${item.label}: ${item.count}` : item.label}
                className={`min-h-[44px] rounded-xl border px-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "border-[#5CC2F2]/60 bg-[#18243D] text-[#5CC2F2]"
                    : "border-transparent bg-[#0B1324] text-[#94A3B8] hover:border-[#243554] hover:text-[#F1F5F9]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Scrollable Card Rail: Dot + ID + Mini Sparkline ONLY */}
      <LayoutGroup id={`queue-group-${instanceId}`}>
        <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {events.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#243554] p-6 text-center text-sm text-[#94A3B8]">
              No matching conjunctions
            </div>
          ) : (
            events.map((ev) => {
              const isSelected = ev.event_id === selectedEventId;
              const dotClass =
                ev.decision === "MANOEUVRE"
                  ? "bg-[#C8412D]"
                  : ev.stability_status !== "FIRM"
                    ? "bg-[#F2A93B]"
                    : "bg-[#2BB3A8]";

              return (
                <button
                  key={ev.event_id}
                  type="button"
                  onClick={() => onSelect(ev.event_id)}
                  aria-pressed={isSelected}
                  className="relative flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-[#18243D]/70"
                >
                  {isSelected && (
                    <motion.span
                      layoutId={motionReduced ? undefined : `queue-active-pill-${instanceId}`}
                      transition={{ duration: 0.25, ease: MOTION_EASE_OUT }}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-xl border border-[#5CC2F2]/60 bg-[#18243D]"
                    />
                  )}

                  <span className="relative z-10 flex items-center gap-2.5">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`} />
                    <span className="font-mono text-sm font-semibold text-[#F1F5F9] tabular-nums">
                      {ev.event_id}
                    </span>
                  </span>

                  <span className="relative z-10 flex items-center">
                    <MiniSparkline event={ev} />
                  </span>
                </button>
              );
            })
          )}
        </div>
      </LayoutGroup>
    </aside>
  );
}
