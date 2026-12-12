import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  fetchAuditLogs,
  fetchEvaluation,
  fetchEventDetail,
  fetchEvents,
  fetchHealth,
  isMockModeEnabled,
} from "./api/client";
import { AppSidebar } from "./components/layout/AppSidebar";
import { TopBar } from "./components/layout/TopBar";
import { AuditToast, type AuditToastData } from "./components/layout/AuditToast";
import { EventTimeline } from "./components/analytics/EventTimeline";
import { EventDetail } from "./components/analytics/EventDetail";
import { TradeoffSlider } from "./components/analytics/TradeoffSlider";
import { useLiteMode } from "./context/LiteModeContext";
import { PAGE_TRANSITION } from "./motion";
import {
  MOCK_CURATED_DEMOS,
  MOCK_EVALUATION,
  MOCK_EVENT_DETAILS,
  MOCK_EVENT_SUMMARIES,
  MOCK_HEALTH,
} from "./mocks/sampleEvents";
import type {
  AuditLogEntry,
  CuratedDemos,
  EvaluationReportResponse,
  EventDetailResponse,
  EventQueueFilter,
  EventSummary,
  HealthResponse,
} from "./types/api";
import { LandingView } from "./views/LandingView";
import { LoginView } from "./views/LoginView";
import { MissionControlView } from "./views/MissionControlView";
import { MissionReplayView } from "./views/MissionReplayView";
import { StabilityLabView } from "./views/StabilityLabView";
import { EvaluationView } from "./views/EvaluationView";
import { AuditLogView } from "./views/AuditLogView";

function ReplayShellRoute({
  detail,
  loading,
  apiOnline,
  isMockMode,
  onReplayRevealed,
  renderShell,
}: {
  detail: EventDetailResponse | null;
  loading: boolean;
  apiOnline: boolean;
  isMockMode: boolean;
  onReplayRevealed: (eventId: string, finalRisk: number, modelVersion: string) => void;
  renderShell: (node: React.ReactNode) => React.ReactNode;
}) {
  const [searchParams] = useSearchParams();
  const isRecording = searchParams.get("record") === "1";
  const view = (
    <MissionReplayView
      detail={detail}
      loading={loading}
      apiOnline={apiOnline}
      isMockMode={isMockMode}
      onReplayRevealed={onReplayRevealed}
    />
  );
  return isRecording ? view : renderShell(view);
}

function CollisionCenterRoute({
  detail,
  loading,
  apiOnline,
  isMockMode,
  activeCostRatio,
  onSyncEventId,
  onAuditRecorded,
  onReplayRevealed,
}: {
  detail: EventDetailResponse | null;
  loading: boolean;
  apiOnline: boolean;
  isMockMode: boolean;
  activeCostRatio: number;
  onSyncEventId: (eventId: string) => void;
  onAuditRecorded: (entry: AuditLogEntry) => void;
  onReplayRevealed: (eventId: string, finalRisk: number, modelVersion: string) => void;
}) {
  const { id } = useParams<{ id: string }>();

  useEffect(() => {
    if (id) {
      onSyncEventId(decodeURIComponent(id));
    }
  }, [id, onSyncEventId]);

  return (
    <EventDetail
      detail={detail}
      loading={loading}
      apiOnline={apiOnline}
      isMockMode={isMockMode}
      activeCostRatio={activeCostRatio}
      onAuditRecorded={onAuditRecorded}
      onReplayRevealed={onReplayRevealed}
    />
  );
}

function EventSelectorRibbon({
  events,
  curatedDemos,
  selectedEventId,
  onSelectEvent,
}: {
  events: EventSummary[];
  curatedDemos: CuratedDemos;
  selectedEventId: string;
  onSelectEvent: (eventId: string) => void;
}) {
  const presets = [
    { label: "Rising Risk", id: curatedDemos.rising_risk_event_id },
    { label: "Fragile Review", id: curatedDemos.fragile_event_id },
    { label: "Low Risk", id: curatedDemos.low_risk_event_id },
  ].filter((p): p is { label: string; id: string } => Boolean(p.id));

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 shadow-sm dark:border-subtle dark:bg-surface dark:shadow-none">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-secondary">
          Presets:
        </span>
        {presets.map((preset) => {
          const active = preset.id === selectedEventId;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => onSelectEvent(preset.id)}
              className={`min-h-[36px] rounded-xl border px-3 font-mono text-xs font-semibold transition ${
                active
                  ? "border-[#0B1528] bg-[#0B1528] text-white shadow-sm dark:border-accentCyan dark:bg-accentCyan/15 dark:text-ink dark:shadow-none"
                  : "border-[#CBD5E1] bg-white text-[#0B1528] hover:border-[#0369A1] dark:border-subtle dark:bg-elevated/60 dark:text-secondary dark:hover:text-ink"
              }`}
            >
              {preset.label} ({preset.id})
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <label
          htmlFor="active-conjunction-select"
          className="font-mono text-[11px] uppercase tracking-wider text-secondary"
        >
          Active Event
        </label>
        <select
          id="active-conjunction-select"
          value={selectedEventId}
          onChange={(e) => onSelectEvent(e.target.value)}
          className="min-h-[38px] rounded-xl border border-subtle bg-elevated px-3 font-mono text-xs text-ink focus:border-accentCyan focus:outline-none"
        >
          {events.map((ev) => (
            <option key={ev.event_id} value={ev.event_id}>
              {ev.event_id} · {ev.decision} ({ev.stability_status})
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function App() {
  const navigate = useNavigate();
  const mockMode = isMockModeEnabled();
  const { motionReduced } = useLiteMode();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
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
  const [selectedEventId, setSelectedEventId] = useState<string>(
    mockMode
      ? (MOCK_CURATED_DEMOS.rising_risk_event_id ??
          MOCK_EVENT_SUMMARIES[0]?.event_id ??
          "EVT-00042")
      : "11953"
  );

  const [filter, setFilter] = useState<EventQueueFilter>("all");
  const [search, setSearch] = useState("");
  const [costRatio, setCostRatio] = useState(mockMode ? 25 : 20);

  const [detail, setDetail] = useState<EventDetailResponse | null>(
    mockMode ? (MOCK_EVENT_DETAILS["EVT-00042"] ?? null) : null
  );
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [evaluationReport, setEvaluationReport] = useState<EvaluationReportResponse | null>(
    mockMode ? MOCK_EVALUATION : null
  );
  const [loadingEvaluation, setLoadingEvaluation] = useState(false);
  const [evaluationError, setEvaluationError] = useState<string | null>(null);

  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditToast, setAuditToast] = useState<AuditToastData | null>(null);

  // Initial health & evaluation check (skips network completely when VITE_USE_MOCK=true)
  useEffect(() => {
    if (mockMode) {
      setApiOnline(false);
      setHealth(MOCK_HEALTH);
      setEvaluationReport(MOCK_EVALUATION);
      return;
    }

    let cancelled = false;
    async function bootLiveApi() {
      try {
        const h = await fetchHealth();
        if (cancelled) return;
        setHealth(h);
        setApiOnline(true);
        setCostRatio(Math.round(h.default_cost_ratio || 25));

        try {
          const evalRes = await fetchEvaluation();
          if (!cancelled) {
            setEvaluationReport(evalRes);
          }
        } catch {
          // Leave evaluation null until triggered cleanly
        }
      } catch {
        if (!cancelled) {
          setApiOnline(false);
        }
      }
    }

    void bootLiveApi();
    return () => {
      cancelled = true;
    };
  }, [mockMode]);

  // Queue fetch (offline/mock filtering stays purely local when mockMode=true or API unreachable)
  useEffect(() => {
    let cancelled = false;

    function applyMockQueue() {
      const q = search.trim().toLowerCase();
      const filtered = MOCK_EVENT_SUMMARIES.filter((ev) => {
        if (q && !ev.event_id.toLowerCase().includes(q)) return false;
        if (filter === "manoeuvre") return ev.decision === "MANOEUVRE";
        if (filter === "flagged") return ev.stability_status !== "FIRM";
        if (filter === "safe") return ev.decision === "SAFE";
        return true;
      });
      setEvents(filtered);
      setTotalEvents(MOCK_EVENT_SUMMARIES.length);
      setManoeuvreCount(MOCK_EVENT_SUMMARIES.filter((e) => e.decision === "MANOEUVRE").length);
      setFlaggedCount(MOCK_EVENT_SUMMARIES.filter((e) => e.stability_status !== "FIRM").length);
      setCuratedDemos(MOCK_CURATED_DEMOS);
      setSelectedEventId((prev) =>
        MOCK_EVENT_DETAILS[prev]
          ? prev
          : (MOCK_CURATED_DEMOS.rising_risk_event_id ?? "EVT-00042")
      );
    }

    if (mockMode) {
      applyMockQueue();
      return () => {
        cancelled = true;
      };
    }

    async function loadQueue() {
      try {
        const res = await fetchEvents({
          filter,
          search,
          limit: 80,
          costRatio,
        });
        if (cancelled) return;
        setApiOnline(true);
        setEvents(res.events);
        setTotalEvents(res.total);
        setManoeuvreCount(res.manoeuvre_count);
        setFlaggedCount(res.flagged_count);
        setCuratedDemos(res.curated_demos);

        setSelectedEventId((prev) => {
          if (prev && res.events.some((ev) => ev.event_id === prev)) {
            return prev;
          }
          const preferred = res.curated_demos.rising_risk_event_id ?? res.events[0]?.event_id;
          return preferred ?? prev;
        });
      } catch {
        if (!cancelled) {
          setApiOnline(false);
          applyMockQueue();
        }
      }
    }

    void loadQueue();
    return () => {
      cancelled = true;
    };
  }, [mockMode, filter, search, costRatio]);

  // Load EventDetail whenever selectedEventId or costRatio changes
  useEffect(() => {
    if (!selectedEventId) {
      setDetail(null);
      return;
    }

    let cancelled = false;

    function fallbackMockDetail(eventId: string): EventDetailResponse | null {
      return (
        MOCK_EVENT_DETAILS[eventId] ??
        MOCK_EVENT_DETAILS[MOCK_CURATED_DEMOS.rising_risk_event_id ?? "EVT-00042"] ??
        null
      );
    }

    if (mockMode) {
      const mock = fallbackMockDetail(selectedEventId);
      setDetail(mock);
      setLoadingDetail(false);
      return () => {
        cancelled = true;
      };
    }

    async function loadDetail() {
      setLoadingDetail(true);
      try {
        const res = await fetchEventDetail(selectedEventId, costRatio);
        if (!cancelled) {
          setDetail(res);
          setApiOnline(true);
        }
      } catch {
        if (!cancelled) {
          setDetail(fallbackMockDetail(selectedEventId));
        }
      } finally {
        if (!cancelled) {
          setLoadingDetail(false);
        }
      }
    }

    void loadDetail();
    return () => {
      cancelled = true;
    };
  }, [selectedEventId, costRatio, mockMode]);

  const refreshAuditLogs = useCallback(async () => {
    if (mockMode) return;
    setLoadingAudit(true);
    try {
      const res = await fetchAuditLogs(60);
      setAuditEntries(res.entries);
    } catch {
      // Preserve locally appended entries cleanly when offline
    } finally {
      setLoadingAudit(false);
    }
  }, [mockMode]);

  useEffect(() => {
    void refreshAuditLogs();
  }, [refreshAuditLogs]);

  const runEvaluationFetch = useCallback(async () => {
    setEvaluationError(null);
    if (mockMode) {
      setEvaluationReport(MOCK_EVALUATION);
      return;
    }
    setLoadingEvaluation(true);
    try {
      const res = await fetchEvaluation();
      setEvaluationReport(res);
      setApiOnline(true);
    } catch (err) {
      setEvaluationError(
        err instanceof Error ? err.message : "Failed to load evaluation report from backend."
      );
    } finally {
      setLoadingEvaluation(false);
    }
  }, [mockMode]);

  const handleAuditRecorded = useCallback((entry: AuditLogEntry) => {
    setAuditEntries((prev) => [entry, ...prev.filter((existing) => existing.id !== entry.id)]);
    setAuditToast({
      id: Date.now(),
      title: entry.action === "APPROVE" ? "Decision Approved" : "Decision Overridden",
      eventId: entry.event_id,
      subtitle: `${entry.final_decision} logged · ${entry.model_version}`,
      tone: entry.action === "APPROVE" ? "teal" : "amber",
    });
  }, []);

  const handleReplayRevealed = useCallback(
    (eventId: string, finalRisk: number, modelVersion: string) => {
      setAuditToast({
        id: Date.now(),
        title: "Final CDM Revealed",
        eventId,
        subtitle: `Actual risk ${finalRisk.toFixed(2)} log10 · ${modelVersion}`,
        tone: finalRisk >= -6 ? "red" : "teal",
      });
    },
    []
  );

  const selectedSummary = useMemo(() => {
    return (
      events.find((ev) => ev.event_id === selectedEventId) ??
      detail?.summary ??
      events[0] ??
      null
    );
  }, [events, selectedEventId, detail]);

  function renderDashboardShell(child: React.ReactNode, pageKey: string) {
    return (
      <div className="bg-starfield flex min-h-screen flex-col bg-canvas text-ink md:flex-row">
        <AppSidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          selectedEventId={selectedEventId}
          apiOnline={apiOnline}
          useMock={mockMode}
          databaseBackend={health.database_backend}
          pitchDemoEventId={curatedDemos.rising_risk_event_id}
          onLoadPitchDemo={() => {
            const targetId =
              curatedDemos.rising_risk_event_id ??
              events[0]?.event_id ??
              selectedEventId;
            if (targetId) {
              setSelectedEventId(targetId);
              navigate(`/dashboard/events/${encodeURIComponent(targetId)}`);
            }
          }}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            events={events}
            searchQuery={search}
            onSearchChange={setSearch}
            onSelectEvent={setSelectedEventId}
            apiOnline={apiOnline}
            useMock={mockMode}
          />

          <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
            <motion.div
              key={pageKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={motionReduced ? { duration: 0.12 } : PAGE_TRANSITION}
            >
              {child}
            </motion.div>
          </main>

          <footer className="border-t border-subtle bg-surface/65 px-4 py-3 text-xs text-secondary sm:px-6">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
              <span>
                Recommendation only. An operator approves every action. Final-CDM risk is a modeled
                proxy trained on ESA Kelvins data.
              </span>
              <span className="font-mono text-[11px] text-secondary">
                Neural Knights · StarForge SW-5
              </span>
            </div>
          </footer>
        </div>

        <AuditToast toast={auditToast} onDismiss={() => setAuditToast(null)} />
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/"
        element={
          <LandingView
            evaluation={evaluationReport}
            health={health}
            totalEvents={totalEvents}
            pitchDemoEventId={curatedDemos.rising_risk_event_id}
            apiOnline={apiOnline}
            useMock={mockMode}
            onSelectPitchDemo={setSelectedEventId}
          />
        }
      />

      <Route path="/login" element={<LoginView />} />

      <Route
        path="/dashboard"
        element={renderDashboardShell(
          <MissionControlView
            events={events}
            selectedEventId={selectedEventId}
            detail={detail}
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
          />,
          "dashboard-home"
        )}
      />

      <Route
        path="/dashboard/events"
        element={renderDashboardShell(
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="h-[460px] lg:col-span-4 lg:h-[calc(100vh-12rem)]">
              <EventTimeline
                events={events}
                selectedEventId={selectedEventId}
                filter={filter}
                search={search}
                totalCount={totalEvents}
                manoeuvreCount={manoeuvreCount}
                flaggedCount={flaggedCount}
                onSelect={setSelectedEventId}
                onFilterChange={setFilter}
                onSearchChange={setSearch}
                navigateOnSelect
                title="Event Timeline"
                compact
              />
            </div>
            <div className="lg:col-span-8">
              <EventDetail
                detail={detail}
                loading={loadingDetail}
                apiOnline={apiOnline}
                isMockMode={mockMode}
                activeCostRatio={costRatio}
                onAuditRecorded={handleAuditRecorded}
                onReplayRevealed={handleReplayRevealed}
              />
            </div>
          </div>,
          "dashboard-events"
        )}
      />

      <Route
        path="/dashboard/events/:id"
        element={renderDashboardShell(
          <div className="space-y-4">
            <EventSelectorRibbon
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              onSelectEvent={(nextId) => {
                setSelectedEventId(nextId);
                navigate(`/dashboard/events/${encodeURIComponent(nextId)}`);
              }}
            />
            <CollisionCenterRoute
              detail={detail}
              loading={loadingDetail}
              apiOnline={apiOnline}
              isMockMode={mockMode}
              activeCostRatio={costRatio}
              onSyncEventId={setSelectedEventId}
              onAuditRecorded={handleAuditRecorded}
              onReplayRevealed={handleReplayRevealed}
            />
          </div>,
          `dashboard-event-${selectedEventId}`
        )}
      />

      <Route
        path="/dashboard/stability"
        element={renderDashboardShell(
          <div>
            <EventSelectorRibbon
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              onSelectEvent={setSelectedEventId}
            />
            <StabilityLabView
              detail={detail}
              evaluationReport={evaluationReport}
              loading={loadingDetail}
              apiOnline={apiOnline}
              isMockMode={mockMode}
              activeCostRatio={costRatio}
            />
          </div>,
          "dashboard-stability"
        )}
      />

      <Route
        path="/dashboard/tradeoff"
        element={renderDashboardShell(
          <div>
            <EventSelectorRibbon
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              onSelectEvent={setSelectedEventId}
            />
            <TradeoffSlider
              activeCostRatio={costRatio}
              defaultCostRatio={health.default_cost_ratio}
              onCostRatioChange={setCostRatio}
              selectedEvent={selectedSummary}
              evaluationReport={evaluationReport}
              loadingEvaluation={loadingEvaluation}
              showingIllustrative={mockMode || !apiOnline}
              onRunEvaluation={() => void runEvaluationFetch()}
            />
          </div>,
          "dashboard-tradeoff"
        )}
      />

      <Route
        path="/dashboard/evaluation"
        element={renderDashboardShell(
          <EvaluationView
            report={evaluationReport}
            loading={loadingEvaluation}
            error={evaluationError}
            activeCostRatio={costRatio}
            showingIllustrative={mockMode || !apiOnline}
            onRunEvaluation={() => void runEvaluationFetch()}
          />,
          "dashboard-evaluation"
        )}
      />

      <Route
        path="/dashboard/replay"
        element={<ReplayShellRoute
          detail={detail}
          loading={loadingDetail}
          apiOnline={apiOnline}
          isMockMode={mockMode}
          onReplayRevealed={handleReplayRevealed}
          renderShell={(node) => renderDashboardShell(node, "dashboard-replay")}
        />}
      />

      <Route
        path="/dashboard/audit"
        element={renderDashboardShell(
          <AuditLogView
            entries={auditEntries}
            loading={loadingAudit}
            onRefresh={() => void refreshAuditLogs()}
            onInspectEvent={(eventId) => {
              setSelectedEventId(eventId);
              navigate(`/dashboard/events/${encodeURIComponent(eventId)}`);
            }}
            detail={detail}
            evaluationReport={evaluationReport}
            activeCostRatio={costRatio}
            onCostRatioChange={setCostRatio}
            apiOnline={apiOnline}
            isMockMode={mockMode}
            onRunEvaluation={() => void runEvaluationFetch()}
          />,
          "dashboard-audit"
        )}
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
