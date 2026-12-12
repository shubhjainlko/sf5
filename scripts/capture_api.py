"""Export OpenAPI and verified examples from a running OrbitGuard API."""

import argparse
import json
from pathlib import Path
import httpx


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    with httpx.Client(base_url=args.base_url.rstrip("/"), timeout=45, trust_env=False) as client:
        capture(client)


def capture(client: httpx.Client) -> None:
    def request(path: str, data: dict | None = None, status: int = 200) -> dict:
        response = client.get(path) if data is None else client.post(path, json=data)
        if response.status_code != status:
            raise RuntimeError(f"{path} returned HTTP {response.status_code}, expected {status}")
        return response.json()

    output = Path(__file__).resolve().parents[1] / "docs"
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
    opposite = "NO_MANOEUVRE" if prediction["recommendation"] == "MANOEUVRE" else "MANOEUVRE"
    operator_input = {"action": "override", "decision": opposite, "reason": "Simulated operator review for API documentation"}
    operator_response = request(operator_path, operator_input)
    examples = {
        "GET /health": health,
        "GET /api/v1/dashboard": request("/api/v1/dashboard"),
        f"GET {listing_path}": request(listing_path),
        f"GET {prefix}/replay": replay,
        f"GET {prefix}/stability": request(prefix + "/stability"),
        f"GET {prefix}/outcome": request(replay["outcome_url"]),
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
        "HTTP 404": request("/api/v1/events/no-such-event", status=404),
        "HTTP 422": request("/api/v1/events?limit=0", status=422),
    }
    for name, data in (("openapi.json", openapi), ("api_examples.json", examples)):
        (output / name).write_text(json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"Captured {len(openapi['paths'])} live API paths and examples for event {event_id}")


if __name__ == "__main__":
    main()
