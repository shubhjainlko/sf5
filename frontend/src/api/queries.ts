import {
  QueryClient,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  fetchAuditLogs,
  fetchBackendHealth,
  fetchEvaluation,
  fetchEventDetail,
  fetchEvents,
  fetchHealth,
  isMockModeEnabled,
  submitAuditAction,
} from "./client";
import type { AuditActionRequest, AuditLogEntry, EventQueueFilter } from "../types/api";

export const orbitQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export const queryKeys = {
  health: ["orbitguard", "health"] as const,
  events: (filter: EventQueueFilter, search: string, costRatio: number, limit: number) =>
    ["orbitguard", "events", filter, search.trim(), costRatio, limit] as const,
  eventDetail: (eventId: string, costRatio?: number) =>
    ["orbitguard", "event-detail", eventId, costRatio] as const,
  evaluation: (mockMode: boolean) => ["orbitguard", "evaluation", mockMode] as const,
  audit: (limit: number, mockMode: boolean) => ["orbitguard", "audit", limit, mockMode] as const,
};

export function useBackendHealthQuery() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: fetchBackendHealth,
    enabled: !isMockModeEnabled(),
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

export function useHealthQuery(probe?: Awaited<ReturnType<typeof fetchBackendHealth>>) {
  return useQuery({
    queryKey: ["orbitguard", "health-metadata", probe],
    queryFn: () => fetchHealth(probe),
    enabled: probe !== undefined,
    refetchInterval: 30_000,
  });
}

export function useEvaluationQuery(enabled: boolean) {
  const mockMode = isMockModeEnabled();
  return useQuery({
    queryKey: queryKeys.evaluation(mockMode),
    queryFn: fetchEvaluation,
    staleTime: 60_000,
    enabled,
  });
}

export function useEventsQuery(params: {
  filter: EventQueueFilter;
  search: string;
  costRatio: number;
  limit?: number;
  enabled?: boolean;
}) {
  const safeLimit = params.limit ?? 100;
  return useQuery({
    queryKey: queryKeys.events(params.filter, params.search, params.costRatio, safeLimit),
    queryFn: () =>
      fetchEvents({
        filter: params.filter,
        search: params.search,
        costRatio: params.costRatio,
        limit: safeLimit,
      }),
    placeholderData: keepPreviousData,
    enabled: params.enabled,
  });
}

export function useEventDetailQuery(eventId: string | null, costRatio?: number) {
  return useQuery({
    queryKey: queryKeys.eventDetail(eventId ?? "", costRatio),
    queryFn: () => {
      if (!eventId) {
        throw new Error("No event selected");
      }
      return fetchEventDetail(eventId, costRatio);
    },
    enabled: Boolean(eventId),
    retry: false,
  });
}

export function useAuditLogsQuery(limit = 100, enabled = true) {
  const mockMode = isMockModeEnabled();
  return useQuery({
    queryKey: queryKeys.audit(limit, mockMode),
    queryFn: () => fetchAuditLogs(limit),
    staleTime: 15_000,
    enabled,
  });
}

export function useSubmitAuditMutation(onSuccessCallback?: (entry: AuditLogEntry) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AuditActionRequest) => submitAuditAction(payload),
    onSuccess: (entry) => {
      void queryClient.invalidateQueries({ queryKey: ["orbitguard", "audit"] });
      onSuccessCallback?.(entry);
    },
  });
}
