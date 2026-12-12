"""FastAPI routes for OrbitGuard AI conjunction risk assessment, DB sync, and Stability Lab."""

from __future__ import annotations

import math
from dataclasses import dataclass

import pandas as pd
from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import Engine

from backend.schemas import (
    AuditActionRequest,
    AuditLogEntrySchema,
    AuditLogListResponse,
    BaselineComparisonSchema,
    CDMRecord,
    CuratedDemosSchema,
    DecisionType,
    EmpiricalStabilitySchema,
    EvaluationReportResponse,
    EventDetailResponse,
    EventListResponse,
    EventReplayResponse,
    EventSummary,
    FeatureDriverSchema,
    HealthResponse,
    ModelBenchmarkSchema,
    PredictRequest,
    PredictResponse,
    ReliabilityBinSchema,
    StabilityCheckSchema,
    StabilityReportSchema,
    StabilityRequest,
    StabilityStatusType,
    TradeoffPointSchema,
)
from db.repository import (
    compute_pre_cutoff_data_hash,
    create_audit_log,
    create_db_engine,
    get_database_backend,
    list_audit_logs,
    load_cdms_from_db,
    sync_dataset_to_db,
    upsert_event_predictions,
)
from ml.config import (
    CUTOFF_DAYS,
    CUTOFF_HOURS,
    DEFAULT_FN_TO_FP_COST_RATIO,
    HIGH_RISK_LOG10_THRESHOLD,
    MODEL_VERSION,
)
from ml.data_loader import extract_event_targets, load_cdm_dataset, truncate_at_cutoff
from ml.features import OPTIONAL_NUMERIC_DEFAULTS, compute_default_max_risk_estimate
from ml.predict import ConjunctionPredictor, EventPrediction, classify_risk_tier, decide_action
from ml.stability import (
    BatchDropProbabilities,
    StabilityReport,
    evaluate_cached_stability,
    evaluate_event_stability,
    precompute_drop_probabilities,
)

router = APIRouter(prefix="/api", tags=["conjunction-risk"])


@dataclass
class ServiceState:
    """In-memory and DB-backed service state loaded at FastAPI startup."""

    predictor: ConjunctionPredictor
    engine: Engine
    database_backend: str
    raw_df: pd.DataFrame
    dataset_source: str
    targets_map: dict[str, float]
    cached_predictions: list[EventPrediction]
    drop_cache: BatchDropProbabilities
    curated_demos: CuratedDemosSchema


def _find_curated_demos(
    predictor: ConjunctionPredictor,
    drop_cache: BatchDropProbabilities,
    predictions: list[EventPrediction],
    targets_map: dict[str, float],
) -> CuratedDemosSchema:
    """Locate 3 curated demo events: low-risk FIRM, rising-risk caught, and FRAGILE."""
    by_prob_desc = sorted(predictions, key=lambda p: p.manoeuvre_probability, reverse=True)
    by_prob_asc = sorted(predictions, key=lambda p: p.manoeuvre_probability)
    thr = predictor.default_threshold

    rising_id: str | None = None
    for p in by_prob_desc:
        actual = targets_map.get(p.event_id)
        if (
            actual is not None
            and p.last_risk < HIGH_RISK_LOG10_THRESHOLD
            and actual >= HIGH_RISK_LOG10_THRESHOLD
            and p.decision == "MANOEUVRE"
        ):
            rising_id = p.event_id
            break
    if rising_id is None and by_prob_desc:
        rising_id = by_prob_desc[0].event_id

    low_id: str | None = None
    for p in by_prob_asc:
        actual = targets_map.get(p.event_id)
        if (
            p.decision == "SAFE"
            and p.cdm_count_used >= 4
            and actual is not None
            and actual < HIGH_RISK_LOG10_THRESHOLD
        ):
            status, _, _ = evaluate_cached_stability(p, drop_cache, thr)
            if status == "FIRM":
                low_id = p.event_id
                break
    if low_id is None and by_prob_asc:
        low_id = by_prob_asc[0].event_id

    fragile_id: str | None = None
    near_threshold = sorted(predictions, key=lambda p: abs(p.manoeuvre_probability - thr))
    for p in near_threshold:
        if p.event_id in {low_id, rising_id} or p.cdm_count_used < 4:
            continue
        status, _, _ = evaluate_cached_stability(p, drop_cache, thr)
        if status == "FRAGILE":
            fragile_id = p.event_id
            break
    if fragile_id is None:
        fragile_id = rising_id

    return CuratedDemosSchema(
        low_risk_event_id=low_id,
        rising_risk_event_id=rising_id,
        fragile_event_id=fragile_id,
    )


def build_service_state(database_url: str | None = None) -> ServiceState:
    """Load ML models, sync Kelvins dataset into DB, and cache T-48h predictions."""
    predictor = ConjunctionPredictor.from_artifacts()
    raw_df, dataset_source = load_cdm_dataset()
    targets_df = extract_event_targets(raw_df)
    targets_map = dict(
        zip(
            targets_df["event_id"].astype(str),
            targets_df["final_risk"].astype(float),
            strict=True,
        )
    )

    engine = create_db_engine(database_url)
    database_backend = get_database_backend(engine)
    sync_dataset_to_db(engine, raw_df, dataset_source, targets_df=targets_df)

    db_df = load_cdms_from_db(engine)
    active_df = db_df if not db_df.empty else raw_df
    cached_predictions = predictor.predict_events(active_df, compute_drivers=False)
    drop_cache = precompute_drop_probabilities(predictor, active_df)
    default_thr = predictor.default_threshold

    prediction_rows: list[dict[str, object]] = []
    for p in cached_predictions:
        stab_status, stab_score, _ = evaluate_cached_stability(p, drop_cache, default_thr)
        prediction_rows.append(
            {
                "event_id": p.event_id,
                "manoeuvre_probability": p.manoeuvre_probability,
                "predicted_final_log10_risk": p.predicted_final_log10_risk,
                "decision": p.decision,
                "risk_tier": p.risk_tier,
                "stability_status": stab_status,
                "stability_score": stab_score,
                "threshold_used": p.decision_threshold,
            }
        )
    upsert_event_predictions(engine, prediction_rows)

    curated_demos = _find_curated_demos(predictor, drop_cache, cached_predictions, targets_map)
    return ServiceState(
        predictor=predictor,
        engine=engine,
        database_backend=database_backend,
        raw_df=active_df,
        dataset_source=dataset_source,
        targets_map=targets_map,
        cached_predictions=cached_predictions,
        drop_cache=drop_cache,
        curated_demos=curated_demos,
    )


def _get_state(request: Request) -> ServiceState:
    state: ServiceState | None = getattr(request.app.state, "service", None)
    if state is None:
        state = build_service_state()
        request.app.state.service = state
    return state


def _to_event_summary(
    pred: EventPrediction,
    actual_final_risk: float | None,
    stability_status: str = "FIRM",
    stability_score: float = 1.0,
    stability_passed: int = 5,
) -> EventSummary:
    normalized_status: StabilityStatusType = (
        "FIRM"
        if stability_status == "FIRM"
        else ("BORDERLINE" if stability_status == "BORDERLINE" else "FRAGILE")
    )
    return EventSummary(
        event_id=pred.event_id,
        cdm_count=pred.cdm_count_used,
        latest_time_to_tca=pred.latest_time_to_tca,
        last_risk=pred.last_risk,
        max_risk=pred.max_risk,
        last_miss_distance=pred.last_miss_distance,
        manoeuvre_probability=pred.manoeuvre_probability,
        predicted_final_log10_risk=pred.predicted_final_log10_risk,
        decision="MANOEUVRE" if pred.decision == "MANOEUVRE" else "SAFE",
        risk_tier=(
            "HIGH"
            if pred.risk_tier == "HIGH"
            else ("ELEVATED" if pred.risk_tier == "ELEVATED" else "NOMINAL")
        ),
        stability_status=normalized_status,
        stability_score=stability_score,
        stability_passed=stability_passed,
        actual_final_risk=round(actual_final_risk, 4) if actual_final_risk is not None else None,
    )


def _to_driver_schemas(pred: EventPrediction) -> list[FeatureDriverSchema]:
    return [
        FeatureDriverSchema(
            feature=d.feature,
            value=d.value,
            importance=d.importance,
            z_score=d.z_score,
            shap_value=d.shap_value,
            narrative=d.narrative,
        )
        for d in pred.key_drivers
    ]


def _to_stability_schema(report: StabilityReport) -> StabilityReportSchema:
    status: StabilityStatusType = (
        "FIRM"
        if report.status == "FIRM"
        else ("BORDERLINE" if report.status == "BORDERLINE" else "FRAGILE")
    )
    return StabilityReportSchema(
        status=status,
        score=report.score,
        flipped_any=report.flipped_any,
        checks=[
            StabilityCheckSchema(
                name=c.name,
                perturbed_probability=c.perturbed_probability,
                perturbed_decision="MANOEUVRE" if c.perturbed_decision == "MANOEUVRE" else "SAFE",
                flipped=c.flipped,
                detail=c.detail,
                delta_probability=c.delta_probability,
            )
            for c in report.checks
        ],
        summary=report.summary,
    )


def _build_baseline_comparison(
    pred: EventPrediction,
    actual_final_risk: float | None,
) -> BaselineComparisonSchema:
    persistence_decision: DecisionType = (
        "MANOEUVRE" if pred.last_risk >= HIGH_RISK_LOG10_THRESHOLD else "SAFE"
    )
    orbitguard_decision: DecisionType = "MANOEUVRE" if pred.decision == "MANOEUVRE" else "SAFE"
    missed_threat = (
        persistence_decision == "SAFE"
        and actual_final_risk is not None
        and actual_final_risk >= HIGH_RISK_LOG10_THRESHOLD
    )
    return BaselineComparisonSchema(
        persistence_decision=persistence_decision,
        persistence_last_risk=pred.last_risk,
        orbitguard_decision=orbitguard_decision,
        baseline_missed_threat=missed_threat,
    )


def _finite_or_default(row: pd.Series, col: str, default: float) -> float:
    val = row.get(col)
    if val is None or pd.isna(val):
        return default
    num = float(val)
    return num if math.isfinite(num) else default


def _rows_to_cdm_records(df: pd.DataFrame) -> list[CDMRecord]:
    """Convert ordered CDM DataFrame rows into typed Pydantic CDMRecord entries."""
    ordered = df.sort_values("time_to_tca", ascending=False)
    records: list[CDMRecord] = []
    for _, row in ordered.iterrows():
        risk_val = float(row["risk"])
        default_mre = compute_default_max_risk_estimate(risk_val)
        records.append(
            CDMRecord(
                time_to_tca=float(row["time_to_tca"]),
                risk=risk_val,
                miss_distance=float(row["miss_distance"]),
                relative_speed=float(row["relative_speed"]),
                c_sigma_r=_finite_or_default(
                    row, "c_sigma_r", OPTIONAL_NUMERIC_DEFAULTS["c_sigma_r"]
                ),
                c_sigma_t=_finite_or_default(
                    row, "c_sigma_t", OPTIONAL_NUMERIC_DEFAULTS["c_sigma_t"]
                ),
                c_sigma_n=_finite_or_default(
                    row, "c_sigma_n", OPTIONAL_NUMERIC_DEFAULTS["c_sigma_n"]
                ),
                t_sigma_r=_finite_or_default(
                    row, "t_sigma_r", OPTIONAL_NUMERIC_DEFAULTS["t_sigma_r"]
                ),
                t_sigma_t=_finite_or_default(
                    row, "t_sigma_t", OPTIONAL_NUMERIC_DEFAULTS["t_sigma_t"]
                ),
                t_sigma_n=_finite_or_default(
                    row, "t_sigma_n", OPTIONAL_NUMERIC_DEFAULTS["t_sigma_n"]
                ),
                max_risk_estimate=_finite_or_default(row, "max_risk_estimate", default_mre),
                mahalanobis_distance=_finite_or_default(
                    row,
                    "mahalanobis_distance",
                    OPTIONAL_NUMERIC_DEFAULTS["mahalanobis_distance"],
                ),
            )
        )
    return records


@router.get("/health", response_model=HealthResponse)
def health_check(request: Request) -> HealthResponse:
    """Return service health, DB backend, T-48h cutoff configuration, and test metrics."""
    state = _get_state(request)
    return HealthResponse(
        status="ok",
        model_loaded=True,
        database_backend=state.database_backend,
        cutoff_hours=CUTOFF_HOURS,
        decision_threshold=state.predictor.default_threshold,
        default_cost_ratio=float(
            state.predictor.metadata.get("metrics", {}).get(
                "fn_to_fp_cost_ratio", DEFAULT_FN_TO_FP_COST_RATIO
            )
        ),
        cost_ratio_thresholds={
            str(int(k)): v for k, v in state.predictor.cost_ratio_thresholds.items()
        },
        dataset_source=state.dataset_source,
        is_synthetic=state.dataset_source.startswith("synthetic:"),
        metrics=dict(state.predictor.metadata.get("metrics", {})),
    )


@router.get("/events", response_model=EventListResponse)
def list_events(
    request: Request,
    filter_mode: str = Query(
        default="all",
        alias="filter",
        pattern="^(all|manoeuvre|safe|flagged)$",
    ),
    search: str = Query(default="", max_length=64),
    limit: int = Query(default=60, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    threshold: float | None = Query(default=None, ge=0.001, le=0.99),
    cost_ratio: float | None = Query(default=None, ge=1.0, le=500.0),
) -> EventListResponse:
    """List T-48h conjunction event predictions sorted by manoeuvre probability."""
    state = _get_state(request)
    active_threshold = state.predictor.resolve_threshold(
        threshold_override=threshold,
        cost_ratio=cost_ratio,
    )
    active_cost_ratio = (
        float(cost_ratio)
        if cost_ratio is not None
        else float(
            state.predictor.metadata.get("metrics", {}).get(
                "fn_to_fp_cost_ratio", DEFAULT_FN_TO_FP_COST_RATIO
            )
        )
    )

    needle = search.strip().lower()
    items: list[tuple[EventPrediction, str, float, int]] = []
    use_cached = threshold is None and cost_ratio is None
    for base in state.cached_predictions:
        if needle and needle not in base.event_id.lower():
            continue
        if use_cached:
            pred = base
        else:
            decision = decide_action(base.manoeuvre_probability, active_threshold)
            tier = classify_risk_tier(
                base.manoeuvre_probability, base.predicted_final_log10_risk, active_threshold
            )
            pred = EventPrediction(
                event_id=base.event_id,
                cdm_count_used=base.cdm_count_used,
                dropped_post_cutoff_rows=base.dropped_post_cutoff_rows,
                latest_time_to_tca=base.latest_time_to_tca,
                last_risk=base.last_risk,
                max_risk=base.max_risk,
                last_miss_distance=base.last_miss_distance,
                manoeuvre_probability=base.manoeuvre_probability,
                predicted_final_log10_risk=base.predicted_final_log10_risk,
                risk_ci_low=base.risk_ci_low,
                risk_ci_high=base.risk_ci_high,
                decision=decision,
                risk_tier=tier,
                decision_threshold=active_threshold,
                key_drivers=base.key_drivers,
                prob_threshold_55=base.prob_threshold_55,
                prob_threshold_65=base.prob_threshold_65,
                lgbm_probability=base.lgbm_probability,
            )
        stab_status, stab_score, stab_passed = evaluate_cached_stability(
            pred, state.drop_cache, active_threshold
        )
        items.append((pred, stab_status, stab_score, stab_passed))

    manoeuvre_count = sum(1 for pred, _, _, _ in items if pred.decision == "MANOEUVRE")
    flagged_count = sum(1 for _, stab_status, _, _ in items if stab_status != "FIRM")

    if filter_mode == "manoeuvre":
        items = [it for it in items if it[0].decision == "MANOEUVRE"]
    elif filter_mode == "safe":
        items = [it for it in items if it[0].decision == "SAFE"]
    elif filter_mode == "flagged":
        items = [it for it in items if it[1] != "FIRM"]

    items.sort(key=lambda it: it[0].manoeuvre_probability, reverse=True)
    total = len(items)
    sliced = items[offset : offset + limit]

    summaries = [
        _to_event_summary(
            pred,
            state.targets_map.get(pred.event_id),
            stability_status=stab_status,
            stability_score=stab_score,
            stability_passed=stab_passed,
        )
        for pred, stab_status, stab_score, stab_passed in sliced
    ]
    return EventListResponse(
        total=total,
        manoeuvre_count=manoeuvre_count,
        flagged_count=flagged_count,
        cutoff_days=CUTOFF_DAYS,
        decision_threshold=active_threshold,
        cost_ratio=round(active_cost_ratio, 1),
        pitch_demo_event_id=state.curated_demos.rising_risk_event_id,
        curated_demos=state.curated_demos,
        events=summaries,
    )


@router.get("/events/{event_id}", response_model=EventDetailResponse)
def get_event_detail(
    event_id: str,
    request: Request,
    threshold: float | None = Query(default=None, ge=0.001, le=0.99),
    cost_ratio: float | None = Query(default=None, ge=1.0, le=500.0),
) -> EventDetailResponse:
    """Return pre-48h CDM timeline, SHAP drivers, baseline comparison, and Stability Lab."""
    state = _get_state(request)
    event_rows = state.raw_df[state.raw_df["event_id"].astype(str) == event_id]
    if event_rows.empty:
        raise HTTPException(status_code=404, detail=f"Event '{event_id}' not found.")

    pre_cutoff_rows, dropped = truncate_at_cutoff(event_rows, cutoff_days=CUTOFF_DAYS)
    if pre_cutoff_rows.empty:
        raise HTTPException(
            status_code=422,
            detail=f"Event '{event_id}' has no CDMs at or before T-{CUTOFF_HOURS:.0f}h.",
        )

    preds = state.predictor.predict_events(
        event_rows, threshold_override=threshold, cost_ratio=cost_ratio
    )
    if not preds:
        raise HTTPException(status_code=404, detail=f"Prediction unavailable for '{event_id}'.")

    pred = preds[0]
    actual_final = state.targets_map.get(event_id)
    stability_report = evaluate_event_stability(
        state.predictor,
        event_rows,
        threshold_override=threshold,
        cost_ratio=cost_ratio,
    )
    cdm_history = _rows_to_cdm_records(pre_cutoff_rows)
    model_version = str(state.predictor.metadata.get("model_version", MODEL_VERSION))
    data_hash = compute_pre_cutoff_data_hash(pre_cutoff_rows)
    passed_checks = sum(1 for c in stability_report.checks if not c.flipped)

    return EventDetailResponse(
        summary=_to_event_summary(
            pred,
            actual_final,
            stability_status=stability_report.status,
            stability_score=stability_report.score,
            stability_passed=passed_checks,
        ),
        cdm_history=cdm_history,
        key_drivers=_to_driver_schemas(pred),
        risk_confidence_interval=(pred.risk_ci_low, pred.risk_ci_high),
        baseline_comparison=_build_baseline_comparison(pred, actual_final),
        stability=_to_stability_schema(stability_report),
        cutoff_days=CUTOFF_DAYS,
        decision_threshold=pred.decision_threshold,
        dropped_post_cutoff_rows=dropped,
        model_version=model_version,
        data_hash=data_hash,
    )


@router.get("/events/{event_id}/replay", response_model=EventReplayResponse)
def get_event_replay(event_id: str, request: Request) -> EventReplayResponse:
    """Reveal post-48h CDM trajectory and final TCA outcome for Mission Replay."""
    state = _get_state(request)
    event_rows = state.raw_df[state.raw_df["event_id"].astype(str) == event_id]
    if event_rows.empty:
        raise HTTPException(status_code=404, detail=f"Event '{event_id}' not found.")

    post_rows = event_rows[event_rows["time_to_tca"] < CUTOFF_DAYS].copy()
    ordered_all = event_rows.sort_values("time_to_tca", ascending=True)
    final_row = ordered_all.iloc[0]
    final_risk = round(float(final_row["risk"]), 4)
    final_tca = round(float(final_row["time_to_tca"]), 4)

    return EventReplayResponse(
        event_id=event_id,
        post_cutoff_cdms=_rows_to_cdm_records(post_rows),
        final_risk=final_risk,
        final_time_to_tca=final_tca,
        tca_outcome_label="HIGH_RISK" if final_risk >= HIGH_RISK_LOG10_THRESHOLD else "SAFE",
    )


@router.get("/evaluation", response_model=EvaluationReportResponse)
def get_evaluation_report(request: Request) -> EvaluationReportResponse:
    """Return 5-model benchmark, 1000x bootstrap CIs, tradeoff curves, and stability proof."""
    state = _get_state(request)
    meta = state.predictor.metadata
    report = meta.get("evaluation_report", {})
    models = [
        ModelBenchmarkSchema(
            model=str(m["model"]),
            f2=float(m["f2"]),
            recall=float(m["recall"]),
            precision=float(m["precision"]),
            pr_auc=float(m["pr_auc"]),
            roc_auc=float(m["roc_auc"]),
            brier=float(m["brier"]),
            esa_kelvins_score=float(m["esa_kelvins_score"]),
            tp=int(m["tp"]),
            fp=int(m["fp"]),
            fn=int(m["fn"]),
            f2_ci=(float(m["f2_ci"][0]), float(m["f2_ci"][1])),
            recall_ci=(float(m["recall_ci"][0]), float(m["recall_ci"][1])),
            pr_auc_ci=(float(m["pr_auc_ci"][0]), float(m["pr_auc_ci"][1])),
            kelvins_ci=(float(m["kelvins_ci"][0]), float(m["kelvins_ci"][1])),
        )
        for m in report.get("models", [])
    ]
    curve = [
        TradeoffPointSchema(
            model=str(pt["model"]),
            cost_ratio=int(pt["cost_ratio"]),
            threshold=float(pt["threshold"]),
            missed_threat_rate=float(pt["missed_threat_rate"]),
            burn_rate=float(pt["burn_rate"]),
            missed_threats=int(pt["missed_threats"]),
            false_positives=int(pt["false_positives"]),
            f2=float(pt["f2"]),
        )
        for pt in report.get("tradeoff_curve", [])
    ]
    emp = report.get("empirical_stability", {})
    empirical = EmpiricalStabilitySchema(
        stability_score=float(emp.get("stability_score", 0.0)),
        firm_count=int(emp.get("firm_count", 0)),
        flagged_count=int(emp.get("flagged_count", 0)),
        firm_error_rate=float(emp.get("firm_error_rate", 0.0)),
        flagged_error_rate=float(emp.get("flagged_error_rate", 0.0)),
        error_rate_ratio=float(emp.get("error_rate_ratio", 1.0)),
        firm_missed_threat_rate=float(emp.get("firm_missed_threat_rate", 0.0)),
        flagged_missed_threat_rate=float(emp.get("flagged_missed_threat_rate", 0.0)),
    )
    rel_bins = [
        ReliabilityBinSchema(
            mean_pred=float(b["mean_pred"]),
            fraction_pos=float(b["fraction_pos"]),
            count=int(b["count"]),
        )
        for b in meta.get("reliability_bins", [])
    ]
    return EvaluationReportResponse(
        model_version=str(meta.get("model_version", MODEL_VERSION)),
        bootstrap_resamples=int(report.get("bootstrap_resamples", 1000)),
        test_event_count=int(report.get("test_event_count", 0)),
        test_positive_count=int(report.get("test_positive_count", 0)),
        models=models,
        tradeoff_curve=curve,
        empirical_stability=empirical,
        reliability_bins=rel_bins,
    )


@router.post("/audit", response_model=AuditLogEntrySchema)
def record_audit_decision(payload: AuditActionRequest, request: Request) -> AuditLogEntrySchema:
    """Persist an Approve or Override decision with model version and SHA-256 pre-48h data hash."""
    state = _get_state(request)
    event_rows = state.raw_df[state.raw_df["event_id"].astype(str) == payload.event_id]
    if event_rows.empty:
        raise HTTPException(status_code=404, detail=f"Event '{payload.event_id}' not found.")

    pre_cutoff_rows, _ = truncate_at_cutoff(event_rows, cutoff_days=CUTOFF_DAYS)
    if pre_cutoff_rows.empty:
        raise HTTPException(
            status_code=422,
            detail=f"Event '{payload.event_id}' has no pre-48h CDMs to audit.",
        )

    preds = state.predictor.predict_events(
        event_rows, threshold_override=payload.threshold_override, cost_ratio=payload.cost_ratio
    )
    pred = preds[0]
    recommended = "MANOEUVRE" if pred.decision == "MANOEUVRE" else "SAFE"
    final_decision = (
        recommended
        if payload.action == "APPROVE"
        else ("SAFE" if recommended == "MANOEUVRE" else "MANOEUVRE")
    )
    active_cost_ratio = (
        float(payload.cost_ratio)
        if payload.cost_ratio is not None
        else float(state.predictor.default_cost_ratio)
    )
    data_hash = compute_pre_cutoff_data_hash(pre_cutoff_rows)
    model_version = str(state.predictor.metadata.get("model_version", MODEL_VERSION))

    saved = create_audit_log(
        state.engine,
        event_id=payload.event_id,
        action=payload.action,
        recommended_decision=recommended,
        final_decision=final_decision,
        manoeuvre_probability=pred.manoeuvre_probability,
        predicted_final_log10_risk=pred.predicted_final_log10_risk,
        decision_threshold=pred.decision_threshold,
        cost_ratio=active_cost_ratio,
        model_version=model_version,
        data_hash=data_hash,
        operator_note=payload.operator_note,
    )
    return AuditLogEntrySchema(**saved)


@router.get("/audit", response_model=AuditLogListResponse)
def get_audit_logs(
    request: Request,
    limit: int = Query(default=100, ge=1, le=500),
) -> AuditLogListResponse:
    """Return persisted Approve/Override operator audit log entries."""
    state = _get_state(request)
    rows = list_audit_logs(state.engine, limit=limit)
    entries = [AuditLogEntrySchema(**r) for r in rows]
    return AuditLogListResponse(total=len(entries), entries=entries)


@router.post("/predict", response_model=PredictResponse)
def predict_conjunction(payload: PredictRequest, request: Request) -> PredictResponse:
    """Predict collision risk for custom CDMs while strictly stripping any rows < T-48h."""
    state = _get_state(request)
    records = [{**cdm.model_dump(), "event_id": payload.event_id} for cdm in payload.cdms]
    raw_df = pd.DataFrame.from_records(records)

    preds = state.predictor.predict_events(
        raw_df,
        threshold_override=payload.threshold_override,
        cost_ratio=payload.cost_ratio,
    )
    if not preds:
        raise HTTPException(
            status_code=422,
            detail=(
                f"No CDMs at or before T-{CUTOFF_HOURS:.0f}h (time_to_tca >= {CUTOFF_DAYS}). "
                "Post-cutoff CDMs cannot be used for operational manoeuvre decisions."
            ),
        )

    pred = preds[0]
    return PredictResponse(
        event_id=pred.event_id,
        manoeuvre_probability=pred.manoeuvre_probability,
        predicted_final_log10_risk=pred.predicted_final_log10_risk,
        risk_confidence_interval=(pred.risk_ci_low, pred.risk_ci_high),
        decision="MANOEUVRE" if pred.decision == "MANOEUVRE" else "SAFE",
        risk_tier=(
            "HIGH"
            if pred.risk_tier == "HIGH"
            else ("ELEVATED" if pred.risk_tier == "ELEVATED" else "NOMINAL")
        ),
        decision_threshold=pred.decision_threshold,
        cdm_count_used=pred.cdm_count_used,
        dropped_post_cutoff_rows=pred.dropped_post_cutoff_rows,
        key_drivers=_to_driver_schemas(pred),
    )


@router.post("/stability", response_model=StabilityReportSchema)
def run_stability_lab(payload: StabilityRequest, request: Request) -> StabilityReportSchema:
    """Run Decision Stability Lab perturbations on a stored event or custom CDMs."""
    state = _get_state(request)
    if payload.cdms is not None and len(payload.cdms) > 0:
        records = [{**cdm.model_dump(), "event_id": payload.event_id} for cdm in payload.cdms]
        event_df = pd.DataFrame.from_records(records)
    else:
        event_df = state.raw_df[state.raw_df["event_id"].astype(str) == payload.event_id]
        if event_df.empty:
            raise HTTPException(status_code=404, detail=f"Event '{payload.event_id}' not found.")

    try:
        report = evaluate_event_stability(
            state.predictor,
            event_df,
            threshold_override=payload.threshold_override,
            cost_ratio=payload.cost_ratio,
        )
    except ValueError as err:
        raise HTTPException(status_code=422, detail=str(err)) from err

    return _to_stability_schema(report)


# techstack.md compatibility route aliases
@router.post("/decision", response_model=AuditLogEntrySchema)
def record_decision_alias(
    payload: AuditActionRequest,
    request: Request,
) -> AuditLogEntrySchema:
    """Compatibility alias for POST /api/audit."""
    return record_audit_decision(payload=payload, request=request)


@router.get("/evaluate", response_model=EvaluationReportResponse)
def get_evaluation_alias(request: Request) -> EvaluationReportResponse:
    """Compatibility alias for GET /api/evaluation."""
    return get_evaluation_report(request=request)


@router.get("/replay", response_model=EventReplayResponse)
def get_replay_query_alias(
    request: Request,
    event_id: str | None = Query(default=None, max_length=64),
) -> EventReplayResponse:
    """Compatibility alias for Mission Replay with optional ?event_id=... query parameter."""
    state = _get_state(request)
    cleaned = event_id.strip() if event_id is not None else ""
    target_id = cleaned or state.curated_demos.rising_risk_event_id
    if target_id is None and state.cached_predictions:
        target_id = state.cached_predictions[0].event_id
    if target_id is None:
        raise HTTPException(status_code=404, detail="No conjunction events available for replay.")
    return get_event_replay(event_id=target_id, request=request)


@router.get("/replay/{event_id}", response_model=EventReplayResponse)
def get_replay_path_alias(event_id: str, request: Request) -> EventReplayResponse:
    """Compatibility alias for GET /api/events/{event_id}/replay."""
    return get_event_replay(event_id=event_id, request=request)
