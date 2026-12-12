import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Cpu, Moon, Search, ShieldCheck, Sun } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";
import { readStoredCallsign } from "../../views/LoginView";
import type { EventSummary } from "../../types/api";
import { formatDecisionLabel } from "../../utils/format";

interface TopBarProps {
  events: EventSummary[];
  searchQuery: string;
  onSearchChange: (next: string) => void;
  onSelectEvent: (eventId: string) => void;
  apiOnline: boolean;
  useMock: boolean;
}

function formatUtcClock(now: Date): string {
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  const ss = String(now.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss} UTC`;
}

function getCallsignInitials(callsign: string): string {
  const clean = callsign.replace(/[^A-Za-z0-9]/g, "");
  return clean.slice(0, 2).toUpperCase() || "FD";
}

export function TopBar({
  events,
  searchQuery,
  onSearchChange,
  onSelectEvent,
  apiOnline,
  useMock,
}: TopBarProps) {
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { liteMode, toggleLiteMode, allowAmbientMotion } = useLiteMode();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [utcNow, setUtcNow] = useState<string>(() => formatUtcClock(new Date()));
  const [fps, setFps] = useState<number>(60);
  const callsign = useMemo(() => readStoredCallsign(), []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setUtcNow(formatUtcClock(new Date()));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if (event.key !== "/") return;
      const activeTag = document.activeElement?.tagName.toLowerCase();
      if (activeTag === "input" || activeTag === "textarea" || activeTag === "select") {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
      setDropdownOpen(true);
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let frames = 0;
    let lastSample = performance.now();
    let rafId = 0;

    function measure(now: number) {
      frames += 1;
      const elapsed = now - lastSample;
      if (elapsed >= 1000) {
        setFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        lastSample = now;
      }
      rafId = window.requestAnimationFrame(measure);
    }

    rafId = window.requestAnimationFrame(measure);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const matchingEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const pool = q
      ? events.filter((ev) => ev.event_id.toLowerCase().includes(q))
      : events;
    return pool.slice(0, 6);
  }, [events, searchQuery]);

  const statusChip = apiOnline
    ? {
        label: "SYSTEMS NOMINAL",
        dotClass: "bg-[#2BB3A8]",
        textClass: "text-[#0F766E] dark:text-[#2BB3A8]",
        borderClass: "border-[#2BB3A8]/35 bg-[#2BB3A8]/10",
      }
    : useMock
      ? {
          label: "ILLUSTRATIVE MOCK",
          dotClass: "bg-[#F2A93B]",
          textClass: "text-[#B45309] dark:text-[#F2A93B]",
          borderClass: "border-[#F2A93B]/35 bg-[#F2A93B]/10",
        }
      : {
          label: "BACKEND OFFLINE",
          dotClass: "bg-[#E5533D]",
          textClass: "text-[#B91C1C] dark:text-[#F87171]",
          borderClass: "border-[#E5533D]/35 bg-[#E5533D]/10",
        };

  return (
    <header className="sticky top-0 z-30 border-b border-subtle bg-surface/95 backdrop-blur-md">
      <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="relative flex min-w-[200px] flex-1 items-center max-w-md">
          <Search
            className="pointer-events-none absolute left-3.5 h-4 w-4 text-secondary"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onFocus={() => setDropdownOpen(true)}
            onBlur={() => {
              window.setTimeout(() => setDropdownOpen(false), 160);
            }}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder="Search event ID (e.g. 11953 or EVT-00042)..."
            aria-label="Search conjunction events"
            className="h-11 w-full rounded-xl border border-subtle bg-elevated pl-10 pr-10 font-mono text-xs text-ink placeholder:text-secondary focus:border-accentCyan focus:outline-none"
          />
          <kbd className="pointer-events-none absolute right-3 hidden rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-[10px] text-secondary sm:inline-block">
            /
          </kbd>

          {dropdownOpen && matchingEvents.length > 0 && (
            <div className="glass-overlay absolute left-0 right-0 top-[calc(100%+6px)] z-40 rounded-xl border border-subtle p-1.5 shadow-2xl">
              {matchingEvents.map((ev) => (
                <button
                  key={ev.event_id}
                  type="button"
                  onMouseDown={() => {
                    onSelectEvent(ev.event_id);
                    setDropdownOpen(false);
                    navigate(`/dashboard/events/${encodeURIComponent(ev.event_id)}`);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 text-left text-xs transition hover:bg-elevated"
                >
                  <span className="font-mono font-semibold text-ink">{ev.event_id}</span>
                  <span className="font-mono text-[11px] text-secondary">
                    {formatDecisionLabel(ev.decision, true)} · T-{ev.latest_time_to_tca.toFixed(1)}d
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="hidden items-center gap-1.5 rounded-full border border-subtle bg-elevated/70 px-3 py-1.5 text-xs text-secondary xl:inline-flex"
            title="Decision support only — no autonomous spacecraft commands"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#2BB3A8]" aria-hidden="true" />
            <span>Recommendation only. An operator approves every action.</span>
          </div>

          <div
            className={`inline-flex min-h-[36px] items-center gap-2 rounded-full border px-3 font-mono text-[11px] font-semibold tracking-wider ${statusChip.borderClass} ${statusChip.textClass}`}
          >
            <span
              className={`h-2 w-2 rounded-full ${statusChip.dotClass} ${
                apiOnline && allowAmbientMotion ? "animate-pulse" : ""
              }`}
              aria-hidden="true"
            />
            <span>{statusChip.label}</span>
          </div>

          <span className="hidden rounded-lg border border-subtle bg-elevated/70 px-2.5 py-1.5 font-mono text-xs tabular-nums text-ink sm:inline-block">
            {utcNow}
          </span>

          {import.meta.env.DEV && (
            <span className="hidden rounded-lg border border-subtle bg-elevated/60 px-2 py-1.5 font-mono text-[11px] tabular-nums text-secondary lg:inline-block">
              {fps} FPS
            </span>
          )}

          <button
            type="button"
            onClick={toggleLiteMode}
            aria-pressed={liteMode}
            aria-label={liteMode ? "Disable Lite Graphics Mode" : "Enable Lite Graphics Mode"}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated/75 px-3 font-mono text-xs font-medium text-ink transition hover:border-accentCyan/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            <Cpu className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
            <span className="hidden sm:inline">{liteMode ? "Lite" : "3D"}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            data-testid="theme-toggle"
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-subtle bg-elevated/75 text-ink transition hover:border-accentCyan/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <Link
            to="/login"
            title={`Operator Callsign: ${callsign}`}
            aria-label={`Operator Callsign ${callsign}, open sign-in settings`}
            className="flex h-11 min-w-[44px] items-center justify-center rounded-xl border border-subtle bg-elevated px-2.5 font-mono text-xs font-bold text-ink transition hover:border-accentCyan/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            {getCallsignInitials(callsign)}
          </Link>
        </div>
      </div>

      {/* Compact sub-banner when viewport < xl so human-approval disclosure is ALWAYS visible */}
      <div className="flex items-center justify-between border-t border-subtle/60 bg-canvas/60 px-4 py-1.5 text-[11px] text-secondary xl:hidden">
        <span>Recommendation only. An operator approves every action.</span>
        <span className="font-mono sm:hidden">{utcNow}</span>
      </div>
    </header>
  );
}
