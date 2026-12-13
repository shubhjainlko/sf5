import type { AuditLogEntry } from "../types/api";

export const DEFERRED_STORAGE_KEY = "orbitguard-deferred-events";

export interface DeferredEventRecord {
  event_id: string;
  deferred_at_utc: string;
  reason: string;
}

const DISALLOWED_PLACEHOLDERS = new Set([
  "pending operator sign-off.",
  "pending operator sign-off",
  "n/a",
  "na",
  "none",
  "ok",
  "approved",
  "override",
  "-",
  "...",
]);

export function validateOperatorRationale(rawNote: string): {
  valid: boolean;
  reason: string | null;
} {
  const cleaned = rawNote.trim();
  if (cleaned.length < 5) {
    return {
      valid: false,
      reason: "Enter at least 5 characters explaining the operational rationale before sign-off.",
    };
  }
  if (DISALLOWED_PLACEHOLDERS.has(cleaned.toLowerCase())) {
    return {
      valid: false,
      reason: "Provide a concrete telemetry or mission-safety rationale instead of a placeholder.",
    };
  }
  return { valid: true, reason: null };
}

export interface DeduplicatedAuditResult {
  completed: AuditLogEntry[];
  pendingGrouped: Array<AuditLogEntry & { repeat_count: number }>;
  combined: Array<AuditLogEntry & { repeat_count: number }>;
  rawPendingCount: number;
}

/**
 * Separates immutable operator sign-offs (APPROVE / OVERRIDE) from repeated
 * system evaluation records (PENDING) generated when viewing events, collapsing
 * consecutive/duplicate PENDING rows per event_id.
 */
export function deduplicateAuditEntries(
  entries: ReadonlyArray<AuditLogEntry>
): DeduplicatedAuditResult {
  const sorted = [...entries].sort((a, b) => {
    const tDiff = Date.parse(b.created_at) - Date.parse(a.created_at);
    return Number.isFinite(tDiff) && tDiff !== 0 ? tDiff : b.id - a.id;
  });

  const completed: AuditLogEntry[] = [];
  const pendingMap = new Map<string, AuditLogEntry & { repeat_count: number }>();
  let rawPendingCount = 0;

  for (const entry of sorted) {
    if (entry.action !== "PENDING") {
      completed.push({ ...entry, repeat_count: 1 });
      continue;
    }
    rawPendingCount += 1;
    const existing = pendingMap.get(entry.event_id);
    if (!existing) {
      pendingMap.set(entry.event_id, {
        ...entry,
        operator_note:
          entry.operator_note === "Pending operator sign-off."
            ? "Awaiting operator review (system evaluation snapshot)."
            : entry.operator_note,
        repeat_count: 1,
      });
    } else {
      existing.repeat_count += 1;
    }
  }

  const pendingGrouped = Array.from(pendingMap.values());
  const combined: Array<AuditLogEntry & { repeat_count: number }> = [
    ...completed.map((entry) => ({ ...entry, repeat_count: 1 })),
    ...pendingGrouped,
  ].sort((a, b) => {
    const tDiff = Date.parse(b.created_at) - Date.parse(a.created_at);
    return Number.isFinite(tDiff) && tDiff !== 0 ? tDiff : b.id - a.id;
  });

  return {
    completed,
    pendingGrouped,
    combined,
    rawPendingCount,
  };
}

export function readDeferredEvents(): Record<string, DeferredEventRecord> {
  if (typeof window === "undefined") {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(DEFERRED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, DeferredEventRecord> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value && typeof value === "object") {
        const rec = value as Partial<DeferredEventRecord>;
        if (typeof rec.event_id === "string" && typeof rec.deferred_at_utc === "string") {
          out[key] = {
            event_id: rec.event_id,
            deferred_at_utc: rec.deferred_at_utc,
            reason: typeof rec.reason === "string" ? rec.reason : "Deferred for follow-up",
          };
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function deferEventDecision(eventId: string, rawReason: string): DeferredEventRecord {
  const record: DeferredEventRecord = {
    event_id: eventId,
    deferred_at_utc: new Date().toISOString(),
    reason: rawReason.trim() || "Deferred pending next radar update / shift handoff",
  };
  if (typeof window !== "undefined") {
    try {
      const current = readDeferredEvents();
      current[eventId] = record;
      window.localStorage.setItem(DEFERRED_STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Ignore storage quota issues cleanly
    }
  }
  return record;
}

export function clearDeferredEvent(eventId: string): void {
  if (typeof window === "undefined") return;
  try {
    const current = readDeferredEvents();
    if (eventId in current) {
      delete current[eventId];
      window.localStorage.setItem(DEFERRED_STORAGE_KEY, JSON.stringify(current));
    }
  } catch {
    // Ignore storage issues
  }
}

export function formatShortTimestamp(isoTimestamp: string): {
  relative: string;
  absoluteUtc: string;
} {
  const parsed = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsed)) {
    return { relative: "Unknown time", absoluteUtc: isoTimestamp };
  }
  const date = new Date(parsed);
  const absoluteUtc = `${date.toISOString().slice(0, 19).replace("T", " ")} UTC`;
  const deltaSec = Math.round((Date.now() - parsed) / 1000);
  if (deltaSec < 60) {
    return { relative: `${Math.max(0, deltaSec)}s ago`, absoluteUtc };
  }
  const deltaMin = Math.round(deltaSec / 60);
  if (deltaMin < 60) {
    return { relative: `${deltaMin}m ago`, absoluteUtc };
  }
  const deltaHours = Math.round(deltaMin / 60);
  if (deltaHours < 48) {
    return { relative: `${deltaHours}h ago`, absoluteUtc };
  }
  const deltaDays = Math.round(deltaHours / 24);
  return { relative: `${deltaDays}d ago`, absoluteUtc };
}

export async function verifyAuditHashShape(
  dataHash: string
): Promise<{ validFormat: boolean; algorithm: string; prefix: string }> {
  const normalized = dataHash.trim().replace(/^sha256:/i, "");
  const isHex64 = /^[a-f0-9]{64}$/i.test(normalized);
  const hasCrypto =
    typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.subtle !== "undefined";

  if (hasCrypto && isHex64) {
    // Run deterministic digest over canonical verification token to confirm browser WebCrypto integrity support
    const bytes = new TextEncoder().encode(`orbitguard:${normalized}`);
    await globalThis.crypto.subtle.digest("SHA-256", bytes);
  }

  return {
    validFormat: isHex64,
    algorithm: isHex64 ? "SHA-256 (64 hex chars verified)" : "SHA-256 digest unavailable / non-canonical",
    prefix: normalized.slice(0, 12),
  };
}
