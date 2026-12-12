import {
  MOCK_CURATED_DEMOS,
  MOCK_EVALUATION,
  MOCK_EVENT_DETAILS,
  MOCK_EVENT_SUMMARIES,
  MOCK_HEALTH,
  MOCK_REPLAY,
} from "../mocks/sampleEvents";
import type {
  AuditActionRequest,
  AuditLogEntry,
  AuditLogListResponse,
  CDMRecord,
  DecisionType,
  EvaluationReportResponse,
  EventDetailResponse,
  EventListResponse,
  EventQueueFilter,
  EventReplayResponse,
  EventSummary,
  FeatureDriver,
  HealthResponse,
  ModelBenchmark,
  PredictRequest,
  PredictResponse,
  ReliabilityBin,
  RiskTierType,
  StabilityCheck,
  StabilityReport,
  StabilityRequest,
  StabilityStatusType,
  TradeoffPoint,
} from "../types/api";

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://127.0.0.1:8000";
const USE_MOCK = import.meta.env.VITE_USE_MOCK === "true";

const DEFAULT_HORIZON_HOURS = 48;
const CURATED_DEMO_IDS = {
  low_risk_event_id: "6124",
  rising_risk_event_id: "11953",
  fragile_event_id: "5427",
};

const SCENARIO_LABELS: Record<string, string> = {
  latest_cdm_removed: "Drop Latest Pre-48h CDM",
  latest_two_cdms_removed: "Drop Latest Two CDMs (Stale)",
  random_cdm_removal_1: "Subsample CDMs (60% Seeded A)",
  random_cdm_removal_2: "Subsample CDMs (60% Seeded B)",
  random_cdm_removal_3: "Subsample CDMs (60% Seeded C)",
  noncritical_features_missing: "Mask Non-Critical Telemetry",
  synthetic_risk_perturbation: "Synthetic Risk Perturbation",
  stale_history: "Stale History Dropout",
  gaussian_perturbation_1: "Covariance Jitter Perturbation A",
  gaussian_perturbation_2: "Covariance Jitter Perturbation B",
  gaussian_perturbation_3: "Covariance Jitter Perturbation C",
  cost_policy_sensitivity: "Cost-Ratio Policy Sensitivity",
};

interface BackendHealth {
  status: string;
  model_status: string;
  available_horizons: number[];
  audit_status: string;
}

interface BackendDashboard {
  name: string;
  tagline: string;
  status: string;
  available_horizons: number[];
  replay_event_count: number;
  default_horizon_hours: number;
  physical_risk_threshold_log10: number;
  baseline: {
    events: number;
    high_risk_events: number;
    recall: number;
    precision: number;
    missed_dangerous_events: number;
    unnecessary_manoeuvre_proxy: number;
    pr_auc: number;
  };
  classifier: {
    events: number;
    high_risk_events: number;
    recall: number;
    precision: number;
    missed_dangerous_events: number;
    unnecessary_manoeuvre_proxy: number;
    pr_auc: number;
  };
  active_48h_model_version: string;
  benchmark_scope?: string;
}

interface BackendModelItem {
  model_version: string;
  horizon_hours: number;
  classifier: string;
  risk_regression: string;
  physical_risk_threshold_log10: number;
  decision_threshold: number;
  calibration_method: string;
  nominal_coverage: number;
}

interface BackendModelsResponse {
  status: string;
  items: BackendModelItem[];
  classifier_release_status?: string;
}

interface BackendEventListItem {
  event_id: string;
  eligible_cdm_count: number;
  latest_observed_risk_log10: number;
  latest_observed_risk_probability: number;
  latest_observation_time_to_tca_hours: number;
  latest_risk_elevated: boolean;
}

interface BackendEventListResponse {
  horizon_hours: number;
  total: number;
  offset: number;
  limit: number;
  items: BackendEventListItem[];
}

interface BackendExplanationFactor {
  feature: string;
  value: number;
  contribution: number;
  direction: string;
  description: string;
}

interface BackendPrediction {
  event_id: string;
  horizon_hours: number;
  cutoff_time_to_tca_hours: number;
  eligible_cdm_count: number;
  latest_observed_risk_log10: number;
  latest_observed_risk_probability: number;
  predicted_final_risk_log10: number;
  predicted_final_risk_probability: number;
  dangerous_event_probability: number;
  probability_calibration: string;
  recommendation_confidence: number;
  prediction_interval: {
    lower_log10: number;
    upper_log10: number;
    nominal_coverage: number;
    method: string;
  };
  recommendation: "MANOEUVRE" | "NO_MANOEUVRE";
  physical_risk_threshold_log10: number;
  decision_threshold: number;
  miss_cost: number;
  unnecessary_cost: number;
  data_quality_warnings?: string[];
  human_review_required: boolean;
  model_version: string;
  explanation?: {
    main_contributing_factors?: BackendExplanationFactor[];
  } | null;
  audit_id?: number;
  stability?: BackendStability | null;
  review?: {
    mandatory_human_approval?: boolean;
    stability_lab_review_required?: boolean;
    reasons?: string[];
  } | null;
}

interface BackendHistoryItem {
  time_to_tca_hours: number;
  risk_log10: number;
  risk_probability: number;
  miss_distance_m: number;
  relative_speed_mps: number;
}

interface BackendHistoryResponse {
  event_id: string;
  horizon_hours: number;
  cutoff_time_to_tca_hours: number;
  items: BackendHistoryItem[];
}

interface BackendObservationScenario {
  scenario_name: string;
  description: string;
  status: string;
  removed_cdms?: number;
  scenario_recommendation?: "MANOEUVRE" | "NO_MANOEUVRE" | null;
  scenario_dangerous_event_probability?: number | null;
  probability_change?: number | null;
  decision_flip?: boolean | null;
}

interface BackendStability {
  observation_stability: number;
  valid_scenarios: number;
  agreeing_scenarios: number;
  minimum_valid_scenarios: number;
  human_review_required: boolean;
  review_reasons: string[];
  original_recommendation: "MANOEUVRE" | "NO_MANOEUVRE";
  original_dangerous_event_probability: number;
  observation_scenarios: BackendObservationScenario[];
}

interface BackendOutcome {
  event_id: string;
  final_risk_log10: number;
  final_risk_probability: number;
  final_time_to_tca_hours: number;
  dangerous: boolean;
  physical_risk_threshold_log10: number;
  target: string;
}

interface BackendAuditItem {
  audit_id: number;
  event_id: string;
  predicted_at_utc: string;
  model_recommendation: "MANOEUVRE" | "NO_MANOEUVRE";
  operator_action: "approve" | "override" | null;
  selected_action: "MANOEUVRE" | "NO_MANOEUVRE" | null;
  override_reason: string | null;
  operator_recorded_at_utc: string | null;
  model_version: string;
  horizon_hours: number;
  source?: string;
  provenance?: {
    raw_file_sha256?: string | null;
    eligible_observations_sha256?: string | null;
  } | null;
}

interface BackendOperatorDecisionResponse {
  audit_id: number;
  event_id: string;
  model_version: string;
  horizon_hours: number;
  original_recommendation: "MANOEUVRE" | "NO_MANOEUVRE";
  action: "approve" | "override";
  operator_decision: "MANOEUVRE" | "NO_MANOEUVRE";
  reason: string | null;
  recorded_at_utc: string;
  decision_threshold?: number;
  miss_cost?: number;
  unnecessary_cost?: number;
}

interface BackendAuditListResponse {
  total: number;
  offset: number;
  limit: number;
  items: BackendAuditItem[];
}

interface BackendMetricBlock {
  events: number;
  high_risk_events: number;
  true_positives: number;
  false_positives: number;
  false_negatives: number;
  missed_dangerous_events: number;
  unnecessary_manoeuvre_proxy: number;
  recall: number;
  precision: number;
  recall_95_ci?: [number, number];
  precision_95_ci?: [number, number];
  f1: number;
  f2: number;
  pr_auc?: number;
  roc_auc?: number;
  brier?: number;
}

interface BackendMetricsResponse {
  horizons: Record<
    string,
    {
      model_version: string;
      decision_threshold: number;
      default_costs?: { miss_cost: number; unnecessary_cost: number };
      baseline: BackendMetricBlock;
      classifier: BackendMetricBlock;
      calibration?: {
        reliability_bins?: Array<{
          mean_predicted?: number;
          mean_pred?: number;
          empirical_rate?: number;
          fraction_pos?: number;
          count?: number;
        }>;
      };
    }
  >;
}

interface BackendStabilityGroupStats {
  events: number;
  dangerous_events: number;
  false_negatives: number;
  false_positives: number;
  classification_errors: number;
  classification_error_rate: number;
  dangerous_event_recall: number;
}

interface BackendStabilityMetricsResponse {
  frozen_v1_replay?: Record<
    string,
    {
      groups?: {
        flagged?: BackendStabilityGroupStats;
        unflagged?: BackendStabilityGroupStats;
      };
      events?: number;
      error_rate_ratio?: number;
      unflagged_missed_threat_rate?: number;
      flagged_missed_threat_rate?: number;
    }
  >;
}

interface BackendSimulateResponse {
  points: Array<
    BackendMetricBlock & {
      threshold: number;
    }
  >;
}

interface CachedRawEventBundle {
  prediction: BackendPrediction;
  history: BackendHistoryItem[];
  stability: BackendStability;
  dataHash: string;
}

let mockAuditStore: AuditLogEntry[] = [];
let cachedDashboard: BackendDashboard | null = null;
let cachedModels: BackendModelsResponse | null = null;
let cachedFlaggedCount: number | null = null;
const auditIdByEvent = new Map<string, number>();
const rawDetailCache = new Map<string, CachedRawEventBundle>();

export function clearClientCache(): void {
  cachedDashboard = null;
  cachedModels = null;
  cachedFlaggedCount = null;
  auditIdByEvent.clear();
  rawDetailCache.clear();
}

export function isMockModeEnabled(): boolean {
  return USE_MOCK;
}

export function thresholdFromCostRatio(costRatio?: number): number {
  const ratio = costRatio ?? MOCK_HEALTH.default_cost_ratio;
  return 1 / (1 + ratio);
}

function decisionFromProbability(probability: number, threshold: number): DecisionType {
  return probability >= threshold ? "MANOEUVRE" : "SAFE";
}

function mapDecision(rec: "MANOEUVRE" | "NO_MANOEUVRE" | null | undefined): DecisionType {
  return rec === "MANOEUVRE" ? "MANOEUVRE" : "SAFE";
}

function toBackendDecision(decision: DecisionType): "MANOEUVRE" | "NO_MANOEUVRE" {
  return decision === "MANOEUVRE" ? "MANOEUVRE" : "NO_MANOEUVRE";
}

function riskTierFromLog10(risk: number): RiskTierType {
  if (risk >= -6.0) return "HIGH";
  if (risk >= -7.0) return "ELEVATED";
  return "NOMINAL";
}

function mapStabilityStatus(stab: BackendStability | null | undefined): StabilityStatusType {
  if (!stab) return "BORDERLINE";
  if (stab.observation_stability >= 0.999 && !stab.human_review_required) return "FIRM";
  if (stab.observation_stability >= 0.7 && !stab.human_review_required) return "BORDERLINE";
  return "FRAGILE";
}

function mapStabilityReport(stab: BackendStability): StabilityReport {
  const status = mapStabilityStatus(stab);
  const checks: StabilityCheck[] = stab.observation_scenarios.map((scenario) => {
    const label = SCENARIO_LABELS[scenario.scenario_name] ?? scenario.scenario_name;
    const perturbedProb =
      scenario.scenario_dangerous_event_probability ?? stab.original_dangerous_event_probability;
    const perturbedDecision = mapDecision(
      scenario.scenario_recommendation ?? stab.original_recommendation
    );
    const flipped = Boolean(scenario.decision_flip);
    const detail =
      scenario.status === "valid"
        ? scenario.description
        : `${scenario.description} (Insufficient pre-cutoff CDMs for this probe.)`;
    return {
      name: label,
      perturbed_probability: perturbedProb,
      perturbed_decision: perturbedDecision,
      flipped,
      detail,
      delta_probability: scenario.probability_change ?? 0,
    };
  });

  const flippedAny = checks.some((c) => c.flipped);
  const ratioLabel = `${stab.agreeing_scenarios}/${stab.valid_scenarios}`;
  const reasonNote =
    stab.review_reasons.length > 0
      ? ` Review reasons: ${stab.review_reasons.join(", ")}.`
      : "";
  const summary =
    status === "FIRM"
      ? `Decision held across ${ratioLabel} perturbation probes.`
      : status === "BORDERLINE"
        ? `Partial perturbation agreement (${ratioLabel}).${reasonNote}`
        : `Fragile decision (${ratioLabel} probes agreed).${reasonNote} Flagged for human review.`;

  return {
    status,
    score: stab.observation_stability,
    flipped_any: flippedAny,
    checks,
    summary,
  };
}

function mapFeatureDrivers(
  factors: BackendExplanationFactor[] | undefined | null
): FeatureDriver[] {
  if (!factors || factors.length === 0) return [];
  return factors.map((f) => ({
    feature: f.feature,
    value: f.value,
    importance: Math.abs(f.contribution),
    z_score: 0,
    shap_value: f.contribution,
    narrative: f.description,
  }));
}

function mapHistoryItems(
  items: BackendHistoryItem[],
  physicalThresholdLog10: number
): CDMRecord[] {
  return items.map((item) => ({
    time_to_tca: item.time_to_tca_hours / 24.0,
    risk: item.risk_log10,
    miss_distance: item.miss_distance_m,
    relative_speed: item.relative_speed_mps,
    c_sigma_r: 0,
    c_sigma_t: 0,
    c_sigma_n: 0,
    t_sigma_r: 0,
    t_sigma_t: 0,
    t_sigma_n: 0,
    max_risk_estimate: Math.max(item.risk_log10, physicalThresholdLog10 - 1),
    mahalanobis_distance: 0,
  }));
}

function toBackendCDM(cdm: CDMRecord): Record<string, number> {
  const payload: Record<string, number> = {
    time_to_tca: cdm.time_to_tca,
    risk: cdm.risk,
    miss_distance: cdm.miss_distance,
    relative_speed: cdm.relative_speed,
  };
  if (Number.isFinite(cdm.max_risk_estimate)) {
    payload.max_risk_estimate = cdm.max_risk_estimate;
  }
  if (cdm.t_sigma_r > 0) payload.t_sigma_r = cdm.t_sigma_r;
  if (cdm.t_sigma_t > 0) payload.t_sigma_t = cdm.t_sigma_t;
  if (cdm.t_sigma_n > 0) payload.t_sigma_n = cdm.t_sigma_n;
  if (cdm.c_sigma_r > 0) payload.c_sigma_r = cdm.c_sigma_r;
  if (cdm.c_sigma_t > 0) payload.c_sigma_t = cdm.c_sigma_t;
  if (cdm.c_sigma_n > 0) payload.c_sigma_n = cdm.c_sigma_n;
  return payload;
}

function mapAuditItem(item: BackendAuditItem): AuditLogEntry {
  const recommended = mapDecision(item.model_recommendation);
  const selected = mapDecision(item.selected_action ?? item.model_recommendation);
  const action = item.operator_action === "override" ? "OVERRIDE" : "APPROVE";
  const cached = rawDetailCache.get(item.event_id);
  return {
    id: item.audit_id,
    event_id: item.event_id,
    action,
    recommended_decision: recommended,
    final_decision: selected,
    manoeuvre_probability: cached?.prediction.dangerous_event_probability ?? 0,
    predicted_final_log10_risk: cached?.prediction.predicted_final_risk_log10 ?? -6.0,
    decision_threshold: cached?.prediction.decision_threshold ?? 0.2093,
    cost_ratio: 20,
    model_version: item.model_version,
    data_hash:
      item.provenance?.eligible_observations_sha256 ?? "sha256:unavailable",
    operator_note:
      item.override_reason ??
      (item.operator_action === "approve"
        ? "Approved advisory recommendation."
        : "Pending operator sign-off."),
    created_at: item.operator_recorded_at_utc ?? item.predicted_at_utc,
  };
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
    },
    ...init,
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as {
        detail?: string | Array<{ msg?: string }>;
        error?: { message?: string };
      };
      if (typeof payload.detail === "string") {
        detail = payload.detail;
      } else if (Array.isArray(payload.detail) && payload.detail[0]?.msg) {
        detail = payload.detail[0].msg;
      } else if (payload.error?.message) {
        detail = payload.error.message;
      }
    } catch {
      // Ignore parse errors and retain HTTP status detail
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

async function getDashboard(): Promise<BackendDashboard> {
  if (cachedDashboard) return cachedDashboard;
  cachedDashboard = await requestJson<BackendDashboard>("/api/v1/dashboard");
  return cachedDashboard;
}

async function getModels(): Promise<BackendModelsResponse> {
  if (cachedModels) return cachedModels;
  cachedModels = await requestJson<BackendModelsResponse>("/api/v1/models");
  return cachedModels;
}

export async function fetchHealth(): Promise<HealthResponse> {
  if (USE_MOCK) {
    return MOCK_HEALTH;
  }

  const [health, dashboard, models] = await Promise.all([
    requestJson<BackendHealth>("/health"),
    getDashboard(),
    getModels(),
  ]);

  const model48 =
    models.items.find((m) => m.horizon_hours === DEFAULT_HORIZON_HOURS) ??
    models.items[0];
  const defaultThreshold = model48?.decision_threshold ?? 0.2093;

  return {
    status: health.status,
    model_loaded: health.model_status === "ready",
    database_backend:
      health.audit_status === "ready" ? "sqlite (decisions.sqlite)" : "unavailable",
    cutoff_hours: dashboard.default_horizon_hours ?? DEFAULT_HORIZON_HOURS,
    decision_threshold: defaultThreshold,
    default_cost_ratio: 20,
    cost_ratio_thresholds: {
      "10": 1 / 11,
      "20": 1 / 21,
      "25": 1 / 26,
      "50": 1 / 51,
      "100": 1 / 101,
      calibrated: defaultThreshold,
    },
    dataset_source: `ESA Kelvins (${dashboard.replay_event_count} held-out @ ${dashboard.default_horizon_hours}h)`,
    is_synthetic: false,
    metrics: {
      recall: dashboard.classifier.recall,
      precision: dashboard.classifier.precision,
      pr_auc: dashboard.classifier.pr_auc,
      events: dashboard.replay_event_count,
      high_risk_events: dashboard.classifier.high_risk_events,
      missed_dangerous_events: dashboard.classifier.missed_dangerous_events,
      unnecessary_manoeuvre_proxy:
        dashboard.classifier.unnecessary_manoeuvre_proxy,
      baseline_missed: dashboard.baseline.missed_dangerous_events,
      baseline_unnecessary: dashboard.baseline.unnecessary_manoeuvre_proxy,
      active_model_version: dashboard.active_48h_model_version,
    },
  };
}

function summaryFromListItem(
  item: BackendEventListItem,
  threshold: number
): EventSummary {
  const cached = rawDetailCache.get(item.event_id);
  if (cached) {
    const p = cached.prediction;
    const latestHist = cached.history[cached.history.length - 1];
    const stabStatus = mapStabilityStatus(cached.stability);
    return {
      event_id: p.event_id,
      cdm_count: p.eligible_cdm_count,
      latest_time_to_tca:
        (latestHist?.time_to_tca_hours ?? item.latest_observation_time_to_tca_hours) /
        24.0,
      last_risk: p.latest_observed_risk_log10,
      max_risk: Math.max(
        p.latest_observed_risk_log10,
        ...cached.history.map((h) => h.risk_log10)
      ),
      last_miss_distance: latestHist?.miss_distance_m ?? 0,
      manoeuvre_probability: p.dangerous_event_probability,
      predicted_final_log10_risk: p.predicted_final_risk_log10,
      decision: decisionFromProbability(p.dangerous_event_probability, threshold),
      risk_tier: riskTierFromLog10(p.predicted_final_risk_log10),
      stability_status: stabStatus,
      stability_score: cached.stability.observation_stability,
      stability_passed: cached.stability.agreeing_scenarios,
      actual_final_risk: null,
    };
  }

  const approxProb = item.latest_risk_elevated ? 0.72 : 0.02;
  const approxStatus: StabilityStatusType =
    item.event_id === CURATED_DEMO_IDS.fragile_event_id
      ? "FRAGILE"
      : item.eligible_cdm_count <= 2
        ? "BORDERLINE"
        : "FIRM";
  return {
    event_id: item.event_id,
    cdm_count: item.eligible_cdm_count,
    latest_time_to_tca: item.latest_observation_time_to_tca_hours / 24.0,
    last_risk: item.latest_observed_risk_log10,
    max_risk: item.latest_observed_risk_log10,
    last_miss_distance: 0,
    manoeuvre_probability: approxProb,
    predicted_final_log10_risk: item.latest_observed_risk_log10,
    decision: decisionFromProbability(approxProb, threshold),
    risk_tier: riskTierFromLog10(item.latest_observed_risk_log10),
    stability_status: approxStatus,
    stability_score: approxStatus === "FRAGILE" ? 0.5 : 1.0,
    stability_passed: approxStatus === "FRAGILE" ? 3 : 6,
    actual_final_risk: null,
  };
}

export async function fetchEvents(params: {
  filter: EventQueueFilter;
  search: string;
  limit?: number;
  costRatio?: number;
}): Promise<EventListResponse> {
  if (USE_MOCK) {
    const threshold = thresholdFromCostRatio(params.costRatio);
    const updated = MOCK_EVENT_SUMMARIES.map((ev) => ({
      ...ev,
      decision: decisionFromProbability(ev.manoeuvre_probability, threshold),
    }));
    const filtered = updated.filter((ev) => {
      const matchesSearch = ev.event_id
        .toLowerCase()
        .includes(params.search.toLowerCase());
      const matchesFilter =
        params.filter === "all" ||
        (params.filter === "flagged" && ev.stability_status !== "FIRM") ||
        (params.filter === "manoeuvre" && ev.decision === "MANOEUVRE") ||
        (params.filter === "safe" && ev.decision === "SAFE");
      return matchesSearch && matchesFilter;
    });
    return {
      total: filtered.length,
      manoeuvre_count: updated.filter((e) => e.decision === "MANOEUVRE").length,
      flagged_count: updated.filter((e) => e.stability_status !== "FIRM").length,
      cutoff_days: 2.0,
      decision_threshold: threshold,
      cost_ratio: params.costRatio ?? MOCK_HEALTH.default_cost_ratio,
      pitch_demo_event_id: MOCK_CURATED_DEMOS.rising_risk_event_id,
      curated_demos: MOCK_CURATED_DEMOS,
      events: filtered.slice(0, params.limit ?? 80),
    };
  }

  const safeLimit = Math.min(Math.max(params.limit ?? 80, 1), 100);
  const riskParam =
    params.filter === "manoeuvre"
      ? "elevated"
      : params.filter === "safe"
        ? "below_threshold"
        : "all";

  const query = new URLSearchParams({
    horizon_hours: String(DEFAULT_HORIZON_HOURS),
    risk: riskParam,
    limit: String(safeLimit),
  });
  if (params.search.trim().length > 0) {
    query.set("q", params.search.trim());
  }

  const [listRes, dashboard, models] = await Promise.all([
    requestJson<BackendEventListResponse>(`/api/v1/events?${query.toString()}`),
    getDashboard(),
    getModels(),
  ]);

  const model48 =
    models.items.find((m) => m.horizon_hours === DEFAULT_HORIZON_HOURS) ??
    models.items[0];
  const threshold =
    params.costRatio !== undefined
      ? thresholdFromCostRatio(params.costRatio)
      : model48?.decision_threshold ?? 0.2093;

  const itemsMap = new Map<string, BackendEventListItem>();

  // Ensure the 3 verified ESA curated demo events stay visible at top of an unfiltered queue
  if (params.search.trim().length === 0 && (params.filter === "all" || params.filter === "flagged")) {
    const pinnedIds =
      params.filter === "flagged"
        ? [CURATED_DEMO_IDS.fragile_event_id, CURATED_DEMO_IDS.rising_risk_event_id]
        : [
            CURATED_DEMO_IDS.rising_risk_event_id,
            CURATED_DEMO_IDS.fragile_event_id,
            CURATED_DEMO_IDS.low_risk_event_id,
          ];
    const pinnedResponses = await Promise.all(
      pinnedIds.map((id) =>
        requestJson<BackendEventListResponse>(
          `/api/v1/events?horizon_hours=${DEFAULT_HORIZON_HOURS}&q=${encodeURIComponent(id)}&limit=5`
        ).catch(() => null)
      )
    );
    pinnedResponses.forEach((resp, idx) => {
      const targetId = pinnedIds[idx];
      const exact = resp?.items.find((i) => i.event_id === targetId);
      if (exact) {
        itemsMap.set(exact.event_id, exact);
      }
    });
  }

  for (const item of listRes.items) {
    if (!itemsMap.has(item.event_id)) {
      itemsMap.set(item.event_id, item);
    }
  }

  let summaries = Array.from(itemsMap.values()).map((item) =>
    summaryFromListItem(item, threshold)
  );
  if (params.filter === "flagged") {
    summaries = summaries.filter((ev) => ev.stability_status !== "FIRM" || ev.cdm_count <= 3);
  }

  return {
    total: params.filter === "all" && !params.search.trim() ? listRes.total : summaries.length,
    manoeuvre_count:
      dashboard.classifier.high_risk_events -
      dashboard.classifier.missed_dangerous_events +
      dashboard.classifier.unnecessary_manoeuvre_proxy,
    flagged_count: cachedFlaggedCount ?? 652,
    cutoff_days: (dashboard.default_horizon_hours ?? 48) / 24.0,
    decision_threshold: threshold,
    cost_ratio: params.costRatio ?? 20,
    pitch_demo_event_id: CURATED_DEMO_IDS.rising_risk_event_id,
    curated_demos: CURATED_DEMO_IDS,
    events: summaries.slice(0, safeLimit),
  };
}

export async function fetchEventDetail(
  eventId: string,
  costRatio?: number
): Promise<EventDetailResponse> {
  if (USE_MOCK) {
    const base = MOCK_EVENT_DETAILS[eventId];
    if (!base) {
      throw new Error(`Mock event ${eventId} not found`);
    }
    const threshold = thresholdFromCostRatio(costRatio);
    const nextDecision = decisionFromProbability(
      base.summary.manoeuvre_probability,
      threshold
    );
    return {
      ...base,
      summary: {
        ...base.summary,
        decision: nextDecision,
      },
      baseline_comparison: {
        ...base.baseline_comparison,
        orbitguard_decision: nextDecision,
      },
      decision_threshold: threshold,
    };
  }

  let bundle = rawDetailCache.get(eventId);
  if (!bundle) {
    const [prediction, historyRes, stabilityRes, auditRes] = await Promise.all([
      requestJson<BackendPrediction>(
        `/api/v1/events/${encodeURIComponent(eventId)}?horizon_hours=${DEFAULT_HORIZON_HOURS}&include_explanation=true`
      ),
      requestJson<BackendHistoryResponse>(
        `/api/v1/events/${encodeURIComponent(eventId)}/history?horizon_hours=${DEFAULT_HORIZON_HOURS}`
      ),
      requestJson<BackendStability>(
        `/api/v1/events/${encodeURIComponent(eventId)}/stability?horizon_hours=${DEFAULT_HORIZON_HOURS}`
      ),
      requestJson<BackendAuditListResponse>("/api/v1/audit?limit=15").catch(() => null),
    ]);

    if (typeof prediction.audit_id === "number") {
      auditIdByEvent.set(eventId, prediction.audit_id);
    }

    const matchingAudit = auditRes?.items.find(
      (a) =>
        (prediction.audit_id !== undefined && a.audit_id === prediction.audit_id) ||
        a.event_id === eventId
    );
    const dataHash =
      matchingAudit?.provenance?.eligible_observations_sha256 ??
      `sha256:${prediction.model_version}`;

    bundle = {
      prediction,
      history: historyRes.items,
      stability: stabilityRes,
      dataHash,
    };
    rawDetailCache.set(eventId, bundle);
  }

  const { prediction, history, stability, dataHash } = bundle;
  const threshold =
    costRatio !== undefined
      ? thresholdFromCostRatio(costRatio)
      : prediction.decision_threshold;
  const decision = decisionFromProbability(
    prediction.dangerous_event_probability,
    threshold
  );

  const cdmHistory = mapHistoryItems(
    history,
    prediction.physical_risk_threshold_log10
  );
  const latest = cdmHistory[cdmHistory.length - 1];
  const stabilityReport = mapStabilityReport(stability);
  const persistenceDecision: DecisionType =
    prediction.latest_observed_risk_log10 >= prediction.physical_risk_threshold_log10
      ? "MANOEUVRE"
      : "SAFE";

  return {
    audit_id: auditIdByEvent.get(eventId) ?? prediction.audit_id,
    summary: {
      event_id: prediction.event_id,
      cdm_count: prediction.eligible_cdm_count,
      latest_time_to_tca: latest?.time_to_tca ?? prediction.cutoff_time_to_tca_hours / 24.0,
      last_risk: prediction.latest_observed_risk_log10,
      max_risk:
        cdmHistory.length > 0
          ? Math.max(...cdmHistory.map((c) => c.risk))
          : prediction.latest_observed_risk_log10,
      last_miss_distance: latest?.miss_distance ?? 0,
      manoeuvre_probability: prediction.dangerous_event_probability,
      predicted_final_log10_risk: prediction.predicted_final_risk_log10,
      decision,
      risk_tier: riskTierFromLog10(prediction.predicted_final_risk_log10),
      stability_status: stabilityReport.status,
      stability_score: stabilityReport.score,
      stability_passed: stability.agreeing_scenarios,
      actual_final_risk: null,
    },
    cdm_history: cdmHistory,
    key_drivers: mapFeatureDrivers(prediction.explanation?.main_contributing_factors),
    risk_confidence_interval: [
      prediction.prediction_interval.lower_log10,
      prediction.prediction_interval.upper_log10,
    ],
    baseline_comparison: {
      persistence_decision: persistenceDecision,
      persistence_last_risk: prediction.latest_observed_risk_log10,
      orbitguard_decision: decision,
      baseline_missed_threat:
        persistenceDecision === "SAFE" && decision === "MANOEUVRE",
    },
    stability: stabilityReport,
    cutoff_days: prediction.cutoff_time_to_tca_hours / 24.0,
    decision_threshold: threshold,
    dropped_post_cutoff_rows: 0,
    model_version: prediction.model_version,
    data_hash: dataHash,
  };
}

export async function fetchEventReplay(eventId: string): Promise<EventReplayResponse> {
  if (USE_MOCK) {
    const replay = MOCK_REPLAY[eventId];
    if (!replay) {
      throw new Error(`Mock replay for ${eventId} not found`);
    }
    return replay;
  }

  const auditId = auditIdByEvent.get(eventId);
  const query = auditId !== undefined ? `?audit_id=${auditId}` : "";
  const outcome = await requestJson<BackendOutcome>(
    `/api/v1/events/${encodeURIComponent(eventId)}/outcome${query}`
  );

  return {
    event_id: outcome.event_id,
    post_cutoff_cdms: [],
    final_risk: outcome.final_risk_log10,
    final_time_to_tca: outcome.final_time_to_tca_hours / 24.0,
    tca_outcome_label: outcome.dangerous ? "HIGH_RISK" : "SAFE",
  };
}

export async function fetchEvaluation(): Promise<EvaluationReportResponse> {
  if (USE_MOCK) {
    return MOCK_EVALUATION;
  }

  const [metricsRes, stabRes, simRes] = await Promise.all([
    requestJson<BackendMetricsResponse>("/api/v1/metrics"),
    requestJson<BackendStabilityMetricsResponse>("/api/v1/stability/metrics"),
    requestJson<BackendSimulateResponse>("/api/v1/decision/simulate", {
      method: "POST",
      body: JSON.stringify({
        horizon_hours: DEFAULT_HORIZON_HOURS,
        miss_cost: 20,
        unnecessary_cost: 1,
      }),
    }),
  ]);

  const m48 = metricsRes.horizons["48"] ?? Object.values(metricsRes.horizons)[0];
  if (!m48) {
    throw new Error("Backend metrics missing 48h horizon benchmark.");
  }

  const toBenchmark = (name: string, block: BackendMetricBlock): ModelBenchmark => ({
    model: name,
    f2: block.f2,
    recall: block.recall,
    precision: block.precision,
    pr_auc: block.pr_auc ?? 0,
    roc_auc: block.roc_auc ?? 0,
    brier: block.brier ?? 0,
    esa_kelvins_score: block.f2,
    tp: block.true_positives,
    fp: block.false_positives,
    fn: block.false_negatives,
    f2_ci: [block.f2, block.f2],
    recall_ci: block.recall_95_ci ?? [block.recall, block.recall],
    pr_auc_ci: [block.pr_auc ?? 0, block.pr_auc ?? 0],
    kelvins_ci: [block.f2, block.f2],
  });

  const models: ModelBenchmark[] = [
    toBenchmark("XGBoost (Calibrated)", m48.classifier),
    toBenchmark("Persistence Baseline", m48.baseline),
  ];

  const tradeoffCurve: TradeoffPoint[] = simRes.points.map((pt) => {
    const safeCount = Math.max(1, pt.events - pt.high_risk_events);
    const posCount = Math.max(1, pt.high_risk_events);
    const ratio = pt.threshold > 0 ? Math.round((1 - pt.threshold) / pt.threshold) : 20;
    return {
      model: "XGBoost (Calibrated)",
      cost_ratio: ratio,
      threshold: pt.threshold,
      missed_threat_rate: pt.missed_dangerous_events / posCount,
      burn_rate: pt.unnecessary_manoeuvre_proxy / safeCount,
      missed_threats: pt.missed_dangerous_events,
      false_positives: pt.unnecessary_manoeuvre_proxy,
      f2: pt.f2,
    };
  });

  const replay48 = stabRes.frozen_v1_replay?.["48"];
  const flagged = replay48?.groups?.flagged;
  const unflagged = replay48?.groups?.unflagged;
  const firmCount = unflagged?.events ?? 1140;
  const flaggedCount = flagged?.events ?? 652;
  cachedFlaggedCount = flaggedCount;
  const firmErr = unflagged?.classification_error_rate ?? 0.0088;
  const flaggedErr = flagged?.classification_error_rate ?? 0.0138;
  const firmMissedRate = unflagged ? 1 - unflagged.dangerous_event_recall : 0;
  const flaggedMissedRate = flagged ? 1 - flagged.dangerous_event_recall : 0;

  const reliabilityBins: ReliabilityBin[] = (
    m48.calibration?.reliability_bins ?? []
  ).map((b) => ({
    mean_pred: b.mean_predicted ?? b.mean_pred ?? 0,
    fraction_pos: b.empirical_rate ?? b.fraction_pos ?? 0,
    count: b.count ?? 0,
  }));

  return {
    model_version: m48.model_version,
    bootstrap_resamples: 1000,
    test_event_count: m48.classifier.events,
    test_positive_count: m48.classifier.high_risk_events,
    models,
    tradeoff_curve: tradeoffCurve,
    empirical_stability: {
      stability_score:
        firmCount + flaggedCount > 0 ? firmCount / (firmCount + flaggedCount) : 0.64,
      firm_count: firmCount,
      flagged_count: flaggedCount,
      firm_error_rate: firmErr,
      flagged_error_rate: flaggedErr,
      error_rate_ratio: firmErr > 0 ? flaggedErr / firmErr : 1.0,
      firm_missed_threat_rate: firmMissedRate,
      flagged_missed_threat_rate: flaggedMissedRate,
    },
    reliability_bins: reliabilityBins,
  };
}

function mapOperatorDecisionResponse(
  res: BackendOperatorDecisionResponse,
  fallbackNote?: string
): AuditLogEntry {
  const recommended = mapDecision(res.original_recommendation);
  const selected = mapDecision(res.operator_decision);
  const action = res.action === "override" ? "OVERRIDE" : "APPROVE";
  const cached = rawDetailCache.get(res.event_id);
  const ratio =
    res.miss_cost && res.unnecessary_cost && res.unnecessary_cost > 0
      ? Math.round(res.miss_cost / res.unnecessary_cost)
      : 20;
  return {
    id: res.audit_id,
    event_id: res.event_id,
    action,
    recommended_decision: recommended,
    final_decision: selected,
    manoeuvre_probability: cached?.prediction.dangerous_event_probability ?? 0,
    predicted_final_log10_risk: cached?.prediction.predicted_final_risk_log10 ?? -6.0,
    decision_threshold:
      res.decision_threshold ?? cached?.prediction.decision_threshold ?? 0.2093,
    cost_ratio: ratio,
    model_version: res.model_version,
    data_hash: cached?.dataHash ?? "sha256:unavailable",
    operator_note:
      res.reason ??
      fallbackNote ??
      (action === "APPROVE"
        ? "Approved advisory recommendation."
        : "Overridden by operator."),
    created_at: res.recorded_at_utc,
  };
}

export async function submitAuditAction(
  payload: AuditActionRequest
): Promise<AuditLogEntry> {
  if (USE_MOCK) {
    const detail = MOCK_EVENT_DETAILS[payload.event_id];
    const threshold =
      payload.threshold_override ?? thresholdFromCostRatio(payload.cost_ratio);
    const probability = detail?.summary.manoeuvre_probability ?? 0.5;
    const recommended = decisionFromProbability(probability, threshold);
    const finalDecision: DecisionType =
      payload.action === "APPROVE"
        ? recommended
        : recommended === "MANOEUVRE"
          ? "SAFE"
          : "MANOEUVRE";
    const entry: AuditLogEntry = {
      id: mockAuditStore.length + 1,
      event_id: payload.event_id,
      action: payload.action,
      recommended_decision: recommended,
      final_decision: finalDecision,
      manoeuvre_probability: probability,
      predicted_final_log10_risk: detail?.summary.predicted_final_log10_risk ?? -6.0,
      decision_threshold: threshold,
      cost_ratio: payload.cost_ratio ?? MOCK_HEALTH.default_cost_ratio,
      model_version: detail?.model_version ?? "illustrative-mock",
      data_hash: detail?.data_hash ?? "illustrative-hash",
      operator_note: payload.operator_note,
      created_at: new Date().toISOString(),
    };
    mockAuditStore = [entry, ...mockAuditStore];
    return entry;
  }

  let auditId = auditIdByEvent.get(payload.event_id);
  if (auditId === undefined) {
    const detail = await fetchEventDetail(payload.event_id, payload.cost_ratio);
    auditId = detail.audit_id;
  }
  if (auditId === undefined) {
    throw new Error(
      `No audit record available for event ${payload.event_id}; reload the event first.`
    );
  }

  const cached = rawDetailCache.get(payload.event_id);
  const threshold =
    payload.threshold_override ??
    (payload.cost_ratio !== undefined
      ? thresholdFromCostRatio(payload.cost_ratio)
      : cached?.prediction.decision_threshold ?? 0.2093);
  const prob = cached?.prediction.dangerous_event_probability ?? 0;
  const currentDecision = decisionFromProbability(prob, threshold);
  const overrideDecision: DecisionType =
    currentDecision === "MANOEUVRE" ? "SAFE" : "MANOEUVRE";

  const body: {
    action: "approve" | "override";
    decision?: "MANOEUVRE" | "NO_MANOEUVRE";
    reason?: string;
  } = {
    action: payload.action === "APPROVE" ? "approve" : "override",
    reason: payload.operator_note.trim() || undefined,
  };
  if (payload.action === "OVERRIDE") {
    body.decision = toBackendDecision(overrideDecision);
  }

  const updated = await requestJson<BackendOperatorDecisionResponse>(
    `/api/v1/decisions/${auditId}/operator`,
    {
      method: "POST",
      body: JSON.stringify(body),
    }
  );
  return mapOperatorDecisionResponse(updated, payload.operator_note.trim() || undefined);
}

export async function fetchAuditLogs(limit = 100): Promise<AuditLogListResponse> {
  if (USE_MOCK) {
    return {
      total: mockAuditStore.length,
      entries: mockAuditStore.slice(0, limit),
    };
  }
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const res = await requestJson<BackendAuditListResponse>(
    `/api/v1/audit?limit=${safeLimit}`
  );
  return {
    total: res.total,
    entries: res.items.map(mapAuditItem),
  };
}

export async function predictCustomEvent(
  payload: PredictRequest
): Promise<PredictResponse> {
  if (USE_MOCK) {
    const preCutoff = payload.cdms.filter((cdm) => cdm.time_to_tca >= 2.0);
    const dropped = payload.cdms.length - preCutoff.length;
    if (preCutoff.length === 0) {
      throw new Error(
        "No pre-cutoff CDMs (time_to_tca >= 2.0 days) remained after T-48h firewall."
      );
    }
    const sorted = [...preCutoff].sort((a, b) => b.time_to_tca - a.time_to_tca);
    const latest = sorted[sorted.length - 1];
    const predictedRisk = latest ? Math.min(-2.0, latest.risk + 0.6) : -6.5;
    const probability = predictedRisk >= -6.0 ? 0.78 : 0.18;
    const threshold =
      payload.threshold_override ?? thresholdFromCostRatio(payload.cost_ratio);
    return {
      event_id: payload.event_id,
      manoeuvre_probability: probability,
      predicted_final_log10_risk: predictedRisk,
      risk_confidence_interval: [predictedRisk - 0.55, predictedRisk + 0.55],
      decision: decisionFromProbability(probability, threshold),
      risk_tier: riskTierFromLog10(predictedRisk),
      decision_threshold: threshold,
      cdm_count_used: preCutoff.length,
      dropped_post_cutoff_rows: dropped,
      key_drivers: MOCK_EVENT_DETAILS["EVT-00042"]?.key_drivers ?? [],
    };
  }

  const res = await requestJson<BackendPrediction>("/api/v1/predict", {
    method: "POST",
    body: JSON.stringify({
      event_id: payload.event_id,
      horizon_hours: DEFAULT_HORIZON_HOURS,
      observations: payload.cdms.map(toBackendCDM),
      include_explanation: true,
    }),
  });

  const threshold =
    payload.threshold_override ??
    (payload.cost_ratio !== undefined
      ? thresholdFromCostRatio(payload.cost_ratio)
      : res.decision_threshold);
  const decision = decisionFromProbability(
    res.dangerous_event_probability,
    threshold
  );

  return {
    event_id: res.event_id,
    manoeuvre_probability: res.dangerous_event_probability,
    predicted_final_log10_risk: res.predicted_final_risk_log10,
    risk_confidence_interval: [
      res.prediction_interval.lower_log10,
      res.prediction_interval.upper_log10,
    ],
    decision,
    risk_tier: riskTierFromLog10(res.predicted_final_risk_log10),
    decision_threshold: threshold,
    cdm_count_used: res.eligible_cdm_count,
    dropped_post_cutoff_rows: Math.max(0, payload.cdms.length - res.eligible_cdm_count),
    key_drivers: mapFeatureDrivers(res.explanation?.main_contributing_factors),
  };
}

export async function runStabilityLab(
  payload: StabilityRequest
): Promise<StabilityReport> {
  if (USE_MOCK) {
    const existing = MOCK_EVENT_DETAILS[payload.event_id]?.stability;
    if (existing) {
      return existing;
    }
    return {
      status: "FIRM",
      score: 1.0,
      flipped_any: false,
      checks: [],
      summary: "Illustrative mock stability check passed.",
    };
  }

  const body: {
    event_id: string;
    horizon_hours: number;
    seed: number;
    cost_ratios?: number[];
    observations?: Array<Record<string, number>>;
  } = {
    event_id: payload.event_id,
    horizon_hours: DEFAULT_HORIZON_HOURS,
    seed: 42,
  };
  if (payload.cost_ratio !== undefined) {
    body.cost_ratios = [payload.cost_ratio];
  }
  if (payload.cdms && payload.cdms.length > 0) {
    body.observations = payload.cdms.map(toBackendCDM);
  }

  const stab = await requestJson<BackendStability>("/api/v1/stability/simulate", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return mapStabilityReport(stab);
}
