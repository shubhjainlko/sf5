"""Render the 48-hour validation operating curves with optional Matplotlib."""

import json
from pathlib import Path

import matplotlib.pyplot as plt


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    metrics = root / "artifacts" / "metrics"
    curves = json.loads((metrics / "phase2_validation_curves.json").read_text(encoding="utf-8"))
    benchmark = json.loads((metrics / "phase2_benchmark.json").read_text(encoding="utf-8"))
    selected = benchmark["selection_validation"]["policy_selected"]
    baseline = curves["baseline"]
    legend = {"probability_only": "Calibrated probability",
              "persistence_override": "Persistence override", "guarded_persistence": "Guarded persistence"}
    fig, axes = plt.subplots(1, 3, figsize=(13.6, 4.7), layout="constrained")
    fig.suptitle("OrbitGuard AI | 48-hour validation operating curves", fontsize=15, fontweight="bold")
    for mode, points in curves["curves"].items():
        axes[0].step([p["recall"] for p in points], [p["precision"] for p in points],
                     where="post", label=legend[mode], linewidth=1.7)
        axes[1].plot([p["threshold"] for p in points], [p["relative_cost"] for p in points], linewidth=1.7)
        axes[2].step([p["false_positives"] for p in points], [p["false_negatives"] for p in points],
                     where="post", linewidth=1.7)
    axes[0].scatter(baseline["recall"], baseline["precision"], marker="x", s=48, color="#333333", label="Persistence")
    axes[1].axhline(baseline["relative_cost"], color="#333333", linestyle=":", linewidth=1.4)
    axes[2].scatter(baseline["false_positives"], baseline["false_negatives"], marker="x", s=48, color="#333333")
    axes[0].scatter(selected["recall"], selected["precision"], marker="*", s=90, color="#8a2169",
                    label="Selected operating point", zorder=5)
    axes[1].scatter(selected["threshold"], selected["relative_cost"], marker="*", s=90, color="#8a2169", zorder=5)
    axes[2].scatter(selected["false_positives"], selected["false_negatives"], marker="*",
                    s=90, color="#8a2169", zorder=5)
    axes[0].set(xlabel="Dangerous-event recall", ylabel="Precision", title="Precision and recall")
    axes[1].set(xlabel="Danger probability threshold", ylabel="Relative error cost (20:1)",
                title="Decision cost", xscale="log")
    axes[2].set(xlabel="False positives", ylabel="Missed dangerous events", title="Alert trade-off")
    axes[2].set_xscale("symlog", linthresh=10)
    for axis in axes:
        axis.grid(alpha=.24)
    axes[0].legend(fontsize=7, loc="lower left")
    fig.savefig(root / "docs" / "phase2_validation_curves.png", dpi=170)
    plt.close(fig)


if __name__ == "__main__":
    main()
