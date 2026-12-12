import {
  MOCK_CURATED_DEMOS,
  MOCK_EVALUATION,
  MOCK_EVENT_DETAILS,
  MOCK_EVENT_SUMMARIES,
  MOCK_HEALTH,
  MOCK_REPLAY,
} from "../mocks/sampleEvents";
import type {
  AuditActionRequest,
  AuditLogEntry,
  AuditLogListResponse,
  DecisionType,
  EvaluationReportResponse,
  EventDetailResponse,
  EventListResponse,
  EventQueueFilter,
  EventReplayResponse,
  HealthResponse,
  PredictRequest,
  PredictResponse,
  RiskTierType,
  StabilityReport,
  StabilityRequest,
} from "../types/api";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";
const USE_MOCK = import.meta.env.VITE_USE_MOCK === "true";

let mockAuditStore: AuditLogEntry[] = [];

export function isMockModeEnabled(): boolean {
  return USE_MOCK;
}

function thresholdFromCostRatio(costRatio?: number): number {
  const ratio = costRatio ?? MOCK_HEALTH.default_cost_ratio;
  return 1 / (1 + ratio);
}

function decisionFromProbability(probability: number, threshold: number): DecisionType {
  return probability >= threshold ? "MANOEUVRE" : "SAFE";
}

function riskTierFromLog10(risk: number): RiskTierType {
  if (risk >= -6.0) return "HIGH";
  if (risk >= -7.0) return "ELEVATED";
  return "NOMINAL";
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
    },
    ...init,
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { detail?: string };
      if (typeof payload.detail === "string") {
        detail = payload.detail;
      }
    } catch {
      // Ignore parse errors and retain HTTP status detail
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  if (USE_MOCK) {
    return Promise.resolve(MOCK_HEALTH);
  }
  return requestJson<HealthResponse>("/api/health");
}

export function fetchEvents(params: {
  filter: EventQueueFilter;
  search: string;
  limit?: number;
  costRatio?: number;
}): Promise<EventListResponse> {
  if (USE_MOCK) {
    const threshold = thresholdFromCostRatio(params.costRatio);
    const updated = MOCK_EVENT_SUMMARIES.map((ev) => ({
      ...ev,
      decision: decisionFromProbability(ev.manoeuvre_probability, threshold),
    }));
    const filtered = updated.filter((ev) => {
      const matchesSearch = ev.event_id.toLowerCase().includes(params.search.toLowerCase());
      const matchesFilter =
        params.filter === "all" ||
        (params.filter === "flagged" && ev.stability_status !== "FIRM") ||
        (params.filter === "manoeuvre" && ev.decision === "MANOEUVRE") ||
        (params.filter === "safe" && ev.decision === "SAFE");
      return matchesSearch && matchesFilter;
    });
    return Promise.resolve({
      total: filtered.length,
      manoeuvre_count: updated.filter((e) => e.decision === "MANOEUVRE").length,
      flagged_count: updated.filter((e) => e.stability_status !== "FIRM").length,
      cutoff_days: 2.0,
      decision_threshold: threshold,
      cost_ratio: params.costRatio ?? MOCK_HEALTH.default_cost_ratio,
      pitch_demo_event_id: MOCK_CURATED_DEMOS.rising_risk_event_id,
      curated_demos: MOCK_CURATED_DEMOS,
      events: filtered.slice(0, params.limit ?? 80),
    });
  }

  const query = new URLSearchParams({
    filter: params.filter,
    search: params.search,
    limit: String(params.limit ?? 80),
  });
  if (params.costRatio !== undefined) {
    query.set("cost_ratio", params.costRatio.toFixed(1));
  }
  return requestJson<EventListResponse>(`/api/events?${query.toString()}`);
}

export function fetchEventDetail(
  eventId: string,
  costRatio?: number
): Promise<EventDetailResponse> {
  if (USE_MOCK) {
    const base = MOCK_EVENT_DETAILS[eventId];
    if (!base) {
      return Promise.reject(new Error(`Mock event ${eventId} not found`));
    }
    const threshold = thresholdFromCostRatio(costRatio);
    const nextDecision = decisionFromProbability(base.summary.manoeuvre_probability, threshold);
    return Promise.resolve({
      ...base,
      summary: {
        ...base.summary,
        decision: nextDecision,
      },
      baseline_comparison: {
        ...base.baseline_comparison,
        orbitguard_decision: nextDecision,
      },
      decision_threshold: threshold,
    });
  }

  const query = costRatio !== undefined ? `?cost_ratio=${costRatio.toFixed(1)}` : "";
  return requestJson<EventDetailResponse>(`/api/events/${encodeURIComponent(eventId)}${query}`);
}

export function fetchEventReplay(eventId: string): Promise<EventReplayResponse> {
  if (USE_MOCK) {
    const replay = MOCK_REPLAY[eventId];
    if (!replay) {
      return Promise.reject(new Error(`Mock replay for ${eventId} not found`));
    }
    return Promise.resolve(replay);
  }
  return requestJson<EventReplayResponse>(`/api/events/${encodeURIComponent(eventId)}/replay`);
}

export function fetchEvaluation(): Promise<EvaluationReportResponse> {
  if (USE_MOCK) {
    return Promise.resolve(MOCK_EVALUATION);
  }
  return requestJson<EvaluationReportResponse>("/api/evaluation");
}

export function submitAuditAction(payload: AuditActionRequest): Promise<AuditLogEntry> {
  if (USE_MOCK) {
    const detail = MOCK_EVENT_DETAILS[payload.event_id];
    const threshold =
      payload.threshold_override ?? thresholdFromCostRatio(payload.cost_ratio);
    const probability = detail?.summary.manoeuvre_probability ?? 0.5;
    const recommended = decisionFromProbability(probability, threshold);
    const finalDecision: DecisionType =
      payload.action === "APPROVE"
        ? recommended
        : recommended === "MANOEUVRE"
          ? "SAFE"
          : "MANOEUVRE";
    const entry: AuditLogEntry = {
      id: mockAuditStore.length + 1,
      event_id: payload.event_id,
      action: payload.action,
      recommended_decision: recommended,
      final_decision: finalDecision,
      manoeuvre_probability: probability,
      predicted_final_log10_risk: detail?.summary.predicted_final_log10_risk ?? -6.0,
      decision_threshold: threshold,
      cost_ratio: payload.cost_ratio ?? MOCK_HEALTH.default_cost_ratio,
      model_version: detail?.model_version ?? "illustrative-mock",
      data_hash: detail?.data_hash ?? "illustrative-hash",
      operator_note: payload.operator_note,
      created_at: new Date().toISOString(),
    };
    mockAuditStore = [entry, ...mockAuditStore];
    return Promise.resolve(entry);
  }

  return requestJson<AuditLogEntry>("/api/audit", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchAuditLogs(limit = 100): Promise<AuditLogListResponse> {
  if (USE_MOCK) {
    return Promise.resolve({
      total: mockAuditStore.length,
      entries: mockAuditStore.slice(0, limit),
    });
  }
  return requestJson<AuditLogListResponse>(`/api/audit?limit=${limit}`);
}

export function predictCustomEvent(payload: PredictRequest): Promise<PredictResponse> {
  if (USE_MOCK) {
    const preCutoff = payload.cdms.filter((cdm) => cdm.time_to_tca >= 2.0);
    const dropped = payload.cdms.length - preCutoff.length;
    if (preCutoff.length === 0) {
      return Promise.reject(
        new Error("No pre-cutoff CDMs (time_to_tca >= 2.0 days) remained after T-48h firewall.")
      );
    }
    const sorted = [...preCutoff].sort((a, b) => b.time_to_tca - a.time_to_tca);
    const latest = sorted[sorted.length - 1];
    const predictedRisk = latest ? Math.min(-2.0, latest.risk + 0.6) : -6.5;
    const probability = predictedRisk >= -6.0 ? 0.78 : 0.18;
    const threshold =
      payload.threshold_override ?? thresholdFromCostRatio(payload.cost_ratio);
    return Promise.resolve({
      event_id: payload.event_id,
      manoeuvre_probability: probability,
      predicted_final_log10_risk: predictedRisk,
      risk_confidence_interval: [predictedRisk - 0.55, predictedRisk + 0.55],
      decision: decisionFromProbability(probability, threshold),
      risk_tier: riskTierFromLog10(predictedRisk),
      decision_threshold: threshold,
      cdm_count_used: preCutoff.length,
      dropped_post_cutoff_rows: dropped,
      key_drivers: MOCK_EVENT_DETAILS["EVT-00042"]?.key_drivers ?? [],
    });
  }

  return requestJson<PredictResponse>("/api/predict", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function runStabilityLab(payload: StabilityRequest): Promise<StabilityReport> {
  if (USE_MOCK) {
    const existing = MOCK_EVENT_DETAILS[payload.event_id]?.stability;
    if (existing) {
      return Promise.resolve(existing);
    }
    return Promise.resolve({
      status: "FIRM",
      score: 1.0,
      flipped_any: false,
      checks: [],
      summary: "Illustrative mock stability check passed.",
    });
  }

  return requestJson<StabilityReport>("/api/stability", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
