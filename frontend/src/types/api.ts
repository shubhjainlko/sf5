export type DecisionType = "MANOEUVRE" | "SAFE";
export type RiskTierType = "HIGH" | "ELEVATED" | "NOMINAL";
export type StabilityStatusType = "FIRM" | "BORDERLINE" | "FRAGILE";
export type AuditActionType = "APPROVE" | "OVERRIDE";
export type EventQueueFilter = "all" | "flagged" | "manoeuvre" | "safe";
export type ConsoleTab =
  | "landing"
  | "mission"
  | "event"
  | "replay"
  | "stability"
  | "tradeoff"
  | "evaluation"
  | "audit";

export interface CDMRecord {
  time_to_tca: number;
  risk: number;
  miss_distance: number;
  relative_speed: number;
  c_sigma_r: number;
  c_sigma_t: number;
  c_sigma_n: number;
  t_sigma_r: number;
  t_sigma_t: number;
  t_sigma_n: number;
  max_risk_estimate: number;
  mahalanobis_distance: number;
}

export interface FeatureDriver {
  feature: string;
  value: number;
  importance: number;
  z_score: number;
  shap_value: number;
  narrative: string;
}

export interface StabilityCheck {
  name: string;
  perturbed_probability: number;
  perturbed_decision: DecisionType;
  flipped: boolean;
  detail: string;
  delta_probability: number;
}

export interface StabilityReport {
  status: StabilityStatusType;
  score: number;
  flipped_any: boolean;
  checks: StabilityCheck[];
  summary: string;
}

export interface BaselineComparison {
  persistence_decision: DecisionType;
  persistence_last_risk: number;
  orbitguard_decision: DecisionType;
  baseline_missed_threat: boolean;
}

export interface EventSummary {
  event_id: string;
  cdm_count: number;
  latest_time_to_tca: number;
  last_risk: number;
  max_risk: number;
  last_miss_distance: number;
  manoeuvre_probability: number;
  predicted_final_log10_risk: number;
  decision: DecisionType;
  risk_tier: RiskTierType;
  stability_status: StabilityStatusType;
  stability_score: number;
  stability_passed: number;
  actual_final_risk: number | null;
}

export interface CuratedDemos {
  low_risk_event_id: string | null;
  rising_risk_event_id: string | null;
  fragile_event_id: string | null;
}

export interface EventListResponse {
  total: number;
  manoeuvre_count: number;
  flagged_count: number;
  cutoff_days: number;
  decision_threshold: number;
  cost_ratio: number;
  pitch_demo_event_id: string | null;
  curated_demos: CuratedDemos;
  events: EventSummary[];
}

export interface EventDetailResponse {
  audit_id?: number;
  summary: EventSummary;
  cdm_history: CDMRecord[];
  key_drivers: FeatureDriver[];
  risk_confidence_interval: [number, number];
  baseline_comparison: BaselineComparison;
  stability: StabilityReport;
  cutoff_days: number;
  decision_threshold: number;
  dropped_post_cutoff_rows: number;
  model_version: string;
  data_hash: string;
}

export interface EventReplayResponse {
  event_id: string;
  post_cutoff_cdms: CDMRecord[];
  final_risk: number;
  final_time_to_tca: number;
  tca_outcome_label: "HIGH_RISK" | "SAFE";
}

export interface ModelBenchmark {
  model: string;
  f2: number;
  recall: number;
  precision: number;
  pr_auc: number;
  roc_auc: number;
  brier: number;
  esa_kelvins_score: number;
  tp: number;
  fp: number;
  fn: number;
  f2_ci: [number, number];
  recall_ci: [number, number];
  pr_auc_ci: [number, number];
  kelvins_ci: [number, number];
}

export interface TradeoffPoint {
  model: string;
  cost_ratio: number;
  threshold: number;
  missed_threat_rate: number;
  burn_rate: number;
  missed_threats: number;
  false_positives: number;
  f2: number;
}

export interface EmpiricalStability {
  stability_score: number;
  firm_count: number;
  flagged_count: number;
  firm_error_rate: number;
  flagged_error_rate: number;
  error_rate_ratio: number;
  firm_missed_threat_rate: number;
  flagged_missed_threat_rate: number;
}

export interface ReliabilityBin {
  mean_pred: number;
  fraction_pos: number;
  count: number;
}

export interface EvaluationReportResponse {
  model_version: string;
  bootstrap_resamples: number;
  test_event_count: number;
  test_positive_count: number;
  models: ModelBenchmark[];
  tradeoff_curve: TradeoffPoint[];
  empirical_stability: EmpiricalStability;
  reliability_bins: ReliabilityBin[];
}

export interface AuditActionRequest {
  event_id: string;
  action: AuditActionType;
  threshold_override?: number;
  cost_ratio?: number;
  operator_note: string;
}

export interface AuditLogEntry {
  id: number;
  event_id: string;
  action: AuditActionType;
  recommended_decision: DecisionType;
  final_decision: DecisionType;
  manoeuvre_probability: number;
  predicted_final_log10_risk: number;
  decision_threshold: number;
  cost_ratio: number;
  model_version: string;
  data_hash: string;
  operator_note: string;
  created_at: string;
}

export interface AuditLogListResponse {
  total: number;
  entries: AuditLogEntry[];
}

export interface PredictRequest {
  event_id: string;
  cdms: CDMRecord[];
  threshold_override?: number;
  cost_ratio?: number;
}

export interface PredictResponse {
  event_id: string;
  manoeuvre_probability: number;
  predicted_final_log10_risk: number;
  risk_confidence_interval: [number, number];
  decision: DecisionType;
  risk_tier: RiskTierType;
  decision_threshold: number;
  cdm_count_used: number;
  dropped_post_cutoff_rows: number;
  key_drivers: FeatureDriver[];
}

export interface StabilityRequest {
  event_id: string;
  cdms?: CDMRecord[];
  threshold_override?: number;
  cost_ratio?: number;
}

export interface HealthResponse {
  status: string;
  model_loaded: boolean;
  database_backend: string;
  cutoff_hours: number;
  decision_threshold: number;
  default_cost_ratio: number;
  cost_ratio_thresholds: Record<string, number>;
  dataset_source: string;
  is_synthetic: boolean;
  metrics: Record<string, number | string | boolean>;
}
