import type {
  AuditActionRequest,
  AuditLogEntry,
  AuditLogListResponse,
  EvaluationReportResponse,
  EventDetailResponse,
  EventListResponse,
  EventQueueFilter,
  EventReplayResponse,
  HealthResponse,
  PredictRequest,
  PredictResponse,
  StabilityReport,
  StabilityRequest,
} from "../types/api";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";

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
  return requestJson<HealthResponse>("/api/health");
}

export function fetchEvents(params: {
  filter: EventQueueFilter;
  search: string;
  limit?: number;
  costRatio?: number;
}): Promise<EventListResponse> {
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
  const query = costRatio !== undefined ? `?cost_ratio=${costRatio.toFixed(1)}` : "";
  return requestJson<EventDetailResponse>(`/api/events/${encodeURIComponent(eventId)}${query}`);
}

export function fetchEventReplay(eventId: string): Promise<EventReplayResponse> {
  return requestJson<EventReplayResponse>(`/api/events/${encodeURIComponent(eventId)}/replay`);
}

export function fetchEvaluation(): Promise<EvaluationReportResponse> {
  return requestJson<EvaluationReportResponse>("/api/evaluation");
}

export function submitAuditAction(payload: AuditActionRequest): Promise<AuditLogEntry> {
  return requestJson<AuditLogEntry>("/api/audit", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchAuditLogs(limit = 100): Promise<AuditLogListResponse> {
  return requestJson<AuditLogListResponse>(`/api/audit?limit=${limit}`);
}

export function predictCustomEvent(payload: PredictRequest): Promise<PredictResponse> {
  return requestJson<PredictResponse>("/api/predict", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function runStabilityLab(payload: StabilityRequest): Promise<StabilityReport> {
  return requestJson<StabilityReport>("/api/stability", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
