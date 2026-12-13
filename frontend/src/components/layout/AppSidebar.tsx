import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Activity,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  FileText,
  Gauge,
  Menu,
  Orbit,
  Play,
  RotateCcw,
  Scale,
  Settings,
  ShieldAlert,
  ShieldQuestion,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { OrbitGuardBrand } from "../common/OrbitGuardBrand";
import { useLiteMode } from "../../context/LiteModeContext";
import { DESIGN_TOKENS } from "../../design-tokens";
import { SIDEBAR_SPRING } from "../../motion";

interface AppSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  selectedEventId: string;
  apiOnline?: boolean;
  useMock?: boolean;
  databaseBackend?: string;
  manoeuvreCount?: number;
  flaggedCount?: number;
  pitchDemoEventId?: string | null;
  onLoadPitchDemo?: () => void;
}

interface SidebarNavItem {
  id: string;
  label: string;
  to: string;
  icon: typeof Orbit;
  badgeText?: string;
  badgeTone?: "red" | "amber";
  isActive: (pathname: string, search: string) => boolean;
}

interface SidebarSection {
  title: "Monitor" | "Analyze" | "Govern";
  items: SidebarNavItem[];
}

export function AppSidebar({
  collapsed,
  onToggleCollapse,
  selectedEventId,
  apiOnline = false,
  useMock = false,
  databaseBackend = "sqlite",
  manoeuvreCount = 0,
  flaggedCount = 0,
  pitchDemoEventId = null,
  onLoadPitchDemo,
}: AppSidebarProps) {
  const location = useLocation();
  const { motionReduced } = useLiteMode();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const collisionTarget = selectedEventId
    ? `/dashboard/events/${encodeURIComponent(selectedEventId)}`
    : "/dashboard/events";

  const sections: SidebarSection[] = [
    {
      title: "Monitor",
      items: [
        {
          id: "mission-control",
          label: "Mission Control",
          to: "/dashboard",
          icon: Orbit,
          badgeText: manoeuvreCount > 0 ? String(manoeuvreCount) : undefined,
          badgeTone: "red",
          isActive: (pathname) => pathname === "/dashboard" || pathname === "/dashboard/",
        },
        {
          id: "event-timeline",
          label: "Event Queue",
          to: "/dashboard/events",
          icon: Activity,
          badgeText: flaggedCount > 0 ? String(flaggedCount) : undefined,
          badgeTone: "amber",
          isActive: (pathname) =>
            pathname === "/dashboard/events" || pathname === "/dashboard/events/",
        },
      ],
    },
    {
      title: "Analyze",
      items: [
        {
          id: "collision-center",
          label: "Collision Center",
          to: collisionTarget,
          icon: Crosshair,
          isActive: (pathname) =>
            pathname.startsWith("/dashboard/events/") && pathname !== "/dashboard/events/",
        },
        {
          id: "stability-lab",
          label: "Stability Lab",
          to: "/dashboard/stability",
          icon: ShieldAlert,
          isActive: (pathname) => pathname.startsWith("/dashboard/stability"),
        },
        {
          id: "tradeoff",
          label: "Trade-off",
          to: "/dashboard/tradeoff",
          icon: SlidersHorizontal,
          isActive: (pathname) => pathname.startsWith("/dashboard/tradeoff"),
        },
        {
          id: "evaluation",
          label: "Evaluation",
          to: "/dashboard/evaluation",
          icon: BarChart3,
          isActive: (pathname) => pathname.startsWith("/dashboard/evaluation"),
        },
        {
          id: "policies",
          label: "Policies",
          to: "/dashboard/policies",
          icon: Scale,
          isActive: (pathname) => pathname.startsWith("/dashboard/policies"),
        },
        {
          id: "workload",
          label: "Workload",
          to: "/dashboard/workload",
          icon: Gauge,
          isActive: (pathname) => pathname.startsWith("/dashboard/workload"),
        },
        {
          id: "selective",
          label: "Selective",
          to: "/dashboard/selective",
          icon: ShieldQuestion,
          isActive: (pathname) => pathname.startsWith("/dashboard/selective"),
        },
        {
          id: "leadtime",
          label: "Lead Time",
          to: "/dashboard/leadtime",
          icon: Clock,
          isActive: (pathname) => pathname.startsWith("/dashboard/leadtime"),
        },
        {
          id: "replay",
          label: "Replay",
          to: "/dashboard/replay",
          icon: RotateCcw,
          isActive: (pathname) => pathname.startsWith("/dashboard/replay"),
        },
      ],
    },
    {
      title: "Govern",
      items: [
        {
          id: "audit",
          label: "Audit Log",
          to: "/dashboard/audit",
          icon: FileText,
          isActive: (pathname, search) =>
            pathname.startsWith("/dashboard/audit") && !search.includes("tab=settings"),
        },
        {
          id: "settings",
          label: "Settings",
          to: "/dashboard/settings",
          icon: Settings,
          isActive: (pathname, search) =>
            pathname.startsWith("/dashboard/settings") ||
            (pathname.startsWith("/dashboard/audit") && search.includes("tab=settings")),
        },
      ],
    },
  ];

  const allItems = sections.flatMap((s) => s.items);
  const mobilePrimaryItems = allItems.filter((item) =>
    ["mission-control", "collision-center", "replay", "audit"].includes(item.id)
  );

  const targetWidth = collapsed
    ? DESIGN_TOKENS.layout.sidebarCollapsedPx
    : DESIGN_TOKENS.layout.sidebarExpandedPx;

  return (
    <>
      <motion.aside
        aria-label="Mission Control Sidebar"
        initial={false}
        animate={{ width: targetWidth }}
        transition={motionReduced ? { duration: 0.12 } : SIDEBAR_SPRING}
        className="mission-sidebar hidden shrink-0 flex-col border-r border-subtle bg-surface md:flex"
      >
        <div
          className={
            collapsed
              ? "flex flex-col items-center gap-2 border-b border-subtle px-1.5 py-2.5"
              : "flex h-16 items-center justify-between border-b border-subtle px-3"
          }
        >
          <Link
            to="/"
            className={`flex items-center overflow-hidden text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan ${
              collapsed ? "justify-center" : "min-h-[44px] gap-2 px-1"
            }`}
            title="Return to OrbitGuard AI overview"
          >
            {collapsed ? (
              <OrbitGuardBrand variant="icon" size="sm" label="OrbitGuard AI" />
            ) : (
              <div className="min-w-0">
                <OrbitGuardBrand variant="lockup" size="sm" label="OrbitGuard AI" />
                <div className="mt-0.5 pl-1 text-[10px] font-medium text-secondary">
                  StarForge SW-5
                </div>
              </div>
            )}
          </Link>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-subtle bg-elevated/70 text-secondary transition hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
          {sections.map((section) => (
            <div key={section.title} className="space-y-1">
              {!collapsed && (
                <div className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-secondary">
                  {section.title}
                </div>
              )}

              {section.items.map((item) => {
                const active = item.isActive(location.pathname, location.search);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.id}
                    to={item.to}
                    title={collapsed ? `${item.label}${item.badgeText ? ` (${item.badgeText})` : ""}` : undefined}
                    aria-current={active ? "page" : undefined}
                    className={`group relative flex min-h-[44px] items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium transition ${
                      active
                        ? "bg-[#0284C7]/12 text-ink dark:bg-[#22D3EE]/12"
                        : "text-secondary hover:bg-elevated/75 hover:text-ink"
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-[#0284C7] dark:bg-[#22D3EE]"
                      />
                    )}
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-[#0284C7] dark:text-[#22D3EE]" : "text-secondary group-hover:text-ink"
                        }`}
                        aria-hidden="true"
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {!collapsed && item.badgeText && (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                          item.badgeTone === "red"
                            ? "bg-[#DC2626]/12 text-[#B91C1C] dark:bg-[#E5533D]/20 dark:text-[#F87171]"
                            : "bg-[#D97706]/12 text-[#B45309] dark:bg-[#F2A93B]/20 dark:text-[#F2A93B]"
                        }`}
                      >
                        {item.badgeText}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {!collapsed ? (
          <div className="space-y-2.5 border-t border-subtle p-3">
            <div className="rounded-xl border border-subtle bg-canvas/75 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      apiOnline
                        ? "bg-[#2BB3A8]"
                        : useMock
                          ? "bg-[#F2A93B]"
                          : "bg-[#E5533D]"
                    }`}
                    aria-hidden="true"
                  />
                  {apiOnline ? "API Online" : useMock ? "Mock Mode" : "API Offline"}
                </span>
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#0284C7] dark:text-[#22D3EE]">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  T-48h
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-xs text-secondary" title={databaseBackend}>
                DB: {databaseBackend}
              </p>
            </div>

            {onLoadPitchDemo && (
              <button
                type="button"
                onClick={onLoadPitchDemo}
                data-testid="sidebar-load-pitch-demo"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#0284C7]/40 bg-[#0284C7]/12 px-3 text-xs font-semibold text-[#0284C7] transition hover:bg-[#0284C7]/20 dark:border-[#5CC2F2]/40 dark:bg-[#5CC2F2]/12 dark:text-[#5CC2F2] dark:hover:bg-[#5CC2F2]/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5CC2F2]"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Pitch Demo{pitchDemoEventId ? ` (${pitchDemoEventId})` : ""}
                </span>
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 border-t border-subtle p-2.5">
            <span
              title={apiOnline ? `API Online (${databaseBackend})` : useMock ? "Mock Mode" : "Offline"}
              className={`h-2.5 w-2.5 rounded-full ${
                apiOnline ? "bg-[#2BB3A8]" : useMock ? "bg-[#F2A93B]" : "bg-[#E5533D]"
              }`}
            />
          </div>
        )}
      </motion.aside>

      {/* Mobile Bottom Navigation Bar + All Views Slide Drawer */}
      <nav
        aria-label="Mobile Mission Control Navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-subtle bg-surface/95 px-1 py-1 backdrop-blur-md md:hidden"
      >
        {mobilePrimaryItems.map((item) => {
          const active = item.isActive(location.pathname, location.search);
          const Icon = item.icon;
          return (
            <Link
              key={item.id}
              to={item.to}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-medium ${
                active ? "text-[#0284C7] dark:text-[#22D3EE]" : "text-secondary"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="truncate">{item.label.split(" ")[0]}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          aria-label="Open all navigation routes"
          className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-medium text-secondary hover:text-ink"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      {mobileDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation Drawer"
          className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm md:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <div className="flex h-full w-72 flex-col border-l border-subtle bg-surface p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-subtle pb-3">
              <div className="flex items-center gap-2">
                <OrbitGuardBrand variant="icon" size="sm" label="OrbitGuard AI" />
                <span className="font-display text-base font-bold text-ink">OrbitGuard Views</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-secondary hover:bg-elevated hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto">
              {sections.map((section) => (
                <div key={section.title} className="space-y-1">
                  <div className="px-2 text-xs font-semibold uppercase tracking-wider text-secondary">
                    {section.title}
                  </div>
                  {section.items.map((item) => {
                    const active = item.isActive(location.pathname, location.search);
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.id}
                        to={item.to}
                        onClick={() => setMobileDrawerOpen(false)}
                        className={`flex min-h-[44px] items-center justify-between rounded-xl px-3 text-sm font-medium ${
                          active
                            ? "bg-[#0284C7]/12 text-ink dark:bg-[#22D3EE]/12"
                            : "text-secondary hover:bg-elevated hover:text-ink"
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                          <span>{item.label}</span>
                        </span>
                        {item.badgeText && (
                          <span className="rounded-full bg-elevated px-2 py-0.5 font-mono text-xs">
                            {item.badgeText}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
