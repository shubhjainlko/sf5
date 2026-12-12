import type { FeatureDriver, StabilityStatusType } from "../types/api";

export type ReplaySceneId = "rising_threat" | "harmless_pass" | "uncertain_fragile";

export type CameraShot =
  | "establishing"
  | "tracking"
  | "freeze"
  | "encounter"
  | "aftermath";

export type ReplayMode = "interactive" | "presentation" | "recording";

export type StageKey = "track" | "freeze" | "decide" | "resolve";

export type CelestialBody = "earth" | "moon";

export type ReplayDecision = "MANOEUVRE" | "NO_MANOEUVRE";

export type ReplayConfidenceLevel = "High" | "Medium" | "Low";

export type BurnState =
  | "none"
  | "pending_review"
  | "armed"
  | "burning"
  | "completed";

export interface ReplayCDM {
  time_to_tca: number;
  risk_log10: number;
  miss_distance: number;
  relative_speed: number;
  rel_pos: [number, number, number];
  rel_vel: [number, number, number];
  sigma_primary: [number, number, number];
  sigma_secondary: [number, number, number];
  mahalanobis_distance: number;
  max_risk_estimate: number;
}

export interface ReplayPayload {
  event_id: string;
  scene_id: ReplaySceneId;
  cdms: ReplayCDM[];
  post_cutoff_cdms: ReplayCDM[];
  cutoff_days: number;
  hard_body_radius?: number;
  decision_threshold: number;
  prediction: {
    final_log10: number;
    interval: [number, number];
    p_high: number;
    decision: ReplayDecision;
    confidence: ReplayConfidenceLevel;
    confidence_percent: number;
    stability: {
      passed: number;
      total: number;
      status: StabilityStatusType;
    };
    review_flag: boolean;
  };
  baseline: {
    decision: ReplayDecision;
    last_risk: number;
  };
  outcome: {
    final_log10: number;
    label: "HIGH_RISK" | "SAFE";
  } | null;
  key_drivers: FeatureDriver[];
  model_version: string;
  data_hash: string;
  provenance: {
    rtn_mode: "csv_rtn" | "reconstructed_from_miss_distance";
    is_illustrative: boolean;
    is_synthetic_dataset: boolean;
  };
}

export interface DemoSceneMeta {
  event_id: string;
  label: string;
  subtitle: string;
  cdm_count_pre48h: number;
  last_risk_log10: number;
  actual_final_risk_log10: number;
  p_high: number;
  stability_passed: number;
  stability_total: number;
}

export interface DemoConfigFile {
  generated_at: string;
  split: string;
  held_out_count: number;
  cutoff_days: number;
  default_burn_offset_km?: number;
  dataset_source: string;
  is_synthetic: boolean;
  scenes: Record<ReplaySceneId, DemoSceneMeta>;
}
