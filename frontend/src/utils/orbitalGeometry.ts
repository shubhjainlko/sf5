import type {
  CDMRecord,
  DecisionType,
  EventDetailResponse,
  EventSummary,
  StabilityStatusType,
} from "../types/api";

export interface EncounterVisualState {
  colorHex: string;
  secondaryHex: string;
  badgeLabel: "MANOEUVRE" | "NO MANOEUVRE" | "REVIEW FLAGGED";
  shouldPulse: boolean;
}

export interface CovarianceEllipsoidDimensions {
  rx: number;
  ry: number;
  rz: number;
}

export interface EncounterTelemetrySnapshot {
  eventId: string;
  missDistanceMeters: number | null;
  relativeSpeedMps: number | null;
  manoeuvreProbability: number;
  decision: DecisionType;
  stabilityStatus: StabilityStatusType;
  ellipsoid: CovarianceEllipsoidDimensions;
  visualState: EncounterVisualState;
  approachBearingRad: number;
}

function deterministicHashFraction(id: string): number {
  let acc = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    acc ^= id.charCodeAt(i);
    acc = Math.imul(acc, 16777619);
  }
  return ((acc >>> 0) % 10000) / 10000;
}

/**
 * Resolve visual colors and pulsing behavior from active verdict & stability flag.
 */
export function resolveEncounterVisualState(
  decision: DecisionType,
  stabilityStatus: StabilityStatusType
): EncounterVisualState {
  if (decision === "MANOEUVRE") {
    return {
      colorHex: "#EF4444",
      secondaryHex: "#FCA5A5",
      badgeLabel: "MANOEUVRE",
      shouldPulse: true,
    };
  }
  if (stabilityStatus === "FRAGILE") {
    return {
      colorHex: "#F2A93B",
      secondaryHex: "#FCD34D",
      badgeLabel: "REVIEW FLAGGED",
      shouldPulse: false,
    };
  }
  return {
    colorHex: "#2BB3A8",
    secondaryHex: "#5EEAD4",
    badgeLabel: "NO MANOEUVRE",
    shouldPulse: false,
  };
}

/**
 * Derive bounded scene-space covariance ellipsoid radii [rx, ry, rz] from CDM telemetry.
 * Scaled strictly for legible orbital visualization around the Earth sphere (R = 2.0).
 */
export function computeCovarianceEllipsoidScale(params: {
  missDistanceMeters: number | null;
  cdm?: CDMRecord | null;
  probability: number;
}): CovarianceEllipsoidDimensions {
  const miss = params.missDistanceMeters !== null && params.missDistanceMeters > 0
    ? params.missDistanceMeters
    : 1200;
  const cdm = params.cdm;

  const sigmaR = cdm ? Math.max(cdm.c_sigma_r, cdm.t_sigma_r, 0) : 0;
  const sigmaT = cdm ? Math.max(cdm.c_sigma_t, cdm.t_sigma_t, 0) : 0;
  const sigmaN = cdm ? Math.max(cdm.c_sigma_n, cdm.t_sigma_n, 0) : 0;

  const hasCovSigmas = sigmaR > 0 || sigmaT > 0 || sigmaN > 0;
  const clamp = (val: number, min: number, max: number) =>
    Math.max(min, Math.min(max, val));

  if (hasCovSigmas) {
    return {
      rx: clamp(0.24 + Math.log1p(sigmaR / 25) * 0.14, 0.24, 0.72),
      ry: clamp(0.22 + Math.log1p(sigmaN / 25) * 0.12, 0.22, 0.65),
      rz: clamp(0.28 + Math.log1p(sigmaT / 40) * 0.16, 0.28, 0.85),
    };
  }

  // Fallback purely from latest CDM miss distance & calibrated probability when sigma terms are absent
  const distanceFactor = clamp(Math.log1p(miss / 400) * 0.18, 0.18, 0.56);
  const uncertaintyLift = clamp(0.12 + params.probability * 0.18, 0.12, 0.3);
  const rx = clamp(0.24 + distanceFactor * 0.7 + uncertaintyLift * 0.5, 0.26, 0.74);
  const ry = clamp(0.22 + distanceFactor * 0.55 + uncertaintyLift * 0.4, 0.24, 0.64);
  const rz = clamp(0.32 + distanceFactor * 0.85 + uncertaintyLift * 0.6, 0.32, 0.84);

  return { rx, ry, rz };
}

/**
 * Smooth periodic assembly factor [0 -> 1] driving hero modular satellite docking/deployment.
 * Period = 9.0s: 0-3s approach, 3-6.5s docked hold, 6.5-9s separate/re-stage.
 */
export function computeAssemblyDockFactor(elapsedSeconds: number): number {
  const period = 9.0;
  const phase = ((elapsedSeconds % period) + period) % period;
  if (phase < 2.8) {
    const t = phase / 2.8;
    return t * t * (3 - 2 * t);
  }
  if (phase < 6.4) {
    return 1.0;
  }
  const t = (phase - 6.4) / 2.6;
  return 1.0 - t * t * (3 - 2 * t);
}

/**
 * Extract honest miss distance & speed from latest CDM history + EventSummary.
 */
export function buildEncounterTelemetrySnapshot(
  summary: EventSummary | null,
  detail: EventDetailResponse | null
): EncounterTelemetrySnapshot | null {
  const activeSummary =
    detail && summary && detail.summary.event_id === summary.event_id
      ? detail.summary
      : detail?.summary ?? summary;
  if (!activeSummary) {
    return null;
  }

  const sortedHistory =
    detail && detail.summary.event_id === activeSummary.event_id && detail.cdm_history.length > 0
      ? [...detail.cdm_history].sort((a, b) => b.time_to_tca - a.time_to_tca)
      : [];
  const latestCdm = sortedHistory[sortedHistory.length - 1] ?? null;

  const rawMiss = latestCdm?.miss_distance ?? activeSummary.last_miss_distance;
  const missDistanceMeters =
    typeof rawMiss === "number" && Number.isFinite(rawMiss) && rawMiss > 0 ? rawMiss : null;

  const rawSpeed = latestCdm?.relative_speed;
  const relativeSpeedMps =
    typeof rawSpeed === "number" && Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : null;

  return {
    eventId: activeSummary.event_id,
    missDistanceMeters,
    relativeSpeedMps,
    manoeuvreProbability: activeSummary.manoeuvre_probability,
    decision: activeSummary.decision,
    stabilityStatus: activeSummary.stability_status,
    ellipsoid: computeCovarianceEllipsoidScale({
      missDistanceMeters,
      cdm: latestCdm,
      probability: activeSummary.manoeuvre_probability,
    }),
    visualState: resolveEncounterVisualState(
      activeSummary.decision,
      activeSummary.stability_status
    ),
    approachBearingRad: deterministicHashFraction(activeSummary.event_id) * Math.PI * 2,
  };
}
