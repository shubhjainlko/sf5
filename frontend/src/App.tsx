import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, Route, Routes, useLocation, useMatch, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  isMockModeEnabled,
  fetchEventDetail,
  submitAuditAction,
} from "./api/client";
import { formatApiErrorMessage } from "./api/errors";
import { useAuditLogsQuery, useBackendHealthQuery, useEvaluationQuery, useEventDetailQuery, useEventsQuery, useHealthQuery } from "./api/queries";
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
import { CsvForecastPanel } from "./components/analytics/ForecastPanel";
import { TradeoffSlider } from "./components/analytics/TradeoffSlider";
import { useLiteMode } from "./context/LiteModeContext";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { PAGE_TRANSITION } from "./motion";
import {
  MOCK_CURATED_DEMOS,
  MOCK_EVALUATION,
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
import { LoginView, readStoredCallsign } from "./views/LoginView";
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

export function App() {
  const navigate = useNavigate();
  const { pathname, search: routeSearch } = useLocation();
  const eventRouteId = useMatch("/dashboard/events/:id")?.params.id;
  const onDashboard = pathname.startsWith("/dashboard");
  const needsEvaluation = ["/dashboard/evaluation", "/dashboard/tradeoff", "/dashboard/stability", "/dashboard/audit"].includes(pathname);
  const needsDetail = (pathname === "/dashboard/audit" && new URLSearchParams(routeSearch).get("tab") === "cdms") || eventRouteId !== undefined ||
    ["/dashboard", "/dashboard/events", "/dashboard/stability", "/dashboard/tradeoff"].includes(pathname);
  const mockMode = isMockModeEnabled();
  const { motionReduced } = useLiteMode();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedId, setSelectedEventId] = useState(mockMode ? MOCK_CURATED_DEMOS.rising_risk_event_id ?? "EVT-00042" : "11953");
  const selectedEventId = eventRouteId ?? selectedId;
  const [filter, setFilter] = useState<EventQueueFilter>("all");
  const [search, setSearch] = useState("");
  const [queueSearch, setQueueSearch] = useState("");
  const [costRatio, setCostRatio] = useState(mockMode ? 25 : 20);

  useEffect(() => {
    const timer = window.setTimeout(() => setQueueSearch(search.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditToast, setAuditToast] = useState<AuditToastData | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const [deferredEventIds, setDeferredEventIds] = useState<Set<string>>(
    () => new Set(Object.keys(readDeferredEvents()))
  );

  const backendHealth = useBackendHealthQuery();
  const apiOnline = backendHealth.isSuccess;
  const healthQuery = useHealthQuery(apiOnline ? backendHealth.data : undefined);
  const health: HealthResponse = mockMode ? MOCK_HEALTH : {
    status: apiOnline ? backendHealth.data.status : backendHealth.isError ? "offline" : "checking",
    model_loaded: apiOnline && backendHealth.data.model_status === "ready",
    database_backend: apiOnline && backendHealth.data.audit_status === "ready" ? "sqlite (decisions.sqlite)" : "Unavailable",
    cutoff_hours: 48,
    decision_threshold: healthQuery.data?.decision_threshold ?? 0.2093,
    default_cost_ratio: 20,
    cost_ratio_thresholds: healthQuery.data?.cost_ratio_thresholds ?? {},
    dataset_source: apiOnline ? healthQuery.data?.dataset_source ?? "Loading..." : "Unavailable",
    is_synthetic: false,
    metrics: apiOnline ? healthQuery.data?.metrics ?? {} : {},
  };
  const leadtimeValue = health.metrics.leadtime_headline;
  const leadtimeHeadline = typeof leadtimeValue === "string" ? leadtimeValue : null;

  const evaluationQuery = useEvaluationQuery(needsEvaluation);
  const evaluationReport: EvaluationReportResponse | null = evaluationQuery.data ?? (mockMode ? MOCK_EVALUATION : null);
  const loadingEvaluation = evaluationQuery.isFetching;
  const evaluationError = evaluationQuery.error ? formatApiErrorMessage(evaluationQuery.error) : null;
  const runEvaluationFetch = evaluationQuery.refetch;

  const queue = useEventsQuery({
    filter, search: queueSearch, limit: 80, costRatio,
    enabled: onDashboard && (apiOnline || mockMode) && !pathname.endsWith("/settings"),
  });
  const queueEvents: EventSummary[] = queue.data?.events ?? [];
  const totalEvents = queue.data?.total ?? 0;
  const manoeuvreCount = queue.data?.manoeuvre_count ?? 0;
  const flaggedCount = queue.data?.flagged_count ?? 0;
  const curatedDemos: CuratedDemos = queue.data?.curated_demos ?? (mockMode ? MOCK_CURATED_DEMOS : {
    low_risk_event_id: null, rising_risk_event_id: null, fragile_event_id: null,
  });
  const queueError = queue.error ? formatApiErrorMessage(queue.error) : null;

  const detailQuery = useEventDetailQuery(
    needsDetail && (apiOnline || mockMode) ? selectedEventId : null,
    pathname === "/dashboard/tradeoff" ? costRatio : undefined,
  );
  const detail: EventDetailResponse | null = needsDetail ? detailQuery.data ?? null : null;
  const events = useMemo(() => detail
    ? queueEvents.map((row) => row.event_id === detail.summary.event_id ? { ...row, ...detail.summary } : row)
    : queueEvents, [queueEvents, detail]);
  const loadingDetail = detailQuery.isFetching;
  const detailError = detailQuery.error ? formatApiErrorMessage(detailQuery.error) : null;

  useEffect(() => {
    if (eventRouteId) setSelectedEventId(eventRouteId);
  }, [eventRouteId]);

  const auditQuery = useAuditLogsQuery(100, pathname === "/dashboard/audit");
  const auditError = auditQuery.error ? formatApiErrorMessage(auditQuery.error) : null;

  useEffect(() => {
    setLoadingAudit(auditQuery.isFetching);
    if (auditQuery.data) setAuditEntries(auditQuery.data.entries);
  }, [auditQuery.data, auditQuery.isFetching]);

  const refreshAuditLogs = useCallback(async () => {
    await auditQuery.refetch();
  }, [auditQuery.refetch]);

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
      const candidates = await Promise.all(eventIds.map((id) => fetchEventDetail(id)));
      if (candidates.some((item) => item.summary.decision !== "SAFE" || item.stability.status !== "FIRM")) {
        throw new Error("Batch review requires a verified safe and firm advisory for every selected event.");
      }
      const recorded: AuditLogEntry[] = [];
      for (const id of eventIds) {
        const entry = await submitAuditAction({
          event_id: id,
          action: "APPROVE",
          operator_note: `[${readStoredCallsign()}] ${rationale}`,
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
    []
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
      (detail?.summary.event_id === selectedEventId ? detail.summary : null) ??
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
                {health.status === "offline" && (
                  <p role="alert" className="mb-3 text-sm text-secondary">{formatApiErrorMessage(backendHealth.error)}</p>
                )}
                {queueError && ["/dashboard", "/dashboard/events"].includes(pathname) && (
                  <p role="alert" className="mb-3 text-sm text-secondary">{queueError}</p>
                )}
                {auditError && pathname === "/dashboard/audit" && (
                  <p role="alert" className="mb-3 text-sm text-secondary">{auditError}</p>
                )}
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
          />,
          "dashboard-home"
        )}
      />

      <Route
        path="/dashboard/events"
        element={renderDashboardShell(
          <div className="grid gap-5 lg:grid-cols-12">
            {!mockMode && apiOnline && <div className="lg:col-span-12"><CsvForecastPanel /></div>}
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
                error={detailError}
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
            <EventDetail
              detail={detail}
              loading={loadingDetail}
              error={detailError}
              apiOnline={apiOnline}
              isMockMode={mockMode}
              activeCostRatio={costRatio}
              onAuditRecorded={handleAuditRecorded}
              onDeferred={(rec) => handleDeferredToast(rec.event_id)}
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
              error={detailError}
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
              showingIllustrative={mockMode}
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
              showingIllustrative={mockMode}
              onRunEvaluation={() => void runEvaluationFetch()}
              onCostRatioChange={setCostRatio}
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
          loading={loadingDetail}
          apiOnline={apiOnline}
          isMockMode={mockMode}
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
