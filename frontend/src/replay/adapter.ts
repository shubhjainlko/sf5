import demoConfigJson from "./demo.config.json";
import { fetchEventDetail, fetchEventReplay, isMockModeEnabled } from "../api/client";
import { MOCK_REPLAY_BUNDLES } from "../mock/replay";
import { computeConfidenceReadout } from "../utils/format";
import { reconstructRtnVectors } from "./geometry";
import type { CDMRecord, EventDetailResponse, EventReplayResponse } from "../types/api";
import type {
  DemoConfigFile,
  ReplayCDM,
  ReplayConfidenceLevel,
  ReplayPayload,
  ReplaySceneId,
} from "./types";

export const DEMO_CONFIG = demoConfigJson as DemoConfigFile;

function mapRecordToReplayCdm(eventId: string, rec: CDMRecord): ReplayCDM {
  const rawRec = rec as CDMRecord & {
    rel_pos?: number[];
    rel_vel?: number[];
  };
  const rtn = reconstructRtnVectors({
    eventId,
    time_to_tca: rec.time_to_tca,
    miss_distance: rec.miss_distance,
    relative_speed: rec.relative_speed,
    rel_pos: rawRec.rel_pos,
    rel_vel: rawRec.rel_vel,
  });

  return {
    time_to_tca: rec.time_to_tca,
    risk_log10: rec.risk,
    miss_distance: rec.miss_distance,
    relative_speed: rec.relative_speed,
    rel_pos: rtn.rel_pos,
    rel_vel: rtn.rel_vel,
    sigma_primary: [rec.c_sigma_r, rec.c_sigma_t, rec.c_sigma_n],
    sigma_secondary: [rec.t_sigma_r, rec.t_sigma_t, rec.t_sigma_n],
    mahalanobis_distance: rec.mahalanobis_distance,
    max_risk_estimate: rec.max_risk_estimate,
  };
}

function toConfidenceLabel(label: "HIGH" | "MEDIUM" | "LOW"): ReplayConfidenceLevel {
  if (label === "HIGH") return "High";
  if (label === "MEDIUM") return "Medium";
  return "Low";
}

export function buildReplayPayloadFromBackend(
  sceneId: ReplaySceneId,
  detail: EventDetailResponse,
  replay: EventReplayResponse | null,
  options: { isIllustrative: boolean; isSyntheticDataset: boolean }
): ReplayPayload {
  const preCdms = [...detail.cdm_history]
    .sort((a, b) => b.time_to_tca - a.time_to_tca)
    .map((rec) => mapRecordToReplayCdm(detail.summary.event_id, rec));

  const postCdms = replay
    ? [...replay.post_cutoff_cdms]
        .sort((a, b) => b.time_to_tca - a.time_to_tca)
        .map((rec) => mapRecordToReplayCdm(detail.summary.event_id, rec))
    : [];

  const conf = computeConfidenceReadout(
    detail.summary.manoeuvre_probability,
    detail.decision_threshold,
    detail.summary.stability_passed,
    detail.summary.stability_status
  );

  const stabilityTotal = Math.max(5, detail.stability.checks.length || 5);
  const reviewFlag = detail.review_flag ?? detail.summary.stability_status !== "FIRM";

  return {
    event_id: detail.summary.event_id,
    scene_id: sceneId,
    cdms: preCdms,
    post_cutoff_cdms: postCdms,
    cutoff_days: detail.cutoff_days,
    decision_threshold: detail.decision_threshold,
    prediction: {
      final_log10: detail.summary.predicted_final_log10_risk,
      interval: detail.risk_confidence_interval,
      p_high: detail.summary.manoeuvre_probability,
      decision: detail.summary.decision === "MANOEUVRE" ? "MANOEUVRE" : "NO_MANOEUVRE",
      confidence: toConfidenceLabel(conf.label),
      confidence_percent: conf.percent,
      stability: {
        passed: detail.summary.stability_passed,
        total: stabilityTotal,
        status: detail.summary.stability_status,
      },
      review_flag: reviewFlag,
    },
    baseline: {
      decision:
        detail.baseline_comparison.persistence_decision === "MANOEUVRE"
          ? "MANOEUVRE"
          : "NO_MANOEUVRE",
      last_risk: detail.baseline_comparison.persistence_last_risk,
    },
    outcome: replay
      ? {
          final_log10: replay.final_risk,
          label: replay.tca_outcome_label,
        }
      : null,
    key_drivers: detail.key_drivers,
    model_version: detail.model_version,
    data_hash: detail.data_hash,
    provenance: {
      rtn_mode: "reconstructed_from_miss_distance",
      is_illustrative: options.isIllustrative,
      is_synthetic_dataset: options.isSyntheticDataset,
    },
  };
}

export async function loadReplayBundle(
  sceneId: ReplaySceneId,
  eventIdOverride?: string,
  includeOutcomeImmediately = false
): Promise<ReplayPayload> {
  const targetEventId = eventIdOverride ?? DEMO_CONFIG.scenes[sceneId].event_id;

  if (isMockModeEnabled()) {
    const mock = MOCK_REPLAY_BUNDLES[sceneId];
    return {
      ...mock,
      post_cutoff_cdms: includeOutcomeImmediately ? mock.post_cutoff_cdms : [],
      outcome: includeOutcomeImmediately ? mock.outcome : null,
    };
  }

  try {
    const detail = await fetchEventDetail(targetEventId);
    let replay: EventReplayResponse | null = null;
    if (includeOutcomeImmediately) {
      replay = await fetchEventReplay(targetEventId);
    }
    return buildReplayPayloadFromBackend(sceneId, detail, replay, {
      isIllustrative: false,
      isSyntheticDataset: DEMO_CONFIG.is_synthetic,
    });
  } catch {
    return MOCK_REPLAY_BUNDLES[sceneId];
  }
}

export async function loadOutcomeIntoPayload(
  payload: ReplayPayload
): Promise<ReplayPayload> {
  if (isMockModeEnabled() || payload.provenance.is_illustrative) {
    const mock = MOCK_REPLAY_BUNDLES[payload.scene_id];
    return {
      ...payload,
      post_cutoff_cdms: mock.post_cutoff_cdms,
      outcome: mock.outcome,
    };
  }

  const replay = await fetchEventReplay(payload.event_id);
  const postCdms = [...replay.post_cutoff_cdms]
    .sort((a, b) => b.time_to_tca - a.time_to_tca)
    .map((rec) => mapRecordToReplayCdm(payload.event_id, rec));

  return {
    ...payload,
    post_cutoff_cdms: postCdms,
    outcome: {
      final_log10: replay.final_risk,
      label: replay.tca_outcome_label,
    },
  };
}
