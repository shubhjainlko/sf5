"""Export OpenAPI and verified examples from a running OrbitGuard API."""

import argparse
import json
from pathlib import Path
import re
import httpx


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).resolve().parents[1] / "docs")
    args = parser.parse_args()
    with httpx.Client(base_url=args.base_url.rstrip("/"), timeout=45, trust_env=False) as client:
        capture(client, args.output_dir)


def capture(client: httpx.Client, output: Path) -> dict:
    verified = set()

    def exchange(method: str, path: str, status: int = 200, **kwargs) -> httpx.Response:
        response = client.request(method, path, **kwargs)
        if response.status_code != status:
            raise RuntimeError(f"{path} returned HTTP {response.status_code}, expected {status}")
        if status == 200:
            verified.add((method.lower(), response.request.url.path))
        return response

    def request(path: str, data: dict | None = None, status: int = 200) -> dict:
        return (exchange("GET", path, status) if data is None else exchange("POST", path, status, json=data)).json()

    def upload(path: str, content: bytes, status: int = 200) -> dict:
        return exchange("POST", path, status, content=content, headers={"Content-Type": "text/csv"}).json()

    def assessment(path: str, include_outcome: bool) -> dict:
        response = exchange("GET", path, params={"include_outcome": str(include_outcome).lower()})
        revealed = "<h2>Revealed historical outcome</h2>" in response.text
        if revealed != include_outcome or "attachment" not in response.headers["content-disposition"]:
            raise RuntimeError("Assessment metadata or outcome visibility differs from the request")
        return {"request_include_outcome": include_outcome, "content_type": response.headers["content-type"],
                "content_disposition": response.headers["content-disposition"], "includes_revealed_outcome": revealed}

    output.mkdir(parents=True, exist_ok=True)
    openapi = request("/openapi.json")
    health = request("/health")
    if health["model_status"] != "ready":
        raise RuntimeError("Start the API with trained models before capturing examples")
    candidates = request("/api/v1/events?risk=elevated&limit=100")["items"]
    event = next((item for item in candidates if item["eligible_cdm_count"] >= 3
                  and item["latest_observation_time_to_tca_hours"] <= 72), candidates[0])
    event_id = event["event_id"]
    listing_path = f"/api/v1/events?q={event_id}&risk=elevated&limit=1"
    prefix = f"/api/v1/events/{event_id}"
    replay = request(prefix + "/replay")
    stability_query = {"event_id": event_id, "horizon_hours": 48, "seed": 7, "cost_ratios": [5, 20, 40]}
    prediction = replay["prediction"]
    operator_path = f"/api/v1/decisions/{prediction['audit_id']}/operator"
    assessment_path = f"/api/v1/decisions/{prediction['audit_id']}/assessment"
    opposite = "NO_MANOEUVRE" if prediction["recommendation"] == "MANOEUVRE" else "MANOEUVRE"
    operator_input = {"action": "override", "decision": opposite, "reason": "Simulated operator review for API documentation"}
    operator_response = request(operator_path, operator_input)
    blind_report = assessment(assessment_path, False)
    locked_report = request(assessment_path + "?include_outcome=true", status=409)
    revealed = request(replay["outcome_url"] + f"?audit_id={prediction['audit_id']}")
    revealed_report = assessment(assessment_path, True)

    fixture = Path(__file__).resolve().parents[1] / "docs/example_cdm_fixture.csv"
    raw = fixture.read_bytes()
    csv_path = "/api/v1/forecast/csv?event_id=test-fixture-alpha"
    json_forecast = {"event_id": "test-fixture-json", "observations": [
        {"time_to_tca": 2.5, "risk": -10}, {"time_to_tca": 2, "risk": -11},
    ]}
    examples = {
        "GET /health": health,
        "GET /api/v1/dashboard": request("/api/v1/dashboard"),
        "GET /api/v1/models": request("/api/v1/models"),
        f"GET {listing_path}": request(listing_path),
        f"GET {prefix}/replay": replay,
        f"GET {prefix}/stability": request(prefix + "/stability"),
        f"GET {prefix}/outcome": revealed,
        "POST /api/v1/predict": {"request": {"event_id": event_id, "include_explanation": False},
                                 "response": request("/api/v1/predict", {"event_id": event_id,
                                                                          "include_explanation": False})},
        "POST /api/v1/decision/simulate": {"request": {"thresholds": [.05, .1]},
                                         "response": request("/api/v1/decision/simulate",
                                                             {"thresholds": [.05, .1]})},
        "POST /api/v1/stability/simulate": {"request": stability_query,
                                           "response": request("/api/v1/stability/simulate", stability_query)},
        "GET /api/v1/stability/metrics": request("/api/v1/stability/metrics"),
        "POST /api/v1/decisions/{audit_id}/operator": {"path": operator_path, "request": operator_input,
                                                     "response": operator_response},
        "GET /api/v1/decisions/{audit_id}/operator": {"path": operator_path, "response": request(operator_path)},
        "POST /api/v1/ingest/preview": {"request_file": fixture.name, "response": upload("/api/v1/ingest/preview", raw)},
        "POST /api/v1/forecast/csv": {"path": csv_path, "request_file": fixture.name, "response": upload(csv_path, raw)},
        "POST /api/v1/forecast": {"request": json_forecast, "response": request("/api/v1/forecast", json_forecast)},
        "GET /api/v1/audit": request("/api/v1/audit?event_id=test-fixture-alpha&limit=2"),
        "GET /api/v1/decisions/{audit_id}/assessment": {"path": assessment_path, "blind": blind_report,
                                                         "after_reveal": revealed_report},
        "HTTP 409 before outcome reveal": locked_report,
        "HTTP 422 invalid CSV": upload("/api/v1/ingest/preview", b"event_id,time_to_tca\nexample,2\n", 422),
        "HTTP 404": request("/api/v1/events/no-such-event", status=404),
        "HTTP 422": request("/api/v1/events?limit=0", status=422),
    }
    locked_classifier_evaluation = request("/api/v1/metrics").get("locked_classifier_evaluation")
    if locked_classifier_evaluation is not None:
        examples["GET /api/v1/metrics (locked classifier projection)"] = {
            "locked_classifier_evaluation": locked_classifier_evaluation,
        }

    for path in (prefix + "?include_explanation=false", prefix + "/history", prefix + "/explanation",
                 prefix + "/forecast", "/api/v1/data-quality", "/api/v1/reliability"):
        request(path)
    exchange("OPTIONS", "/api/v1/ingest/preview", headers={"Origin": "http://localhost:5173",
             "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"})
    missing = []
    operations = 0
    for path, methods in openapi["paths"].items():
        pattern = re.sub(r"\{[^}]+\}", "[^/]+", path)
        for method in methods:
            operations += 1
            if not any(actual_method == method and re.fullmatch(pattern, actual_path)
                       for actual_method, actual_path in verified):
                missing.append(f"{method.upper()} {path}")
    if missing:
        raise RuntimeError(f"Unverified OpenAPI operations: {', '.join(missing)}")
    for name, data in (("openapi.json", openapi), ("api_examples.json", examples)):
        (output / name).write_text(json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Verified {len(openapi['paths'])} live API paths and {operations} operations. Captured examples for event {event_id}.")
    return {"paths": len(openapi["paths"]), "operations": operations, "catalog_fixture": event_id}


if __name__ == "__main__":
    main()
