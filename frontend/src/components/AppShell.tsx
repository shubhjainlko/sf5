import { MotionConfig, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  FlaskConical,
  Info,
  Orbit,
  PlayCircle,
  Scale,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserCheck,
} from "lucide-react";
import type { ReactNode } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps } from "../motion";
import type { ConsoleTab, CuratedDemos, HealthResponse } from "../types/api";

interface AppShellProps {
  activeTab: ConsoleTab;
  onTabChange: (tab: ConsoleTab) => void;
  onOpenDetails: () => void;
  auditCount: number;
  apiOnline: boolean;
  isMockMode: boolean;
  callsign: string;
  health: HealthResponse;
  curatedDemos: CuratedDemos;
  selectedEventId: string | null;
  onSelectDemo: (eventId: string) => void;
  children: ReactNode;
}

interface NavItem {
  id: ConsoleTab;
  label: string;
  icon: typeof Orbit;
}

export function AppShell({
  activeTab,
  onTabChange,
  onOpenDetails,
  auditCount,
  apiOnline,
  isMockMode,
  callsign,
  health,
  curatedDemos,
  selectedEventId,
  onSelectDemo,
  children,
}: AppShellProps) {
  const { liteMode, toggleLiteMode, motionReduced, prefersReducedMotion, webglSupported } =
    useLiteMode();

  const showingIllustrativeData = isMockMode || !apiOnline;
  const isLanding = activeTab === "landing";
  const resolvedCallsign = callsign.trim() || "FD-01";
  const pressProps = getPressProps(motionReduced);

  const navTabs: ReadonlyArray<NavItem> = [
    { id: "mission", label: "Mission Control", icon: Orbit },
    { id: "event", label: "Event View", icon: Activity },
    { id: "replay", label: "Replay", icon: PlayCircle },
    { id: "stability", label: "Stability Lab", icon: FlaskConical },
    { id: "tradeoff", label: "Trade-off", icon: Scale },
    { id: "evaluation", label: "Evaluation", icon: BarChart3 },
  ];

  const liteTooltip = prefersReducedMotion
    ? "Reduced motion active from OS preference"
    : !webglSupported
      ? "WebGL unavailable — 2D telemetry fallback active"
      : liteMode
        ? "Lite mode active — 3D scenes & pulse disabled"
        : "Full telemetry motion & 3D ready";

  return (
    <MotionConfig reducedMotion={motionReduced ? "always" : "user"}>
      <div className="min-h-screen bg-[#070C16] text-[#F1F5F9]">
        {/* Persistent Mission Header */}
        <header className="z-30 border-b border-[#243554] bg-[#070C16]/95 backdrop-blur-md lg:sticky lg:top-0">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            {/* Wordmark + Navigation */}
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onTabChange("landing")}
                aria-label="Return to OrbitGuard AI overview"
                className="flex min-h-[44px] items-center gap-2.5 rounded-xl pr-2 text-left transition-opacity hover:opacity-90"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#243554] bg-[#111A2D]">
                  <Orbit className="h-5 w-5 text-[#5CC2F2]" aria-hidden="true" />
                </div>
                <span className="font-display text-base font-bold tracking-tight text-[#F1F5F9] sm:text-lg">
                  ORBITGUARD <span className="text-[#F2A93B]">AI</span>
                </span>
              </button>

              {!isLanding && (
                <nav className="flex flex-wrap items-center gap-1" aria-label="Mission Console Views">
                  {navTabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <motion.button
                        key={tab.id}
                        type="button"
                        {...pressProps}
                        onClick={() => onTabChange(tab.id)}
                        aria-current={active ? "page" : undefined}
                        className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                          active
                            ? "border-[#5CC2F2]/60 bg-[#18243D] text-[#5CC2F2]"
                            : "border-transparent bg-transparent text-[#CBD5E1] hover:border-[#243554] hover:bg-[#111A2D] hover:text-[#F1F5F9]"
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{tab.label}</span>
                      </motion.button>
                    );
                  })}
                </nav>
              )}
            </div>

            {/* Right Status & Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {!isLanding && (
                <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#243554] bg-[#111A2D] px-3 font-mono text-xs font-medium text-[#CBD5E1]">
                  <UserCheck className="h-3.5 w-3.5 text-[#5CC2F2]" aria-hidden="true" />
                  {resolvedCallsign}
                </span>
              )}

              <span
                data-testid="data-source-badge"
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                  showingIllustrativeData
                    ? "border-[#F2A93B]/50 bg-[#F2A93B]/10 text-[#F2A93B]"
                    : "border-[#2BB3A8]/50 bg-[#2BB3A8]/10 text-[#2BB3A8]"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    showingIllustrativeData ? "bg-[#F2A93B]" : "bg-[#2BB3A8]"
                  }`}
                  aria-hidden="true"
                />
                {showingIllustrativeData ? "Illustrative" : "Live API"}
              </span>

              <motion.button
                type="button"
                data-testid="lite-mode-toggle"
                {...pressProps}
                onClick={toggleLiteMode}
                aria-pressed={liteMode}
                title={liteTooltip}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  liteMode
                    ? "border-[#F2A93B]/60 bg-[#F2A93B]/15 text-[#F2A93B]"
                    : "border-[#243554] bg-[#111A2D] text-[#CBD5E1] hover:border-[#354C75] hover:text-[#F1F5F9]"
                }`}
              >
                {liteMode ? (
                  <Cpu className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-4 w-4 shrink-0 text-[#5CC2F2]" aria-hidden="true" />
                )}
                <span>{liteMode ? "Lite Mode: On" : "Lite Mode"}</span>
              </motion.button>

              {!isLanding && (
                <motion.button
                  type="button"
                  data-testid="details-drawer-btn"
                  {...pressProps}
                  onClick={onOpenDetails}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#243554] bg-[#111A2D] px-3 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#5CC2F2] hover:text-[#F1F5F9]"
                >
                  <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#5CC2F2]" aria-hidden="true" />
                  <span>Details{auditCount > 0 ? ` (${auditCount})` : ""}</span>
                </motion.button>
              )}

              {isLanding && (
                <motion.button
                  type="button"
                  {...pressProps}
                  onClick={() => onTabChange("mission")}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-4 py-2 text-xs font-semibold text-[#070C16] hover:bg-[#f5b656]"
                >
                  <span>Mission Control</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </motion.button>
              )}
            </div>
          </div>

          {/* Concise Curated Scenarios Strip (Console Mode Only) */}
          {!isLanding && (
            <div className="border-t border-[#243554]/80 bg-[#111A2D]/70">
              <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-1.5 sm:px-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                    Scenarios
                  </span>

                  {curatedDemos.low_risk_event_id && (
                    <button
                      type="button"
                      onClick={() => onSelectDemo(curatedDemos.low_risk_event_id!)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                        selectedEventId === curatedDemos.low_risk_event_id
                          ? "border-[#2BB3A8] bg-[#2BB3A8]/15 text-[#2BB3A8]"
                          : "border-[#243554] bg-[#070C16] text-[#CBD5E1] hover:border-[#2BB3A8]/60 hover:text-[#2BB3A8]"
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#2BB3A8]" aria-hidden="true" />
                      Low-Risk ({curatedDemos.low_risk_event_id})
                    </button>
                  )}

                  {curatedDemos.rising_risk_event_id && (
                    <button
                      type="button"
                      onClick={() => onSelectDemo(curatedDemos.rising_risk_event_id!)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                        selectedEventId === curatedDemos.rising_risk_event_id
                          ? "border-[#F27D6D] bg-[#C8412D]/20 text-[#F27D6D]"
                          : "border-[#243554] bg-[#070C16] text-[#CBD5E1] hover:border-[#F27D6D]/60 hover:text-[#F27D6D]"
                      }`}
                    >
                      <TrendingUp className="h-3.5 w-3.5 text-[#F27D6D]" aria-hidden="true" />
                      Rising-Risk ({curatedDemos.rising_risk_event_id})
                    </button>
                  )}

                  {curatedDemos.fragile_event_id && (
                    <button
                      type="button"
                      onClick={() => onSelectDemo(curatedDemos.fragile_event_id!)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                        selectedEventId === curatedDemos.fragile_event_id
                          ? "border-[#F2A93B] bg-[#F2A93B]/15 text-[#F2A93B]"
                          : "border-[#243554] bg-[#070C16] text-[#CBD5E1] hover:border-[#F2A93B]/60 hover:text-[#F2A93B]"
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-[#F2A93B]" aria-hidden="true" />
                      Uncertain ({curatedDemos.fragile_event_id})
                    </button>
                  )}
                </div>

                <span className="font-mono text-xs text-[#94A3B8]">
                  T-{health.cutoff_hours}h Cutoff ·{" "}
                  {health.is_synthetic ? "Kelvins Schema (Synthetic)" : "ESA Kelvins Archive"}
                </span>
              </div>
            </div>
          )}
        </header>

        {/* Animated Page Container (enter transition avoids AnimatePresence mode='wait' exit lock) */}
        <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-4 sm:px-6">
          <motion.div
            key={activeTab}
            initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={motionReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
            transition={{
              duration: motionReduced ? 0.16 : 0.34,
              ease: MOTION_EASE_OUT,
            }}
            className="space-y-4"
          >
            {children}
          </motion.div>

          {/* Honest Scope Footer (>= 12px accessible text) */}
          <footer className="rounded-xl border border-[#243554] bg-[#111A2D] px-4 py-3 text-xs text-[#CBD5E1]">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#5CC2F2]" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong className="font-semibold text-[#F1F5F9]">HONEST SCOPE:</strong> Final-CDM
                risk is a modeled proxy label, not an observed physical collision. Decision support
                only — no autonomous spacecraft commands. Held-out metrics follow the ESA Kelvins
                schema.
              </p>
            </div>
          </footer>
        </main>
      </div>
    </MotionConfig>
  );
}
