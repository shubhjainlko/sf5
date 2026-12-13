export type OrbitGuardErrorCode =
  | "NETWORK_ERROR"
  | "HTTP_ERROR"
  | "EVENT_NOT_FOUND"
  | "INVALID_CSV"
  | "METRICS_UNAVAILABLE"
  | "AUDIT_UNAVAILABLE"
  | "AUDIT_RECORD_NOT_FOUND"
  | "CSV_CONTENT_TYPE_REQUIRED"
  | "SERVER_ERROR";

export interface ApiErrorField {
  location?: ReadonlyArray<string | number>;
  message: string;
}

export class OrbitGuardApiError extends Error {
  public readonly status: number;
  public readonly code: OrbitGuardErrorCode | string;
  public readonly fields?: ReadonlyArray<ApiErrorField>;

  constructor(options: {
    status: number;
    code: OrbitGuardErrorCode | string;
    message: string;
    fields?: ReadonlyArray<ApiErrorField>;
  }) {
    super(options.message);
    this.name = "OrbitGuardApiError";
    this.status = options.status;
    this.code = options.code;
    this.fields = options.fields;
  }
}

interface BackendErrorEnvelope {
  detail?: string | Array<{ msg?: string }>;
  error?: {
    code?: string;
    message?: string;
    fields?: Array<{ location?: Array<string | number>; message?: string }>;
  };
}

export function buildApiErrorFromPayload(status: number, raw: unknown): OrbitGuardApiError {
  const payload =
    raw !== null && typeof raw === "object" ? (raw as BackendErrorEnvelope) : null;
  const code = payload?.error?.code ?? "HTTP_ERROR";
  let message = `Request failed with HTTP ${status}`;
  const fields: ApiErrorField[] = [];

  if (payload?.error?.message) {
    message = payload.error.message;
  } else if (typeof payload?.detail === "string") {
    message = payload.detail;
  } else if (Array.isArray(payload?.detail) && payload.detail[0]?.msg) {
    message = payload.detail[0].msg;
  }

  if (Array.isArray(payload?.error?.fields)) {
    for (const item of payload.error.fields) {
      if (item && typeof item.message === "string") {
        fields.push({ location: item.location, message: item.message });
      }
    }
  }

  return new OrbitGuardApiError({
    status,
    code,
    message,
    fields: fields.length > 0 ? fields : undefined,
  });
}

export function formatApiErrorMessage(err: unknown, fallback = "Unexpected API error"): string {
  if (err instanceof OrbitGuardApiError) {
    return err.status === 0
      ? "Backend API is unreachable. Check the backend startup log and API configuration."
      : err.message;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}
