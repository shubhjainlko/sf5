import { useState } from "react";
import { Link } from "react-router-dom";
import { Activity, AlertTriangle, ArrowRight, Clock, Orbit, ShieldAlert } from "lucide-react";
import type { EventDetailResponse, EventQueueFilter, EventSummary } from "../types/api";
import { OrbitCanvas } from "../components/globe/OrbitCanvas";
import { KpiCard } from "../components/analytics/KpiCard";
import { EventTimeline } from "../components/analytics/EventTimeline";

interface MissionControlViewProps {
  events: EventSummary[];
  selectedEventId: string | null;
  detail?: EventDetailResponse | null;
  totalEvents: number;
  manoeuvreCount: number;
  flaggedCount: number;
  filter: EventQueueFilter;
  search: string;
  apiOnline: boolean;
  isMockMode: boolean;
  deferredEventIds?: ReadonlySet<string>;
  onSelectEvent: (eventId: string) => void;
  onFilterChange: (next: EventQueueFilter) => void;
  onSearchChange: (next: string) => void;
  onBulkApproveSafe?: (eventIds: string[], rationale: string) => Promise<void>;
}

export function MissionControlView({
  events,
  selectedEventId,
  detail = null,
  totalEvents,
  manoeuvreCount,
  flaggedCount,
  filter,
  search,
  isMockMode,
  deferredEventIds,
  onSelectEvent,
  onFilterChange,
  onSearchChange,
  onBulkApproveSafe,
}: MissionControlViewProps) {
  const [viewerExpanded, setViewerExpanded] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1366 : false
  );
  const activeSummary =
    events.find((ev) => ev.event_id === selectedEventId) ??
    detail?.summary ??
    events[0] ??
    null;
  const showingIllustrative = isMockMode;

  return (
    <div className="mission-control-view space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#0284C7] dark:text-[#22D3EE]">
            Orbital Triage Console
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Mission Control
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showingIllustrative && (
            <span className="rounded-full border border-[#F2A93B]/45 bg-[#F2A93B]/15 px-3 py-1 text-xs font-semibold text-[#B45309] dark:text-[#F2A93B]">
              Illustrative telemetry active
            </span>
          )}

          {activeSummary && (
            <Link
              to={`/dashboard/events/${encodeURIComponent(activeSummary.event_id)}`}
              data-testid="inspect-selected-btn"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0284C7] px-4 text-xs font-semibold text-white transition hover:bg-[#0369A1] dark:bg-[#22D3EE] dark:font-bold dark:text-[#05080F]"
            >
              <span>Inspect Event {activeSummary.event_id}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}

          <button
            type="button"
            onClick={() => setViewerExpanded((prev) => !prev)}
            data-testid="mission-toggle-3d"
            aria-expanded={viewerExpanded}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-subtle bg-surface px-3.5 text-xs font-semibold text-ink transition hover:border-accentCyan/60"
          >
            <Orbit className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
            <span>{viewerExpanded ? "Hide 3D Panel" : "Show 3D Panel"}</span>
          </button>
        </div>
      </div>

      {/* 1. Primary Action KPI Strip (Leads Page Above the Fold) */}
      <div className="mission-control-kpis grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Active Manoeuvres"
          value={manoeuvreCount}
          subtext="Crossed Bayes burn cutoff"
          icon={ShieldAlert}
          accent="red"
          onClick={() => onFilterChange("manoeuvre")}
          actionLabel="Filter"
        />
        <KpiCard
          label="Need Human Review"
          value={flaggedCount}
          subtext="Assessed events in the queue"
          icon={AlertTriangle}
          accent="amber"
          onClick={() => onFilterChange("flagged")}
          actionLabel="Triage"
        />
        <KpiCard
          label="Tracked Conjunctions"
          value={totalEvents}
          subtext="Held-out queue evaluated at T-48h"
          icon={Activity}
          accent="cyan"
          onClick={() => onFilterChange("all")}
          actionLabel="All"
        />
        <KpiCard
          label="Firewall Horizon"
          value="T-48h"
          subtext="Post-cutoff CDMs isolated"
          icon={Clock}
          accent="teal"
        />
      </div>

      {/* 2. Prioritized Action Queue + Optional Collapsible 3D Side Panel */}
      <div className="mission-control-layout grid gap-4 xl:grid-cols-12">
        {viewerExpanded && (
          <aside className="xl:col-span-7" aria-label="Orbital Encounter Side Panel">
            <div className="mission-control-viewport xl:sticky xl:top-20">
              <OrbitCanvas
                mode="encounter"
                selectedEvent={activeSummary}
                selectedDetail={detail}
                heightClassName="h-[400px] lg:h-[min(62vh,600px)]"
              />
            </div>
          </aside>
        )}

        <div className={viewerExpanded ? "xl:col-span-5" : "xl:col-span-12"}>
          <EventTimeline
            events={events}
            selectedEventId={activeSummary?.event_id ?? null}
            filter={filter}
            search={search}
            totalCount={totalEvents}
            manoeuvreCount={manoeuvreCount}
            flaggedCount={flaggedCount}
            deferredEventIds={deferredEventIds}
            onSelect={onSelectEvent}
            onFilterChange={onFilterChange}
            onSearchChange={onSearchChange}
            onBulkApproveSafe={onBulkApproveSafe}
          />
        </div>

      </div>
    </div>
  );
}

