import { motion } from "framer-motion";
import { ArrowRight, PlayCircle } from "lucide-react";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { ConjunctionGlobe } from "../components/ConjunctionGlobe";
import { EventList } from "../components/EventList";
import { useLiteMode } from "../context/LiteModeContext";
import { getPressProps } from "../motion";
import type {
  ConsoleTab,
  EventQueueFilter,
  EventSummary,
} from "../types/api";
import { formatDecisionLabel } from "../utils/format";

interface MissionControlViewProps {
  events: EventSummary[];
  selectedEventId: string | null;
  totalEvents: number;
  manoeuvreCount: number;
  flaggedCount: number;
  filter: EventQueueFilter;
  search: string;
  apiOnline: boolean;
  isMockMode: boolean;
  onSelectEvent: (eventId: string) => void;
  onFilterChange: (next: EventQueueFilter) => void;
  onSearchChange: (next: string) => void;
  onInspectEvent: (eventId: string, targetTab?: ConsoleTab) => void;
}

export function MissionControlView({
  events,
  selectedEventId,
  totalEvents,
  manoeuvreCount,
  flaggedCount,
  filter,
  search,
  apiOnline,
  isMockMode,
  onSelectEvent,
  onFilterChange,
  onSearchChange,
  onInspectEvent,
}: MissionControlViewProps) {
  const { motionReduced } = useLiteMode();
  const pressProps = getPressProps(motionReduced);

  const activeSummary =
    events.find((ev) => ev.event_id === selectedEventId) ?? events[0] ?? null;
  const showingIllustrative = isMockMode || !apiOnline;

  return (
    <div className="space-y-4">
      {/* At Most 3 Big Fleet KPI Numbers */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#243554] bg-[#111A2D] px-5 py-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Active Alerts
          </span>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#C8412D]" aria-hidden="true" />
            <AnimatedNumber
              value={manoeuvreCount}
              className="font-display text-3xl font-bold text-[#F27D6D] tabular-nums sm:text-4xl"
            />
          </div>
        </div>

        <div className="rounded-2xl border border-[#243554] bg-[#111A2D] px-5 py-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Need Review
          </span>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#F2A93B]" aria-hidden="true" />
            <AnimatedNumber
              value={flaggedCount}
              className="font-display text-3xl font-bold text-[#F2A93B] tabular-nums sm:text-4xl"
            />
          </div>
        </div>

        <div className="rounded-2xl border border-[#243554] bg-[#111A2D] px-5 py-4">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
            Tracked Events
          </span>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#5CC2F2]" aria-hidden="true" />
            <AnimatedNumber
              value={totalEvents}
              className="font-display text-3xl font-bold text-[#F1F5F9] tabular-nums sm:text-4xl"
            />
          </div>
        </div>
      </div>

      {/* Left Compact Queue + Center Interactive 3D Conjunction Stage */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="h-[280px] lg:col-span-4 lg:h-[520px] xl:col-span-3">
          <EventList
            events={events}
            selectedEventId={activeSummary?.event_id ?? null}
            filter={filter}
            search={search}
            manoeuvreCount={manoeuvreCount}
            flaggedCount={flaggedCount}
            totalCount={totalEvents}
            onSelect={onSelectEvent}
            onFilterChange={onFilterChange}
            onSearchChange={onSearchChange}
          />
        </div>

        <div className="relative flex min-h-[520px] flex-col overflow-hidden rounded-2xl border border-[#243554] bg-[#0B1324] lg:col-span-8 xl:col-span-9">
          {activeSummary ? (
            <>
              {/* Center 3D/2D Globe Showing Selected Conjunction Paths */}
              <div className="relative flex-1">
                <ConjunctionGlobe
                  eventId={activeSummary.event_id}
                  decision={activeSummary.decision}
                  missDistanceMeters={activeSummary.last_miss_distance}
                />

                {/* Top-Left Minimal Event Pill */}
                <div className="glass-overlay pointer-events-none absolute left-4 top-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-[#243554] px-3.5 py-2">
                  <span className="font-mono text-sm font-bold text-[#F1F5F9]">
                    {activeSummary.event_id}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      activeSummary.decision === "MANOEUVRE"
                        ? "bg-[#C8412D] text-white"
                        : "bg-[#2BB3A8]/20 text-[#2BB3A8]"
                    }`}
                  >
                    {formatDecisionLabel(activeSummary.decision)}
                  </span>
                  {showingIllustrative && (
                    <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F2A93B]">
                      Illustrative
                    </span>
                  )}
                </div>
              </div>

              {/* Single Clean Bottom Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#243554] bg-[#111A2D] px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-6">
                  <div>
                    <span className="block text-xs text-[#94A3B8]">Risk Probability</span>
                    <span className="font-mono text-lg font-bold text-[#F1F5F9] tabular-nums">
                      {(activeSummary.manoeuvre_probability * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-[#94A3B8]">Latest Miss</span>
                    <span className="font-mono text-lg font-bold text-[#5CC2F2] tabular-nums">
                      {activeSummary.last_miss_distance.toFixed(0)} m
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <motion.button
                    type="button"
                    {...pressProps}
                    onClick={() => onInspectEvent(activeSummary.event_id, "replay")}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#243554] bg-[#0B1324] px-4 py-2 text-sm font-semibold text-[#CBD5E1] hover:border-[#F2A93B]/60 hover:text-[#F2A93B]"
                  >
                    <PlayCircle className="h-4 w-4 text-[#F2A93B]" aria-hidden="true" />
                    <span>Replay</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    data-testid="mission-open-event-btn"
                    {...pressProps}
                    onClick={() => onInspectEvent(activeSummary.event_id, "event")}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-5 py-2 text-sm font-semibold text-[#070C16] hover:bg-[#f5b656]"
                  >
                    <span>Open Event View</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </motion.button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-[#94A3B8]">
              Select an orbital conjunction to inspect paths.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
