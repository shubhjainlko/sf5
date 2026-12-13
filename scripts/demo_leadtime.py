"""45-second reproducible demo script for Feature 4: Earliest Trusted Decision Time."""

from __future__ import annotations

import json
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.main import ROOT, create_app


def main() -> None:
    t0 = time.perf_counter()
    db_path = ROOT / "registry" / "decisions.sqlite"
    app = create_app(database=db_path)

    with TestClient(app) as client:
        # 1. Regenerate OpenAPI contract & check /health
        (ROOT / "docs" / "openapi.json").write_text(
            json.dumps(app.openapi(), indent=2) + "\n", encoding="utf-8"
        )
        health = client.get("/health").json()
        print(f"[1/4] Service ready: status={health['status']}, audit={health['audit_status']}")

        # 2. Run cutoff sweep C={6,5,4,3,2} and persist into SQLite leadtime_runs
        run = client.post("/api/v1/leadtime/run", json={"force": False}).json()
        print(
            f"[2/4] Lead-time run_id={run['run_id']} cached={run['cached']} "
            f"n_test={run['n_test_events']} n_common={run['n_common_events']}"
        )

        # 3. Print per-cutoff recall (all-available + common-subset)
        print("[3/4] All-available recall at matched validation FPR:")
        for row in run["all_available"]:
            o = row["ours_recall"]
            b = row["baseline_recall"]
            lp = " [LOW POWER <30 pos]" if row["low_statistical_power"] else ""
            print(
                f"      T-{row['cutoff_days']}d | n={row['n_events']} (+{row['n_positive']}){lp} | "
                f"Ours={o['estimate']*100:.1f}% {o['ci_95']} vs Base={b['estimate']*100:.1f}%"
            )

        print("      Common-subset recall (fixed composition):")
        for row in run["common_subset"]:
            o = row["ours_recall"]
            b = row["baseline_recall"]
            print(
                f"      T-{row['cutoff_days']}d | n={row['n_events']} (+{row['n_positive']}) | "
                f"Ours={o['estimate']*100:.1f}% vs Base={b['estimate']*100:.1f}%"
            )
        print("      Earliest-stable dangerous events:", run["earliest_stable_distribution"])
        print("      Earliest-correct dangerous events:", run["earliest_correct_distribution"])

        # 4. Score example held-out event across T-6d..T-2d & inspect /dashboard
        ev = client.get("/api/v1/events/11953/leadtime").json()
        seq_str = ", ".join(
            f"T-{p['c']}d={p['decision'] or 'n/a'}" for p in ev["cutoffs"]
        )
        dash = client.get("/api/v1/dashboard").json()
        print(
            f"[4/4] Event 11953 -> {seq_str} | earliest_stable=T-{ev['earliest_stable']}d "
            f"flips={ev['flips']} | dashboard_headline={dash['leadtime_headline']}"
        )

    print(f"Completed in {time.perf_counter() - t0:.2f}s")


if __name__ == "__main__":
    main()
