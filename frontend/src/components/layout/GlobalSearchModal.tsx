import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Crosshair,
  FileText,
  Orbit,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { EventSummary } from "../../types/api";
import { formatDecisionLabel } from "../../utils/format";

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  events: EventSummary[];
  selectedEventId: string;
  searchQuery: string;
  onSearchChange: (next: string) => void;
  onSelectEvent: (eventId: string) => void;
}

interface CommandItem {
  id: string;
  kind: "route" | "event";
  label: string;
  subtitle: string;
  badge?: string;
  onRun: () => void;
}

export function GlobalSearchModal({
  open,
  onClose,
  events,
  selectedEventId,
  searchQuery,
  onSearchChange,
  onSelectEvent,
}: GlobalSearchModalProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(searchQuery);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery(searchQuery);
      setActiveIndex(0);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [open, searchQuery]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const targetEvent = selectedEventId || events[0]?.event_id || "";

    const routeItems: Array<CommandItem & { icon: typeof Orbit }> = [
      {
        id: "nav-mission",
        kind: "route",
        label: "Mission Control",
        subtitle: "KPI strip, urgent triage queue, and collapsible 3D viewer",
        icon: Orbit,
        onRun: () => navigate("/dashboard"),
      },
      {
        id: "nav-collision",
        kind: "route",
        label: "Collision Center",
        subtitle: targetEvent ? `Inspect active event ${targetEvent}` : "Risk chart & decision sign-off",
        icon: Crosshair,
        onRun: () =>
          navigate(targetEvent ? `/dashboard/events/${encodeURIComponent(targetEvent)}` : "/dashboard/events"),
      },
      {
        id: "nav-stability",
        kind: "route",
        label: "Stability Lab",
        subtitle: "Perturbation stress probes and review heuristics",
        icon: ShieldAlert,
        onRun: () => navigate("/dashboard/stability"),
      },
      {
        id: "nav-tradeoff",
        kind: "route",
        label: "Fuel vs. Risk Trade-off",
        subtitle: "Cost-ratio operating curve & trigger threshold",
        icon: SlidersHorizontal,
        onRun: () => navigate("/dashboard/tradeoff"),
      },
      {
        id: "nav-evaluation",
        kind: "route",
        label: "Held-Out Evaluation",
        subtitle: "Bootstrap recall frontier vs persistence baseline",
        icon: BarChart3,
        onRun: () => navigate("/dashboard/evaluation"),
      },
      {
        id: "nav-replay",
        kind: "route",
        label: "Mission Replay",
        subtitle: "Frozen T-48h orbital replay and TCA outcome reveal",
        icon: RotateCcw,
        onRun: () => navigate("/dashboard/replay"),
      },
      {
        id: "nav-audit",
        kind: "route",
        label: "Audit Log",
        subtitle: "Tamper-evident operator decisions & SHA-256 export",
        icon: FileText,
        onRun: () => navigate("/dashboard/audit"),
      },
      {
        id: "nav-settings",
        kind: "route",
        label: "Settings & Developer",
        subtitle: "Operator callsign, Lite graphics, FPS debug toggle, Firewall probe",
        icon: Settings,
        onRun: () => navigate("/dashboard/settings"),
      },
    ];

    const matchingEvents: CommandItem[] = events
      .filter((ev) => {
        if (!q) return true;
        return (
          ev.event_id.toLowerCase().includes(q) ||
          ev.decision.toLowerCase().includes(q) ||
          ev.stability_status.toLowerCase().includes(q)
        );
      })
      .slice(0, 12)
      .map((ev) => ({
        id: `ev-${ev.event_id}`,
        kind: "event",
        label: `Event ${ev.event_id}`,
        subtitle: `T-${ev.latest_time_to_tca.toFixed(1)}d · P ${(ev.manoeuvre_probability * 100).toFixed(1)}% · ${ev.stability_status}`,
        badge: formatDecisionLabel(ev.decision),
        onRun: () => {
          onSelectEvent(ev.event_id);
          navigate(`/dashboard/events/${encodeURIComponent(ev.event_id)}`);
        },
      }));

    const matchingRoutes = q
      ? routeItems.filter(
          (item) =>
            item.label.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q)
        )
      : routeItems;

    return [...matchingEvents, ...matchingRoutes];
  }, [query, events, selectedEventId, navigate, onSelectEvent]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  function runItem(item: CommandItem) {
    item.onRun();
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
      data-testid="global-command-palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-20 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl">
        <div className="flex items-center gap-3 border-b border-subtle px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              onSearchChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((prev) => Math.min(items.length - 1, prev + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((prev) => Math.max(0, prev - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                const picked = items[activeIndex];
                if (picked) runItem(picked);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Search event ID (11953, 6124, 5427) or jump to a console view..."
            aria-label="Command palette search"
            className="h-10 w-full bg-transparent text-sm text-ink placeholder:text-secondary focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-secondary hover:bg-elevated hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="p-8 text-center text-sm text-secondary">
              No matching events or console views found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runItem(item)}
                  className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition ${
                    active ? "bg-elevated text-ink" : "text-secondary hover:bg-elevated/60 hover:text-ink"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {item.kind === "event" ? (
                      <Activity className="h-4 w-4 shrink-0 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
                    ) : (
                      <Orbit className="h-4 w-4 shrink-0 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-sans text-sm font-semibold text-ink">
                        {item.label}
                      </div>
                      <div className="truncate text-xs text-secondary">{item.subtitle}</div>
                    </div>
                  </div>
                  {item.badge && (
                    <span className="shrink-0 rounded-full border border-subtle bg-surface px-2.5 py-0.5 font-mono text-xs font-semibold text-ink">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle bg-elevated/60 px-4 py-2 text-xs text-secondary">
          <span>Use Up/Down arrows and Enter to navigate</span>
          <span className="font-mono">Esc to close · ? for all shortcuts</span>
        </div>
      </div>
    </div>
  );
}
