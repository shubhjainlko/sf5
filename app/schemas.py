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
    t_obs_used: Measurement | None = None
    c_obs_used: Measurement | None = None
    t_rcs_estimate: Measurement | None = None
    c_rcs_estimate: Measurement | None = None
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


class StabilitySummary(BaseModel):
    observation_stability: Probability | None
    valid_scenarios: int
    agreeing_scenarios: int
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
    source: str
    provenance: InputProvenance | None
    stability: StabilitySummary | None
    review_reasons: list[str]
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


class EventPage(BaseModel):
    horizon_hours: Horizon
    total: int
    offset: int
    limit: int
    items: list[EventItem]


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
