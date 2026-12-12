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
  Orbit,
  RotateCcw,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import { useLiteMode } from "../context/LiteModeContext";
import { DESIGN_TOKENS } from "../design-tokens";
import { SIDEBAR_SPRING } from "../motion";

interface AppSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  selectedEventId: string;
}

interface SidebarNavItem {
  id: string;
  label: string;
  to: string;
  icon: typeof Orbit;
  isActive: (pathname: string, search: string) => boolean;
}

export function AppSidebar({
  collapsed,
  onToggleCollapse,
  selectedEventId,
}: AppSidebarProps) {
  const location = useLocation();
  const { motionReduced } = useLiteMode();
  const collisionTarget = selectedEventId
    ? `/dashboard/events/${encodeURIComponent(selectedEventId)}`
    : "/dashboard/events";

  const items: SidebarNavItem[] = [
    {
      id: "mission-control",
      label: "Mission Control",
      to: "/dashboard",
      icon: Orbit,
      isActive: (pathname) => pathname === "/dashboard" || pathname === "/dashboard/",
    },
    {
      id: "event-timeline",
      label: "Event Timeline",
      to: "/dashboard/events",
      icon: Activity,
      isActive: (pathname) => pathname === "/dashboard/events" || pathname === "/dashboard/events/",
    },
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
      id: "replay",
      label: "Replay",
      to: "/dashboard/replay",
      icon: RotateCcw,
      isActive: (pathname) => pathname.startsWith("/dashboard/replay"),
    },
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
      to: "/dashboard/audit?tab=settings",
      icon: Settings,
      isActive: (pathname, search) =>
        pathname.startsWith("/dashboard/audit") && search.includes("tab=settings"),
    },
  ];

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
        className="hidden shrink-0 flex-col border-r border-subtle bg-surface md:flex"
      >
        <div className="flex h-16 items-center justify-between border-b border-subtle px-3">
          <Link
            to="/"
            className="flex min-h-[44px] items-center gap-2.5 overflow-hidden px-1 text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
            title="Return to OrbitGuard AI overview"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accentCyan/40 bg-accentCyan/12 text-[#0284C7] dark:text-[#22D3EE]">
              <Orbit className="h-4 w-4" aria-hidden="true" />
            </span>
            {!collapsed && (
              <div className="truncate">
                <div className="font-display text-sm font-bold leading-tight text-ink">
                  OrbitGuard
                </div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-secondary">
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
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-subtle bg-elevated/70 text-secondary transition hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
          {items.map((item) => {
            const active = item.isActive(location.pathname, location.search);
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                to={item.to}
                title={collapsed ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                className={`group relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition ${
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
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-[#0284C7] dark:text-[#22D3EE]" : "text-secondary group-hover:text-ink"
                  }`}
                  aria-hidden="true"
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="border-t border-subtle p-3">
            <div className="rounded-xl border border-subtle bg-canvas/70 px-3 py-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#0284C7] dark:text-[#22D3EE]">
                <Clock className="h-3 w-3" aria-hidden="true" />
                T-48h Firewall
              </div>
              <p className="mt-1 text-[11px] leading-snug text-secondary">
                Inputs truncated strictly to &ge; 2.0 days to TCA.
              </p>
            </div>
          </div>
        )}
      </motion.aside>

      {/* Mobile horizontal navigation bar */}
      <nav
        aria-label="Mobile Mission Control Navigation"
        className="flex items-center gap-1.5 overflow-x-auto border-b border-subtle bg-surface px-3 py-2 md:hidden"
      >
        {items.map((item) => {
          const active = item.isActive(location.pathname, location.search);
          const Icon = item.icon;
          return (
            <Link
              key={item.id}
              to={item.to}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
                active
                  ? "border-[#0284C7] bg-[#0284C7]/12 text-ink dark:border-[#22D3EE] dark:bg-[#22D3EE]/12"
                  : "border-subtle bg-elevated/60 text-secondary"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
