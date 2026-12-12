"""Realistic ESA Kelvins-schema synthetic CDM generator (13,154-event benchmark scale)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from ml.config import SYNTHETIC_CSV


def _compute_log10_risk(
    miss_distance: np.ndarray,
    mahalanobis: np.ndarray,
    sigma_mag: np.ndarray,
    rng: np.random.Generator,
) -> np.ndarray:
    """Compute realistic log10 collision probability in [-30.0, -0.5] with observation noise."""
    raw = (
        -2.3
        - 0.38 * np.square(np.clip(mahalanobis, 0.2, 12.0))
        - 0.0011 * np.clip(miss_distance, 0.0, 12000.0)
        - 0.35 * np.log10(np.clip(sigma_mag, 5.0, 25000.0))
        + rng.normal(0.0, 0.85, size=miss_distance.shape)
    )
    return np.asarray(np.clip(raw, -30.0, -0.5), dtype=np.float64)


def generate_synthetic_kelvins(
    n_events: int = 13154,
    positive_rate: float = 0.018,
    seed: int = 42,
    output_path: Path | None = None,
) -> pd.DataFrame:
    """Generate a noisy 13,154-event synthetic ESA Kelvins CDM benchmark dataset.

    Models pre-48h miss-distance overlap between early false alarms and late-converging
    threats plus stochastic post-48h radar updates so T-48h separability reflects real ambiguity.
    """
    rng = np.random.default_rng(seed)

    n_positive = max(1, int(round(n_events * positive_rate)))
    is_high_risk_arr = np.zeros(n_events, dtype=bool)
    is_high_risk_arr[:n_positive] = True
    rng.shuffle(is_high_risk_arr)

    event_ids_out: list[np.ndarray] = []
    tca_out: list[np.ndarray] = []
    risk_out: list[np.ndarray] = []
    miss_out: list[np.ndarray] = []
    speed_out: list[np.ndarray] = []
    c_r_out: list[np.ndarray] = []
    c_t_out: list[np.ndarray] = []
    c_n_out: list[np.ndarray] = []
    t_r_out: list[np.ndarray] = []
    t_t_out: list[np.ndarray] = []
    t_n_out: list[np.ndarray] = []
    max_risk_out: list[np.ndarray] = []
    mahal_out: list[np.ndarray] = []

    for idx in range(n_events):
        event_id = f"EVT-{idx + 1:05d}"
        is_threat = bool(is_high_risk_arr[idx])
        late_discovery = rng.random() < 0.02

        n_cdms = int(rng.integers(5, 16))
        start_tca = float(rng.uniform(1.2, 1.9)) if late_discovery else float(rng.uniform(4.8, 7.0))
        end_tca = float(rng.uniform(0.04, 0.6))
        tca_grid = np.sort(rng.uniform(end_tca, start_tca, size=n_cdms))[::-1]
        if not late_discovery and (tca_grid >= 2.0).sum() < 2:
            tca_grid[0] = float(rng.uniform(5.0, 6.8))
            tca_grid[1] = float(rng.uniform(2.05, 3.8))
            tca_grid = np.sort(tca_grid)[::-1]

        relative_speed = float(rng.uniform(4200.0, 14800.0))
        is_early_false_alarm = (not is_threat) and (rng.random() < 0.24)
        is_late_spike = is_threat and (rng.random() < 0.45)

        if is_threat:
            true_miss = float(rng.uniform(40.0, 980.0))
            initial_offset = (
                float(rng.uniform(380.0, 1450.0))
                if is_late_spike
                else float(rng.normal(220.0, 380.0))
            )
            base_cov_scale = float(rng.uniform(0.85, 2.0))
        elif is_early_false_alarm:
            true_miss = float(rng.uniform(220.0, 1400.0))
            initial_offset = float(rng.normal(-200.0, 380.0))
            base_cov_scale = float(rng.uniform(0.9, 2.2))
        else:
            true_miss = float(rng.uniform(600.0, 9500.0))
            initial_offset = float(rng.uniform(-450.0, 1200.0))
            base_cov_scale = float(rng.uniform(1.0, 2.6))

        progress = 1.0 - np.clip(tca_grid / 7.0, 0.0, 1.0)
        decay = (0.14 + 0.86 * np.exp(-1.9 * progress)) * base_cov_scale

        c_r = np.clip(28.0 * decay * rng.uniform(0.85, 1.15, size=n_cdms), 2.5, 450.0)
        c_t = np.clip(420.0 * decay * rng.uniform(0.85, 1.15, size=n_cdms), 18.0, 4500.0)
        c_n = np.clip(55.0 * decay * rng.uniform(0.85, 1.15, size=n_cdms), 4.0, 700.0)
        t_r = np.clip(22.0 * decay * rng.uniform(0.85, 1.15, size=n_cdms), 2.0, 380.0)
        t_t = np.clip(310.0 * decay * rng.uniform(0.85, 1.15, size=n_cdms), 15.0, 3600.0)
        t_n = np.clip(44.0 * decay * rng.uniform(0.85, 1.15, size=n_cdms), 3.0, 580.0)

        combined_sigma = np.sqrt(c_r**2 + c_t**2 + t_r**2 + t_n**2)
        miss_dist = np.clip(
            true_miss + initial_offset * (1.0 - progress) + rng.normal(0.0, 0.22 * combined_sigma),
            12.0,
            25000.0,
        )
        mahalanobis = np.clip(miss_dist / np.maximum(combined_sigma * 0.28, 10.0), 0.15, 18.0)
        risk_vals = _compute_log10_risk(miss_dist, mahalanobis, combined_sigma, rng)

        # Post-48h final state separation (late radar resolution)
        if is_threat:
            risk_vals[-1] = float(np.clip(rng.uniform(-5.9, -2.5), -6.0, -0.5))
        else:
            risk_vals[-1] = float(np.clip(min(float(risk_vals[-1]), -6.3), -30.0, -6.2))

        max_risk_est = np.clip(risk_vals + rng.uniform(0.15, 1.35, size=n_cdms), -30.0, -0.2)
        rel_speeds = relative_speed + rng.normal(0.0, 14.0, size=n_cdms)

        event_ids_out.append(np.full(n_cdms, event_id, dtype=object))
        tca_out.append(np.round(tca_grid, 5))
        risk_out.append(np.round(risk_vals, 5))
        miss_out.append(np.round(miss_dist, 2))
        speed_out.append(np.round(rel_speeds, 2))
        c_r_out.append(np.round(c_r, 3))
        c_t_out.append(np.round(c_t, 3))
        c_n_out.append(np.round(c_n, 3))
        t_r_out.append(np.round(t_r, 3))
        t_t_out.append(np.round(t_t, 3))
        t_n_out.append(np.round(t_n, 3))
        max_risk_out.append(np.round(max_risk_est, 5))
        mahal_out.append(np.round(mahalanobis, 4))

    df = pd.DataFrame(
        {
            "event_id": np.concatenate(event_ids_out),
            "time_to_tca": np.concatenate(tca_out),
            "risk": np.concatenate(risk_out),
            "miss_distance": np.concatenate(miss_out),
            "relative_speed": np.concatenate(speed_out),
            "c_sigma_r": np.concatenate(c_r_out),
            "c_sigma_t": np.concatenate(c_t_out),
            "c_sigma_n": np.concatenate(c_n_out),
            "t_sigma_r": np.concatenate(t_r_out),
            "t_sigma_t": np.concatenate(t_t_out),
            "t_sigma_n": np.concatenate(t_n_out),
            "max_risk_estimate": np.concatenate(max_risk_out),
            "mahalanobis_distance": np.concatenate(mahal_out),
        }
    )
    if output_path is not None:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        df.to_csv(output_path, index=False)
    return df


if __name__ == "__main__":
    generated = generate_synthetic_kelvins(output_path=SYNTHETIC_CSV)
    print(
        f"Generated {len(generated)} CDMs across {generated['event_id'].nunique()} events "
        f"-> {SYNTHETIC_CSV}"
    )
