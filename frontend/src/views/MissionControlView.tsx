import { Activity, AlertTriangle, Clock, ShieldAlert } from "lucide-react";
import type { EventQueueFilter, EventSummary } from "../types/api";
import { GlobeScene } from "../components/GlobeScene";
import { KpiCard } from "../components/KpiCard";
import { EventTimeline } from "../components/EventTimeline";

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
}: MissionControlViewProps) {
  const activeSummary =
    events.find((ev) => ev.event_id === selectedEventId) ?? events[0] ?? null;
  const showingIllustrative = isMockMode || !apiOnline;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#0284C7] dark:text-[#22D3EE]">
            Orbital Triage Console
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Mission Control
          </h1>
        </div>

        {showingIllustrative && (
          <span className="rounded-full border border-[#F2A93B]/45 bg-[#F2A93B]/15 px-3 py-1 font-mono text-xs font-semibold text-[#B45309] dark:text-[#F2A93B]">
            Illustrative telemetry active
          </span>
        )}
      </div>

      {/* Hero Full-Bleed 3D Conjunction Globe */}
      <GlobeScene events={events} selectedEvent={activeSummary} />

      {/* 4 High-Signal KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Active Manoeuvres"
          value={manoeuvreCount}
          subtext="Crossed Bayes burn cutoff"
          icon={ShieldAlert}
          accent="red"
        />
        <KpiCard
          label="Need Human Review"
          value={flaggedCount}
          subtext="Fragile or borderline stability"
          icon={AlertTriangle}
          accent="amber"
        />
        <KpiCard
          label="Tracked Conjunctions"
          value={totalEvents}
          subtext="Queue evaluated at T-48h"
          icon={Activity}
          accent="cyan"
        />
        <KpiCard
          label="Firewall Horizon"
          value="T-48h"
          subtext="Post-cutoff CDMs isolated"
          icon={Clock}
          accent="teal"
        />
      </div>

      {/* Live Conjunction Timeline */}
      <EventTimeline
        events={events}
        selectedEventId={activeSummary?.event_id ?? null}
        filter={filter}
        search={search}
        totalCount={totalEvents}
        manoeuvreCount={manoeuvreCount}
        flaggedCount={flaggedCount}
        onSelect={onSelectEvent}
        onFilterChange={onFilterChange}
        onSearchChange={onSearchChange}
      />
    </div>
  );
}
