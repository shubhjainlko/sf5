import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearClientCache,
  fetchAuditLogs,
  fetchEvaluation,
  fetchEventDetail,
  fetchEventReplay,
  fetchEvents,
  fetchHealth,
  predictCustomEvent,
  submitAuditAction,
} from "./client";

describe("api client adapters for Sanjay FastAPI backend", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    clearClientCache();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function jsonResponse(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  it("maps /health, /api/v1/dashboard, and /api/v1/models into HealthResponse", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return jsonResponse({
          status: "ok",
          model_status: "ready",
          available_horizons: [48, 72],
          audit_status: "ready",
        });
      }
      if (url.endsWith("/api/v1/dashboard")) {
        return jsonResponse({
          name: "OrbitGuard AI",
          tagline: "Test",
          status: "ready",
          available_horizons: [48],
          replay_event_count: 1792,
          default_horizon_hours: 48,
          physical_risk_threshold_log10: -6.0,
          baseline: {
            events: 1792,
            high_risk_events: 49,
            recall: 0.918,
            precision: 0.57,
            missed_dangerous_events: 4,
            unnecessary_manoeuvre_proxy: 34,
            pr_auc: 0.632,
          },
          classifier: {
            events: 1792,
            high_risk_events: 49,
            recall: 0.898,
            precision: 0.759,
            missed_dangerous_events: 5,
            unnecessary_manoeuvre_proxy: 14,
            pr_auc: 0.838,
          },
          active_48h_model_version: "og-2e70d0fd4733-48h",
        });
      }
      if (url.endsWith("/api/v1/models")) {
        return jsonResponse({
          status: "ready",
          items: [
            {
              model_version: "og-2e70d0fd4733-48h",
              horizon_hours: 48,
              classifier: "xgboost",
              risk_regression: "residual",
              physical_risk_threshold_log10: -6.0,
              decision_threshold: 0.2093,
              calibration_method: "independent_sigmoid",
              nominal_coverage: 0.9,
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    const health = await fetchHealth();
    expect(health.model_loaded).toBe(true);
    expect(health.is_synthetic).toBe(false);
    expect(health.cutoff_hours).toBe(48);
    expect(health.decision_threshold).toBeCloseTo(0.2093, 4);
    expect(health.metrics.events).toBe(1792);
    expect(health.metrics.recall).toBeCloseTo(0.898, 3);
  });

  it("reports a degraded but reachable backend when benchmark metadata is unavailable", async () => {
    fetchMock.mockImplementation(async (input) => String(input).endsWith("/health")
      ? jsonResponse({ status: "degraded", model_status: "unavailable", audit_status: "ready", available_horizons: [] })
      : jsonResponse({ error: { code: "MODEL_UNAVAILABLE" } }, 503));
    const health = await fetchHealth();
    expect(health.status).toBe("degraded");
    expect(health.model_loaded).toBe(false);
    expect(health.dataset_source).toBe("Unavailable");
    expect(health.metrics).toEqual({});
  });

  it("clamps fetchEvents limit <= 100 and maps filter query params", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/events?")) {
        expect(url).toContain("limit=100");
        expect(url).toContain("advisory=manoeuvre");
        return jsonResponse({
          horizon_hours: 48,
          total: 1,
          offset: 0,
          limit: 100,
          items: [
            {
              event_id: "11953",
              eligible_cdm_count: 16,
              latest_observed_risk_log10: -4.42,
              latest_observed_risk_probability: 3.8e-5,
              latest_observation_time_to_tca_hours: 48.5,
              latest_risk_elevated: true,
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/dashboard")) {
        return jsonResponse({
          name: "OrbitGuard AI",
          tagline: "Test",
          status: "ready",
          available_horizons: [48],
          replay_event_count: 1792,
          default_horizon_hours: 48,
          physical_risk_threshold_log10: -6.0,
          baseline: {
            events: 1792,
            high_risk_events: 49,
            recall: 0.918,
            precision: 0.57,
            missed_dangerous_events: 4,
            unnecessary_manoeuvre_proxy: 34,
            pr_auc: 0.632,
          },
          classifier: {
            events: 1792,
            high_risk_events: 49,
            recall: 0.898,
            precision: 0.759,
            missed_dangerous_events: 5,
            unnecessary_manoeuvre_proxy: 14,
            pr_auc: 0.838,
          },
          active_48h_model_version: "og-2e70d0fd4733-48h",
        });
      }
      if (url.endsWith("/api/v1/models")) {
        return jsonResponse({
          status: "ready",
          items: [
            {
              model_version: "og-2e70d0fd4733-48h",
              horizon_hours: 48,
              classifier: "xgboost",
              risk_regression: "residual",
              physical_risk_threshold_log10: -6.0,
              decision_threshold: 0.2093,
              calibration_method: "independent_sigmoid",
              nominal_coverage: 0.9,
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    const res = await fetchEvents({ filter: "manoeuvre", search: "", limit: 250 });
    expect(res.events).toHaveLength(1);
    expect(res.events[0]?.event_id).toBe("11953");
    expect(res.events[0]?.latest_time_to_tca).toBeCloseTo(48.5 / 24, 3);
    expect(res.curated_demos.rising_risk_event_id).toBe("11953");
  });

  it("maps event detail, caches raw prediction against slider spam, and posts operator decision by audit_id", async () => {
    let eventGetCount = 0;
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/v1/events/11953?")) {
        eventGetCount += 1;
        return jsonResponse({
          event_id: "11953",
          horizon_hours: 48,
          cutoff_time_to_tca_hours: 48,
          eligible_cdm_count: 16,
          latest_observed_risk_log10: -4.42,
          latest_observed_risk_probability: 3.8e-5,
          predicted_final_risk_log10: -6.65,
          predicted_final_risk_probability: 2.2e-7,
          dangerous_event_probability: 0.788,
          probability_calibration: "independent_sigmoid",
          recommendation_confidence: 0.788,
          prediction_interval: {
            lower_log10: -15.7,
            upper_log10: 0.0,
            nominal_coverage: 0.9,
            method: "split_conformal_log10",
          },
          recommendation: "MANOEUVRE",
          physical_risk_threshold_log10: -6.0,
          decision_threshold: 0.2093,
          miss_cost: 20.0,
          unnecessary_cost: 1.0,
          human_review_required: true,
          model_version: "og-2e70d0fd4733-48h",
          explanation: {
            main_contributing_factors: [
              {
                feature: "risk_latest",
                value: -4.42,
                contribution: 2.55,
                direction: "increases",
                description: "Risk latest increases the classifier score.",
              },
            ],
          },
          audit_id: 77,
        });
      }
      if (url.includes("/api/v1/events/11953/history")) {
        return jsonResponse({
          event_id: "11953",
          horizon_hours: 48,
          cutoff_time_to_tca_hours: 48,
          items: [
            {
              time_to_tca_hours: 72,
              risk_log10: -4.5,
              risk_probability: 3.1e-5,
              miss_distance_m: 320,
              relative_speed_mps: 12393,
            },
          ],
        });
      }
      if (url.includes("/api/v1/events/11953/stability")) {
        return jsonResponse({
          observation_stability: 1.0,
          valid_scenarios: 6,
          agreeing_scenarios: 6,
          minimum_valid_scenarios: 3,
          human_review_required: false,
          review_reasons: [],
          original_recommendation: "MANOEUVRE",
          original_dangerous_event_probability: 0.788,
          observation_scenarios: [
            {
              scenario_name: "latest_cdm_removed",
              description: "Remove the latest eligible CDM.",
              status: "valid",
              scenario_recommendation: "MANOEUVRE",
              scenario_dangerous_event_probability: 0.666,
              probability_change: -0.122,
              decision_flip: false,
            },
          ],
        });
      }
      if (url.includes("/api/v1/audit?")) {
        return jsonResponse({
          total: 1,
          offset: 0,
          limit: 15,
          items: [
            {
              audit_id: 77,
              event_id: "11953",
              predicted_at_utc: "2026-12-12T20:00:00Z",
              model_recommendation: "MANOEUVRE",
              operator_action: null,
              selected_action: null,
              override_reason: null,
              operator_recorded_at_utc: null,
              model_version: "og-2e70d0fd4733-48h",
              horizon_hours: 48,
              provenance: {
                eligible_observations_sha256: "abc123sha256",
              },
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/decisions/77/operator")) {
        const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(parsed).toEqual({
          action: "approve",
          reason: "Confirmed in console",
        });
        return jsonResponse({
          audit_id: 77,
          event_id: "11953",
          model_version: "og-2e70d0fd4733-48h",
          horizon_hours: 48,
          original_recommendation: "MANOEUVRE",
          action: "approve",
          operator_decision: "MANOEUVRE",
          reason: "Confirmed in console",
          recorded_at_utc: "2026-12-12T20:01:00Z",
          decision_threshold: 0.2093,
          miss_cost: 20,
          unnecessary_cost: 1,
        });
      }
      if (url.includes("/api/v1/events/11953/outcome")) {
        expect(url).toContain("audit_id=77");
        return jsonResponse({
          event_id: "11953",
          final_risk_log10: -4.45,
          final_risk_probability: 3.5e-5,
          final_time_to_tca_hours: 41.9,
          dangerous: true,
          physical_risk_threshold_log10: -6.0,
          target: "final_recorded_cdm_risk",
        });
      }
      return jsonResponse({}, 404);
    });

    const d1 = await fetchEventDetail("11953", 20);
    const d2 = await fetchEventDetail("11953", 50);
    expect(eventGetCount).toBe(1);
    expect(d1.audit_id).toBe(77);
    expect(d1.data_hash).toBe("abc123sha256");
    expect(d1.cdm_history[0]?.time_to_tca).toBeCloseTo(3.0, 4);
    expect(d2.decision_threshold).toBeCloseTo(1 / 51, 4);

    const entry = await submitAuditAction({
      event_id: "11953",
      action: "APPROVE",
      cost_ratio: 20,
      operator_note: "Confirmed in console",
    });
    expect(entry.id).toBe(77);
    expect(entry.final_decision).toBe("MANOEUVRE");

    const replay = await fetchEventReplay("11953");
    expect(replay.final_risk).toBeCloseTo(-4.45, 2);
    expect(replay.tca_outcome_label).toBe("HIGH_RISK");

    const logs = await fetchAuditLogs(10);
    expect(logs.entries[0]?.data_hash).toBe("abc123sha256");
  });

  it("maps /metrics, /stability/metrics, and /decision/simulate into EvaluationReportResponse", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/metrics")) {
        return jsonResponse({
          horizons: {
            "48": {
              model_version: "og-2e70d0fd4733-48h",
              decision_threshold: 0.2093,
              baseline: {
                events: 1792,
                high_risk_events: 49,
                true_positives: 45,
                false_positives: 34,
                false_negatives: 4,
                missed_dangerous_events: 4,
                unnecessary_manoeuvre_proxy: 34,
                recall: 0.918,
                precision: 0.57,
                f1: 0.703,
                f2: 0.818,
                pr_auc: 0.632,
                roc_auc: 0.979,
                brier: 0.016,
              },
              classifier: {
                events: 1792,
                high_risk_events: 49,
                true_positives: 44,
                false_positives: 14,
                false_negatives: 5,
                missed_dangerous_events: 5,
                unnecessary_manoeuvre_proxy: 14,
                recall: 0.898,
                precision: 0.759,
                f1: 0.822,
                f2: 0.866,
                pr_auc: 0.838,
                roc_auc: 0.984,
                brier: 0.0078,
              },
            },
          },
        });
      }
      if (url.endsWith("/api/v1/stability/metrics")) {
        return jsonResponse({
          frozen_v1_replay: {
            "48": {
              groups: {
                flagged: {
                  events: 652,
                  dangerous_events: 37,
                  false_negatives: 1,
                  false_positives: 8,
                  classification_errors: 9,
                  classification_error_rate: 0.0138,
                  dangerous_event_recall: 0.973,
                },
                unflagged: {
                  events: 1140,
                  dangerous_events: 12,
                  false_negatives: 4,
                  false_positives: 6,
                  classification_errors: 10,
                  classification_error_rate: 0.0088,
                  dangerous_event_recall: 0.667,
                },
              },
            },
          },
        });
      }
      if (url.endsWith("/api/v1/decision/simulate")) {
        return jsonResponse({
          points: [
            {
              events: 1791,
              high_risk_events: 48,
              true_positives: 44,
              false_positives: 15,
              false_negatives: 4,
              missed_dangerous_events: 4,
              unnecessary_manoeuvre_proxy: 15,
              recall: 0.916,
              precision: 0.746,
              f1: 0.822,
              f2: 0.876,
              threshold: 0.2,
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    const evalRes = await fetchEvaluation();
    expect(evalRes.test_event_count).toBe(1792);
    expect(evalRes.models.map((m) => m.model)).toEqual([
      "XGBoost (Calibrated)",
      "Persistence Baseline",
    ]);
    expect(evalRes.empirical_stability?.flagged_count).toBe(652);
    expect(evalRes.tradeoff_curve[0]?.cost_ratio).toBe(4);
  });

  it("strips mahalanobis_distance in predictCustomEvent to satisfy CDMInput extra=forbid", async () => {
    fetchMock.mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        observations: Array<Record<string, unknown>>;
      };
      expect(body.observations[0]).not.toHaveProperty("mahalanobis_distance");
      return jsonResponse({
        event_id: "CUSTOM-1",
        horizon_hours: 48,
        cutoff_time_to_tca_hours: 48,
        eligible_cdm_count: 1,
        latest_observed_risk_log10: -5.2,
        latest_observed_risk_probability: 6.3e-6,
        predicted_final_risk_log10: -5.4,
        predicted_final_risk_probability: 4.0e-6,
        dangerous_event_probability: 0.72,
        probability_calibration: "independent_sigmoid",
        recommendation_confidence: 0.72,
        prediction_interval: {
          lower_log10: -8.0,
          upper_log10: -2.0,
          nominal_coverage: 0.9,
          method: "split_conformal_log10",
        },
        recommendation: "MANOEUVRE",
        physical_risk_threshold_log10: -6.0,
        decision_threshold: 0.2093,
        miss_cost: 20,
        unnecessary_cost: 1,
        human_review_required: false,
        model_version: "og-2e70d0fd4733-48h",
        explanation: { main_contributing_factors: [] },
      });
    });

    const res = await predictCustomEvent({
      event_id: "CUSTOM-1",
      cdms: [
        {
          time_to_tca: 3.1,
          risk: -5.2,
          miss_distance: 420,
          relative_speed: 14100,
          c_sigma_r: 10,
          c_sigma_t: 20,
          c_sigma_n: 15,
          t_sigma_r: 5,
          t_sigma_t: 12,
          t_sigma_n: 8,
          max_risk_estimate: -4.9,
          mahalanobis_distance: 2.3,
        },
      ],
    });
    expect(res.decision).toBe("MANOEUVRE");
    expect(res.cdm_count_used).toBe(1);
  });

  it("reads dynamic demo_presets from /api/v1/events and maps post_cutoff_cdms on outcome reveal", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/events/EVT-DEMO-THREAT/outcome")) {
        return jsonResponse({
          event_id: "EVT-DEMO-THREAT",
          final_risk_log10: -4.12,
          final_risk_probability: 7.58e-5,
          final_time_to_tca_hours: 5.76,
          dangerous: true,
          physical_risk_threshold_log10: -6.0,
          target: "final_recorded_cdm_risk",
          post_cutoff_cdms: [
            {
              time_to_tca_hours: 33.12,
              risk_log10: -5.24,
              risk_probability: 5.75e-6,
              miss_distance_m: 62,
              relative_speed_mps: 14122,
            },
            {
              time_to_tca_hours: 5.76,
              risk_log10: -4.12,
              risk_probability: 7.58e-5,
              miss_distance_m: 26,
              relative_speed_mps: 14124,
            },
          ],
        });
      }
      if (url.includes("/api/v1/events?")) {
        return jsonResponse({
          horizon_hours: 48,
          total: 1792,
          offset: 0,
          limit: 80,
          demo_presets: {
            low_risk: "860",
            rising_risk: "EVT-DEMO-THREAT",
            fragile: "7477",
            sources: {
              low_risk: "esa_kelvins_held_out",
              rising_risk: "synthetic_demo_catalog",
              fragile: "esa_kelvins_held_out",
            },
          },
          items: [
            {
              event_id: "860",
              eligible_cdm_count: 16,
              latest_observed_risk_log10: -12.3,
              latest_observed_risk_probability: 5e-13,
              latest_observation_time_to_tca_hours: 49.0,
              latest_risk_elevated: false,
              priority_score: 0.00005,
            },
          ],
        });
      }
      if (url.endsWith("/api/v1/dashboard")) {
        return jsonResponse({
          name: "OrbitGuard AI",
          tagline: "Test",
          status: "ready",
          available_horizons: [48],
          replay_event_count: 1792,
          default_horizon_hours: 48,
          physical_risk_threshold_log10: -6.0,
          baseline: {
            events: 1792,
            high_risk_events: 49,
            recall: 0.918,
            precision: 0.57,
            missed_dangerous_events: 4,
            unnecessary_manoeuvre_proxy: 34,
            pr_auc: 0.632,
          },
          classifier: {
            events: 1792,
            high_risk_events: 49,
            recall: 0.898,
            precision: 0.759,
            missed_dangerous_events: 5,
            unnecessary_manoeuvre_proxy: 14,
            pr_auc: 0.838,
          },
          active_48h_model_version: "og-phase4c-6bcce1e51daf-48h",
        });
      }
      if (url.endsWith("/api/v1/models")) {
        return jsonResponse({
          status: "ready",
          items: [
            {
              model_version: "og-phase4c-6bcce1e51daf-48h",
              horizon_hours: 48,
              classifier: "catboost_persistence_gate",
              risk_regression: "residual",
              physical_risk_threshold_log10: -6.0,
              decision_threshold: 0.06099,
              calibration_method: "post_gate_sigmoid",
              nominal_coverage: 0.9,
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });

    const eventsRes = await fetchEvents({ filter: "all", search: "", limit: 80 });
    expect(eventsRes.curated_demos).toEqual({
      low_risk_event_id: "860",
      rising_risk_event_id: "EVT-DEMO-THREAT",
      fragile_event_id: "7477",
      sources: {
        low_risk: "esa_kelvins_held_out",
        rising_risk: "synthetic_demo_catalog",
        fragile: "esa_kelvins_held_out",
      },
    });

    const replay = await fetchEventReplay("EVT-DEMO-THREAT");
    expect(replay.post_cutoff_cdms).toHaveLength(2);
    expect(replay.final_risk).toBeCloseTo(-4.12, 2);
  });
});
