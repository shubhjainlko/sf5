import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  fetchAuditLogs,
  fetchDashboardLeadTimeHeadline,
  fetchEvaluation,
  fetchEventDetail,
  fetchEvents,
  fetchHealth,
  isMockModeEnabled,
  submitAuditAction,
} from "./api/client";
import { formatApiErrorMessage } from "./api/errors";
import { useAuditLogsQuery, useBackendHealthQuery, useEvaluationQuery, useHealthQuery } from "./api/queries";
import { readDeferredEvents } from "./utils/audit";
import { AppSidebar } from "./components/layout/AppSidebar";
import { TopBar } from "./components/layout/TopBar";
import { GlobalSearchModal } from "./components/layout/GlobalSearchModal";
import { ShortcutHelpModal } from "./components/layout/ShortcutHelpModal";
import { ContextBreadcrumb } from "./components/layout/ContextBreadcrumb";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { AuditToast, type AuditToastData } from "./components/layout/AuditToast";
import { EventTimeline } from "./components/analytics/EventTimeline";
import { EventDetail } from "./components/analytics/EventDetail";
import { TradeoffSlider } from "./components/analytics/TradeoffSlider";
import { useLiteMode } from "./context/LiteModeContext";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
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
import { LandingPage } from "./pages/LandingPage";
import { LoginView } from "./views/LoginView";
import { MissionControlView } from "./views/MissionControlView";
import { MissionReplayView } from "./views/MissionReplayView";
import { StabilityLabView } from "./views/StabilityLabView";
import { EvaluationView } from "./views/EvaluationView";
import { PoliciesView } from "./views/PoliciesView";
import { WorkloadView } from "./views/WorkloadView";
import { SelectiveView } from "./views/SelectiveView";
import { LeadTimeView } from "./views/LeadTimeView";
import { AuditLogView } from "./views/AuditLogView";
import { SettingsView } from "./views/SettingsView";

function ReplayShellRoute({
  detail,
  curatedDemos,
  loading,
  apiOnline,
  isMockMode,
  onSelectEvent,
  onReplayRevealed,
  renderShell,
}: {
  detail: EventDetailResponse | null;
  curatedDemos: CuratedDemos;
  loading: boolean;
  apiOnline: boolean;
  isMockMode: boolean;
  onSelectEvent: (eventId: string) => void;
  onReplayRevealed: (eventId: string, finalRisk: number, modelVersion: string) => void;
  renderShell: (node: React.ReactNode) => React.ReactNode;
}) {
  const [searchParams] = useSearchParams();
  const isRecording = searchParams.get("record") === "1";
  const view = (
    <MissionReplayView
      detail={detail}
      curatedDemos={curatedDemos}
      loading={loading}
      apiOnline={apiOnline}
      isMockMode={isMockMode}
      onSelectEvent={onSelectEvent}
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
  onDeferred,
  onReplayRevealed,
}: {
  detail: EventDetailResponse | null;
  loading: boolean;
  apiOnline: boolean;
  isMockMode: boolean;
  activeCostRatio: number;
  onSyncEventId: (eventId: string) => void;
  onAuditRecorded: (entry: AuditLogEntry) => void;
  onDeferred?: (eventId: string) => void;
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
      onDeferred={(rec) => onDeferred?.(rec.event_id)}
      onReplayRevealed={onReplayRevealed}
    />
  );
}

export function App() {
  const navigate = useNavigate();
  const mockMode = isMockModeEnabled();
  const { motionReduced } = useLiteMode();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [health, setHealth] = useState<HealthResponse>(MOCK_HEALTH);
  const [apiOnline, setApiOnline] = useState(false);

  const [events, setEvents] = useState<EventSummary[]>(mockMode ? MOCK_EVENT_SUMMARIES : []);
  const [totalEvents, setTotalEvents] = useState(mockMode ? MOCK_EVENT_SUMMARIES.length : 0);
  const [manoeuvreCount, setManoeuvreCount] = useState(
    mockMode ? MOCK_EVENT_SUMMARIES.filter((e) => e.decision === "MANOEUVRE").length : 0
  );
  const [flaggedCount, setFlaggedCount] = useState(
    mockMode ? MOCK_EVENT_SUMMARIES.filter((e) => e.stability_status !== "FIRM").length : 0
  );
  const [curatedDemos, setCuratedDemos] = useState<CuratedDemos>(
    mockMode
      ? MOCK_CURATED_DEMOS
      : { low_risk_event_id: null, rising_risk_event_id: null, fragile_event_id: null }
  );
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
  const [leadtimeHeadline, setLeadtimeHeadline] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const [deferredEventIds, setDeferredEventIds] = useState<Set<string>>(
    () => new Set(Object.keys(readDeferredEvents()))
  );

  const backendHealthQuery = useBackendHealthQuery();
  const healthQuery = useHealthQuery(backendHealthQuery.data);
  const evaluationQuery = useEvaluationQuery(!mockMode);
  const auditQuery = useAuditLogsQuery(100);

  // Sync React Query health state into shell state
  useEffect(() => {
    if (mockMode) {
      setApiOnline(false);
      setHealth(MOCK_HEALTH);
      return;
    }
    if (healthQuery.data) {
      setHealth(healthQuery.data);
      setApiOnline(true);
      setCostRatio((prev) => (prev === 20 ? Math.round(healthQuery.data.default_cost_ratio || 20) : prev));
    } else if (healthQuery.error) {
      setApiOnline(false);
    }
  }, [mockMode, healthQuery.data, healthQuery.error]);

  // Sync React Query evaluation report cleanly (preserving explicit loading & error visibility)
  useEffect(() => {
    setLoadingEvaluation(evaluationQuery.isLoading || evaluationQuery.isFetching);
    if (mockMode) {
      setEvaluationReport(MOCK_EVALUATION);
      setEvaluationError(null);
      return;
    }
    if (evaluationQuery.data) {
      setEvaluationReport(evaluationQuery.data);
      setEvaluationError(null);
    } else if (evaluationQuery.error) {
      setEvaluationError(formatApiErrorMessage(evaluationQuery.error, "Failed to load evaluation report."));
    }
  }, [
    mockMode,
    evaluationQuery.data,
    evaluationQuery.error,
    evaluationQuery.isLoading,
    evaluationQuery.isFetching,
  ]);

  useEffect(() => {
    setLoadingAudit(auditQuery.isLoading || auditQuery.isFetching);
    if (auditQuery.data) {
      setAuditEntries(auditQuery.data.entries);
    }
  }, [auditQuery.data, auditQuery.isLoading, auditQuery.isFetching]);

  useEffect(() => {
    if (mockMode) {
      setLeadtimeHeadline(null);
      return;
    }
    let cancelled = false;
    void fetchDashboardLeadTimeHeadline().then((headline) => {
      if (!cancelled) {
        setLeadtimeHeadline(headline);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mockMode]);

  // Legacy health boot fallback when directly testing fetchHealth
  useEffect(() => {
    if (mockMode || healthQuery.data) return;
    let cancelled = false;
    fetchHealth()
      .then((h) => {
        if (!cancelled) {
          setHealth(h);
          setApiOnline(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApiOnline(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mockMode, healthQuery.data]);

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
      const res = await fetchAuditLogs(100);
      setAuditEntries(res.entries);
    } catch {
      // Preserve locally appended entries cleanly when offline
    } finally {
      setLoadingAudit(false);
    }
  }, [mockMode]);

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
        formatApiErrorMessage(err, "Failed to load evaluation report from backend.")
      );
    } finally {
      setLoadingEvaluation(false);
    }
  }, [mockMode]);

  const handleAuditRecorded = useCallback((entry: AuditLogEntry) => {
    setAuditEntries((prev) => [entry, ...prev.filter((existing) => existing.id !== entry.id)]);
    setDeferredEventIds((prev) => {
      if (!prev.has(entry.event_id)) return prev;
      const next = new Set(prev);
      next.delete(entry.event_id);
      return next;
    });
    setAuditToast({
      id: Date.now(),
      title: entry.action === "APPROVE" ? "Decision Approved" : "Decision Overridden",
      eventId: entry.event_id,
      subtitle: `${entry.final_decision} logged · ${entry.model_version}`,
      tone: entry.action === "APPROVE" ? "teal" : "amber",
    });
  }, []);

  const handleDeferredToast = useCallback((eventId: string) => {
    setDeferredEventIds((prev) => new Set(prev).add(eventId));
    setAuditToast({
      id: Date.now(),
      title: "Event Deferred",
      eventId,
      subtitle: "Marked in local triage queue for follow-up review.",
      tone: "amber",
    });
  }, []);

  const handleBulkApproveSafe = useCallback(
    async (eventIds: string[], rationale: string) => {
      const recorded: AuditLogEntry[] = [];
      for (const id of eventIds) {
        const entry = await submitAuditAction({
          event_id: id,
          action: "APPROVE",
          cost_ratio: costRatio,
          operator_note: rationale,
        });
        recorded.push(entry);
      }
      if (recorded.length > 0) {
        setAuditEntries((prev) => [
          ...recorded.reverse(),
          ...prev.filter((existing) => !recorded.some((r) => r.id === existing.id)),
        ]);
        const latest = recorded[recorded.length - 1];
        setAuditToast({
          id: Date.now(),
          title: `Batch Approved ${recorded.length} SAFE + FIRM Event(s)`,
          eventId: recorded.map((r) => r.event_id).slice(0, 3).join(", "),
          subtitle: `${latest?.model_version ?? "calibrated"} · audited rationale stored`,
          tone: "teal",
        });
      }
    },
    [costRatio]
  );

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

  const stepQueueSelection = useCallback(
    (delta: number) => {
      if (events.length === 0) return;
      const idx = events.findIndex((ev) => ev.event_id === selectedEventId);
      const baseIdx = idx >= 0 ? idx : 0;
      const nextIdx = Math.max(0, Math.min(events.length - 1, baseIdx + delta));
      const target = events[nextIdx];
      if (target) {
        setSelectedEventId(target.event_id);
      }
    },
    [events, selectedEventId]
  );

  useKeyboardShortcuts({
    onOpenCommandPalette: () => setCommandPaletteOpen(true),
    onToggleHelp: () => setShortcutHelpOpen((prev) => !prev),
    onMoveNext: () => stepQueueSelection(1),
    onMovePrev: () => stepQueueSelection(-1),
    onFocusApprove: () => {
      const btn = document.querySelector<HTMLButtonElement>('[data-testid="approve-btn"]');
      btn?.focus();
    },
    onFocusOverride: () => {
      const btn = document.querySelector<HTMLButtonElement>('[data-testid="override-btn"]');
      btn?.focus();
    },
    onCloseModals: () => {
      setCommandPaletteOpen(false);
      setShortcutHelpOpen(false);
    },
  });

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
          manoeuvreCount={manoeuvreCount}
          flaggedCount={flaggedCount}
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
            apiOnline={apiOnline}
            useMock={mockMode}
            health={health}
            totalEvents={totalEvents}
            searchQuery={search}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
            onOpenShortcutHelp={() => setShortcutHelpOpen(true)}
            onPolicySelected={(_policyId, defaultRatio) => {
              setCostRatio(defaultRatio);
            }}
          />

          <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 pb-20 sm:p-6 md:pb-6">
            <ErrorBoundary resetKey={pageKey}>
              <motion.div
                key={pageKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={motionReduced ? { duration: 0.12 } : PAGE_TRANSITION}
              >
                {child}
              </motion.div>
            </ErrorBoundary>
          </main>

          <footer className="border-t border-subtle bg-surface/65 px-4 pb-20 pt-3 text-xs text-secondary sm:px-6 md:pb-3">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
              <span>
                Recommendation only. An operator approves every action. Final-CDM risk is a modeled
                proxy trained on ESA Kelvins data.
              </span>
              <span className="text-xs font-medium text-secondary">
                Neural Knights · StarForge SW-5
              </span>
            </div>
          </footer>
        </div>

        <GlobalSearchModal
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          events={events}
          selectedEventId={selectedEventId}
          searchQuery={search}
          onSearchChange={setSearch}
          onSelectEvent={setSelectedEventId}
        />

        <ShortcutHelpModal
          open={shortcutHelpOpen}
          onClose={() => setShortcutHelpOpen(false)}
        />

        <AuditToast toast={auditToast} onDismiss={() => setAuditToast(null)} />
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/"
        element={
          <LandingPage
            evaluation={evaluationReport}
            health={health}
            totalEvents={totalEvents}
            leadtimeHeadline={leadtimeHeadline}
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
          <div>
            <ContextBreadcrumb
              sectionGroup="Monitor"
              pageLabel="Mission Control"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
            />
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
              deferredEventIds={deferredEventIds}
              onSelectEvent={setSelectedEventId}
              onFilterChange={setFilter}
              onSearchChange={setSearch}
              onBulkApproveSafe={handleBulkApproveSafe}
            />
          </div>,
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
                deferredEventIds={deferredEventIds}
                onSelect={setSelectedEventId}
                onFilterChange={setFilter}
                onSearchChange={setSearch}
                onBulkApproveSafe={handleBulkApproveSafe}
                navigateOnSelect
                title="Event Queue"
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
                onDeferred={(rec) => handleDeferredToast(rec.event_id)}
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
            <ContextBreadcrumb
              sectionGroup="Analyze"
              pageLabel="Collision Center"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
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
              onDeferred={handleDeferredToast}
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
            <ContextBreadcrumb
              sectionGroup="Analyze"
              pageLabel="Stability Lab"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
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
            <ContextBreadcrumb
              sectionGroup="Analyze"
              pageLabel="Trade-off"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
            />
            <TradeoffSlider
              activeCostRatio={costRatio}
              defaultCostRatio={health.default_cost_ratio}
              onCostRatioChange={setCostRatio}
              selectedEvent={selectedSummary}
              evaluationReport={evaluationReport}
              loadingEvaluation={loadingEvaluation}
              evaluationError={evaluationError}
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
          <div>
            <ContextBreadcrumb
              sectionGroup="Analyze"
              pageLabel="Evaluation"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
              showEventContext={false}
            />
            <EvaluationView
              report={evaluationReport}
              loading={loadingEvaluation}
              error={evaluationError}
              activeCostRatio={costRatio}
              showingIllustrative={mockMode || !apiOnline}
              onRunEvaluation={() => void runEvaluationFetch()}
              onCostRatioChange={setCostRatio}
              onInspectMissedEvents={() => {
                setFilter("manoeuvre");
                navigate("/dashboard");
              }}
            />
          </div>,
          "dashboard-evaluation"
        )}
      />

      <Route
        path="/dashboard/policies"
        element={renderDashboardShell(
          <div>
            <ContextBreadcrumb
              sectionGroup="Analyze"
              pageLabel="Policies"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
              showEventContext={false}
            />
            <PoliciesView
              activeCostRatio={costRatio}
              apiOnline={apiOnline}
              isMockMode={mockMode}
            />
          </div>,
          "dashboard-policies"
        )}
      />

      <Route
        path="/dashboard/workload"
        element={renderDashboardShell(
          <div>
            <ContextBreadcrumb
              sectionGroup="Analyze"
              pageLabel="Workload"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
              showEventContext={false}
            />
            <WorkloadView apiOnline={apiOnline} isMockMode={mockMode} />
          </div>,
          "dashboard-workload"
        )}
      />

      <Route
        path="/dashboard/selective"
        element={renderDashboardShell(
          <div>
            <ContextBreadcrumb
              sectionGroup="Analyze"
              pageLabel="Selective"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
              showEventContext={false}
            />
            <SelectiveView apiOnline={apiOnline} isMockMode={mockMode} />
          </div>,
          "dashboard-selective"
        )}
      />

      <Route
        path="/dashboard/leadtime"
        element={renderDashboardShell(
          <div>
            <ContextBreadcrumb
              sectionGroup="Analyze"
              pageLabel="Lead Time"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
              showEventContext={false}
            />
            <LeadTimeView apiOnline={apiOnline} isMockMode={mockMode} />
          </div>,
          "dashboard-leadtime"
        )}
      />

      <Route
        path="/dashboard/replay"
        element={<ReplayShellRoute
          detail={detail}
          curatedDemos={curatedDemos}
          loading={loadingDetail}
          apiOnline={apiOnline}
          isMockMode={mockMode}
          onSelectEvent={setSelectedEventId}
          onReplayRevealed={handleReplayRevealed}
          renderShell={(node) =>
            renderDashboardShell(
              <div>
                <ContextBreadcrumb
                  sectionGroup="Analyze"
                  pageLabel="Mission Replay"
                  events={events}
                  curatedDemos={curatedDemos}
                  selectedEventId={selectedEventId}
                  selectedSummary={selectedSummary}
                  onSelectEvent={setSelectedEventId}
                />
                {node}
              </div>,
              "dashboard-replay"
            )
          }
        />}
      />

      <Route
        path="/dashboard/audit"
        element={renderDashboardShell(
          <div>
            <ContextBreadcrumb
              sectionGroup="Govern"
              pageLabel="Audit Log"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
              showEventContext={false}
            />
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
            />
          </div>,
          "dashboard-audit"
        )}
      />

      <Route
        path="/dashboard/settings"
        element={renderDashboardShell(
          <div>
            <ContextBreadcrumb
              sectionGroup="Govern"
              pageLabel="Settings & Developer"
              events={events}
              curatedDemos={curatedDemos}
              selectedEventId={selectedEventId}
              selectedSummary={selectedSummary}
              onSelectEvent={setSelectedEventId}
              showEventContext={false}
            />
            <SettingsView
              activeCostRatio={costRatio}
              onCostRatioChange={setCostRatio}
            />
          </div>,
          "dashboard-settings"
        )}
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
