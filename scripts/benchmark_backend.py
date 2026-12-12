"""Benchmark real loopback HTTP with a disposable Uvicorn and SQLite instance."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import ctypes
import json
from math import ceil
import os
from pathlib import Path
import socket
from statistics import median
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from time import perf_counter, sleep

import httpx

from scripts.capture_api import capture

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "docs/example_cdm_fixture.csv"
API = "/api/v1"


def memory():
    if os.name != "nt":
        import resource

        return {"peak_working_set_bytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024}

    class Counters(ctypes.Structure):
        _fields_ = [("size", ctypes.c_ulong), ("faults", ctypes.c_ulong)] + [
            (name, ctypes.c_size_t) for name in ("peak", "rss", "qp", "q", "np", "n", "pg", "ppg")]

    info = Counters()
    info.size = ctypes.sizeof(info)
    kernel = ctypes.windll.kernel32
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    get_info = ctypes.windll.psapi.GetProcessMemoryInfo
    get_info.argtypes = [ctypes.c_void_p, ctypes.POINTER(Counters), ctypes.c_ulong]
    if not get_info(kernel.GetCurrentProcess(), ctypes.byref(info), info.size):
        raise OSError("Could not sample the Uvicorn working set")
    return {"working_set_bytes": int(info.rss), "peak_working_set_bytes": int(info.peak)}


def exchange(client, method, path, expected=200, **kwargs):
    started = perf_counter()
    response = client.request(method, path, **kwargs)
    elapsed = (perf_counter() - started) * 1000
    assert response.status_code == expected, (method, path, response.status_code, response.text[:160])
    return response, elapsed


def timing(samples):
    ordered = sorted(samples)
    return {"requests": len(samples), "p50_ms": round(median(ordered), 3),
            "p95_ms": round(ordered[ceil(.95 * len(ordered)) - 1], 3), "max_ms": round(ordered[-1], 3)}


def workload(client):
    csv = FIXTURE.read_bytes()
    headers = {"Content-Type": "text/csv"}
    sample = {"event_id": "phase5a-simulation", "observations": [
        {"time_to_tca": 5.3, "risk": -9.1, "miss_distance": 425.},
        {"time_to_tca": 4.2, "risk": -8.7, "miss_distance": 390.},
        {"time_to_tca": 3.1, "risk": -8.9, "miss_distance": 410.},
        {"time_to_tca": 2.2, "risk": -8.1, "miss_distance": 330.}], "cost_ratios": []}
    event = f"{API}/events/349"
    routes = {
        "health": ("GET", "/health", {}),
        "dashboard": ("GET", f"{API}/dashboard", {}),
        "event_pagination": ("GET", f"{API}/events?offset=100&limit=20", {}),
        "repeated_catalog_prediction_with_audit_write": ("GET", event + "?include_explanation=false", {}),
        "cached_catboost_explainability": ("GET", event + "/explanation", {}),
        "cached_catalog_stability": ("GET", event + "/stability", {}),
        "csv_preview": ("POST", f"{API}/ingest/preview", {"content": csv, "headers": headers}),
        "csv_forecast_all_horizons": ("POST", f"{API}/forecast/csv?event_id=test-fixture-alpha", {"content": csv, "headers": headers}),
        "custom_stability": ("POST", f"{API}/stability/simulate", {"json": sample}),
        "audit_pagination": ("GET", f"{API}/audit?limit=10", {}),
    }
    results = {}
    for label, (method, path, args) in routes.items():
        print(f"Measuring {label}", flush=True)
        _, cold = exchange(client, method, path, **args)
        samples = [exchange(client, method, path, **args)[1] for _ in range(20)]
        results[label] = {"first_ms": round(cold, 3), **timing(samples)}

    def concurrent_prediction(_):
        response, elapsed = exchange(client, "GET", event + "?include_explanation=false")
        body = response.json()
        return elapsed, body["audit_id"], body["dangerous_event_probability"], body["recommendation"]

    started = perf_counter()
    with ThreadPoolExecutor(max_workers=8) as pool:
        replies = list(pool.map(concurrent_prediction, range(32)))
    seconds = perf_counter() - started
    assert len({row[1] for row in replies}) == 32 and len({row[2:] for row in replies}) == 1
    results["concurrent_repeated_prediction"] = {"workers": 8, **timing([row[0] for row in replies]),
                                                 "requests_per_second": round(len(replies) / seconds, 2),
                                                 "unique_audit_rows": 32, "consistent_predictions": True}
    return results


def check_errors(client):
    cases = (
        ("malformed_csv", "POST", f"{API}/ingest/preview", 422, {"content": b"event_id,time_to_tca\nbad,2\n", "headers": {"Content-Type": "text/csv"}}),
        ("oversized_csv", "POST", f"{API}/ingest/preview", 413, {"content": b"x" * (512 * 1024 + 1), "headers": {"Content-Type": "text/csv"}}),
        ("invalid_horizon", "GET", f"{API}/events/349?horizon_hours=60", 422, {}),
        ("invalid_event_id", "GET", f"{API}/events/bad%20id", 422, {}),
        ("missing_risk", "POST", f"{API}/predict", 422, {"json": {"event_id": "validation", "observations": [{"time_to_tca": 2}]}}),
        ("nonfinite_risk", "POST", f"{API}/predict", 422, {"json": {"event_id": "validation", "observations": [{"time_to_tca": 2, "risk": "NaN"}]}}),
        ("invalid_stability_seed", "POST", f"{API}/stability/simulate", 422, {"json": {"event_id": "349", "seed": -1}}),
        ("invalid_cost_ratio", "POST", f"{API}/stability/simulate", 422, {"json": {"event_id": "349", "cost_ratios": [0]}}),
        ("missing_event", "GET", f"{API}/events/no-such-event", 404, {}),
    )
    status = {}
    for label, method, route, expected, kwargs in cases:
        response, _ = exchange(client, method, route, expected, **kwargs)
        assert isinstance(response.json()["error"]["code"], str)
        status[label] = expected
    path = f"{API}/ingest/preview"
    preflight = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"}
    accepted, _ = exchange(client, "OPTIONS", path, headers={**preflight, "Origin": "http://localhost:5173"})
    rejected, _ = exchange(client, "OPTIONS", path, 400, headers={**preflight, "Origin": "https://unconfigured.example"})
    assert accepted.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-origin" not in rejected.headers
    return {**status, "configured_origin_preflight": 200, "unconfigured_origin_preflight": 400}


def check_approval(client):
    advisory, _ = exchange(client, "GET", f"{API}/events/349?include_explanation=false")
    prediction = advisory.json()
    path = f"{API}/decisions/{prediction['audit_id']}/operator"
    approved, _ = exchange(client, "POST", path, json={"action": "approve"})
    repeated, _ = exchange(client, "POST", path, json={"action": "approve"})
    assert approved.json() == repeated.json()
    opposite = "NO_MANOEUVRE" if prediction["recommendation"] == "MANOEUVRE" else "MANOEUVRE"
    exchange(client, "POST", path, 409, json={"action": "override", "decision": opposite, "reason": "Simulation fixture"})
    stored, _ = exchange(client, "GET", path)
    assert stored.json() == approved.json()
    return {"repeated_approval_is_idempotent": True, "contradictory_operator_write_status": 409}


def run(checkout: Path, output: Path, full: bool):
    import uvicorn

    for key in list(os.environ):
        if key.startswith("ORBITGUARD_"):
            del os.environ[key]
    sys.path.insert(0, str(checkout))
    with TemporaryDirectory(prefix="orbitguard-benchmark-", ignore_cleanup_errors=True) as temporary:
        temp = Path(temporary)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        os.environ["ORBITGUARD_AUDIT_DB"] = str(temp / "audit.sqlite")
        server = uvicorn.Server(uvicorn.Config("app.main:app", host="127.0.0.1", port=port, access_log=False))
        worker = Thread(target=server.run, name="isolated-uvicorn", daemon=True)
        started = perf_counter()
        worker.start()
        try:
            with httpx.Client(base_url=f"http://127.0.0.1:{port}", timeout=30, trust_env=False,
                              limits=httpx.Limits(max_keepalive_connections=0)) as client:
                while not server.started and worker.is_alive() and perf_counter() - started < 120:
                    sleep(.05)
                assert server.started, "Isolated backend did not start"
                health = exchange(client, "GET", "/health")[0].json()
                startup = perf_counter() - started
                models = exchange(client, "GET", f"{API}/models")[0].json()
                assert health["status"] == "ok" and models["classifier_release_status"] == "active"
                assert health["available_horizons"] == [48, 72, 96, 120]
                assert models["items"][0]["decision_threshold"] == 0.06099217107438958
                print(f"Isolated backend active after {startup:.2f}s", flush=True)
                timings = workload(client)
                extra = {}
                if full:
                    extra["input_checks"] = check_errors(client)
                    extra["api_coverage"] = capture(client, temp / "captures")
                    extra["operator_audit"] = check_approval(client)
                    frozen = client.get(f"{API}/metrics").raise_for_status().json()["locked_classifier_evaluation"]
                    assert round(frozen["retained_interval_coverage"] * 100, 2) == 82.42
                    assert frozen["retained_interval_nominal_coverage"] == .9
                    generated = json.loads((temp / "captures/openapi.json").read_text(encoding="utf-8"))
                    assert generated == json.loads((checkout / "docs/openapi.json").read_text(encoding="utf-8"))
                    extra["openapi_schema_equal"] = True
        finally:
            process_memory = memory()
            stop = perf_counter()
            server.should_exit = True
            worker.join(timeout=30)
            shutdown = perf_counter() - stop
        assert not worker.is_alive(), "Isolated backend did not shut down"
        report = {"startup_to_health_seconds": startup, "graceful_shutdown_seconds": shutdown, "health": health,
                  "classifier_release_status": models["classifier_release_status"],
                  "horizon_versions": {str(item["horizon_hours"]): item["model_version"] for item in models["items"]},
                  "horizon_thresholds": {str(item["horizon_hours"]): item["decision_threshold"] for item in models["items"]},
                  "combined_server_and_client_process_memory": process_memory,
                  "connection_policy": "Fresh loopback TCP connection per request", "latency": timings, **extra}
    output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkout", type=Path, default=ROOT)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--full", action="store_true")
    config = parser.parse_args()
    run(config.checkout.resolve(), config.output.resolve(), config.full)
