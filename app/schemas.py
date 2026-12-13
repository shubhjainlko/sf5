"""Public HTTP request and response models."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, JsonValue, StringConstraints, model_validator

Probability = Annotated[FiniteFloat, Field(ge=0, le=1)]
Measurement = Annotated[FiniteFloat, Field(ge=-1e12, le=1e12)]
Horizon = Literal[48, 72, 96, 120]
Recommendation = Literal["MANOEUVRE", "NO_MANOEUVRE"]
RiskFilter = Literal["all", "elevated", "below_threshold"]
EventId = Annotated[str, Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9_.-]+$")]


class CDMInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    time_to_tca: Annotated[FiniteFloat, Field(ge=-3650, le=3650, description="Days from CDM creation to TCA")]
    risk: Annotated[FiniteFloat, Field(le=0, ge=-1000, description="Base-10 log of recorded collision probability")] | None = None
    miss_distance: Annotated[Measurement, Field(description="Miss distance in meters")] | None = None
    relative_speed: Annotated[Measurement, Field(description="Relative speed in meters per second")] | None = None
    max_risk_estimate: Measurement | None = None
    max_risk_scaling: Measurement | None = None
    t_sigma_r: Measurement | None = None
    t_sigma_t: Measurement | None = None
    t_sigma_n: Measurement | None = None
    c_sigma_r: Measurement | None = None
    c_sigma_t: Measurement | None = None
    c_sigma_n: Measurement | None = None
    t_ct_r: Measurement | None = None
    t_cn_r: Measurement | None = None
    c_ct_r: Measurement | None = None
    c_cn_r: Measurement | None = None
    t_span: Measurement | None = None
    c_span: Measurement | None = None
    t_actual_od_span: Measurement | None = None
    c_actual_od_span: Measurement | None = None
    t_obs_available: Measurement | None = None
    c_obs_available: Measurement | None = None
    t_obs_used: Measurement | None = None
    c_obs_used: Measurement | None = None
    t_rcs_estimate: Measurement | None = None
    c_rcs_estimate: Measurement | None = None
    F10: Measurement | None = None
    AP: Measurement | None = None
    c_object_type: Annotated[str, Field(max_length=40)] | None = None


class PredictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_id: EventId
    horizon_hours: Horizon = 48
    observations: Annotated[list[CDMInput], Field(min_length=1, max_length=1000)] | None = None
    include_explanation: bool = True


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_id: EventId
    observations: Annotated[list[CDMInput], Field(min_length=1, max_length=1000)]
    include_explanation: bool = False


class HorizonEligibility(BaseModel):
    horizon_hours: Horizon
    status: Literal["ready", "insufficient_history"]
    eligible_cdm_count: int
    usable_risk_count: int


class CSVRowError(BaseModel):
    row: int
    field: str | None = None
    message: str


class CSVEventPreview(BaseModel):
    event_id: EventId
    rows: int
    exact_duplicate_rows: int
    additional_rows_at_tied_times: int
    missing_values: dict[str, int]
    horizons: list[HorizonEligibility]


class CSVPreview(BaseModel):
    valid: bool
    raw_file_sha256: str
    time_to_tca_unit: Literal["days"] = "days"
    risk_unit: Literal["log10"] = "log10"
    columns: list[str]
    missing_optional_columns: list[str]
    total_rows: int
    invalid_rows: int
    row_errors: list[CSVRowError]
    events: list[CSVEventPreview]


class PredictionInterval(BaseModel):
    lower_log10: float
    upper_log10: float
    lower_probability: Probability
    upper_probability: Probability
    nominal_coverage: Probability
    method: str


class Factor(BaseModel):
    feature: str
    value: float | None
    contribution: float
    direction: Literal["increases", "decreases", "neutral"]
    description: str


class FeatureImportance(BaseModel):
    feature: str
    importance: float


class GlobalImportance(BaseModel):
    method: str
    features: list[FeatureImportance]


class ClassifierGateExplanation(BaseModel):
    latest_observed_risk_log10: FiniteFloat
    observation_freshness_hours: FiniteFloat
    elevated_risk_log10: FiniteFloat
    freshness_limit_hours: FiniteFloat
    catboost_raw_log_odds: FiniteFloat
    displayed_shap_sum: FiniteFloat
    remaining_shap_sum: FiniteFloat
    catboost_raw_probability: Probability
    catboost_calibrated_probability: Probability
    persistence_calibrated_probability: Probability
    persistence_weight: Probability
    blended_probability_before_final_calibration: Probability
    persistence_gate_delta: FiniteFloat
    post_gate_calibration_delta: FiniteFloat
    final_calibrated_probability: Probability


class Explanation(BaseModel):
    method: str
    scale: str
    reference_output: float
    model_version: str
    main_contributing_factors: list[Factor]
    global_importance: GlobalImportance
    interpretation: str
    catboost_persistence_gate: ClassifierGateExplanation | None = None


class StabilityReviewRules(BaseModel):
    agreement_threshold: Probability
    width_threshold_log10: FiniteFloat
    source: str


class TelemetryQuality(BaseModel):
    status: Literal["ROBUST", "DILUTION_WATCH", "SPARSE_OD"]
    deferral_reason: Literal["NONE", "EVIDENCE_INSUFFICIENCY", "DECISION_FRAGILITY", "BOTH"]
    note: str


class StabilitySummary(BaseModel):
    observation_stability: Probability | None
    valid_scenarios: int
    agreeing_scenarios: int
    kept_count: int | None = None
    total_scenarios: int | None = None
    stability_label: Literal["FIRM", "BORDERLINE", "FRAGILE"] | None = None
    review_cutoff: Probability = 0.80
    insufficient_history: bool = False
    review_flag: bool = False
    confidence_band: Literal["HIGH", "MEDIUM", "LOW"] | None = None
    confidence_demoted: bool = False
    summary_text: str | None = None
    cross_model_agreement: dict[str, JsonValue] | None = None
    minimum_valid_scenarios: int
    review_rules: StabilityReviewRules
    human_review_required: bool
    review_reasons: list[str]


class PredictionReview(BaseModel):
    mandatory_human_approval: Literal[True] = True
    priority_review: bool
    stability_lab_review_required: bool
    uncertainty_warning: bool
    uncertainty_warning_codes: list[str]
    data_quality_warnings: list[str]
    reasons: list[str]
    recommendation: Recommendation
    dangerous_event_probability: Probability
    observation_stability: Probability | None
    recommendation_confidence: Probability | None


class ObservationScenario(BaseModel):
    scenario_name: str
    description: str
    status: Literal["valid", "insufficient_history", "unchanged", "duplicate"]
    removed_cdms: int
    original_recommendation: Recommendation
    scenario_recommendation: Recommendation | None
    original_dangerous_event_probability: Probability
    scenario_dangerous_event_probability: Probability | None
    probability_change: FiniteFloat | None
    decision_flip: bool | None
    data_quality_warnings: list[str]


class CostPolicyScenario(BaseModel):
    scenario_name: Literal["validation_cost_ratio"]
    status: Literal["valid"]
    miss_to_false_positive_cost_ratio: FiniteFloat
    decision_threshold: Probability
    original_recommendation: Recommendation
    scenario_recommendation: Recommendation
    original_dangerous_event_probability: Probability
    scenario_dangerous_event_probability: Probability
    probability_change: Literal[0.0]
    decision_flip: bool
    data_quality_warnings: list[str]


class StabilityReport(StabilitySummary):
    event_id: str
    horizon_hours: Horizon
    model_version: str
    seed: int
    original_recommendation: Recommendation
    original_dangerous_event_probability: Probability
    data_quality_warnings: list[str]
    observation_scenarios: list[ObservationScenario]
    scenarios: list[ObservationScenario] | None = None
    cost_policy_scenarios: list[CostPolicyScenario]


class StabilityRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_id: EventId
    horizon_hours: Horizon = 48
    seed: Annotated[int, Field(ge=0, le=2**32 - 1)] = 42
    cost_ratios: Annotated[list[Annotated[FiniteFloat, Field(gt=0, le=1e6)]], Field(max_length=8)] | None = None
    observations: Annotated[list[CDMInput], Field(min_length=1, max_length=1000)] | None = None


class ReviewGroupMetrics(BaseModel):
    events: int
    dangerous_events: int
    false_negatives: int
    false_positives: int
    classification_errors: int
    classification_error_rate: Probability | None
    dangerous_event_recall: Probability | None
    dangerous_event_recall_95_ci: list[Probability] | None
    regression_mae_log10: FiniteFloat | None


class ReviewAnalysis(BaseModel):
    groups: dict[Literal["flagged", "unflagged"], ReviewGroupMetrics]
    events: int
    review_workload: Probability
    error_concentration: Probability | None
    history_with_insufficient_scenarios: int
    unstable_events: int
    bootstrap_replicates: int
    bootstrap_95_ci: dict[str, list[FiniteFloat] | None]


class FrozenReplayAnalysis(ReviewAnalysis):
    model_version: str
    review_rules: StabilityReviewRules


class ReviewRuleSelection(BaseModel):
    agreement_threshold: Probability
    width_threshold_log10: FiniteFloat
    width_quantile: Probability
    validation_workload: Probability
    validation_error_concentration: Probability
    utility: FiniteFloat


class DevelopmentReviewAnalysis(BaseModel):
    review_rules: ReviewRuleSelection
    reference_threshold: Probability
    reference_model: str
    analysis: ReviewAnalysis


class StabilityMetrics(BaseModel):
    protocol: str
    development_holdout: DevelopmentReviewAnalysis
    frozen_v1_replay: dict[str, FrozenReplayAnalysis]
    review_rules: dict[str, StabilityReviewRules]


class Prediction(BaseModel):
    event_id: str
    horizon_hours: Horizon
    cutoff_time_to_tca_hours: int
    eligible_cdm_count: int
    latest_observed_risk_log10: float
    latest_observed_risk_probability: Probability
    predicted_final_risk_log10: float
    predicted_final_risk_probability: Probability
    dangerous_event_probability: Probability
    probability_calibration: str
    recommendation_confidence: Probability | None
    prediction_interval: PredictionInterval
    recommendation: Recommendation
    physical_risk_threshold_log10: float
    physical_risk_threshold_probability: Probability
    decision_threshold: Probability
    miss_cost: float
    unnecessary_cost: float
    data_quality_warnings: list[str]
    human_review_required: bool
    model_version: str
    model_name: str
    risk_model_name: str
    advisory: Literal[True]
    explanation: Explanation | None
    audit_id: int
    stability: StabilitySummary | None = None
    review: PredictionReview
    review_flag: bool = False
    stability_label: Literal["FIRM", "BORDERLINE", "FRAGILE"] | None = None
    confidence_band: Literal["HIGH", "MEDIUM", "LOW"] | None = None
    confidence_demoted: bool = False
    telemetry_quality: TelemetryQuality | None = None
    trust: Probability | None = None
    selective_outcome: Literal["MANOEUVRE", "NO_MANOEUVRE", "ESCALATE"] | None = None
    reasons: list[dict[str, str]] | None = None


class OperatorDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["approve", "override"]
    decision: Recommendation | None = None
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)] | None = None

    @model_validator(mode="after")
    def validate_action(self):
        if self.action == "override" and (self.reason is None or self.decision is None):
            raise ValueError("Overrides require a different recommendation and a reason.")
        return self


class OperatorDecision(BaseModel):
    audit_id: int
    event_id: str
    model_version: str
    horizon_hours: Horizon
    original_recommendation: Recommendation
    action: Literal["approve", "override"]
    operator_decision: Recommendation
    reason: str | None
    recorded_at_utc: str
    physical_risk_threshold_probability: Probability
    decision_threshold: Probability
    miss_cost: float
    unnecessary_cost: float
    stability: StabilitySummary | None
    advisory: Literal[True]


class InputProvenance(BaseModel):
    raw_file_sha256: str | None
    eligible_observations_sha256: str
    normalization_version: str
    feature_pipeline_version: str


class AuditHistoryItem(BaseModel):
    audit_id: int
    event_id: EventId
    predicted_at_utc: str
    model_recommendation: Recommendation
    operator_action: Literal["approve", "override"] | None
    selected_action: Recommendation | None
    override_reason: str | None
    operator_recorded_at_utc: str | None
    model_version: str
    horizon_hours: Horizon
    dangerous_event_probability: Probability | None = None
    predicted_final_risk_log10: float | None = None
    decision_threshold: Probability | None = None
    miss_cost: float | None = None
    unnecessary_cost: float | None = None
    source: str
    provenance: InputProvenance | None
    stability: StabilitySummary | None
    review_reasons: list[str]
    trust: Probability | None = None
    outcome: Literal["MANOEUVRE", "NO_MANOEUVRE", "ESCALATE"] | None = None
    reasons: list[dict[str, str]] | None = None
    advisory: Literal[True] = True


class AuditHistory(BaseModel):
    total: int
    offset: int
    limit: int
    items: list[AuditHistoryItem]


class RiskObservation(BaseModel):
    time_to_tca_hours: float
    risk_log10: float | None
    risk_probability: Probability | None
    miss_distance_m: float | None
    relative_speed_mps: float | None


class EventHistory(BaseModel):
    event_id: str
    horizon_hours: Horizon
    cutoff_time_to_tca_hours: int
    items: list[RiskObservation]


class EventItem(BaseModel):
    event_id: str
    eligible_cdm_count: int
    latest_observed_risk_log10: float
    latest_observed_risk_probability: Probability
    latest_observation_time_to_tca_hours: float
    latest_risk_elevated: bool
    priority_rank: int | None = None
    priority_score: Probability | None = None
    predicted_final_risk_log10: float | None = None


class DemoPresets(BaseModel):
    low_risk: str
    rising_risk: str
    fragile: str
    sources: dict[str, str] | None = None


class EventPage(BaseModel):
    horizon_hours: Horizon
    total: int
    offset: int
    limit: int
    demo_presets: DemoPresets | None = None
    items: list[EventItem]
    advisory_manoeuvre_count: int | None = None


class Replay(BaseModel):
    history: EventHistory
    baseline_final_risk_log10: float
    baseline_final_risk_probability: Probability
    prediction: Prediction
    outcome_url: str


class Outcome(BaseModel):
    event_id: str
    final_risk_log10: float
    final_risk_probability: Probability
    final_time_to_tca_hours: float
    dangerous: bool
    physical_risk_threshold_log10: float
    target: Literal["final_recorded_cdm_risk"]
    post_cutoff_cdms: list[RiskObservation] = Field(default_factory=list)


class ForecastItem(BaseModel):
    horizon_hours: Horizon
    status: Literal["ready", "insufficient_history", "model_unavailable"]
    prediction: Prediction | None
    eligible_cdm_count: int = 0
    latest_observed_risk_log10: float | None = None
    persistence_final_risk_log10: float | None = None


class EventForecast(BaseModel):
    event_id: str
    forecasts: list[ForecastItem]


class Health(BaseModel):
    status: Literal["ok", "degraded"]
    model_status: Literal["ready", "unavailable"]
    available_horizons: list[Horizon]
    audit_status: Literal["ready", "unavailable"]
    leadtime_available: bool
    selective_operating_point_available: bool
    dataset_label: str | None = None
    is_synthetic: bool | None = None
    events_total: int | None = None
    eligible_events_total: int | None = None


class ModelInfo(BaseModel):
    model_version: str
    horizon_hours: Horizon
    classifier: str
    risk_regression: str
    physical_risk_threshold_log10: float
    decision_threshold: Probability
    calibration_method: str
    nominal_coverage: Probability
    features: list[str]
    regression_model_version: str | None = None
    classifier_features: list[str] | None = None


class Models(BaseModel):
    status: Literal["ready", "unavailable"]
    items: list[ModelInfo]
    classifier_release_status: Literal["active", "legacy", "fallback"] | None = None


class DecisionSummary(BaseModel):
    events: int
    high_risk_events: int
    recall: float
    precision: float
    missed_dangerous_events: int
    unnecessary_manoeuvre_proxy: int


class BenchmarkSummary(DecisionSummary):
    pr_auc: float | None


class Dashboard(BaseModel):
    name: Literal["OrbitGuard AI"] = "OrbitGuard AI"
    tagline: str
    status: Literal["ready", "unavailable"]
    available_horizons: list[Horizon]
    replay_event_count: int
    default_horizon_hours: Literal[48] = 48
    physical_risk_threshold_log10: float | None
    baseline: BenchmarkSummary | None
    classifier: BenchmarkSummary | None
    active_48h_model_version: str | None = None
    benchmark_scope: str | None = None
    leadtime_headline: str | None = None


class LockedClassifierEvaluation(BaseModel):
    cohort: str
    model_version: str
    horizon_hours: Literal[48]
    events: int
    dangerous_events: int
    target: str
    recall: Probability
    false_negatives: int
    false_positives: int
    decision_cost: FiniteFloat
    persistence_decision_cost: FiniteFloat
    previous_deployed_decision_cost: FiniteFloat
    cost_reduction_vs_previous_percent: FiniteFloat
    cost_reduction_vs_persistence_percent: FiniteFloat
    dangerous_miss_reduction_vs_previous_percent: FiniteFloat
    paired_cost_difference_95_ci: dict[str, tuple[FiniteFloat, FiniteFloat]]
    paired_cost_difference_direction: str
    retained_regression_log10_mae: FiniteFloat
    retained_interval_coverage: Probability
    retained_interval_nominal_coverage: Probability
    limitations: list[str]


class Metrics(BaseModel):
    split_method: str
    chronological: bool
    seed: int
    pr_auc_definition: str
    trained_at_utc: str
    software_versions: dict[str, str]
    horizons: dict[str, dict[str, JsonValue]]
    locked_classifier_evaluation: LockedClassifierEvaluation | None = None
    historical_benchmark_scope: str | None = None


class DataQuality(BaseModel):
    dataset_audit: dict[str, JsonValue]
    warning_definitions: dict[str, str]


class Reliability(BaseModel):
    horizons: dict[str, dict[str, JsonValue]]


class SimulationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    horizon_hours: Horizon = 48
    miss_cost: Annotated[FiniteFloat, Field(gt=0, le=1e9)] = 20
    unnecessary_cost: Annotated[FiniteFloat, Field(gt=0, le=1e9)] = 1
    thresholds: Annotated[list[Probability], Field(min_length=1, max_length=100)] | None = None


class SimulationPoint(DecisionSummary):
    threshold: Probability
    true_positives: int
    true_negatives: int
    false_positives: int
    false_negatives: int
    confusion_matrix: list[list[int]]
    recall_95_ci: list[float] | None
    precision_95_ci: list[float] | None
    f1: float
    f2: float
    balanced_accuracy: float | None
    mcc: float | None
    relative_cost: float


class Simulation(BaseModel):
    partition: Literal["validation"]
    horizon_hours: Horizon
    model_version: str
    probability_calibration: str
    physical_risk_threshold_log10: float
    miss_cost: float
    unnecessary_cost: float
    probability_cost_threshold: Probability
    validation_optimal: SimulationPoint
    points: list[SimulationPoint]
    validation_source: str | None = None


class ErrorDetail(BaseModel):
    code: str
    message: str
    fields: list[dict[str, JsonValue]] | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail


class BootstrapMetric(BaseModel):
    status: Literal["ok", "not_enough_data"]
    message: str | None = None
    estimate: FiniteFloat | None = None
    ci_95: list[FiniteFloat] | None = None
    sample_size: int
    positive_count: int
    low_positives_warning: bool
    bootstrap_resamples: int
    bootstrap_seed: int


class EvaluationRunMetadata(BaseModel):
    run_id: str
    feature_key: str
    split_name: str
    model_version: str
    dataset_sha256: str
    created_at_utc: str
    sample_size: int
    positive_count: int
    low_positives_warning: bool
    bootstrap_resamples: int
    bootstrap_seed: int
    advisory_notice: str = "Recommendation only. An operator approves every action."
    dataset_caveats: list[str] = Field(
        default_factory=lambda: [
            "Final recorded CDM risk is a proxy label, not an observed collision.",
            "ESA Kelvins sets over-represent high-risk events; relative baseline comparison on identical events is the primary claim.",
        ]
    )


PolicyId = Literal["kelvins_esa", "nasa_cara", "custom"]
PolicyTier = Literal["MANOEUVRE", "WATCH", "NO_MANOEUVRE"]


class PolicyDefinition(BaseModel):
    id: PolicyId
    name: str
    description: str
    red_log10: FiniteFloat
    red_pc: Probability
    watch_log10: FiniteFloat | None = None
    watch_pc: Probability | None = None
    attention_log10: FiniteFloat | None = None
    attention_pc: Probability | None = None
    source_note: str
    cost_ratio_default: Annotated[FiniteFloat, Field(gt=0, le=1e6)]
    allow_custom_threshold: bool = False


class PolicyListResponse(BaseModel):
    policies: list[PolicyDefinition]
    active_model_version: str


class PolicyEvaluateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    policy_id: PolicyId = "kelvins_esa"
    split: Literal["test"] = "test"
    cost_ratio: Annotated[FiniteFloat, Field(gt=0, le=1e6)] = 20.0
    red_log10: Annotated[FiniteFloat, Field(ge=-20.0, le=0.0)] | None = None
    watch_log10: Annotated[FiniteFloat, Field(ge=-20.0, le=0.0)] | None = None


class PolicyMetricSummary(BaseModel):
    positives: int
    recall: BootstrapMetric
    missed_threats: int
    missed_threats_ci_95: list[FiniteFloat] | None = None
    unnecessary_manoeuvres: int
    unnecessary_manoeuvres_ci_95: list[FiniteFloat] | None = None
    pr_auc: BootstrapMetric
    f2: BootstrapMetric
    brier: BootstrapMetric


class PolicyCurvePoint(BaseModel):
    cost_ratio: float
    threshold: Probability
    baseline_missed: int
    baseline_unnecessary: int
    model_missed: int
    model_unnecessary: int


class PolicyEvaluateResponse(BaseModel):
    run_id: str
    created_at: str
    cached: bool
    policy_id: PolicyId
    policy_name: str
    split_name: Literal["test"] = "test"
    model_version: str
    data_hash: str
    red_log10: FiniteFloat
    watch_log10: FiniteFloat | None = None
    cost_ratio: FiniteFloat
    decision_threshold: Probability
    n_events: int
    n_positive: int
    low_statistical_power: bool
    status: Literal["ok", "insufficient_positives"]
    estimation_mode: Literal["calibrated_classifier", "regression_based_estimate"]
    estimation_label: str
    source_note: str
    baseline: PolicyMetricSummary
    model: PolicyMetricSummary
    curve: list[PolicyCurvePoint]
    advisory_notice: str = "Recommendation only. An operator approves every action."
    dataset_caveats: list[str]


class EscalationReason(BaseModel):
    code: str
    text: str


SelectiveOutcome = Literal["MANOEUVRE", "NO_MANOEUVRE", "ESCALATE"]


class EventPolicyDecisionResponse(BaseModel):
    event_id: EventId
    policy_id: PolicyId
    policy_name: str
    decision: Recommendation
    binary_decision: Recommendation
    outcome: SelectiveOutcome
    tier: PolicyTier
    trust: Probability
    reasons: list[EscalationReason] = Field(default_factory=list)
    p_high: Probability
    p_watch: Probability | None = None
    threshold_used: Probability
    watch_threshold_used: Probability | None = None
    confidence: Probability
    red_log10: FiniteFloat
    watch_log10: FiniteFloat | None = None
    cost_ratio: FiniteFloat
    estimation_mode: Literal["calibrated_classifier", "regression_based_estimate"]
    estimation_label: str
    source_note: str
    advisory_notice: str = "Recommendation only. An operator approves every action."


class WorkloadTargetRow(BaseModel):
    target_recall: Probability
    k_ours: BootstrapMetric
    k_baseline: BootstrapMetric
    workload_reduction: BootstrapMetric
    alert_reduction: BootstrapMetric
    ours_false_alerts: int
    baseline_false_alerts: int


class WorkloadSummaryResponse(BaseModel):
    run_id: str
    created_at: str
    cached: bool
    policy_id: PolicyId
    model_version: str
    data_hash: str
    n_events: int
    n_positive: int
    low_statistical_power: bool
    status: Literal["ok", "insufficient_positives"]
    targets: list[WorkloadTargetRow]
    advisory_notice: str = "Recommendation only. An operator approves every action."
    dataset_caveats: list[str]


class WorkloadGainPoint(BaseModel):
    review_fraction: Probability
    ours_recall: Probability
    baseline_recall: Probability
    random_recall: Probability
    events_reviewed: int


class WorkloadGainCurveResponse(BaseModel):
    run_id: str
    created_at: str
    policy_id: PolicyId
    model_version: str
    n_events: int
    n_positive: int
    low_statistical_power: bool
    status: Literal["ok", "insufficient_positives"]
    tie_handling: str
    points: list[WorkloadGainPoint]
    advisory_notice: str = "Recommendation only. An operator approves every action."


class WorkloadSimulateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    policy_id: PolicyId = "kelvins_esa"
    capacity_fraction: Annotated[FiniteFloat, Field(gt=0.0, le=1.0)] | None = None
    capacity_events_per_day: Annotated[FiniteFloat, Field(gt=0.0, le=1e6)] | None = None
    total_events_per_day: Annotated[FiniteFloat, Field(gt=0.0, le=1e6)] | None = None
    minutes_per_event: Annotated[FiniteFloat, Field(gt=0.0, le=1440.0)] | None = None

    @model_validator(mode="after")
    def resolve_capacity(self):
        if self.capacity_fraction is None:
            if self.capacity_events_per_day is None or self.total_events_per_day is None:
                raise ValueError("Provide capacity_fraction or both capacity_events_per_day and total_events_per_day.")
            fraction = self.capacity_events_per_day / self.total_events_per_day
            if not (0.0 < fraction <= 1.0):
                raise ValueError("capacity_events_per_day / total_events_per_day must lie in (0, 1].")
        return self


class WorkloadSimulateResponse(BaseModel):
    policy_id: PolicyId
    model_version: str
    capacity_fraction: Probability
    events_reviewed: int
    n_events: int
    n_positive: int
    status: Literal["ok", "insufficient_positives"]
    ours_recall_achieved: Probability | None = None
    baseline_recall_achieved: Probability | None = None
    ours_dangerous_missed: int
    baseline_dangerous_missed: int
    hours_saved: FiniteFloat | None = None
    advisory_notice: str = "Recommendation only. An operator approves every action."


class SelectiveCurvePoint(BaseModel):
    coverage: Probability
    auto_decided: int
    escalated: int
    error_rate: Probability
    missed_threat_rate: Probability


class SelectiveAurcMetric(BaseModel):
    estimate: FiniteFloat | None = None
    ci_95: list[FiniteFloat] | None = None


class SelectiveCurveResponse(BaseModel):
    run_id: str
    created_at: str
    cached: bool
    policy_id: PolicyId
    model_version: str
    n_events: int
    n_positive: int
    low_statistical_power: bool
    status: Literal["ok", "insufficient_positives"]
    ours_aurc: SelectiveAurcMetric
    baseline_aurc: SelectiveAurcMetric
    improvement_observed: bool
    honesty_note: str
    ours_curve: list[SelectiveCurvePoint]
    baseline_curve: list[SelectiveCurvePoint]
    advisory_notice: str = "Recommendation only. An operator approves every action."


class SelectiveOperatingPointRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    policy_id: PolicyId = "kelvins_esa"
    target_missed_rate: Annotated[FiniteFloat, Field(ge=0.0, le=1.0)] | None = None
    max_escalation_rate: Annotated[FiniteFloat, Field(ge=0.0, le=1.0)] | None = None

    @model_validator(mode="after")
    def require_target(self):
        if self.target_missed_rate is None and self.max_escalation_rate is None:
            raise ValueError("Provide target_missed_rate or max_escalation_rate.")
        return self


class SelectiveOperatingPointResponse(BaseModel):
    policy_id: PolicyId
    model_version: str
    trust_cutoff: Probability
    validation_coverage: Probability
    validation_escalation_rate: Probability
    validation_error_rate: Probability
    validation_missed_threat_rate: Probability
    test_coverage: Probability
    test_escalation_rate: Probability
    test_error_rate: Probability
    test_missed_threat_rate: Probability
    advisory_notice: str = "Recommendation only. An operator approves every action."


class LeadTimeCutoffMetric(BaseModel):
    cutoff_days: int
    n_events: int
    n_positive: int
    low_statistical_power: bool
    ours_recall: BootstrapMetric
    baseline_recall: BootstrapMetric
    ours_missed_threats: int
    ours_unnecessary: int
    baseline_missed_threats: int
    baseline_unnecessary: int
    headline: str


class LeadTimeRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    force: bool = False


class LeadTimeSummaryResponse(BaseModel):
    run_id: str
    created_at: str
    cached: bool
    model_version: str
    data_hash: str
    cutoffs: list[int]
    n_test_events: int
    n_common_events: int
    all_available: list[LeadTimeCutoffMetric]
    common_subset: list[LeadTimeCutoffMetric]
    earliest_stable_distribution: dict[str, int]
    earliest_correct_distribution: dict[str, int]
    honesty_note: str
    advisory_notice: str = "Recommendation only. An operator approves every action."


class LeadTimeEventPoint(BaseModel):
    c: int
    available: bool
    decision: Recommendation | None = None
    p_high: Probability | None = None
    interval: list[FiniteFloat] | None = None
    threshold: Probability | None = None


class EventLeadTimeResponse(BaseModel):
    event_id: str
    cutoffs: list[LeadTimeEventPoint]
    earliest_stable: int | None = None
    flips: int
    advisory_notice: str = "Recommendation only. An operator approves every action."


class EvaluateBootstrapCI(BaseModel):
    estimate: FiniteFloat | None = None
    ci_95: list[FiniteFloat] | None = None


class EvaluateModelMetrics(BaseModel):
    model_label: str
    n_events: int
    n_pos: int
    low_positive_warning: bool
    missed_threats: int
    unnecessary_burns: int
    recall: Probability | None = None
    precision: Probability | None = None
    pr_auc: Probability | None = None
    f2: Probability | None = None
    brier_score: FiniteFloat | None = None
    ece: FiniteFloat | None = None
    mse_hr: FiniteFloat | None = None
    rmse: FiniteFloat | None = None
    kelvins_loss_L: FiniteFloat | None = None
    ci_95: dict[str, EvaluateBootstrapCI]
    empirical_90_coverage_active: Probability | None = None
    empirical_90_coverage_unclipped: Probability | None = None
    residual_q05: FiniteFloat | None = None
    residual_q95: FiniteFloat | None = None


class EvaluateMultiTierPolicyRow(BaseModel):
    policy_name: str
    threshold_log10: FiniteFloat
    n_events: int
    n_pos: int
    low_positive_warning: bool
    missed_threats: int
    unnecessary_burns: int
    recall: Probability | None = None
    precision: Probability | None = None


class EvaluateSelectivePoint(BaseModel):
    coverage: Probability
    auto_decided: int
    escalated: int
    selective_risk: Probability | None = None
    missed_threat_rate: Probability | None = None


class EvaluateSelectiveSummary(BaseModel):
    n_events: int
    retained_count: int
    coverage: Probability | None = None
    selective_risk: Probability | None = None
    aurc: FiniteFloat | None = None
    baseline_aurc: FiniteFloat | None = None
    trust_cutoff: Probability
    curve: list[EvaluateSelectivePoint]


class EvaluateWorkloadSummary(BaseModel):
    n_events: int
    n_pos: int
    auto_cleared_count: int
    human_review_count: int
    auto_cleared_pct: FiniteFloat | None = None
    human_review_pct: FiniteFloat | None = None
    threats_caught_or_escalated_pct: FiniteFloat | None = None


class EvaluateResponse(BaseModel):
    run_id: str
    evaluated_at_utc: str
    created_at_utc: str
    split_name: str
    model_version: str
    dataset_sha256: str
    dataset_label: str
    is_synthetic: bool
    n_events_total: int
    n_events_eligible: int
    n_events: int
    n_pos: int
    low_positive_warning: bool
    bootstrap_resamples: int
    bootstrap_seed: int
    cost_ratio: FiniteFloat
    decision_threshold: Probability
    eligibility_filter: str
    calibration_method: str | None = None
    calibration_diagnostics: dict[str, JsonValue] | None = None
    models: dict[str, EvaluateModelMetrics]
    lomo_summary: dict[str, JsonValue]
    stability_lab_audit: dict[str, JsonValue]
    multi_tier_policies: list[EvaluateMultiTierPolicyRow]
    selective_risk_coverage: EvaluateSelectiveSummary
    analyst_workload: EvaluateWorkloadSummary
    advisory_notice: str = "Recommendation only. An operator approves every action."
    dataset_caveats: list[str]
