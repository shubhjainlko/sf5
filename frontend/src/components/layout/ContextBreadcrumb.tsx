import { ChevronRight, Clock, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import type { CuratedDemos, EventSummary } from "../../types/api";
import { formatDecisionLabel } from "../../utils/format";

interface ContextBreadcrumbProps {
  sectionGroup: "Monitor" | "Analyze" | "Govern";
  pageLabel: string;
  events: EventSummary[];
  curatedDemos: CuratedDemos;
  selectedEventId: string;
  selectedSummary: EventSummary | null;
  onSelectEvent: (eventId: string) => void;
  showEventContext?: boolean;
}

export function ContextBreadcrumb({
  sectionGroup,
  pageLabel,
  events,
  curatedDemos,
  selectedEventId,
  selectedSummary,
  onSelectEvent,
  showEventContext = true,
}: ContextBreadcrumbProps) {
  const fallbackLow =
    events.find((e) => e.decision === "SAFE" && e.stability_status === "FIRM")?.event_id ??
    events[0]?.event_id ??
    null;
  const fallbackRising =
    events.find((e) => e.decision === "MANOEUVRE")?.event_id ??
    events[0]?.event_id ??
    null;
  const fallbackFragile =
    events.find((e) => e.stability_status !== "FIRM")?.event_id ??
    events[1]?.event_id ??
    events[0]?.event_id ??
    null;

  const presets = [
    { key: "low_risk", label: "1: No Manoeuvre", id: curatedDemos.low_risk_event_id ?? fallbackLow },
    {
      key: "rising_risk",
      label: "2: Manoeuvre / Baseline Miss",
      id: curatedDemos.rising_risk_event_id ?? fallbackRising,
    },
    {
      key: "fragile",
      label: "3: Fragile / Slider Flip",
      id: curatedDemos.fragile_event_id ?? fallbackFragile,
    },
  ].filter((p): p is { key: string; label: string; id: string } => Boolean(p.id));

  const tcaUrgencyClasses =
    selectedSummary && selectedSummary.latest_time_to_tca <= 2.1
      ? "border-[#E5533D]/55 bg-[#E5533D]/12 text-[#B91C1C] dark:text-[#F87171]"
      : "border-subtle bg-elevated text-ink";

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-subtle bg-surface px-4 py-2">
      <div className="flex flex-wrap items-center gap-2.5">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-secondary">
          <Link to="/dashboard" className="font-medium hover:text-ink">
            OrbitGuard
          </Link>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{sectionGroup}</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="font-semibold text-ink">{pageLabel}</span>
        </nav>

        {showEventContext && selectedSummary && (
          <div className="flex flex-wrap items-center gap-2 border-l border-subtle pl-3">
            <Link
              to={`/dashboard/events/${encodeURIComponent(selectedSummary.event_id)}`}
              data-testid="active-event-context-chip"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#0284C7]/45 bg-[#0284C7]/10 px-3 py-1 text-xs font-semibold text-[#0284C7] dark:border-[#22D3EE]/45 dark:bg-[#22D3EE]/10 dark:text-[#22D3EE]"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono">Event {selectedSummary.event_id}</span>
              <span>· {formatDecisionLabel(selectedSummary.decision)}</span>
            </Link>

            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums ${tcaUrgencyClasses}`}
              title="Time remaining to closest approach in latest eligible CDM"
            >
              <Clock className="h-3 w-3" aria-hidden="true" />
              T-{selectedSummary.latest_time_to_tca.toFixed(2)}d
            </span>
          </div>
        )}
      </div>

      {showEventContext && (
        <div className="flex flex-wrap items-center gap-2" data-testid="demo-presets-bar">
          {presets.map((preset) => {
            const active = preset.id === selectedEventId;
            return (
              <button
                key={preset.key}
                type="button"
                data-testid={`preset-btn-${preset.key}`}
                onClick={() => onSelectEvent(preset.id)}
                className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold transition ${
                  active
                    ? "border-[#0B1528] bg-[#0B1528] text-white dark:border-accentCyan dark:bg-accentCyan/15 dark:text-ink"
                    : "border-subtle bg-elevated/70 text-secondary hover:border-accentCyan/50 hover:text-ink"
                }`}
              >
                {preset.label}{" "}
                <span className="font-mono opacity-80">({preset.id})</span>
              </button>
            );
          })}

          <label htmlFor="active-conjunction-select" className="sr-only">
            Switch active conjunction event
          </label>
          <select
            id="active-conjunction-select"
            value={selectedEventId}
            onChange={(e) => onSelectEvent(e.target.value)}
            className="min-h-[38px] rounded-xl border border-subtle bg-elevated px-3 font-mono text-xs text-ink focus:border-accentCyan focus:outline-none"
          >
            {events.map((ev) => (
              <option key={ev.event_id} value={ev.event_id}>
                {ev.event_id} · {ev.decision} ({ev.stability_status})
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
