export type DecisionType = "MANOEUVRE" | "SAFE";
export type RiskTierType = "HIGH" | "ELEVATED" | "NOMINAL";
export type StabilityStatusType = "FIRM" | "BORDERLINE" | "FRAGILE";
export type AuditActionType = "APPROVE" | "OVERRIDE";
export type AuditEntryStatusType = AuditActionType | "PENDING";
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
  value: number | null;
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

export type TelemetryQualityStatus = "ROBUST" | "DILUTION_WATCH" | "SPARSE_OD";
export type TelemetryDeferralReason =
  | "NONE"
  | "EVIDENCE_INSUFFICIENCY"
  | "DECISION_FRAGILITY"
  | "BOTH";

export interface TelemetryQuality {
  status: TelemetryQualityStatus;
  deferral_reason: TelemetryDeferralReason;
  note: string;
}

export interface CrossModelAgreement {
  agrees: boolean;
  xgb_action: "MANOEUVRE" | "NO_MANOEUVRE";
  lgbm_action: "MANOEUVRE" | "NO_MANOEUVRE";
  lgbm_p_high_risk: number;
  lgbm_predicted_log10: number;
  lgbm_upper_90_log10: number;
  threshold_used: number;
  contradicts_upper_ci: boolean;
  note: string;
}

export interface StabilityReport {
  status: StabilityStatusType;
  score: number;
  flipped_any: boolean;
  checks: StabilityCheck[];
  summary: string;
  kept_count?: number;
  total_scenarios?: number;
  review_cutoff?: number;
  insufficient_history?: boolean;
  review_flag?: boolean;
  confidence_band?: "HIGH" | "MEDIUM" | "LOW";
  confidence_demoted?: boolean;
  cross_model_agreement?: CrossModelAgreement | null;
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
  stability_total?: number;
  stability_evaluated?: boolean;
  review_flag?: boolean;
  confidence_band?: "HIGH" | "MEDIUM" | "LOW";
  confidence_demoted?: boolean;
  telemetry_quality?: TelemetryQuality | null;
  actual_final_risk: number | null;
  priority_rank?: number | null;
  priority_score?: number | null;
}

export interface CuratedDemos {
  low_risk_event_id: string | null;
  rising_risk_event_id: string | null;
  fragile_event_id: string | null;
  sources?: Record<string, string> | null;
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
  review_flag?: boolean;
  confidence_band?: "HIGH" | "MEDIUM" | "LOW";
  confidence_demoted?: boolean;
  telemetry_quality?: TelemetryQuality | null;
  trust?: number | null;
  selective_outcome?: SelectiveOutcome | null;
  reasons?: EscalationReason[];
}

export interface EventReplayResponse {
  event_id: string;
  post_cutoff_cdms: CDMRecord[];
  final_risk: number;
  final_time_to_tca: number;
  tca_outcome_label: "HIGH_RISK" | "SAFE";
}

export interface EventForecast {
  event_id: string;
  forecasts: Array<{
    horizon_hours: 48 | 72 | 96 | 120;
    status: "ready" | "insufficient_history" | "model_unavailable";
    eligible_cdm_count: number;
    prediction: {
      predicted_final_risk_log10: number;
      dangerous_event_probability: number;
      prediction_interval: { lower_log10: number; upper_log10: number };
      recommendation: "MANOEUVRE" | "NO_MANOEUVRE";
      data_quality_warnings: string[];
    } | null;
  }>;
}

export interface CsvPreview {
  valid: boolean;
  total_rows: number;
  row_errors: Array<{ row: number; field?: string | null; message: string }>;
  missing_optional_columns: string[];
  events: Array<{ event_id: string; rows: number }>;
}

export interface ModelBenchmark {
  model: string;
  f2: number;
  recall: number;
  precision: number;
  pr_auc: number | null;
  roc_auc: number | null;
  brier: number | null;
  esa_kelvins_score: number;
  tp: number;
  fp: number;
  fn: number;
  f2_ci: [number, number] | null;
  recall_ci: [number, number] | null;
  precision_ci?: [number, number] | null;
  pr_auc_ci: [number, number] | null;
  kelvins_ci: [number, number] | null;
  is_primary?: boolean;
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
  recall_95_ci?: [number, number] | null;
  precision_95_ci?: [number, number] | null;
  is_primary?: boolean;
}

export interface EmpiricalStability {
  stability_score: number;
  firm_count: number;
  flagged_count: number;
  firm_error_rate: number;
  flagged_error_rate: number;
  error_rate_ratio: number | null;
  firm_missed_threat_rate: number;
  flagged_missed_threat_rate: number;
}

export interface ReliabilityBin {
  mean_pred: number;
  fraction_pos: number;
  count: number;
}

export interface LockedClassifierBenchmark {
  cohort: string;
  model_version: string;
  events: number;
  dangerous_events: number;
  recall: number;
  false_negatives: number;
  false_positives: number;
  decision_cost: number;
  previous_deployed_decision_cost: number;
  persistence_decision_cost: number;
  retained_interval_coverage: number;
  retained_interval_nominal_coverage: number;
  cost_reduction_vs_persistence_percent: number;
  paired_cost_difference_95_ci: Record<string, [number, number]>;
  limitations: string[];
}

export interface EvaluationReportResponse {
  model_version: string;
  bootstrap_resamples: number | null;
  test_event_count: number;
  test_positive_count: number;
  models: ModelBenchmark[];
  tradeoff_curve: TradeoffPoint[];
  empirical_stability: EmpiricalStability | null;
  locked_classifier_benchmark?: LockedClassifierBenchmark | null;
  historical_benchmark_scope?: string;
  validation_model_version?: string;
  reliability_bins: ReliabilityBin[];
  selected_classifier?: string;
  calibration_method?: string;
  split_method?: string;
  trained_at_utc?: string;
  validation_event_count?: number;
  validation_positive_count?: number;
  validation_source?: string | null;
  cost_reduction_vs_persistence_percent?: number | null;
  paired_cost_difference_95_ci?: Record<string, [number, number]> | null;
  limitations?: string[];
  phase1_evaluation?: EvaluateResponse | null;
}

export interface EvaluateBootstrapCI {
  estimate: number | null;
  ci_95: [number, number] | null;
}

export interface EvaluateModelMetrics {
  model_label: string;
  n_events: number;
  n_pos: number;
  low_positive_warning: boolean;
  missed_threats: number;
  unnecessary_burns: number;
  recall: number | null;
  precision: number | null;
  pr_auc: number | null;
  f2: number | null;
  brier_score: number | null;
  ece: number | null;
  mse_hr: number | null;
  rmse: number | null;
  kelvins_loss_L: number | null;
  ci_95: Record<string, EvaluateBootstrapCI>;
  empirical_90_coverage_active: number | null;
  empirical_90_coverage_unclipped: number | null;
  residual_q05: number | null;
  residual_q95: number | null;
}

export interface EvaluateMultiTierPolicyRow {
  policy_name: string;
  threshold_log10: number;
  n_events: number;
  n_pos: number;
  low_positive_warning: boolean;
  missed_threats: number;
  unnecessary_burns: number;
  recall: number | null;
  precision: number | null;
}

export interface EvaluateSelectivePoint {
  coverage: number;
  auto_decided: number;
  escalated: number;
  selective_risk: number | null;
  missed_threat_rate: number | null;
}

export interface EvaluateSelectiveSummary {
  n_events: number;
  retained_count: number;
  coverage: number | null;
  selective_risk: number | null;
  aurc: number | null;
  baseline_aurc: number | null;
  trust_cutoff: number;
  curve: EvaluateSelectivePoint[];
}

export interface EvaluateWorkloadSummary {
  n_events: number;
  n_pos: number;
  auto_cleared_count: number;
  human_review_count: number;
  auto_cleared_pct: number | null;
  human_review_pct: number | null;
  threats_caught_or_escalated_pct: number | null;
}

export interface EvaluateLomoMissionRow {
  mission_id: string | number;
  n_events: number;
  n_pos: number;
  low_positive_warning: boolean;
  recall: number | null;
  precision: number | null;
  pr_auc: number | null;
  missed_threats: number;
  unnecessary_burns: number;
}

export interface EvaluateLomoSummary {
  available: boolean;
  n_missions?: number;
  n_events?: number;
  n_pos?: number;
  overall_recall?: number | null;
  overall_pr_auc?: number | null;
  missions?: EvaluateLomoMissionRow[];
}

export interface EvaluateStabilityAudit {
  n_events?: number;
  flagged_events: number;
  unflagged_events: number;
  error_rate_flagged: number | null;
  error_rate_unflagged: number | null;
  error_rate_difference: number | null;
  error_rate_difference_95_ci: [number, number] | null;
  error_rate_ratio?: number | null;
  missed_threat_rate_flagged?: number | null;
  missed_threat_rate_unflagged?: number | null;
}

export interface EvaluateResponse {
  run_id: string;
  evaluated_at_utc: string;
  created_at_utc: string;
  split_name: string;
  model_version: string;
  dataset_sha256: string;
  dataset_label: string;
  is_synthetic: boolean;
  n_events_total: number;
  n_events_eligible: number;
  n_events: number;
  n_pos: number;
  low_positive_warning: boolean;
  bootstrap_resamples: number;
  bootstrap_seed: number;
  cost_ratio: number;
  decision_threshold: number;
  eligibility_filter: string;
  calibration_method: string | null;
  calibration_diagnostics: Record<string, unknown> | null;
  models: Record<string, EvaluateModelMetrics>;
  lomo_summary: EvaluateLomoSummary;
  stability_lab_audit: EvaluateStabilityAudit;
  multi_tier_policies: EvaluateMultiTierPolicyRow[];
  selective_risk_coverage: EvaluateSelectiveSummary;
  analyst_workload: EvaluateWorkloadSummary;
  advisory_notice: string;
  dataset_caveats: string[];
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
  action: AuditEntryStatusType;
  recommended_decision: DecisionType;
  final_decision: DecisionType;
  manoeuvre_probability: number | null;
  predicted_final_log10_risk: number | null;
  decision_threshold: number | null;
  cost_ratio: number | null;
  model_version: string;
  data_hash: string;
  operator_note: string;
  created_at: string;
  repeat_count?: number;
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
  dataset_label?: string;
  events_total?: number;
  eligible_events_total?: number;
  leadtime_available?: boolean;
  selective_operating_point_available?: boolean;
  metrics: Record<string, number | string | boolean>;
}

export type PolicyId = "kelvins_esa" | "nasa_cara" | "custom";
export type PolicyTier = "MANOEUVRE" | "WATCH" | "NO_MANOEUVRE";
export type SelectiveOutcome = "MANOEUVRE" | "NO_MANOEUVRE" | "ESCALATE";

export interface EscalationReason {
  code: string;
  text: string;
}

export interface PolicyDefinition {
  id: PolicyId;
  name: string;
  description: string;
  red_log10: number;
  red_pc: number;
  watch_log10: number | null;
  watch_pc: number | null;
  attention_log10: number | null;
  attention_pc: number | null;
  source_note: string;
  cost_ratio_default: number;
  allow_custom_threshold: boolean;
}

export interface PolicyListResponse {
  policies: PolicyDefinition[];
  active_model_version: string;
}

export interface BootstrapMetric {
  status: "ok" | "not_enough_data";
  message: string | null;
  estimate: number | null;
  ci_95: [number, number] | null;
  sample_size: number;
  positive_count: number;
  low_positives_warning: boolean;
  bootstrap_resamples: number | null;
  bootstrap_seed: number;
}

export interface PolicyMetricSummary {
  positives: number;
  recall: BootstrapMetric;
  missed_threats: number;
  missed_threats_ci_95: [number, number] | null;
  unnecessary_manoeuvres: number;
  unnecessary_manoeuvres_ci_95: [number, number] | null;
  pr_auc: BootstrapMetric;
  f2: BootstrapMetric;
  brier: BootstrapMetric;
}

export interface PolicyCurvePoint {
  cost_ratio: number;
  threshold: number;
  baseline_missed: number;
  baseline_unnecessary: number;
  model_missed: number;
  model_unnecessary: number;
}

export interface PolicyEvaluateRequest {
  policy_id: PolicyId;
  split?: "test";
  cost_ratio: number;
  red_log10?: number | null;
  watch_log10?: number | null;
}

export interface PolicyEvaluateResponse {
  run_id: string;
  created_at: string;
  cached: boolean;
  policy_id: PolicyId;
  policy_name: string;
  split_name: "test";
  model_version: string;
  data_hash: string;
  red_log10: number;
  watch_log10: number | null;
  cost_ratio: number;
  decision_threshold: number;
  n_events: number;
  n_positive: number;
  low_statistical_power: boolean;
  status: "ok" | "insufficient_positives";
  estimation_mode: "calibrated_classifier" | "regression_based_estimate";
  estimation_label: string;
  source_note: string;
  baseline: PolicyMetricSummary;
  model: PolicyMetricSummary;
  curve: PolicyCurvePoint[];
  advisory_notice: string;
  dataset_caveats: string[];
}

export interface EventPolicyDecisionResponse {
  event_id: string;
  policy_id: PolicyId;
  policy_name: string;
  decision: "MANOEUVRE" | "NO_MANOEUVRE";
  binary_decision: "MANOEUVRE" | "NO_MANOEUVRE";
  outcome: SelectiveOutcome;
  tier: PolicyTier;
  trust: number;
  reasons: EscalationReason[];
  p_high: number;
  p_watch: number | null;
  threshold_used: number;
  watch_threshold_used: number | null;
  confidence: number;
  red_log10: number;
  watch_log10: number | null;
  cost_ratio: number;
  estimation_mode: "calibrated_classifier" | "regression_based_estimate";
  estimation_label: string;
  source_note: string;
  advisory_notice: string;
}

export interface WorkloadTargetRow {
  target_recall: number;
  k_ours: BootstrapMetric;
  k_baseline: BootstrapMetric;
  workload_reduction: BootstrapMetric;
  alert_reduction: BootstrapMetric;
  ours_false_alerts: number;
  baseline_false_alerts: number;
}

export interface WorkloadSummaryResponse {
  run_id: string;
  created_at: string;
  cached: boolean;
  policy_id: PolicyId;
  model_version: string;
  data_hash: string;
  n_events: number;
  n_positive: number;
  low_statistical_power: boolean;
  status: "ok" | "insufficient_positives";
  targets: WorkloadTargetRow[];
  advisory_notice: string;
  dataset_caveats: string[];
}

export interface WorkloadGainPoint {
  review_fraction: number;
  ours_recall: number;
  baseline_recall: number;
  random_recall: number;
  events_reviewed: number;
}

export interface WorkloadGainCurveResponse {
  run_id: string;
  created_at: string;
  policy_id: PolicyId;
  model_version: string;
  n_events: number;
  n_positive: number;
  low_statistical_power: boolean;
  status: "ok" | "insufficient_positives";
  tie_handling: string;
  points: WorkloadGainPoint[];
  advisory_notice: string;
}

export interface WorkloadSimulateRequest {
  policy_id: PolicyId;
  capacity_fraction?: number;
  capacity_events_per_day?: number;
  total_events_per_day?: number;
  minutes_per_event?: number;
}

export interface WorkloadSimulateResponse {
  policy_id: PolicyId;
  model_version: string;
  capacity_fraction: number;
  events_reviewed: number;
  n_events: number;
  n_positive: number;
  status: "ok" | "insufficient_positives";
  ours_recall_achieved: number | null;
  baseline_recall_achieved: number | null;
  ours_dangerous_missed: number;
  baseline_dangerous_missed: number;
  hours_saved: number | null;
  advisory_notice: string;
}

export interface SelectiveCurvePoint {
  coverage: number;
  auto_decided: number;
  escalated: number;
  error_rate: number;
  missed_threat_rate: number;
}

export interface SelectiveAurcMetric {
  estimate: number | null;
  ci_95: [number, number] | null;
}

export interface SelectiveCurveResponse {
  run_id: string;
  created_at: string;
  cached: boolean;
  policy_id: PolicyId;
  model_version: string;
  n_events: number;
  n_positive: number;
  low_statistical_power: boolean;
  status: "ok" | "insufficient_positives";
  ours_aurc: SelectiveAurcMetric;
  baseline_aurc: SelectiveAurcMetric;
  improvement_observed: boolean;
  honesty_note: string;
  ours_curve: SelectiveCurvePoint[];
  baseline_curve: SelectiveCurvePoint[];
  advisory_notice: string;
}

export interface SelectiveOperatingPointRequest {
  policy_id: PolicyId;
  target_missed_rate?: number;
  max_escalation_rate?: number;
}

export interface SelectiveOperatingPointResponse {
  policy_id: PolicyId;
  model_version: string;
  trust_cutoff: number;
  validation_coverage: number;
  validation_escalation_rate: number;
  validation_error_rate: number;
  validation_missed_threat_rate: number;
  test_coverage: number;
  test_escalation_rate: number;
  test_error_rate: number;
  test_missed_threat_rate: number;
  advisory_notice: string;
}

export interface LeadTimeCutoffMetric {
  cutoff_days: number;
  n_events: number;
  n_positive: number;
  low_statistical_power: boolean;
  ours_recall: BootstrapMetric;
  baseline_recall: BootstrapMetric;
  ours_missed_threats: number;
  ours_unnecessary: number;
  baseline_missed_threats: number;
  baseline_unnecessary: number;
  headline: string;
}

export interface LeadTimeSummaryResponse {
  run_id: string;
  created_at: string;
  cached: boolean;
  model_version: string;
  data_hash: string;
  cutoffs: number[];
  n_test_events: number;
  n_common_events: number;
  all_available: LeadTimeCutoffMetric[];
  common_subset: LeadTimeCutoffMetric[];
  earliest_stable_distribution: Record<string, number>;
  earliest_correct_distribution: Record<string, number>;
  honesty_note: string;
  advisory_notice: string;
}

export interface LeadTimeEventPoint {
  c: number;
  available: boolean;
  decision: "MANOEUVRE" | "NO_MANOEUVRE" | null;
  p_high: number | null;
  interval: [number, number] | null;
  threshold: number | null;
}

export interface EventLeadTimeResponse {
  event_id: string;
  cutoffs: LeadTimeEventPoint[];
  earliest_stable: number | null;
  flips: number;
  advisory_notice: string;
}
