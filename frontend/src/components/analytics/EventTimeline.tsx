import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import { LayoutGroup, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Eye,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { fetchWorkloadGainCurve } from "../../api/client";
import { useOptionalPolicy } from "../../context/PolicyContext";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../../motion";
import type { EventQueueFilter, EventSummary, WorkloadGainPoint } from "../../types/api";
import { validateOperatorRationale } from "../../utils/audit";
import { classifyEventRisk, type RiskClassKey } from "../../utils/format";
import {
  formatTcaCountdown,
  isBulkSafeEligible,
  sortQueueEvents,
  type TriageSortKey,
} from "../../utils/triage";

interface EventTimelineProps {
  events: EventSummary[];
  selectedEventId: string | null;
  filter: EventQueueFilter;
  search: string;
  totalCount: number;
  manoeuvreCount: number;
  flaggedCount: number;
  deferredEventIds?: ReadonlySet<string>;
  onSelect: (eventId: string) => void;
  onFilterChange: (next: EventQueueFilter) => void;
  onSearchChange: (next: string) => void;
  onBulkApproveSafe?: (eventIds: string[], rationale: string) => Promise<void>;
  /** When true, clicking an event row also navigates directly to /dashboard/events/:id */
  navigateOnSelect?: boolean;
  title?: string;
  compact?: boolean;
}

function riskChipMeta(
  riskClass: RiskClassKey,
  isDark: boolean
): {
  label: string;
  badge: string;
  leftStripe: string;
  stroke: string;
  Icon: typeof ShieldAlert;
} {
  if (riskClass === "manoeuvre") {
    return {
      label: "MANOEUVRE",
      badge: "bg-[#DC2626]/12 text-[#B91C1C] dark:bg-[#E5533D]/15 dark:text-[#F87171]",
      leftStripe: "border-l-4 border-l-[#DC2626] dark:border-l-[#E5533D]",
      stroke: isDark ? "#E5533D" : "#DC2626",
      Icon: ShieldAlert,
    };
  }
  if (riskClass === "review") {
    return {
      label: "REVIEW",
      badge: "bg-[#D97706]/12 text-[#B45309] dark:bg-[#F2A93B]/15 dark:text-[#F2A93B]",
      leftStripe: "border-l-4 border-l-[#D97706] dark:border-l-[#F2A93B]",
      stroke: isDark ? "#F2A93B" : "#D97706",
      Icon: AlertTriangle,
    };
  }
  if (riskClass === "watch") {
    return {
      label: "WATCH",
      badge: "bg-[#0284C7]/12 text-[#0369A1] dark:bg-[#22D3EE]/15 dark:text-[#22D3EE]",
      leftStripe: "border-l-4 border-l-[#0284C7] dark:border-l-[#22D3EE]",
      stroke: isDark ? "#22D3EE" : "#0369A1",
      Icon: Eye,
    };
  }
  return {
    label: "SAFE",
    badge: "bg-[#0D9488]/12 text-[#0F766E] dark:bg-[#2BB3A8]/15 dark:text-[#2BB3A8]",
    leftStripe: "border-l-4 border-l-[#0D9488] dark:border-l-[#2BB3A8]",
    stroke: isDark ? "#2BB3A8" : "#0D9488",
    Icon: CheckCircle2,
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
  deferredEventIds,
  onSelect,
  onFilterChange,
  onSearchChange,
  onBulkApproveSafe,
  navigateOnSelect = false,
  title = "Prioritized Action Queue",
  compact = false,
}: EventTimelineProps) {
  const navigate = useNavigate();
  const { theme } = useTheme();
  const { motionReduced } = useLiteMode();
  const isDark = theme === "dark";
  const instanceId = useId();
  const listParentRef = useRef<HTMLDivElement>(null);

  const [sortBy, setSortBy] = useState<TriageSortKey>("priority");
  const [safeBatchOnly, setSafeBatchOnly] = useState(false);
  const [selectedBulkIds, setSelectedBulkIds] = useState<string[]>([]);
  const [bulkNote, setBulkNote] = useState("Confirmed low risk & firm stability across batch review.");
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  const filters: ReadonlyArray<{ id: EventQueueFilter; label: string; count?: number }> = [
    { id: "all", label: "All", count: totalCount },
    { id: "manoeuvre", label: "Alerts", count: manoeuvreCount },
    { id: "flagged", label: "Review", count: flaggedCount },
    { id: "safe", label: "Safe" },
  ];

  const { activePolicyId } = useOptionalPolicy();
  const [gainPoints, setGainPoints] = useState<WorkloadGainPoint[]>([]);

  useEffect(() => {
    let active = true;
    fetchWorkloadGainCurve(activePolicyId)
      .then((res) => {
        if (active) setGainPoints(res.points);
      })
      .catch(() => {
        if (active) setGainPoints([]);
      });
    return () => {
      active = false;
    };
  }, [activePolicyId]);

  const sortedEvents = useMemo(() => {
    const base = safeBatchOnly ? events.filter(isBulkSafeEligible) : events;
    return sortQueueEvents(base, sortBy);
  }, [events, safeBatchOnly, sortBy]);

  const selectedQueueIdx = useMemo(() => {
    const idx = sortedEvents.findIndex((ev) => ev.event_id === selectedEventId);
    return idx >= 0 ? idx + 1 : 1;
  }, [sortedEvents, selectedEventId]);

  const coveragePct = useMemo(() => {
    if (gainPoints.length === 0 || sortedEvents.length === 0) return null;
    const frac = Math.min(1, Math.max(0, selectedQueueIdx / Math.max(1, totalCount || sortedEvents.length)));
    const nearest = gainPoints.reduce((best, pt) =>
      Math.abs(pt.review_fraction - frac) < Math.abs(best.review_fraction - frac) ? pt : best
    );
    return Math.round(nearest.ours_recall * 100);
  }, [gainPoints, sortedEvents.length, selectedQueueIdx, totalCount]);

  const useVirtual = compact && sortedEvents.length > 35;
  const rowVirtualizer = useVirtualizer({
    count: useVirtual ? sortedEvents.length : 0,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 88,
    overscan: 6,
  });

  function handleSelectRow(eventId: string) {
    onSelect(eventId);
    if (navigateOnSelect) {
      navigate(`/dashboard/events/${encodeURIComponent(eventId)}`);
    }
  }

  function toggleBulkSelection(eventId: string) {
    setSelectedBulkIds((prev) =>
      prev.includes(eventId) ? prev.filter((id) => id !== eventId) : [...prev, eventId]
    );
  }

  async function handleBulkSubmit() {
    if (!onBulkApproveSafe || selectedBulkIds.length === 0) return;
    const validation = validateOperatorRationale(bulkNote);
    if (!validation.valid) {
      setBulkError(validation.reason);
      return;
    }
    setBulkError(null);
    setBulkSubmitting(true);
    try {
      await onBulkApproveSafe(selectedBulkIds, bulkNote.trim());
      setSelectedBulkIds([]);
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Batch approval failed.");
    } finally {
      setBulkSubmitting(false);
    }
  }

  const bulkEligibleVisible = sortedEvents.filter(isBulkSafeEligible);

  function renderEventCard(ev: EventSummary) {
    const isSelected = ev.event_id === selectedEventId;
    const riskClass = classifyEventRisk(ev.decision, ev.stability_status, ev.risk_tier);
    const meta = riskChipMeta(riskClass, isDark);
    const StatusIcon = meta.Icon;
    const countdown = formatTcaCountdown(ev.latest_time_to_tca);
    const bulkAllowed = Boolean(onBulkApproveSafe) && isBulkSafeEligible(ev);
    const bulkChecked = selectedBulkIds.includes(ev.event_id);
    const isDeferred = Boolean(deferredEventIds?.has(ev.event_id));

    return (
      <div
        key={ev.event_id}
        data-testid={`queue-row-${ev.event_id}`}
        data-selected={isSelected ? "true" : "false"}
        className={`relative flex items-center justify-between gap-2 rounded-xl border p-3 transition ${meta.leftStripe} ${
          isSelected
            ? "border-[#2563EB]/65 bg-[#EFF6FF] shadow-sm dark:border-accentCyan/80 dark:bg-accentCyan/12 dark:shadow-none"
            : "border-[#D5DFEC] bg-white hover:bg-[#F3F6FB] dark:border-subtle dark:bg-elevated/45 dark:hover:bg-elevated"
        }`}
      >
        {isSelected && !motionReduced && (
          <motion.span
            layoutId={`timeline-active-${instanceId}`}
            transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-[#2563EB]/45 dark:ring-accentCyan/65"
          />
        )}

        {onBulkApproveSafe && (
          <div className="relative z-10 flex shrink-0 items-center">
            <input
              type="checkbox"
              disabled={!bulkAllowed}
              checked={bulkChecked}
              onChange={() => toggleBulkSelection(ev.event_id)}
              aria-label={
                bulkAllowed
                  ? `Select SAFE+FIRM event ${ev.event_id} for batch approval`
                  : `Event ${ev.event_id} requires individual review (not SAFE and FIRM)`
              }
              title={
                bulkAllowed
                  ? "Select for batch approval"
                  : "Batch action disabled: only SAFE + FIRM events can be bulk approved"
              }
              className="h-4 w-4 cursor-pointer rounded border-subtle accent-[#0D9488] disabled:cursor-not-allowed disabled:opacity-30"
            />
          </div>
        )}

        <button
          type="button"
          onClick={() => handleSelectRow(ev.event_id)}
          className="relative z-10 flex min-h-[44px] flex-1 items-center justify-between gap-3 rounded-lg px-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-mono text-sm font-bold text-ink">
                {ev.event_id}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${meta.badge}`}
              >
                <StatusIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{meta.label}</span>
              </span>
              {isDeferred && (
                <span className="rounded-full border border-[#F2A93B]/55 bg-[#F2A93B]/15 px-2 py-0.5 text-xs font-semibold text-[#B45309] dark:text-[#F2A93B]">
                  Deferred
                </span>
              )}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono font-semibold tabular-nums ${
                  countdown.urgency === "critical"
                    ? "bg-[#DC2626]/12 text-[#B91C1C] dark:bg-[#E5533D]/20 dark:text-[#F87171]"
                    : countdown.urgency === "warning"
                      ? "bg-[#D97706]/12 text-[#B45309] dark:bg-[#F2A93B]/15 dark:text-[#F2A93B]"
                      : "bg-elevated text-secondary"
                }`}
                title="Time remaining to Closest Approach"
              >
                <Clock className="h-3 w-3" aria-hidden="true" />
                {countdown.label}
              </span>
              <span className="font-mono tabular-nums text-secondary">
                P {(ev.manoeuvre_probability * 100).toFixed(1)}%
              </span>
              <span className="text-secondary">· {ev.stability_evaluated === false ? "Stability pending" : ev.stability_status}</span>
            </div>
          </div>

          <MiniRiskSparkline event={ev} stroke={meta.stroke} />
        </button>

        {!navigateOnSelect && (
          <Link
            to={`/dashboard/events/${encodeURIComponent(ev.event_id)}`}
            aria-label={`Open ${ev.event_id} in Collision Center`}
            title="Inspect & Sign-off"
            className="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-subtle bg-surface text-secondary transition hover:border-accentCyan/60 hover:text-ink"
          >
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    );
  }

  return (
    <section
      aria-label={title}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-subtle bg-surface"
    >
      <div className="border-b border-subtle p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold tracking-tight text-ink">{title}</h2>
            <p className="text-xs text-secondary">
              Showing {sortedEvents.length} sorted triage rows · Pre-48h frozen snapshots (J/K to move)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter conjunction queue">
            {filters.map((item) => {
              const active = !safeBatchOnly && filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSafeBatchOnly(false);
                    onFilterChange(item.id);
                  }}
                  className={`min-h-[38px] rounded-xl border px-3 text-xs font-semibold transition ${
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

            <button
              type="button"
              onClick={() => setSafeBatchOnly((prev) => !prev)}
              aria-pressed={safeBatchOnly}
              className={`min-h-[38px] rounded-xl border px-3 text-xs font-semibold transition ${
                safeBatchOnly
                  ? "border-[#0D9488] bg-[#0D9488]/15 text-[#0F766E] dark:text-[#2BB3A8]"
                  : "border-subtle bg-elevated/60 text-secondary hover:text-ink"
              }`}
            >
              Safe Ready ({bulkEligibleVisible.length})
            </button>
          </div>
        </div>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-12">
          <div className="relative sm:col-span-8">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter queue by event ID (or press /)..."
              aria-label="Filter timeline events by ID"
              className="h-11 w-full rounded-xl border border-subtle bg-elevated pl-9 pr-3 text-xs text-ink placeholder:text-secondary focus:border-accentCyan focus:outline-none"
            />
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="triage-sort-select" className="sr-only">
              Sort triage queue
            </label>
            <select
              id="triage-sort-select"
              data-testid="triage-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as TriageSortKey)}
              className="h-11 w-full rounded-xl border border-subtle bg-elevated px-3 text-xs font-medium text-ink focus:border-accentCyan focus:outline-none"
            >
              <option value="priority">Sort: Priority Rank</option>
              <option value="urgency">Sort: Urgency (Risk × TCA)</option>
              <option value="probability">Sort: Highest Probability</option>
              <option value="tca">Sort: Soonest TCA</option>
              <option value="stability">Sort: Most Fragile First</option>
            </select>
          </div>
        </div>

        {coveragePct !== null && (
          <div
            data-testid="queue-coverage-bar"
            className="mt-2.5 rounded-xl border border-subtle bg-elevated/50 px-3 py-2 text-xs"
          >
            <div className="mb-1 flex items-center justify-between text-secondary">
              <span>
                Reviewed up to #{selectedQueueIdx} ={" "}
                <strong className="font-mono text-[#0F766E] dark:text-[#2BB3A8]">{coveragePct}%</strong> of risk
                covered
              </span>
              <span className="font-mono text-[11px]">{activePolicyId}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
              <div
                className="h-full rounded-full bg-[#2BB3A8] transition-all"
                style={{ width: `${Math.max(4, coveragePct)}%` }}
              />
            </div>
          </div>
        )}

        {onBulkApproveSafe && selectedBulkIds.length > 0 && (
          <div
            data-testid="bulk-safe-bar"
            className="mt-3 rounded-xl border border-[#0D9488]/45 bg-[#0D9488]/10 p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0F766E] dark:text-[#2BB3A8]">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>
                  {selectedBulkIds.length} SAFE + FIRM event(s) selected for batch approval
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBulkIds([])}
                className="text-xs font-medium text-secondary hover:text-ink"
              >
                Clear selection
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                type="text"
                value={bulkNote}
                onChange={(e) => {
                  setBulkNote(e.target.value);
                  if (bulkError) setBulkError(null);
                }}
                placeholder="Required batch approval rationale..."
                aria-label="Required batch approval rationale"
                className="h-10 min-w-[220px] flex-1 rounded-xl border border-subtle bg-surface px-3 text-xs text-ink focus:border-accentCyan focus:outline-none"
              />
              <button
                type="button"
                disabled={bulkSubmitting}
                onClick={() => void handleBulkSubmit()}
                className="inline-flex min-h-[40px] items-center rounded-xl bg-[#0D9488] px-4 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50 dark:bg-[#2BB3A8] dark:text-[#05080F]"
              >
                {bulkSubmitting ? "Logging..." : `Approve ${selectedBulkIds.length} Safe/Firm`}
              </button>
            </div>
            {bulkError && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
                {bulkError}
              </p>
            )}
          </div>
        )}
      </div>

      <LayoutGroup id={instanceId}>
        <div
          ref={listParentRef}
          className={`flex-1 overflow-y-auto p-3 ${
            compact ? "space-y-2" : "grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
          }`}
        >
          {sortedEvents.length === 0 ? (
            <div className="col-span-full rounded-xl border border-dashed border-subtle p-6 text-center text-sm text-secondary">
              No conjunction events match the current filter.
            </div>
          ) : useVirtual ? (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                position: "relative",
                width: "100%",
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const ev = sortedEvents[virtualRow.index];
                if (!ev) return null;
                return (
                  <div
                    key={ev.event_id}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    {renderEventCard(ev)}
                  </div>
                );
              })}
            </div>
          ) : (
            sortedEvents.map((ev) => renderEventCard(ev))
          )}
        </div>
      </LayoutGroup>
    </section>
  );
}

