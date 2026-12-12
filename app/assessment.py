"""Render the persisted advisory snapshot as a standalone printable report."""

from html import escape

from ml.inference import WARNINGS
from ml.stability import REVIEW_WARNINGS

WARNING_DEFINITIONS = {**WARNINGS, **REVIEW_WARNINGS}
UNAVAILABLE = "Unavailable for this advisory"


def value_text(value: object) -> str:
    if value is None:
        return UNAVAILABLE
    if isinstance(value, float):
        return format(value, ".6g")
    return escape(str(value))


def details(fields: dict) -> str:
    return "<dl>" + "".join(f"<dt>{escape(label)}</dt><dd>{value_text(value)}</dd>"
                            for label, value in fields.items()) + "</dl>"


def render_assessment(record: dict, outcome: dict | None) -> str:
    interval = record.get("prediction_interval") or {}
    latest = record.get("latest_observed_risk_log10")
    summary = details({
        "Event ID": record["event_id"], "Audit ID": record["audit_id"],
        "Forecast horizon (hours before TCA)": record["horizon_hours"],
        "Prediction time (UTC)": record["predicted_at_utc"], "Model version": record["model_version"],
        "Eligible CDMs": record.get("eligible_cdm_count"),
        "Latest eligible observed risk (log₁₀)": latest,
        "Latest-CDM persistence forecast (log₁₀)": latest,
        "Predicted final recorded CDM risk (log₁₀)": record.get("predicted_final_risk_log10"),
        "Predicted final recorded CDM risk (probability)": record["predicted_final_risk_probability"],
        "Calibrated dangerous-event probability": record["dangerous_event_probability"],
        "Prediction interval lower bound (log₁₀)": interval.get("lower_log10"),
        "Prediction interval upper bound (log₁₀)": interval.get("upper_log10"),
        "Nominal coverage (fraction)": interval.get("nominal_coverage"),
        "Advisory recommendation": record["model_recommendation"],
    })
    stability = record["stability"] or {}
    review = record.get("review") or {}
    review_details = details({
        "Mandatory operator approval": "Required for every advisory",
        "Priority review": ("Yes" if review["priority_review"] else "No") if review else None,
        "Observation stability": stability.get("observation_stability"),
        "Agreeing scenarios": stability.get("agreeing_scenarios"), "Valid scenarios": stability.get("valid_scenarios"),
        "Operator action": record["operator_action"] or "Pending",
        "Operator-selected action": record["selected_action"],
        "Operator decision time (UTC)": record["operator_recorded_at_utc"],
        "Operator rationale": record["override_reason"],
    })
    warnings = "".join(f"<li>{escape(code)} · {escape(WARNING_DEFINITIONS.get(code, 'Recorded review warning.'))}</li>"
                       for code in record["review_reasons"])
    warning_list = f"<ul>{warnings}</ul>" if warnings else "<p>No review reasons are recorded.</p>"
    provenance = record["provenance"] or {}
    inputs = details({"Source": record["source"], "Raw CSV SHA-256": provenance.get("raw_file_sha256"),
                      "Eligible observations SHA-256": provenance.get("eligible_observations_sha256"),
                      "Normalization version": provenance.get("normalization_version"),
                      "Feature pipeline version": provenance.get("feature_pipeline_version")})
    revealed = ""
    if outcome is not None:
        revealed = "<h2>Revealed historical outcome</h2>" + details({
            "Final recorded CDM risk (log₁₀)": outcome["final_risk_log10"],
            "Final recorded CDM risk (probability)": outcome["final_risk_probability"],
            "Final CDM time (hours before TCA)": outcome["final_time_to_tca_hours"],
        })
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>OrbitGuard AI conjunction assessment</title>
<style>
body {{ font: 16px/1.45 system-ui, sans-serif; color: #17273a; max-width: 52rem; margin: 2rem auto; padding: 0 1rem; }}
h1, h2 {{ line-height: 1.2; }} dd {{ margin: 0 0 .5rem; overflow-wrap: anywhere; }} dt {{ font-weight: 650; }}
@media print {{ body {{ margin: 0; padding: 0; color: black; }} h2, dt {{ break-after: avoid; }} }}
</style></head><body>
<header><p>OrbitGuard AI · Team Neural Knights</p><h1>Conjunction assessment</h1></header>
{summary}<h2>Review and operator decision</h2>{review_details}{warning_list}
<h2>Input provenance</h2>{inputs}{revealed}
<h2>Scientific limitations</h2>
<p>The target is final recorded CDM risk, a proxy derived from the last available message. The system produces advisory
recommendations for human operators. The ESA archive uses relative CDM creation time and lacks absolute event dates and
receipt timestamps. Interval coverage is retrospective and uncertainty can be substantial. The Stability Lab measures
agreement across its perturbations and has limited observed sensitivity to missed dangerous events.</p>
</body></html>"""
