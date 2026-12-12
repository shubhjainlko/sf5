import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  FileCheck2,
  FlaskConical,
  Info,
  Orbit,
  PlayCircle,
  Radio,
  Shield,
  TrendingUp,
} from "lucide-react";
import {
  fetchAuditLogs,
  fetchEvaluation,
  fetchEventDetail,
  fetchEvents,
  fetchHealth,
} from "./api/client";
import { EconomicsPanel } from "./components/EconomicsPanel";
import { EventDetail } from "./components/EventDetail";
import { EventList } from "./components/EventList";
import { ThemeToggle } from "./components/ThemeToggle";
import { AuditLogView } from "./views/AuditLogView";
import { EvaluationView } from "./views/EvaluationView";
import { MissionControlView } from "./views/MissionControlView";
import { MissionReplayView } from "./views/MissionReplayView";
import { StabilityLabView } from "./views/StabilityLabView";
import {
  MOCK_CURATED_DEMOS,
  MOCK_EVALUATION,
  MOCK_EVENT_DETAILS,
  MOCK_EVENT_SUMMARIES,
  MOCK_HEALTH,
} from "./mocks/sampleEvents";
import type {
  AuditLogEntry,
  ConsoleTab,
  CuratedDemos,
  EvaluationReportResponse,
  EventDetailResponse,
  EventQueueFilter,
  EventSummary,
  HealthResponse,
} from "./types/api";

export function App() {
  const [activeTab, setActiveTab] = useState<ConsoleTab>("event");
  const [health, setHealth] = useState<HealthResponse>(MOCK_HEALTH);
  const [apiOnline, setApiOnline] = useState(false);

  const [events, setEvents] = useState<EventSummary[]>(MOCK_EVENT_SUMMARIES);
  const [totalEvents, setTotalEvents] = useState(MOCK_EVENT_SUMMARIES.length);
  const [manoeuvreCount, setManoeuvreCount] = useState(
    MOCK_EVENT_SUMMARIES.filter((e) => e.decision === "MANOEUVRE").length
  );
  const [flaggedCount, setFlaggedCount] = useState(
    MOCK_EVENT_SUMMARIES.filter((e) => e.stability_status !== "FIRM").length
  );
  const [curatedDemos, setCuratedDemos] = useState<CuratedDemos>(MOCK_CURATED_DEMOS);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    MOCK_CURATED_DEMOS.rising_risk_event_id ?? MOCK_EVENT_SUMMARIES[0]?.event_id ?? null
  );
  const [detail, setDetail] = useState<EventDetailResponse | null>(
    MOCK_EVENT_DETAILS["EVT-00042"] ?? null
  );
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [filter, setFilter] = useState<EventQueueFilter>("all");
  const [search, setSearch] = useState("");
  const [costRatio, setCostRatio] = useState<number>(50);
  const [activeThreshold, setActiveThreshold] = useState<number>(MOCK_HEALTH.decision_threshold);

  const [evaluationReport, setEvaluationReport] =
    useState<EvaluationReportResponse | null>(MOCK_EVALUATION);
  const [loadingEvaluation, setLoadingEvaluation] = useState(false);

  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((res) => {
        if (!active) return;
        setHealth(res);
        setCostRatio(res.default_cost_ratio);
        setActiveThreshold(res.decision_threshold);
        setApiOnline(true);
      })
      .catch(() => {
        if (!active) return;
        setApiOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchEvents({ filter, search, limit: 80, costRatio })
      .then((res) => {
        if (!active) return;
        setApiOnline(true);
        setEvents(res.events);
        setTotalEvents(res.total);
        setManoeuvreCount(res.manoeuvre_count);
        setFlaggedCount(res.flagged_count);
        setActiveThreshold(res.decision_threshold);
        setCuratedDemos(res.curated_demos);
        setSelectedEventId((prev) => {
          if (prev) return prev;
          return res.curated_demos.rising_risk_event_id ?? res.events[0]?.event_id ?? null;
        });
      })
      .catch(() => {
        if (!active) return;
        setApiOnline(false);
        const filtered = MOCK_EVENT_SUMMARIES.filter((ev) => {
          const matchesSearch = ev.event_id.toLowerCase().includes(search.toLowerCase());
          const matchesFilter =
            filter === "all" ||
            (filter === "flagged" && ev.stability_status !== "FIRM") ||
            (filter === "manoeuvre" && ev.decision === "MANOEUVRE") ||
            (filter === "safe" && ev.decision === "SAFE");
          return matchesSearch && matchesFilter;
        });
        setEvents(filtered);
        setTotalEvents(filtered.length);
        setManoeuvreCount(
          MOCK_EVENT_SUMMARIES.filter((e) => e.decision === "MANOEUVRE").length
        );
        setFlaggedCount(
          MOCK_EVENT_SUMMARIES.filter((e) => e.stability_status !== "FIRM").length
        );
      });
    return () => {
      active = false;
    };
  }, [filter, search, costRatio]);

  useEffect(() => {
    if (!selectedEventId) {
      setDetail(null);
      return;
    }

    let active = true;
    if (!apiOnline) {
      setDetail(MOCK_EVENT_DETAILS[selectedEventId] ?? null);
      return;
    }

    setLoadingDetail(true);
    fetchEventDetail(selectedEventId, costRatio)
      .then((res) => {
        if (!active) return;
        setDetail(res);
      })
      .catch(() => {
        if (!active) return;
        setDetail(MOCK_EVENT_DETAILS[selectedEventId] ?? null);
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });

    return () => {
      active = false;
    };
  }, [selectedEventId, costRatio, apiOnline]);

  useEffect(() => {
    if (!apiOnline) return;
    let active = true;
    setLoadingEvaluation(true);
    fetchEvaluation()
      .then((res) => {
        if (active) setEvaluationReport(res);
      })
      .catch(() => {
        // Retain mock fallback if offline
      })
      .finally(() => {
        if (active) setLoadingEvaluation(false);
      });
    return () => {
      active = false;
    };
  }, [apiOnline]);

  function refreshAuditLogs() {
    if (!apiOnline) return;
    setLoadingAudit(true);
    fetchAuditLogs(100)
      .then((res) => setAuditEntries(res.entries))
      .finally(() => setLoadingAudit(false));
  }

  useEffect(() => {
    if (apiOnline) {
      refreshAuditLogs();
    }
  }, [apiOnline]);

  function handleSelectDemo(eventId: string) {
    if (activeTab === "mission" || activeTab === "evaluation" || activeTab === "audit") {
      setActiveTab("event");
    }
    setFilter("all");
    setSearch("");
    setSelectedEventId(eventId);
  }

  function handleInspectEvent(eventId: string, targetTab: ConsoleTab = "event") {
    setSelectedEventId(eventId);
    setActiveTab(targetTab);
  }

  function handleAuditRecorded(entry: AuditLogEntry) {
    setAuditEntries((prev) => [entry, ...prev]);
  }

  const showSplitQueue =
    activeTab === "event" || activeTab === "replay" || activeTab === "stability";

  const navTabs: ReadonlyArray<{
    id: ConsoleTab;
    label: string;
    icon: typeof Orbit;
  }> = [
    { id: "mission", label: "Mission Control", icon: Orbit },
    { id: "event", label: "Event View", icon: Activity },
    { id: "replay", label: "Mission Replay", icon: PlayCircle },
    { id: "stability", label: "Stability Lab", icon: FlaskConical },
    { id: "evaluation", label: "Evaluation", icon: BarChart3 },
    { id: "audit", label: `Audit Log (${auditEntries.length})`, icon: FileCheck2 },
  ];

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Compact Top Mission Control Bar (6 Tabs + Telemetry Status + Theme Toggle) */}
      <header className="border-b border-subtle bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#0369A1]/40 bg-surface dark:border-[#38BDF8]/40">
                <Orbit className="h-4 w-4 text-[#0369A1] dark:text-[#38BDF8]" />
              </div>
              <span className="font-sans text-sm font-bold tracking-tight text-ink sm:text-base">
                ORBITGUARD AI
              </span>
            </div>

            <nav className="flex flex-wrap items-center gap-1" aria-label="Mission Console Tabs">
              {navTabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id === "audit") refreshAuditLogs();
                    }}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border border-[#0369A1]/40 bg-elevated text-[#0369A1] dark:border-[#38BDF8]/50 dark:text-[#38BDF8]"
                        : "border border-transparent text-muted hover:bg-surface hover:text-ink"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#B45309]/40 bg-surface px-2.5 py-1 font-semibold text-[#B45309] dark:border-[#F59E0B]/40 dark:text-[#F59E0B]">
              <Shield className="h-3 w-3" />
              T-{health.cutoff_hours}h Firewall
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-subtle bg-surface px-2.5 py-1 text-muted">
              <Database className="h-3 w-3 text-[#0369A1] dark:text-[#38BDF8]" />
              {health.database_backend}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold ${
                apiOnline
                  ? "border-[#0F766E]/40 bg-teal-700/10 text-[#0F766E] dark:border-[#14B8A6]/50 dark:bg-[#14B8A6]/15 dark:text-[#14B8A6]"
                  : "border-subtle bg-surface text-muted"
              }`}
            >
              <Radio className="h-3 w-3" />
              {apiOnline ? "API: OK" : "Offline Mock"}
            </span>
            <ThemeToggle />
          </div>
        </div>

        {/* Hero Demo Presets Strip */}
        <div className="border-t border-subtle/80 bg-elevated/45">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-1.5 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted">
                Demo Presets:
              </span>
              {curatedDemos.low_risk_event_id && (
                <button
                  type="button"
                  onClick={() => handleSelectDemo(curatedDemos.low_risk_event_id!)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
                    selectedEventId === curatedDemos.low_risk_event_id
                      ? "border-[#0F766E] bg-teal-700/15 text-[#0F766E] dark:border-[#14B8A6] dark:bg-[#14B8A6]/20 dark:text-[#14B8A6]"
                      : "border-subtle bg-canvas text-[#0F766E] hover:border-[#0F766E]/60 dark:text-[#14B8A6] dark:hover:border-[#14B8A6]/60"
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  1: Low-Risk ({curatedDemos.low_risk_event_id})
                </button>
              )}
              {curatedDemos.rising_risk_event_id && (
                <button
                  type="button"
                  onClick={() => handleSelectDemo(curatedDemos.rising_risk_event_id!)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
                    selectedEventId === curatedDemos.rising_risk_event_id
                      ? "border-[#B91C1C] bg-red-700/15 text-[#B91C1C] dark:border-[#FB7185] dark:bg-[#FB7185]/20 dark:text-[#FB7185]"
                      : "border-subtle bg-canvas text-[#B91C1C] hover:border-[#B91C1C]/60 dark:text-[#FB7185] dark:hover:border-[#FB7185]/60"
                  }`}
                >
                  <TrendingUp className="h-3 w-3" />
                  2: Rising-Risk ({curatedDemos.rising_risk_event_id})
                </button>
              )}
              {curatedDemos.fragile_event_id && (
                <button
                  type="button"
                  onClick={() => handleSelectDemo(curatedDemos.fragile_event_id!)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
                    selectedEventId === curatedDemos.fragile_event_id
                      ? "border-[#B45309] bg-amber-700/15 text-[#B45309] dark:border-[#F59E0B] dark:bg-[#F59E0B]/20 dark:text-[#F59E0B]"
                      : "border-subtle bg-canvas text-[#B45309] hover:border-[#B45309]/60 dark:text-[#F59E0B] dark:hover:border-[#F59E0B]/60"
                  }`}
                >
                  <AlertTriangle className="h-3 w-3" />
                  3: Uncertain/Fragile ({curatedDemos.fragile_event_id})
                </button>
              )}
            </div>

            <span className="font-mono text-[10px] text-muted">
              {health.is_synthetic ? "BENCHMARK: SYNTHETIC KELVINS SCHEMA" : "ESA KELVINS DATASET"}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-3 px-4 py-3 sm:px-6">
        <EconomicsPanel
          activeCostRatio={costRatio}
          defaultCostRatio={health.default_cost_ratio}
          activeThreshold={activeThreshold}
          onCostRatioChange={setCostRatio}
        />

        {activeTab === "mission" && (
          <MissionControlView
            events={events}
            totalEvents={totalEvents}
            manoeuvreCount={manoeuvreCount}
            flaggedCount={flaggedCount}
            filter={filter}
            search={search}
            activeCostRatio={costRatio}
            activeThreshold={activeThreshold}
            health={health}
            curatedDemos={curatedDemos}
            apiOnline={apiOnline}
            onFilterChange={setFilter}
            onSearchChange={setSearch}
            onInspectEvent={handleInspectEvent}
          />
        )}

        {showSplitQueue && (
          <div className="grid gap-3 lg:grid-cols-12">
            <div className="h-[540px] lg:col-span-4 xl:col-span-3 xl:h-[660px]">
              <EventList
                events={events}
                selectedEventId={selectedEventId}
                filter={filter}
                search={search}
                manoeuvreCount={manoeuvreCount}
                flaggedCount={flaggedCount}
                totalCount={totalEvents}
                onSelect={setSelectedEventId}
                onFilterChange={setFilter}
                onSearchChange={setSearch}
              />
            </div>

            <div className="lg:col-span-8 xl:col-span-9">
              {activeTab === "event" && (
                <EventDetail
                  detail={detail}
                  loading={loadingDetail}
                  apiOnline={apiOnline}
                  activeCostRatio={costRatio}
                  onAuditRecorded={handleAuditRecorded}
                  onNavigateTab={setActiveTab}
                />
              )}

              {activeTab === "replay" && (
                <MissionReplayView
                  detail={detail}
                  loading={loadingDetail}
                  apiOnline={apiOnline}
                />
              )}

              {activeTab === "stability" && (
                <StabilityLabView
                  detail={detail}
                  evaluationReport={evaluationReport}
                  loading={loadingDetail}
                  apiOnline={apiOnline}
                  activeCostRatio={costRatio}
                />
              )}
            </div>
          </div>
        )}

        {activeTab === "evaluation" && (
          <EvaluationView
            report={evaluationReport}
            loading={loadingEvaluation}
            activeCostRatio={costRatio}
          />
        )}

        {activeTab === "audit" && (
          <AuditLogView
            entries={auditEntries}
            loading={loadingAudit}
            onRefresh={refreshAuditLogs}
            onInspectEvent={(eventId) => handleInspectEvent(eventId, "event")}
          />
        )}

        {/* Non-Dismissible Honest-Scope Footer */}
        <footer className="rounded-xl border border-subtle bg-surface px-4 py-2.5 text-[11px] text-muted shadow-sm dark:shadow-none">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0369A1] dark:text-[#38BDF8]" />
            <p>
              <strong className="text-ink">HONEST SCOPE:</strong> Final-CDM risk is a modeled
              proxy label, not an observed physical collision. Decision support only — no autonomous
              spacecraft commands. All performance metrics are derived strictly from held-out
              offline events under the historical ESA Kelvins schema.
            </p>
          </div>
        </footer>
      </main>
    </div>
  );
}

export default App;
