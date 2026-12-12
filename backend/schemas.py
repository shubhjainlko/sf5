"""Strict Pydantic v2 JSON contract shared between FastAPI backend and React UI."""

from __future__ import annotations

import math
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

from ml.features import OPTIONAL_NUMERIC_DEFAULTS, compute_default_max_risk_estimate


class CDMRecord(BaseModel):
    """Single Conjunction Data Message observation."""

    time_to_tca: float = Field(..., ge=0.0, description="Days remaining until TCA")
    risk: float = Field(..., ge=-35.0, le=0.0, description="log10 probability of collision")
    miss_distance: float = Field(..., ge=0.0, description="Predicted miss distance in meters")
    relative_speed: float = Field(..., ge=0.0, description="Relative speed in m/s")
    c_sigma_r: float = Field(default=OPTIONAL_NUMERIC_DEFAULTS["c_sigma_r"], ge=0.0)
    c_sigma_t: float = Field(default=OPTIONAL_NUMERIC_DEFAULTS["c_sigma_t"], ge=0.0)
    c_sigma_n: float = Field(default=OPTIONAL_NUMERIC_DEFAULTS["c_sigma_n"], ge=0.0)
    t_sigma_r: float = Field(default=OPTIONAL_NUMERIC_DEFAULTS["t_sigma_r"], ge=0.0)
    t_sigma_t: float = Field(default=OPTIONAL_NUMERIC_DEFAULTS["t_sigma_t"], ge=0.0)
    t_sigma_n: float = Field(default=OPTIONAL_NUMERIC_DEFAULTS["t_sigma_n"], ge=0.0)
    max_risk_estimate: float | None = Field(default=None, ge=-35.0, le=0.0)
    mahalanobis_distance: float = Field(
        default=OPTIONAL_NUMERIC_DEFAULTS["mahalanobis_distance"],
        ge=0.0,
    )

    @model_validator(mode="before")
    @classmethod
    def _coerce_null_optional_fields(cls, data: Any) -> Any:
        """Replace explicit null/NaN optional covariance or Mahalanobis fields with ML defaults."""
        if not isinstance(data, dict):
            return data
        cleaned = dict(data)
        for col, default in OPTIONAL_NUMERIC_DEFAULTS.items():
            if col == "max_risk_estimate":
                continue
            val = cleaned.get(col)
            if val is None or (isinstance(val, float) and math.isnan(val)):
                cleaned[col] = default
        raw_mre = cleaned.get("max_risk_estimate")
        if isinstance(raw_mre, float) and math.isnan(raw_mre):
            cleaned["max_risk_estimate"] = None
        return cleaned

    @model_validator(mode="after")
    def _populate_max_risk_estimate(self) -> CDMRecord:
        """Derive max_risk_estimate from risk when omitted or null, matching ml.features."""
        if self.max_risk_estimate is None:
            self.max_risk_estimate = compute_default_max_risk_estimate(self.risk)
        return self


class FeatureDriverSchema(BaseModel):
    """Key pre-48h feature contributing to a conjunction risk assessment."""

    feature: str
    value: float
    importance: float
    z_score: float
    shap_value: float
    narrative: str


DecisionType = Literal["MANOEUVRE", "SAFE"]
RiskTierType = Literal["HIGH", "ELEVATED", "NOMINAL"]
StabilityStatusType = Literal["FIRM", "BORDERLINE", "FRAGILE"]


class StabilityCheckSchema(BaseModel):
    """Outcome of a single perturbation test in the Decision Stability Lab."""

    name: str
    perturbed_probability: float
    perturbed_decision: DecisionType
    flipped: bool
    detail: str
    delta_probability: float = 0.0


class StabilityReportSchema(BaseModel):
    """Decision Stability Lab report for an event."""

    status: StabilityStatusType
    score: float
    flipped_any: bool
    checks: list[StabilityCheckSchema]
    summary: str


class BaselineComparisonSchema(BaseModel):
    """Comparison of OrbitGuard AI against T-48h Persistence Baseline."""

    persistence_decision: DecisionType
    persistence_last_risk: float
    orbitguard_decision: DecisionType
    baseline_missed_threat: bool


class EventSummary(BaseModel):
    """Operator queue summary for a conjunction event evaluated at T-48h."""

    event_id: str
    cdm_count: int
    latest_time_to_tca: float
    last_risk: float
    max_risk: float
    last_miss_distance: float
    manoeuvre_probability: float
    predicted_final_log10_risk: float
    decision: DecisionType
    risk_tier: RiskTierType
    stability_status: StabilityStatusType = "FIRM"
    stability_score: float = 1.0
    stability_passed: int = 5
    actual_final_risk: float | None = Field(
        default=None,
        description="Retrospective post-TCA log10 risk for historical validation display only.",
    )


class CuratedDemosSchema(BaseModel):
    """Three curated showcase events: low-risk, rising-risk, and FRAGILE."""

    low_risk_event_id: str | None = None
    rising_risk_event_id: str | None = None
    fragile_event_id: str | None = None


class EventListResponse(BaseModel):
    """Paginated/filtered conjunction event queue response."""

    total: int
    manoeuvre_count: int
    flagged_count: int = 0
    cutoff_days: float
    decision_threshold: float
    cost_ratio: float
    pitch_demo_event_id: str | None = None
    curated_demos: CuratedDemosSchema
    events: list[EventSummary]


class EventDetailResponse(BaseModel):
    """Detailed T-48h telemetry, SHAP drivers, stability, and baseline comparison."""

    summary: EventSummary
    cdm_history: list[CDMRecord]
    key_drivers: list[FeatureDriverSchema]
    risk_confidence_interval: tuple[float, float]
    baseline_comparison: BaselineComparisonSchema
    stability: StabilityReportSchema
    cutoff_days: float
    decision_threshold: float
    dropped_post_cutoff_rows: int
    model_version: str
    data_hash: str


class EventReplayResponse(BaseModel):
    """On-demand post-48h CDM trajectory revealed by Mission Replay."""

    event_id: str
    post_cutoff_cdms: list[CDMRecord]
    final_risk: float
    final_time_to_tca: float
    tca_outcome_label: Literal["HIGH_RISK", "SAFE"]


class ModelBenchmarkSchema(BaseModel):
    """Benchmark row for one model with 95% bootstrap confidence intervals."""

    model: str
    f2: float
    recall: float
    precision: float
    pr_auc: float
    roc_auc: float
    brier: float
    esa_kelvins_score: float
    tp: int
    fp: int
    fn: int
    f2_ci: tuple[float, float]
    recall_ci: tuple[float, float]
    pr_auc_ci: tuple[float, float]
    kelvins_ci: tuple[float, float]


class TradeoffPointSchema(BaseModel):
    """Single point on the Missed-Threat vs. Burn Rate Pareto curve."""

    model: str
    cost_ratio: int
    threshold: float
    missed_threat_rate: float
    burn_rate: float
    missed_threats: int
    false_positives: int
    f2: float


class EmpiricalStabilitySchema(BaseModel):
    """Empirical held-out error comparison between FIRM and FLAGGED events."""

    stability_score: float
    firm_count: int
    flagged_count: int
    firm_error_rate: float
    flagged_error_rate: float
    error_rate_ratio: float
    firm_missed_threat_rate: float
    flagged_missed_threat_rate: float


class ReliabilityBinSchema(BaseModel):
    """Single calibration bin on the test reliability curve."""

    mean_pred: float
    fraction_pos: float
    count: int


class EvaluationReportResponse(BaseModel):
    """Full held-out model benchmark, bootstrap CIs, tradeoff curves, and stability proof."""

    model_version: str
    bootstrap_resamples: int
    test_event_count: int
    test_positive_count: int
    models: list[ModelBenchmarkSchema]
    tradeoff_curve: list[TradeoffPointSchema]
    empirical_stability: EmpiricalStabilitySchema
    reliability_bins: list[ReliabilityBinSchema]


AuditActionType = Literal["APPROVE", "OVERRIDE"]


class AuditActionRequest(BaseModel):
    """Operator sign-off request recording an Approve or Override decision."""

    event_id: str = Field(..., min_length=1, max_length=64)
    action: AuditActionType
    threshold_override: float | None = Field(default=None, ge=0.001, le=0.99)
    cost_ratio: float | None = Field(default=None, ge=1.0, le=500.0)
    operator_note: str = Field(default="", max_length=500)


class AuditLogEntrySchema(BaseModel):
    """Persisted tamper-evident operator decision audit record."""

    id: int
    event_id: str
    action: AuditActionType
    recommended_decision: DecisionType
    final_decision: DecisionType
    manoeuvre_probability: float
    predicted_final_log10_risk: float
    decision_threshold: float
    cost_ratio: float
    model_version: str
    data_hash: str
    operator_note: str
    created_at: str


class AuditLogListResponse(BaseModel):
    """List of persisted operator decision audit logs."""

    total: int
    entries: list[AuditLogEntrySchema]


class PredictRequest(BaseModel):
    """Inference payload accepting raw CDMs; backend strips any rows < T-48h."""

    event_id: str = Field(..., min_length=1, max_length=64)
    cdms: list[CDMRecord] = Field(..., min_length=1)
    threshold_override: float | None = Field(default=None, ge=0.001, le=0.99)
    cost_ratio: float | None = Field(default=None, ge=1.0, le=500.0)


class PredictResponse(BaseModel):
    """Leakage-guarded dual-model prediction response."""

    event_id: str
    manoeuvre_probability: float
    predicted_final_log10_risk: float
    risk_confidence_interval: tuple[float, float]
    decision: DecisionType
    risk_tier: RiskTierType
    decision_threshold: float
    cdm_count_used: int
    dropped_post_cutoff_rows: int
    key_drivers: list[FeatureDriverSchema]


class StabilityRequest(BaseModel):
    """Request to run Decision Stability Lab on a stored event or custom CDM sequence."""

    event_id: str = Field(..., min_length=1, max_length=64)
    cdms: list[CDMRecord] | None = None
    threshold_override: float | None = Field(default=None, ge=0.001, le=0.99)
    cost_ratio: float | None = Field(default=None, ge=1.0, le=500.0)


class HealthResponse(BaseModel):
    """Service health, DB backend, T-48h cutoff, and evaluation summary."""

    status: str
    model_loaded: bool
    database_backend: str
    cutoff_hours: float
    decision_threshold: float
    default_cost_ratio: float
    cost_ratio_thresholds: dict[str, float]
    dataset_source: str
    is_synthetic: bool
    metrics: dict[str, float | int | str | bool]
