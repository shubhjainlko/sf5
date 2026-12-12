import { useId } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LayoutGroup, motion } from "framer-motion";
import { ArrowUpRight, Search } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../../motion";
import type { EventQueueFilter, EventSummary } from "../../types/api";
import { classifyEventRisk, type RiskClassKey } from "../../utils/format";

interface EventTimelineProps {
  events: EventSummary[];
  selectedEventId: string | null;
  filter: EventQueueFilter;
  search: string;
  totalCount: number;
  manoeuvreCount: number;
  flaggedCount: number;
  onSelect: (eventId: string) => void;
  onFilterChange: (next: EventQueueFilter) => void;
  onSearchChange: (next: string) => void;
  /** When true, clicking an event row also navigates directly to /dashboard/events/:id */
  navigateOnSelect?: boolean;
  title?: string;
  compact?: boolean;
}

function riskChipMeta(riskClass: RiskClassKey): {
  label: string;
  dot: string;
  badge: string;
  stroke: string;
} {
  if (riskClass === "manoeuvre") {
    return {
      label: "MANOEUVRE",
      dot: "bg-[#E5533D]",
      badge: "bg-[#E5533D]/15 text-[#B91C1C] dark:text-[#F87171]",
      stroke: "#E5533D",
    };
  }
  if (riskClass === "review") {
    return {
      label: "REVIEW",
      dot: "bg-[#F2A93B]",
      badge: "bg-[#F2A93B]/15 text-[#B45309] dark:text-[#F2A93B]",
      stroke: "#F2A93B",
    };
  }
  if (riskClass === "watch") {
    return {
      label: "WATCH",
      dot: "bg-[#22D3EE]",
      badge: "bg-[#22D3EE]/15 text-[#0284C7] dark:text-[#22D3EE]",
      stroke: "#22D3EE",
    };
  }
  return {
    label: "SAFE",
    dot: "bg-[#2BB3A8]",
    badge: "bg-[#2BB3A8]/15 text-[#0F766E] dark:text-[#2BB3A8]",
    stroke: "#2BB3A8",
  };
}

function clampRiskY(riskLog10: number): number {
  const clamped = Math.max(-10, Math.min(-3, riskLog10));
  const ratio = (clamped - -10) / 7;
  return Number((16 - ratio * 14).toFixed(1));
}

function MiniRiskSparkline({ event, stroke }: { event: EventSummary; stroke: string }) {
  const early = Math.max(
    -10,
    event.last_risk - (event.predicted_final_log10_risk - event.last_risk) * 0.45
  );
  const points = `2,${clampRiskY(early)} 16,${clampRiskY(event.max_risk)} 31,${clampRiskY(
    event.last_risk
  )} 46,${clampRiskY(event.predicted_final_log10_risk)}`;

  return (
    <svg width="48" height="18" viewBox="0 0 48 18" className="shrink-0" aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
      <circle cx="46" cy={clampRiskY(event.predicted_final_log10_risk)} r="2.2" fill={stroke} />
    </svg>
  );
}

export function EventTimeline({
  events,
  selectedEventId,
  filter,
  search,
  totalCount,
  manoeuvreCount,
  flaggedCount,
  onSelect,
  onFilterChange,
  onSearchChange,
  navigateOnSelect = false,
  title = "Live Conjunction Timeline",
  compact = false,
}: EventTimelineProps) {
  const navigate = useNavigate();
  const { motionReduced } = useLiteMode();
  const instanceId = useId();

  const filters: ReadonlyArray<{ id: EventQueueFilter; label: string; count?: number }> = [
    { id: "all", label: "All", count: totalCount },
    { id: "manoeuvre", label: "Alerts", count: manoeuvreCount },
    { id: "flagged", label: "Review", count: flaggedCount },
    { id: "safe", label: "Safe" },
  ];

  function handleSelectRow(eventId: string) {
    onSelect(eventId);
    if (navigateOnSelect) {
      navigate(`/dashboard/events/${encodeURIComponent(eventId)}`);
    }
  }

  return (
    <section
      aria-label={title}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-subtle bg-surface"
    >
      <div className="border-b border-subtle p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold tracking-tight text-ink">{title}</h2>
            <p className="font-mono text-[11px] uppercase tracking-wider text-secondary">
              {events.length} visible · Pre-48h frozen snapshots
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter conjunction queue">
            {filters.map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onFilterChange(item.id)}
                  className={`min-h-[38px] rounded-xl border px-3 font-mono text-xs font-medium transition ${
                    active
                      ? "border-accentCyan/70 bg-accentCyan/15 text-ink"
                      : "border-subtle bg-elevated/60 text-secondary hover:text-ink"
                  }`}
                >
                  {item.label}
                  {typeof item.count === "number" ? ` (${item.count})` : ""}
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative mt-3">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter by event ID..."
            aria-label="Filter timeline events by ID"
            className="h-11 w-full rounded-xl border border-subtle bg-elevated pl-9 pr-3 font-mono text-xs text-ink placeholder:text-secondary focus:border-accentCyan focus:outline-none"
          />
        </div>
      </div>

      <LayoutGroup id={instanceId}>
        <div
          className={`flex-1 overflow-y-auto p-3 ${
            compact ? "space-y-1.5" : "grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
          }`}
        >
          {events.length === 0 ? (
            <div className="col-span-full rounded-xl border border-dashed border-subtle p-6 text-center text-sm text-secondary">
              No conjunction events match the current filter.
            </div>
          ) : (
            events.map((ev) => {
              const isSelected = ev.event_id === selectedEventId;
              const riskClass = classifyEventRisk(
                ev.decision,
                ev.stability_status,
                ev.risk_tier
              );
              const meta = riskChipMeta(riskClass);

              return (
                <div
                  key={ev.event_id}
                  className={`relative flex items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                    isSelected
                      ? "border-accentCyan/80 bg-accentCyan/10"
                      : "border-subtle bg-elevated/45 hover:border-subtle hover:bg-elevated"
                  }`}
                >
                  {isSelected && !motionReduced && (
                    <motion.span
                      layoutId={`timeline-active-${instanceId}`}
                      transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-accentCyan/60"
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => handleSelectRow(ev.event_id)}
                    className="relative z-10 flex min-h-[44px] flex-1 items-center justify-between gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan rounded-lg px-1"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dot}`} aria-hidden="true" />
                        <span className="truncate font-mono text-sm font-bold text-ink">
                          {ev.event_id}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${meta.badge}`}>
                          {meta.label}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-secondary">
                          T-{ev.latest_time_to_tca.toFixed(1)}d
                        </span>
                      </div>
                    </div>

                    <MiniRiskSparkline event={ev} stroke={meta.stroke} />
                  </button>

                  {!navigateOnSelect && (
                    <Link
                      to={`/dashboard/events/${encodeURIComponent(ev.event_id)}`}
                      aria-label={`Open ${ev.event_id} in Collision Center`}
                      title="Open in Collision Center"
                      className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-subtle bg-surface text-secondary transition hover:border-accentCyan/60 hover:text-ink"
                    >
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              );
            })
          )}
        </div>
      </LayoutGroup>
    </section>
  );
}
