import { useEffect, useState } from "react";
import {
  fetchAuditLogs,
  fetchEvaluation,
  fetchEventDetail,
  fetchEvents,
  fetchHealth,
  isMockModeEnabled,
} from "./api/client";
import { AppShell } from "./components/AppShell";
import { AuditToast, type AuditToastData } from "./components/AuditToast";
import { DetailsDrawer, type DetailsSection } from "./components/DetailsDrawer";
import { EventDetail } from "./components/EventDetail";
import { EventList } from "./components/EventList";
import { TradeoffSlider } from "./components/TradeoffSlider";
import { EvaluationView } from "./views/EvaluationView";
import { LandingView } from "./views/LandingView";
import { MissionControlView } from "./views/MissionControlView";
import { MissionReplayView } from "./views/MissionReplayView";
import { StabilityLabView } from "./views/StabilityLabView";
import {
  MOCK_CURATED_DEMOS,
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

const CALLSIGN_STORAGE_KEY = "orbitguard-callsign";

function readInitialCallsign(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(CALLSIGN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function App() {
  const mockMode = isMockModeEnabled();
  const [activeTab, setActiveTab] = useState<ConsoleTab>("landing");
  const [callsign, setCallsign] = useState<string>(readInitialCallsign);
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

  const [evaluationReport, setEvaluationReport] =
    useState<EvaluationReportResponse | null>(null);
  const [loadingEvaluation, setLoadingEvaluation] = useState(false);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);

  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditToast, setAuditToast] = useState<AuditToastData | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsSection, setDetailsSection] = useState<DetailsSection>("cdm");

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((res) => {
        if (!active) return;
        setHealth(res);
        setCostRatio(res.default_cost_ratio);
        setApiOnline(!mockMode);
      })
      .catch(() => {
        if (!active) return;
        setApiOnline(false);
      });
    return () => {
      active = false;
    };
  }, [mockMode]);

  useEffect(() => {
    let active = true;
    fetchEvents({ filter, search, limit: 80, costRatio })
      .then((res) => {
        if (!active) return;
        setApiOnline(!mockMode);
        setEvents(res.events);
        setTotalEvents(res.total);
        setManoeuvreCount(res.manoeuvre_count);
        setFlaggedCount(res.flagged_count);
        setCuratedDemos(res.curated_demos);
        setSelectedEventId((prev) => {
          if (prev) return prev;
          return res.curated_demos.rising_risk_event_id ?? res.events[0]?.event_id ?? null;
        });
      })
      .catch(() => {
        if (!active) return;
        setApiOnline(false);
        const threshold = 1 / (1 + costRatio);
        const updatedMock = MOCK_EVENT_SUMMARIES.map((ev) => ({
          ...ev,
          decision: (ev.manoeuvre_probability >= threshold ? "MANOEUVRE" : "SAFE") as
            | "MANOEUVRE"
            | "SAFE",
        }));
        const filtered = updatedMock.filter((ev) => {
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
        setCuratedDemos(MOCK_CURATED_DEMOS);
        setManoeuvreCount(updatedMock.filter((e) => e.decision === "MANOEUVRE").length);
        setFlaggedCount(updatedMock.filter((e) => e.stability_status !== "FIRM").length);
        setSelectedEventId((prev) =>
          prev && MOCK_EVENT_DETAILS[prev]
            ? prev
            : (MOCK_CURATED_DEMOS.rising_risk_event_id ?? updatedMock[0]?.event_id ?? null)
        );
      });
    return () => {
      active = false;
    };
  }, [filter, search, costRatio, mockMode]);

  useEffect(() => {
    if (!selectedEventId) {
      setDetail(null);
      return;
    }

    let active = true;
    if (!apiOnline && !mockMode) {
      const mockDetail = MOCK_EVENT_DETAILS[selectedEventId] ?? null;
      if (!mockDetail) {
        setDetail(null);
        return;
      }
      const threshold = 1 / (1 + costRatio);
      const nextDecision =
        mockDetail.summary.manoeuvre_probability >= threshold ? "MANOEUVRE" : "SAFE";
      setDetail({
        ...mockDetail,
        summary: { ...mockDetail.summary, decision: nextDecision },
        baseline_comparison: {
          ...mockDetail.baseline_comparison,
          orbitguard_decision: nextDecision,
        },
        decision_threshold: threshold,
      });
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
  }, [selectedEventId, costRatio, apiOnline, mockMode]);

  function runEvaluationFetch() {
    setLoadingEvaluation(true);
    setEvaluationError(null);
    fetchEvaluation()
      .then((res) => {
        setEvaluationReport(res);
        if (!mockMode) setApiOnline(true);
      })
      .catch((err: unknown) => {
        setEvaluationReport(null);
        setEvaluationError(
          err instanceof Error
            ? `${err.message} — start backend (:8000) or enable VITE_USE_MOCK=true`
            : "Evaluation backend offline"
        );
      })
      .finally(() => {
        setLoadingEvaluation(false);
      });
  }

  useEffect(() => {
    if (!apiOnline && !mockMode) return;
    let active = true;
    setLoadingEvaluation(true);
    setEvaluationError(null);
    fetchEvaluation()
      .then((res) => {
        if (active) setEvaluationReport(res);
      })
      .catch(() => {
        if (active) setEvaluationReport(null);
      })
      .finally(() => {
        if (active) setLoadingEvaluation(false);
      });
    return () => {
      active = false;
    };
  }, [apiOnline, mockMode]);

  function refreshAuditLogs() {
    if (!apiOnline && !mockMode) return;
    setLoadingAudit(true);
    fetchAuditLogs(100)
      .then((res) => setAuditEntries(res.entries))
      .finally(() => setLoadingAudit(false));
  }

  useEffect(() => {
    if (apiOnline || mockMode) {
      refreshAuditLogs();
    }
  }, [apiOnline, mockMode]);

  function handleSelectDemo(eventId: string) {
    if (
      activeTab === "mission" ||
      activeTab === "evaluation" ||
      activeTab === "audit"
    ) {
      setActiveTab("event");
    }
    setFilter("all");
    setSearch("");
    setSelectedEventId(eventId);
  }

  function handleInspectEvent(eventId: string, targetTab: ConsoleTab = "event") {
    setSelectedEventId(eventId);
    if (targetTab === "audit") {
      openDetailsDrawer("audit");
      return;
    }
    setActiveTab(targetTab);
  }

  function openDetailsDrawer(section: DetailsSection = "cdm") {
    setDetailsSection(section);
    setDetailsOpen(true);
    if (section === "audit") {
      refreshAuditLogs();
    }
  }

  function handleAuditRecorded(entry: AuditLogEntry) {
    setAuditEntries((prev) => [entry, ...prev]);
    setAuditToast({
      id: Date.now(),
      title: entry.action === "APPROVE" ? "Decision Approved" : "Decision Overridden",
      eventId: entry.event_id,
      subtitle: `${entry.final_decision} · ${entry.model_version} · ${entry.data_hash.slice(0, 8)}`,
      tone: entry.action === "APPROVE" ? "teal" : "amber",
    });
  }

  function handleReplayRevealed(eventId: string, finalRisk: number, modelVersion: string) {
    setAuditToast({
      id: Date.now(),
      title: "Final CDM Revealed",
      eventId,
      subtitle: `Actual log10 risk ${finalRisk.toFixed(2)} · ${modelVersion}`,
      tone: finalRisk >= -6 ? "red" : "teal",
    });
  }

  const showSplitQueue =
    activeTab === "event" ||
    activeTab === "replay" ||
    activeTab === "stability" ||
    activeTab === "tradeoff";

  const selectedSummary =
    events.find((ev) => ev.event_id === selectedEventId) ?? detail?.summary ?? null;

  function handleCallsignChange(next: string) {
    setCallsign(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(CALLSIGN_STORAGE_KEY, next);
      } catch {
        // Ignore storage error
      }
    }
  }

  function handleTabChange(tab: ConsoleTab) {
    if (tab === "audit") {
      openDetailsDrawer("audit");
      return;
    }
    setActiveTab(tab);
  }

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onOpenDetails={() => openDetailsDrawer("cdm")}
        auditCount={auditEntries.length}
        apiOnline={apiOnline}
        isMockMode={mockMode}
        callsign={callsign}
        health={health}
        curatedDemos={curatedDemos}
        selectedEventId={selectedEventId}
        onSelectDemo={handleSelectDemo}
      >
        {activeTab === "landing" && (
          <LandingView
            callsign={callsign}
            onCallsignChange={handleCallsignChange}
            onEnterMissionControl={() => handleTabChange("mission")}
            showingIllustrative={mockMode || !apiOnline}
          />
        )}

        {activeTab === "mission" && (
          <MissionControlView
            events={events}
            selectedEventId={selectedEventId}
            totalEvents={totalEvents}
            manoeuvreCount={manoeuvreCount}
            flaggedCount={flaggedCount}
            filter={filter}
            search={search}
            apiOnline={apiOnline}
            isMockMode={mockMode}
            onSelectEvent={setSelectedEventId}
            onFilterChange={setFilter}
            onSearchChange={setSearch}
            onInspectEvent={handleInspectEvent}
          />
        )}

        {showSplitQueue && (
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="h-[280px] lg:col-span-4 lg:h-[560px] xl:col-span-3 xl:h-[600px]">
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
                  isMockMode={mockMode}
                  onReplayRevealed={handleReplayRevealed}
                />
              )}

              {activeTab === "stability" && (
                <StabilityLabView
                  detail={detail}
                  evaluationReport={evaluationReport}
                  loading={loadingDetail}
                  apiOnline={apiOnline}
                  isMockMode={mockMode}
                  activeCostRatio={costRatio}
                />
              )}

              {activeTab === "tradeoff" && (
                <TradeoffSlider
                  activeCostRatio={costRatio}
                  defaultCostRatio={health.default_cost_ratio}
                  onCostRatioChange={setCostRatio}
                  selectedEvent={selectedSummary}
                  evaluationReport={evaluationReport}
                  loadingEvaluation={loadingEvaluation}
                  showingIllustrative={mockMode || !apiOnline}
                  onRunEvaluation={runEvaluationFetch}
                />
              )}
            </div>
          </div>
        )}

        {activeTab === "evaluation" && (
          <EvaluationView
            report={evaluationReport}
            loading={loadingEvaluation}
            error={evaluationError}
            activeCostRatio={costRatio}
            showingIllustrative={mockMode || !apiOnline}
            onRunEvaluation={runEvaluationFetch}
            onOpenBenchmarks={() => openDetailsDrawer("benchmarks")}
          />
        )}
      </AppShell>

      <DetailsDrawer
        open={detailsOpen}
        initialSection={detailsSection}
        detail={detail}
        auditEntries={auditEntries}
        loadingAudit={loadingAudit}
        evaluationReport={evaluationReport}
        activeCostRatio={costRatio}
        showingIllustrative={mockMode || !apiOnline}
        onClose={() => setDetailsOpen(false)}
        onRefreshAudit={refreshAuditLogs}
        onInspectEvent={(eventId) => handleInspectEvent(eventId, "event")}
      />

      <AuditToast toast={auditToast} onDismiss={() => setAuditToast(null)} />
    </>
  );
}

export default App;
