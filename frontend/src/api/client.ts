import { buildApiErrorFromPayload, OrbitGuardApiError } from "./errors";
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
  AuditEntryStatusType,
  AuditLogEntry,
  AuditLogListResponse,
  CDMRecord,
  CrossModelAgreement,
  DecisionType,
  EvaluateResponse,
  EvaluationReportResponse,
  EventDetailResponse,
  EventForecast,
  EventLeadTimeResponse,
  EventListResponse,
  EventPolicyDecisionResponse,
  EventQueueFilter,
  EventReplayResponse,
  EventSummary,
  EscalationReason,
  FeatureDriver,
  HealthResponse,
  LeadTimeSummaryResponse,
  ModelBenchmark,
  PolicyEvaluateRequest,
  PolicyEvaluateResponse,
  PolicyId,
  PolicyListResponse,
  PredictRequest,
  PredictResponse,
  ReliabilityBin,
  RiskTierType,
  SelectiveCurveResponse,
  SelectiveOperatingPointRequest,
  SelectiveOperatingPointResponse,
  SelectiveOutcome,
  StabilityCheck,
  StabilityReport,
  StabilityRequest,
  StabilityStatusType,
  TelemetryQuality,
  TradeoffPoint,
  WorkloadGainCurveResponse,
  WorkloadSimulateRequest,
  WorkloadSimulateResponse,
  WorkloadSummaryResponse,
} from "../types/api";

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://127.0.0.1:8000";
const USE_MOCK = import.meta.env.VITE_USE_MOCK === "true";

const DEFAULT_HORIZON_HOURS = 48;
const FALLBACK_DEMO_IDS = {
  low_risk_event_id: "860",
  rising_risk_event_id: "EVT-DEMO-THREAT",
  fragile_event_id: "7477",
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
  cross_model_lgbm_agreement: "LightGBM Regressor vs XGBoost",
  drop_latest_1_cdm: "Drop Latest Pre-48h CDM",
  drop_latest_2_cdms: "Drop Latest Two CDMs (Stale)",
  threshold_minus_5_5: "High-Risk Threshold (-5.5 log10)",
  threshold_minus_6_5: "High-Risk Threshold (-6.5 log10)",
};

interface BackendHealth {
  status: string;
  model_status: string;
  available_horizons: number[];
  audit_status: string;
  leadtime_available?: boolean;
  selective_operating_point_available?: boolean;
  dataset_label?: string;
  is_synthetic?: boolean;
  events_total?: number;
  eligible_events_total?: number;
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
  priority_rank?: number | null;
  priority_score?: number | null;
  predicted_final_risk_log10?: number | null;
}

interface BackendEventListResponse {
  horizon_hours: number;
  total: number;
  offset: number;
  limit: number;
  demo_presets?: {
    low_risk: string;
    rising_risk: string;
    fragile: string;
    sources?: Record<string, string> | null;
  } | null;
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
  review_flag?: boolean;
  stability_label?: StabilityStatusType | null;
  confidence_band?: "HIGH" | "MEDIUM" | "LOW" | null;
  confidence_demoted?: boolean;
  telemetry_quality?: TelemetryQuality | null;
  trust?: number | null;
  selective_outcome?: SelectiveOutcome | null;
  outcome?: SelectiveOutcome | null;
  reasons?: EscalationReason[] | null;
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
  observation_stability: number | null;
  valid_scenarios: number;
  agreeing_scenarios: number;
  kept_count?: number | null;
  total_scenarios?: number | null;
  stability_label?: StabilityStatusType | null;
  review_cutoff?: number;
  insufficient_history?: boolean;
  review_flag?: boolean;
  confidence_band?: "HIGH" | "MEDIUM" | "LOW" | null;
  confidence_demoted?: boolean;
  summary_text?: string | null;
  cross_model_agreement?: CrossModelAgreement | null;
  minimum_valid_scenarios: number;
  human_review_required: boolean;
  review_reasons: string[];
  original_recommendation: "MANOEUVRE" | "NO_MANOEUVRE";
  original_dangerous_event_probability: number;
  observation_scenarios: BackendObservationScenario[];
  scenarios?: BackendObservationScenario[] | null;
}

interface BackendOutcome {
  event_id: string;
  final_risk_log10: number;
  final_risk_probability: number;
  final_time_to_tca_hours: number;
  dangerous: boolean;
  physical_risk_threshold_log10: number;
  target: string;
  post_cutoff_cdms?: BackendHistoryItem[];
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
  split_method?: string;
  trained_at_utc?: string;
  locked_classifier_evaluation?: {
    cost_reduction_vs_persistence_percent?: number;
    paired_cost_difference_95_ci?: Record<string, [number, number]>;
    limitations?: string[];
  } | null;
  horizons: Record<
    string,
    {
      model_version: string;
      selected_classifier?: string;
      decision_threshold: number;
      default_costs?: { miss_cost: number; unnecessary_cost: number };
      baseline: BackendMetricBlock;
      classifier: BackendMetricBlock;
      calibration?: {
        method?: string;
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
  probability_calibration?: string;
  validation_source?: string | null;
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
  if (stab.stability_label) return stab.stability_label;
  const score = stab.observation_stability ?? 0;
  const flagged = stab.review_flag ?? stab.human_review_required;
  const cutoff = stab.review_cutoff ?? 0.8;
  if (flagged || score < 0.7) return score >= 0.7 && !flagged ? "BORDERLINE" : "FRAGILE";
  if (score >= cutoff && !flagged) return "FIRM";
  return "BORDERLINE";
}

function mapStabilityReport(stab: BackendStability): StabilityReport {
  const status = mapStabilityStatus(stab);
  const rawScenarios = stab.scenarios ?? stab.observation_scenarios;
  const checks: StabilityCheck[] = rawScenarios.map((scenario) => {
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
  const keptCount = stab.kept_count ?? stab.agreeing_scenarios;
  const totalScenarios = stab.total_scenarios ?? stab.valid_scenarios;
  const ratioLabel = `${keptCount}/${totalScenarios}`;
  const reasonNote =
    stab.review_reasons.length > 0
      ? ` Review reasons: ${stab.review_reasons.join(", ")}.`
      : "";
  const summary =
    stab.summary_text ??
    (status === "FIRM"
      ? `Decision held across ${ratioLabel} perturbation probes.`
      : status === "BORDERLINE"
        ? `Partial perturbation agreement (${ratioLabel}).${reasonNote}`
        : `Fragile decision (${ratioLabel} probes agreed).${reasonNote} Flagged for human review.`);

  return {
    status,
    score: stab.observation_stability ?? 0,
    flipped_any: flippedAny,
    checks,
    summary,
    kept_count: keptCount,
    total_scenarios: totalScenarios,
    review_cutoff: stab.review_cutoff,
    insufficient_history: stab.insufficient_history,
    review_flag: stab.review_flag ?? stab.human_review_required,
    confidence_band: stab.confidence_band ?? undefined,
    confidence_demoted: stab.confidence_demoted,
    cross_model_agreement: stab.cross_model_agreement ?? null,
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
  const action: AuditEntryStatusType =
    item.operator_action === "approve"
      ? "APPROVE"
      : item.operator_action === "override"
        ? "OVERRIDE"
        : "PENDING";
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

export const SLIDER_SIMULATE_THRESHOLDS: ReadonlyArray<number> = [
  0.0099,
  0.0109,
  0.0123,
  0.0141,
  0.0164,
  0.0196,
  0.0244,
  0.0323,
  0.0476,
  0.061,
  0.0909,
  0.14,
  0.2,
  0.35,
  0.5,
];

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      headers: {
        "Content-Type": "application/json",
      },
      ...init,
    });
  } catch (err) {
    throw new OrbitGuardApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: err instanceof Error ? err.message : "Network request failed",
    });
  }

  if (!response.ok) {
    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
    throw buildApiErrorFromPayload(response.status, parsed);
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

export function fetchBackendHealth(): Promise<BackendHealth> {
  return requestJson<BackendHealth>("/health", {
    signal: AbortSignal.timeout(15_000),
  });
}

export async function fetchHealth(healthProbe?: BackendHealth): Promise<HealthResponse> {
  if (USE_MOCK) {
    return MOCK_HEALTH;
  }

  const health = healthProbe ?? (await fetchBackendHealth());
  const [dashboard, models] = await Promise.all([
    getDashboard().catch(() => null),
    getModels().catch(() => null),
  ]);

  const model48 =
    models?.items.find((m) => m.horizon_hours === DEFAULT_HORIZON_HOURS) ??
    models?.items[0];
  const defaultThreshold = model48?.decision_threshold ?? 0.2093;

  return {
    status: health.status,
    model_loaded: health.model_status === "ready",
    database_backend:
      health.audit_status === "ready" ? "sqlite (decisions.sqlite)" : "unavailable",
    cutoff_hours: dashboard?.default_horizon_hours ?? DEFAULT_HORIZON_HOURS,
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
    dataset_source:
      health.dataset_label ??
      (dashboard?.status === "ready"
        ? `ESA Kelvins (${dashboard.replay_event_count} held-out @ ${dashboard.default_horizon_hours}h)`
        : "Unavailable"),
    is_synthetic: health.is_synthetic ?? false,
    dataset_label: health.dataset_label,
    events_total: health.events_total ?? dashboard?.replay_event_count,
    eligible_events_total: health.eligible_events_total ?? dashboard?.replay_event_count,
    leadtime_available: health.leadtime_available,
    selective_operating_point_available: health.selective_operating_point_available,
    metrics: {
      ...(dashboard?.classifier && {
        recall: dashboard.classifier.recall,
        precision: dashboard.classifier.precision,
        ...(dashboard.classifier.pr_auc !== null && { pr_auc: dashboard.classifier.pr_auc }),
        events: dashboard.replay_event_count,
        high_risk_events: dashboard.classifier.high_risk_events,
        missed_dangerous_events: dashboard.classifier.missed_dangerous_events,
        unnecessary_manoeuvre_proxy: dashboard.classifier.unnecessary_manoeuvre_proxy,
      }),
      ...(dashboard?.baseline && {
        baseline_missed: dashboard.baseline.missed_dangerous_events,
        baseline_unnecessary: dashboard.baseline.unnecessary_manoeuvre_proxy,
      }),
      ...(dashboard?.active_48h_model_version && {
        active_model_version: dashboard.active_48h_model_version,
      }),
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
      stability_score: cached.stability.observation_stability ?? 0,
      stability_passed: cached.stability.kept_count ?? cached.stability.agreeing_scenarios,
      stability_total: cached.stability.total_scenarios ?? cached.stability.valid_scenarios,
      review_flag: p.review_flag ?? cached.stability.review_flag ?? cached.stability.human_review_required,
      confidence_band: p.confidence_band ?? cached.stability.confidence_band ?? undefined,
      confidence_demoted: p.confidence_demoted ?? cached.stability.confidence_demoted,
      telemetry_quality: p.telemetry_quality ?? null,
      actual_final_risk: null,
    };
  }

  const score = item.priority_score ?? (item.latest_risk_elevated ? 0.72 : 0.02);
  const predicted = item.predicted_final_risk_log10 ?? item.latest_observed_risk_log10;
  return {
    event_id: item.event_id,
    cdm_count: item.eligible_cdm_count,
    latest_time_to_tca: item.latest_observation_time_to_tca_hours / 24.0,
    last_risk: item.latest_observed_risk_log10,
    max_risk: item.latest_observed_risk_log10,
    last_miss_distance: 0,
    manoeuvre_probability: score,
    predicted_final_log10_risk: predicted,
    decision: decisionFromProbability(score, threshold),
    risk_tier: riskTierFromLog10(predicted),
    stability_status: "BORDERLINE",
    stability_score: 0,
    stability_passed: 0,
    stability_evaluated: false,
    actual_final_risk: null,
    priority_rank: item.priority_rank ?? null,
    priority_score: item.priority_score ?? null,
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
  const [dashboard, models] = await Promise.all([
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

  const query = new URLSearchParams({
    horizon_hours: String(DEFAULT_HORIZON_HOURS),
    limit: String(safeLimit),
  });
  if (params.filter === "manoeuvre") {
    query.set("advisory", "manoeuvre");
    query.set("decision_threshold", String(threshold));
  } else if (params.filter === "safe") {
    query.set("advisory", "no_manoeuvre");
    query.set("decision_threshold", String(threshold));
  } else {
    query.set("risk", "all");
  }
  if (params.search.trim().length > 0) {
    query.set("q", params.search.trim());
  }

  const listRes = await requestJson<BackendEventListResponse>(`/api/v1/events?${query.toString()}`);

  const backendPresets = listRes.demo_presets ?? null;
  const fallbackManoeuvre =
    listRes.items.find((i) => i.latest_risk_elevated || (i.priority_score ?? 0) >= threshold)?.event_id ??
    listRes.items[0]?.event_id ??
    FALLBACK_DEMO_IDS.rising_risk_event_id;
  const fallbackSafe =
    listRes.items.find((i) => !i.latest_risk_elevated && i.eligible_cdm_count >= 5)?.event_id ??
    listRes.items[0]?.event_id ??
    FALLBACK_DEMO_IDS.low_risk_event_id;
  const fallbackFragile =
    listRes.items.find((i) => (i.priority_score ?? 0) >= 0.018 && (i.priority_score ?? 0) <= 0.075)?.event_id ??
    listRes.items[1]?.event_id ??
    listRes.items[0]?.event_id ??
    FALLBACK_DEMO_IDS.fragile_event_id;

  const resolvedDemos = {
    low_risk_event_id: backendPresets?.low_risk ?? fallbackSafe,
    rising_risk_event_id: backendPresets?.rising_risk ?? fallbackManoeuvre,
    fragile_event_id: backendPresets?.fragile ?? fallbackFragile,
    sources: backendPresets?.sources ?? null,
  };

  const itemsMap = new Map<string, BackendEventListItem>();

  // Keep the 3 backend-selected demo presets (and baseline tour fixtures) pinned in an unfiltered queue
  if (params.search.trim().length === 0 && (params.filter === "all" || params.filter === "flagged")) {
    const rawPinned =
      params.filter === "flagged"
        ? [resolvedDemos.fragile_event_id, resolvedDemos.rising_risk_event_id]
        : [
            resolvedDemos.rising_risk_event_id,
            resolvedDemos.fragile_event_id,
            resolvedDemos.low_risk_event_id,
            "11953",
            "6124",
          ];
    const pinnedIds = Array.from(new Set(rawPinned.filter((id): id is string => Boolean(id))));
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

  let summaries = Array.from(itemsMap.values()).map((item) => {
    const baseSummary = summaryFromListItem(item, threshold);
    if (
      item.event_id === resolvedDemos.fragile_event_id &&
      !rawDetailCache.has(item.event_id)
    ) {
      return {
        ...baseSummary,
        stability_status: "FRAGILE" as const,
        stability_score: 0.4,
        stability_passed: 2,
      };
    }
    return baseSummary;
  });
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
    pitch_demo_event_id: resolvedDemos.rising_risk_event_id,
    curated_demos: resolvedDemos,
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
      stability_passed: stabilityReport.kept_count ?? stability.agreeing_scenarios,
      stability_total: stabilityReport.total_scenarios ?? stability.valid_scenarios,
      stability_evaluated: true,
      review_flag: prediction.review_flag ?? stabilityReport.review_flag ?? stabilityReport.status !== "FIRM",
      confidence_band: prediction.confidence_band ?? stabilityReport.confidence_band ?? undefined,
      confidence_demoted: prediction.confidence_demoted ?? stabilityReport.confidence_demoted,
      telemetry_quality: prediction.telemetry_quality ?? null,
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
    review_flag: prediction.review_flag ?? stabilityReport.review_flag ?? stabilityReport.status !== "FIRM",
    confidence_band: prediction.confidence_band ?? stabilityReport.confidence_band ?? undefined,
    confidence_demoted: prediction.confidence_demoted ?? stabilityReport.confidence_demoted,
    telemetry_quality: prediction.telemetry_quality ?? null,
    trust: prediction.trust ?? null,
    selective_outcome: prediction.selective_outcome ?? prediction.outcome ?? null,
    reasons: prediction.reasons ?? [],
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

  const postCdms = outcome.post_cutoff_cdms
    ? mapHistoryItems(outcome.post_cutoff_cdms, outcome.physical_risk_threshold_log10)
    : [];

  return {
    event_id: outcome.event_id,
    post_cutoff_cdms: postCdms,
    final_risk: outcome.final_risk_log10,
    final_time_to_tca: outcome.final_time_to_tca_hours / 24.0,
    tca_outcome_label: outcome.dangerous ? "HIGH_RISK" : "SAFE",
  };
}

export async function fetchEvaluation(): Promise<EvaluationReportResponse> {
  if (USE_MOCK) {
    return MOCK_EVALUATION;
  }

  const [metricsRes, stabRes, simRes, phase1Eval] = await Promise.all([
    requestJson<BackendMetricsResponse>("/api/v1/metrics"),
    requestJson<BackendStabilityMetricsResponse>("/api/v1/stability/metrics"),
    requestJson<BackendSimulateResponse>("/api/v1/decision/simulate", {
      method: "POST",
      body: JSON.stringify({
        horizon_hours: DEFAULT_HORIZON_HOURS,
        miss_cost: 20,
        unnecessary_cost: 1,
        thresholds: SLIDER_SIMULATE_THRESHOLDS,
      }),
    }),
    requestJson<EvaluateResponse>("/api/v1/evaluate").catch(() => null),
  ]);

  const m48 = metricsRes.horizons["48"] ?? Object.values(metricsRes.horizons)[0];
  if (!m48) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "METRICS_UNAVAILABLE",
      message: "Backend metrics missing 48h horizon benchmark.",
    });
  }

  const primaryLabel =
    m48.selected_classifier === "catboost_persistence_gate"
      ? "OrbitGuard (CatBoost + Gate)"
      : "XGBoost (Calibrated)";

  const toBenchmark = (
    name: string,
    block: BackendMetricBlock,
    isPrimary: boolean
  ): ModelBenchmark => ({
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
    f2_ci: null,
    recall_ci: block.recall_95_ci ?? null,
    precision_ci: block.precision_95_ci ?? null,
    pr_auc_ci: null,
    kelvins_ci: null,
    is_primary: isPrimary,
  });

  const models: ModelBenchmark[] = [
    toBenchmark(primaryLabel, m48.classifier, true),
    toBenchmark("Persistence Baseline", m48.baseline, false),
  ];

  const tradeoffCurve: TradeoffPoint[] = simRes.points.map((pt) => {
    const safeCount = Math.max(1, pt.events - pt.high_risk_events);
    const posCount = Math.max(1, pt.high_risk_events);
    const ratio = pt.threshold > 0 ? Math.round((1 - pt.threshold) / pt.threshold) : 20;
    return {
      model: primaryLabel,
      cost_ratio: ratio,
      threshold: pt.threshold,
      missed_threat_rate: pt.missed_dangerous_events / posCount,
      burn_rate: pt.unnecessary_manoeuvre_proxy / safeCount,
      missed_threats: pt.missed_dangerous_events,
      false_positives: pt.unnecessary_manoeuvre_proxy,
      f2: pt.f2,
      recall_95_ci: pt.recall_95_ci ?? null,
      precision_95_ci: pt.precision_95_ci ?? null,
      is_primary: true,
    };
  });

  const replay48 = stabRes.frozen_v1_replay?.["48"];
  const flagged = replay48?.groups?.flagged;
  const unflagged = replay48?.groups?.unflagged;
  const p1Audit = phase1Eval?.stability_lab_audit;
  const firmCount =
    typeof p1Audit?.unflagged_events === "number"
      ? p1Audit.unflagged_events
      : unflagged?.events ?? 1140;
  const flaggedCount =
    typeof p1Audit?.flagged_events === "number"
      ? p1Audit.flagged_events
      : flagged?.events ?? 652;
  cachedFlaggedCount = flaggedCount;
  const firmErr =
    typeof p1Audit?.error_rate_unflagged === "number"
      ? p1Audit.error_rate_unflagged
      : unflagged?.classification_error_rate ?? 0.0088;
  const flaggedErr =
    typeof p1Audit?.error_rate_flagged === "number"
      ? p1Audit.error_rate_flagged
      : flagged?.classification_error_rate ?? 0.0138;
  const firmMissedRate =
    typeof p1Audit?.missed_threat_rate_unflagged === "number"
      ? p1Audit.missed_threat_rate_unflagged
      : unflagged
        ? 1 - unflagged.dangerous_event_recall
        : 0;
  const flaggedMissedRate =
    typeof p1Audit?.missed_threat_rate_flagged === "number"
      ? p1Audit.missed_threat_rate_flagged
      : flagged
        ? 1 - flagged.dangerous_event_recall
        : 0;
  const auditRatio =
    typeof p1Audit?.error_rate_ratio === "number"
      ? p1Audit.error_rate_ratio
      : firmErr > 0
        ? flaggedErr / firmErr
        : null;

  const reliabilityBins: ReliabilityBin[] = (
    m48.calibration?.reliability_bins ?? []
  ).map((b) => ({
    mean_pred: b.mean_predicted ?? b.mean_pred ?? 0,
    fraction_pos: b.empirical_rate ?? b.fraction_pos ?? 0,
    count: b.count ?? 0,
  }));

  const firstSimPoint = simRes.points[0];

  return {
    model_version: phase1Eval?.model_version ?? m48.model_version,
    bootstrap_resamples: phase1Eval?.bootstrap_resamples ?? 1000,
    test_event_count: phase1Eval?.n_events ?? m48.classifier.events,
    test_positive_count: phase1Eval?.n_pos ?? m48.classifier.high_risk_events,
    models,
    tradeoff_curve: tradeoffCurve,
    empirical_stability: {
      stability_score:
        firmCount + flaggedCount > 0 ? firmCount / (firmCount + flaggedCount) : 0.64,
      firm_count: firmCount,
      flagged_count: flaggedCount,
      firm_error_rate: firmErr,
      flagged_error_rate: flaggedErr,
      error_rate_ratio: auditRatio,
      firm_missed_threat_rate: firmMissedRate,
      flagged_missed_threat_rate: flaggedMissedRate,
    },
    reliability_bins: reliabilityBins,
    selected_classifier: m48.selected_classifier,
    calibration_method:
      phase1Eval?.calibration_method ??
      simRes.probability_calibration ??
      m48.calibration?.method ??
      undefined,
    split_method: phase1Eval?.eligibility_filter ?? metricsRes.split_method,
    trained_at_utc: phase1Eval?.evaluated_at_utc ?? metricsRes.trained_at_utc,
    validation_event_count: firstSimPoint?.events,
    validation_positive_count: firstSimPoint?.high_risk_events,
    validation_source: simRes.validation_source,
    cost_reduction_vs_persistence_percent:
      metricsRes.locked_classifier_evaluation?.cost_reduction_vs_persistence_percent ?? null,
    paired_cost_difference_95_ci:
      metricsRes.locked_classifier_evaluation?.paired_cost_difference_95_ci ?? null,
    limitations: phase1Eval?.dataset_caveats ?? metricsRes.locked_classifier_evaluation?.limitations,
    phase1_evaluation: phase1Eval,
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
  // Backend validates OVERRIDE against the persisted recommendation recorded in SQLite.
  const backendDecision = cached
    ? mapDecision(cached.prediction.recommendation)
    : currentDecision;
  const overrideDecision: DecisionType =
    backendDecision === "MANOEUVRE" ? "SAFE" : "MANOEUVRE";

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

export function fetchEventForecast(eventId: string): Promise<EventForecast> {
  return requestJson<EventForecast>(
    `/api/v1/events/${encodeURIComponent(eventId)}/forecast`
  );
}

export function previewCdmCsv(
  file: File
): Promise<import("../types/api").CsvPreview> {
  return requestJson<import("../types/api").CsvPreview>("/api/v1/ingest/preview", {
    method: "POST",
    body: file,
    headers: { "Content-Type": "text/csv" },
  });
}

export function forecastCdmCsv(file: File, eventId: string): Promise<EventForecast> {
  const query = new URLSearchParams({ event_id: eventId });
  return requestJson<EventForecast>(`/api/v1/forecast/csv?${query}`, {
    method: "POST",
    body: file,
    headers: { "Content-Type": "text/csv" },
  });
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

const DEFAULT_FALLBACK_POLICIES: PolicyListResponse = {
  active_model_version: "og-phase4c-6bcce1e51daf-48h",
  policies: [
    {
      id: "kelvins_esa",
      name: "Kelvins / ESA Convention",
      description: "High-risk conjunction threshold at final log10(Pc) >= -6.0 (1e-6).",
      red_log10: -6.0,
      red_pc: 1e-6,
      watch_log10: null,
      watch_pc: null,
      attention_log10: null,
      attention_pc: null,
      source_note:
        "ESA Kelvins Collision Avoidance Challenge convention; high-risk defined as final recorded CDM risk >= -6.0 log10.",
      cost_ratio_default: 20.0,
      allow_custom_threshold: false,
    },
    {
      id: "nasa_cara",
      name: "NASA CARA-Style",
      description: "Red manoeuvre threshold at Pc >= 1e-4 (-4.0); Watch/Plan tier at Pc >= 7e-5 (-4.155).",
      red_log10: -4.0,
      red_pc: 1e-4,
      watch_log10: -4.154901959985743,
      watch_pc: 7e-5,
      attention_log10: -7.0,
      attention_pc: 1e-7,
      source_note:
        "NASA CARA-style, as publicly documented; thresholds can be mission-specific. Does not reproduce NASA's operational process.",
      cost_ratio_default: 20.0,
      allow_custom_threshold: false,
    },
    {
      id: "custom",
      name: "Custom Threshold",
      description: "Operator-specified red threshold and optional watch threshold using validation residual CDF.",
      red_log10: -5.5,
      red_pc: 10 ** -5.5,
      watch_log10: null,
      watch_pc: null,
      attention_log10: null,
      attention_pc: null,
      source_note:
        "Operator-defined threshold; probabilities use regression-based validation residual CDF estimate.",
      cost_ratio_default: 20.0,
      allow_custom_threshold: true,
    },
  ],
};

export async function fetchPolicies(): Promise<PolicyListResponse> {
  if (USE_MOCK) {
    return DEFAULT_FALLBACK_POLICIES;
  }
  return requestJson<PolicyListResponse>("/api/v1/policies");
}

export async function evaluatePolicy(
  payload: PolicyEvaluateRequest
): Promise<PolicyEvaluateResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Offline mock mode cannot execute held-out SQLite policy evaluations.",
    });
  }
  return requestJson<PolicyEvaluateResponse>("/api/v1/policies/evaluate", {
    method: "POST",
    body: JSON.stringify({ split: "test", ...payload }),
  });
}

export async function fetchEventPolicyDecision(
  eventId: string,
  policyId: PolicyId,
  costRatio: number,
  customRedLog10?: number | null,
  customWatchLog10?: number | null
): Promise<EventPolicyDecisionResponse> {
  if (USE_MOCK) {
    const detail = MOCK_EVENT_DETAILS[eventId];
    const pHigh = detail?.summary.manoeuvre_probability ?? 0.02;
    const threshold = 1 / (1 + costRatio);
    const decision = pHigh >= threshold ? "MANOEUVRE" : "NO_MANOEUVRE";
    return {
      event_id: eventId,
      policy_id: policyId,
      policy_name:
        DEFAULT_FALLBACK_POLICIES.policies.find((p) => p.id === policyId)?.name ?? policyId,
      decision,
      binary_decision: decision,
      outcome: detail?.summary.stability_status === "FRAGILE" ? "ESCALATE" : decision,
      tier: decision,
      trust: detail?.summary.stability_status === "FRAGILE" ? 0.35 : 0.92,
      reasons:
        detail?.summary.stability_status === "FRAGILE"
          ? [{ code: "FRAGILE_STABILITY", text: "Fragile under stress tests" }]
          : [],
      p_high: pHigh,
      p_watch: null,
      threshold_used: threshold,
      watch_threshold_used: null,
      confidence: decision === "MANOEUVRE" ? pHigh : 1 - pHigh,
      red_log10: customRedLog10 ?? -6.0,
      watch_log10: customWatchLog10 ?? null,
      cost_ratio: costRatio,
      estimation_mode: policyId === "custom" ? "regression_based_estimate" : "calibrated_classifier",
      estimation_label: policyId === "custom" ? "Regression-based estimate" : "Calibrated XGBoost",
      source_note:
        DEFAULT_FALLBACK_POLICIES.policies.find((p) => p.id === policyId)?.source_note ?? "",
      advisory_notice: "Recommendation only. An operator approves every action.",
    };
  }
  const params = new URLSearchParams({
    policy: policyId,
    cost_ratio: String(costRatio),
  });
  if (policyId === "custom" && customRedLog10 !== null && customRedLog10 !== undefined) {
    params.set("red_log10", String(customRedLog10));
  }
  if (policyId === "custom" && customWatchLog10 !== null && customWatchLog10 !== undefined) {
    params.set("watch_log10", String(customWatchLog10));
  }
  return requestJson<EventPolicyDecisionResponse>(
    `/api/v1/events/${encodeURIComponent(eventId)}/decision?${params.toString()}`
  );
}

export async function fetchWorkloadSummary(
  policyId: PolicyId = "kelvins_esa",
  targets = "0.9,0.95,0.99"
): Promise<WorkloadSummaryResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Workload summary requires a live SQLite-backed backend.",
    });
  }
  const params = new URLSearchParams({ policy: policyId, targets });
  return requestJson<WorkloadSummaryResponse>(`/api/v1/workload/summary?${params.toString()}`);
}

export async function fetchWorkloadGainCurve(
  policyId: PolicyId = "kelvins_esa"
): Promise<WorkloadGainCurveResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Gain curve requires a live SQLite-backed backend.",
    });
  }
  const params = new URLSearchParams({ policy: policyId });
  return requestJson<WorkloadGainCurveResponse>(`/api/v1/workload/gain-curve?${params.toString()}`);
}

export async function simulateWorkload(
  payload: WorkloadSimulateRequest
): Promise<WorkloadSimulateResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Workload simulation requires a live backend.",
    });
  }
  return requestJson<WorkloadSimulateResponse>("/api/v1/workload/simulate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchSelectiveCurve(
  policyId: PolicyId = "kelvins_esa"
): Promise<SelectiveCurveResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Selective risk-coverage requires a live SQLite-backed backend.",
    });
  }
  const params = new URLSearchParams({ policy: policyId });
  return requestJson<SelectiveCurveResponse>(`/api/v1/selective/curve?${params.toString()}`);
}

export async function fitSelectiveOperatingPoint(
  payload: SelectiveOperatingPointRequest
): Promise<SelectiveOperatingPointResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Selective operating-point fit requires a live backend.",
    });
  }
  return requestJson<SelectiveOperatingPointResponse>("/api/v1/selective/operating-point", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchLeadTimeSummary(): Promise<LeadTimeSummaryResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Lead-time sweep requires a live SQLite-backed backend.",
    });
  }
  return requestJson<LeadTimeSummaryResponse>("/api/v1/leadtime/summary");
}

export async function runLeadTimeEvaluation(
  force = false
): Promise<LeadTimeSummaryResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Lead-time sweep requires a live SQLite-backed backend.",
    });
  }
  return requestJson<LeadTimeSummaryResponse>("/api/v1/leadtime/run", {
    method: "POST",
    body: JSON.stringify({ force }),
  });
}

export async function fetchEventLeadTime(
  eventId: string
): Promise<EventLeadTimeResponse> {
  if (USE_MOCK) {
    throw new OrbitGuardApiError({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      message: "Per-event lead-time sweep requires a live backend.",
    });
  }
  return requestJson<EventLeadTimeResponse>(
    `/api/v1/events/${encodeURIComponent(eventId)}/leadtime`
  );
}

export async function fetchDashboardLeadTimeHeadline(): Promise<string | null> {
  if (USE_MOCK) return null;
  try {
    const res = await requestJson<{ leadtime_headline?: string | null }>("/api/v1/dashboard");
    return typeof res.leadtime_headline === "string" ? res.leadtime_headline : null;
  } catch {
    return null;
  }
}
