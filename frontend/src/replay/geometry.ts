import type {
  CameraShot,
  ReplayCDM,
  ReplayDecision,
  ReplayPayload,
  StageKey,
} from "./types";

export interface EncounterFrameState {
  tDays: number;
  stage: StageKey;
  viewMode: "orbit" | "encounter";
  /** Smooth 0..1 blend between Orbit View (0) and Encounter View (1). */
  encounterBlend: number;
  arrivedCdms: ReplayCDM[];
  latestCdm: ReplayCDM;
  /** Instantaneous interpolated values for current playback timestamp. */
  currentMissDistanceMeters: number;
  currentSigmaPrimary: [number, number, number];
  currentSigmaSecondary: [number, number, number];
  /** Bounded scene-unit ellipsoid semi-axes (primary & secondary). */
  primaryEllipsoidRadii: [number, number, number];
  secondaryEllipsoidRadii: [number, number, number];
  sigmaScaleNote: string;
  /** Orbit view world-space coordinates around planet radius (~1.55). */
  orbitPrimaryPos: [number, number, number];
  orbitSecondaryPos: [number, number, number];
  orbitBurnedPos: [number, number, number];
  /** Local encounter LVLH scene-space coordinates (meters mapped smoothly around [0,0,0]). */
  encounterPrimaryPos: [number, number, number];
  encounterSecondaryPos: [number, number, number];
  encounterGhostPos: [number, number, number];
  burnActive: boolean;
  burnOffsetUnits: [number, number, number];
  impactRiskActive: boolean;
}

export function hashEventSeed(eventId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < eventId.length; i += 1) {
    hash ^= eventId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10000) / 10000;
}

function isFiniteVec3(vec: readonly number[] | undefined): vec is [number, number, number] {
  return (
    Array.isArray(vec) &&
    vec.length === 3 &&
    vec.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

/**
 * Convert a raw CDM observation into deterministic LVLH/RTN relative position (m)
 * and relative velocity (m/s). Uses explicit RTN fields when supplied, or deterministically
 * reconstructs an encounter geometry consistent with miss_distance and relative_speed.
 */
export function reconstructRtnVectors(input: {
  eventId: string;
  time_to_tca: number;
  miss_distance: number;
  relative_speed: number;
  rel_pos?: readonly number[];
  rel_vel?: readonly number[];
}): {
  rel_pos: [number, number, number];
  rel_vel: [number, number, number];
  mode: "csv_rtn" | "reconstructed_from_miss_distance";
} {
  if (isFiniteVec3(input.rel_pos) && isFiniteVec3(input.rel_vel)) {
    return {
      rel_pos: [input.rel_pos[0], input.rel_pos[1], input.rel_pos[2]],
      rel_vel: [input.rel_vel[0], input.rel_vel[1], input.rel_vel[2]],
      mode: "csv_rtn",
    };
  }

  const seed = hashEventSeed(input.eventId);
  const missAzimuth = seed * Math.PI * 2;
  const speed = Math.max(100, input.relative_speed);
  const miss = Math.max(10, input.miss_distance);

  // Unit encounter approach velocity direction tilted into RT plane + slight cross-track
  const vDirR = 0.28 * Math.sin(missAzimuth * 1.3);
  const vDirT = 0.94;
  const vDirN = 0.2 * Math.cos(missAzimuth * 0.9);
  const vNorm = Math.hypot(vDirR, vDirT, vDirN) || 1;
  const uvr = vDirR / vNorm;
  const uvt = vDirT / vNorm;
  const uvn = vDirN / vNorm;

  const rel_vel: [number, number, number] = [
    Number((uvr * speed).toFixed(2)),
    Number((uvt * speed).toFixed(2)),
    Number((uvn * speed).toFixed(2)),
  ];

  // Miss vector orthogonal to velocity (primarily radial & out-of-plane normal)
  const rawPerpR = -uvt * Math.cos(missAzimuth) + 0.15;
  const rawPerpT = uvr * Math.cos(missAzimuth) + uvn * Math.sin(missAzimuth);
  const rawPerpN = Math.sin(missAzimuth);
  // Orthogonalize against u_v cleanly (Gram-Schmidt)
  const dot = rawPerpR * uvr + rawPerpT * uvt + rawPerpN * uvn;
  const orthoR = rawPerpR - dot * uvr;
  const orthoT = rawPerpT - dot * uvt;
  const orthoN = rawPerpN - dot * uvn;
  const orthoLen = Math.hypot(orthoR, orthoT, orthoN) || 1;

  const missVecR = (orthoR / orthoLen) * miss;
  const missVecT = (orthoT / orthoLen) * miss;
  const missVecN = (orthoN / orthoLen) * miss;

  // Lead displacement scaled cleanly by remaining days so p(t) converges toward missVec at TCA=0
  const leadMeters = Math.max(0, input.time_to_tca) * 900;
  const rel_pos: [number, number, number] = [
    Number((missVecR - uvr * leadMeters).toFixed(2)),
    Number((missVecT - uvt * leadMeters).toFixed(2)),
    Number((missVecN - uvn * leadMeters).toFixed(2)),
  ];

  return {
    rel_pos,
    rel_vel,
    mode: "reconstructed_from_miss_distance",
  };
}

/**
 * Map real covariance sigmas [R, T, N] in meters into bounded 3D scene radii
 * so both radial tightness and large transverse uncertainty elongation stay legible.
 */
export function mapSigmaToVisualRadii(
  sigmaMeters: [number, number, number],
  metersPerUnit = 260
): [number, number, number] {
  const safeScale = Math.max(40, metersPerUnit);
  const mapAxis = (meters: number, maxAxisUnits: number): number => {
    const raw = Math.max(8, meters) / safeScale;
    // Compress very large transverse sigmas smoothly with sqrt tail above 1.2 units
    const shaped = raw <= 1.2 ? raw : 1.2 + Math.sqrt(raw - 1.2) * 0.55;
    return Number(Math.max(0.11, Math.min(maxAxisUnits, shaped)).toFixed(3));
  };

  return [
    mapAxis(sigmaMeters[0], 1.6),
    mapAxis(sigmaMeters[1], 2.9),
    mapAxis(sigmaMeters[2], 1.6),
  ];
}

export function deriveStageFromTime(tDays: number, cutoffDays = 2.0): StageKey {
  if (tDays > cutoffDays + 0.15) return "track";
  if (tDays > cutoffDays - 0.25) return "freeze";
  if (tDays > 1.0) return "decide";
  return "resolve";
}

export function deriveCameraShot(tDays: number, cutoffDays = 2.0): CameraShot {
  if (tDays > 4.2) return "establishing";
  if (tDays > cutoffDays + 0.18) return "tracking";
  if (tDays > cutoffDays - 0.35) return "freeze";
  if (tDays > 0.22) return "encounter";
  return "aftermath";
}

/**
 * Non-uniform time-warp multiplier (days/sec at 1x speed):
 * brisk during early radar tracking, decelerates sharply around T-48h freeze and T-1d..0 TCA.
 */
export function computeTimeWarpRate(tDays: number, cutoffDays = 2.0): number {
  if (tDays > 3.5) return 1.15;
  if (tDays > cutoffDays + 0.2) return 0.58;
  if (tDays > cutoffDays - 0.25) return 0.24;
  if (tDays > 1.05) return 0.62;
  if (tDays > 0.25) return 0.28;
  return 0.16;
}

export function computeBurnDisplacement(
  tDays: number,
  decision: ReplayDecision,
  cutoffDays: number,
  burnApproved: boolean,
  burnSizeScale = 1.0,
  reviewFlag = false
): [number, number, number] {
  // No orbital burn if safe, frozen ahead of cutoff, or escalated unapproved review without override
  const effectiveBurn = decision === "MANOEUVRE" && (!reviewFlag || burnApproved);
  if (!effectiveBurn || tDays >= cutoffDays) {
    return [0, 0, 0];
  }
  const elapsedAfterCutoff = Math.max(0, Math.min(1, (cutoffDays - tDays) / cutoffDays));
  // Smooth ease-in cubic ramp matching finite thruster impulse + orbital phasing separation
  const ramp = elapsedAfterCutoff * elapsedAfterCutoff * (3 - 2 * elapsedAfterCutoff);
  const clampedScale = Math.max(0.25, Math.min(2.5, burnSizeScale));
  return [
    Number((0.92 * ramp * clampedScale).toFixed(3)),
    Number((0.36 * ramp * clampedScale).toFixed(3)),
    Number((0.44 * ramp * clampedScale).toFixed(3)),
  ];
}

export function computeDeltaVMetersPerSec(
  decision: ReplayDecision,
  burnSizeScale: number,
  missDistanceMeters: number
): { deltaVms: number; fuelPercent: number } {
  if (decision === "NO_MANOEUVRE") {
    return { deltaVms: 0, fuelPercent: 0 };
  }
  const baseDeltaV = Math.max(0.35, Math.min(2.4, 320 / Math.max(120, missDistanceMeters)));
  const deltaVms = Number((baseDeltaV * Math.max(0.25, Math.min(2.5, burnSizeScale))).toFixed(2));
  const fuelPercent = Number(Math.min(12.5, deltaVms * 1.4).toFixed(2));
  return { deltaVms, fuelPercent };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function interpolateEncounterState(
  payload: ReplayPayload,
  tDays: number,
  options: {
    burnApproved: boolean;
    burnSizeScale: number;
    revealedOutcome: boolean;
  }
): EncounterFrameState {
  const clampedT = Math.max(0, tDays);
  const availablePool = options.revealedOutcome
    ? [...payload.cdms, ...payload.post_cutoff_cdms]
    : [...payload.cdms];

  const sorted = [...availablePool].sort((a, b) => b.time_to_tca - a.time_to_tca);
  const arrived = sorted.filter((c) => c.time_to_tca >= clampedT - 0.001);
  const fallbackFirst = sorted[0];
  const fallbackLast = sorted[sorted.length - 1];

  const latestArrived =
    arrived.length > 0
      ? (arrived[arrived.length - 1] ?? fallbackLast)
      : fallbackFirst;

  const safeLatest: ReplayCDM = latestArrived ?? {
    time_to_tca: clampedT,
    risk_log10: payload.baseline.last_risk,
    miss_distance: 500,
    relative_speed: 11000,
    rel_pos: [450, 1200, 140],
    rel_vel: [80, 10900, 45],
    sigma_primary: [20, 260, 35],
    sigma_secondary: [15, 200, 28],
    mahalanobis_distance: 3.0,
    max_risk_estimate: payload.baseline.last_risk,
  };

  // Interpolate covariance shrinkage smoothly across surrounding arrived/known CDMs
  let prevCdm = safeLatest;
  let nextCdm = safeLatest;
  let segT = 0;

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const cA = sorted[i];
    const cB = sorted[i + 1];
    if (!cA || !cB) continue;
    if (clampedT <= cA.time_to_tca && clampedT >= cB.time_to_tca) {
      if (options.revealedOutcome || cB.time_to_tca >= payload.cutoff_days) {
        prevCdm = cA;
        nextCdm = cB;
        const span = Math.max(0.001, cA.time_to_tca - cB.time_to_tca);
        segT = Math.max(0, Math.min(1, (cA.time_to_tca - clampedT) / span));
      }
      break;
    }
  }

  const currentMiss = Number(lerp(prevCdm.miss_distance, nextCdm.miss_distance, segT).toFixed(1));
  const currentSigmaPrimary = lerpVec3(prevCdm.sigma_primary, nextCdm.sigma_primary, segT);
  const currentSigmaSecondary = lerpVec3(prevCdm.sigma_secondary, nextCdm.sigma_secondary, segT);

  const metersPerUnit = 260;
  const primaryEllipsoidRadii = mapSigmaToVisualRadii(currentSigmaPrimary, metersPerUnit);
  const secondaryEllipsoidRadii = mapSigmaToVisualRadii(currentSigmaSecondary, metersPerUnit);

  // Orbit View wide ring positions around central body radius 1.55 (ring radius = 2.25)
  const seed = hashEventSeed(payload.event_id);
  const orbitRadius = 2.25;
  const primaryAngle = (6.5 - clampedT) * 0.55 + seed * 1.4;
  const primaryIncl = 0.28 + seed * 0.25;

  const orbitPrimaryPos: [number, number, number] = [
    orbitRadius * Math.cos(primaryAngle),
    orbitRadius * Math.sin(primaryAngle) * Math.sin(primaryIncl),
    orbitRadius * Math.sin(primaryAngle) * Math.cos(primaryIncl),
  ];

  // Approaching secondary along distinct intersecting orbital plane converging on primary at T=0
  const closingProgress = Math.max(0, Math.min(1, 1 - clampedT / 6.5));
  const missOffsetOrbit = Math.min(0.45, Math.max(0.025, currentMiss / 2200));
  const angularGap = (1 - closingProgress) * 1.65;
  const secAngle = primaryAngle + angularGap;
  const secIncl = -0.52 * (1 - closingProgress * 0.12) + primaryIncl * 0.2;
  const orbitSecondaryPos: [number, number, number] = [
    (orbitRadius + (1 - closingProgress) * 0.42 + missOffsetOrbit) * Math.cos(secAngle),
    orbitRadius * Math.sin(secAngle) * Math.sin(secIncl) + missOffsetOrbit * 0.4,
    orbitRadius * Math.sin(secAngle) * Math.cos(secIncl),
  ];

  const burnOffsetUnits = computeBurnDisplacement(
    clampedT,
    payload.prediction.decision,
    payload.cutoff_days,
    options.burnApproved,
    options.burnSizeScale,
    payload.prediction.review_flag
  );
  const burnActive =
    burnOffsetUnits[0] !== 0 || burnOffsetUnits[1] !== 0 || burnOffsetUnits[2] !== 0;

  const orbitBurnedPos: [number, number, number] = [
    orbitPrimaryPos[0] + burnOffsetUnits[0] * 0.28,
    orbitPrimaryPos[1] + burnOffsetUnits[1] * 0.28,
    orbitPrimaryPos[2] + burnOffsetUnits[2] * 0.28,
  ];

  // Encounter View LVLH frame: Primary starts at [0,0,0] and moves cleanly along burnOffsetUnits;
  // Secondary travels along interpolated RTN path toward closest approach at T=0.
  const maxApproachSceneDist = 5.4;
  const encounterProgress = Math.max(0, Math.min(1, 1 - clampedT / Math.max(1.2, payload.cutoff_days)));
  const relDir = lerpVec3(prevCdm.rel_vel, nextCdm.rel_vel, segT);
  const relVelMag = Math.hypot(relDir[0], relDir[1], relDir[2]) || 1;
  const uvx = relDir[0] / relVelMag;
  const uvy = relDir[1] / relVelMag;
  const uvz = relDir[2] / relVelMag;

  // Closest-approach offset perpendicular to velocity vector scaled smoothly for visual clarity
  const missScene = Math.max(0.18, Math.min(2.6, currentMiss / metersPerUnit));
  const rx = -uvz;
  const ry = 0.22;
  const rz = uvx;
  const rLen = Math.hypot(rx, ry, rz) || 1;

  const approachScalar = (1 - encounterProgress) * -maxApproachSceneDist;
  const encounterSecondaryPos: [number, number, number] = [
    (rx / rLen) * missScene + uvx * approachScalar,
    (ry / rLen) * missScene + uvy * approachScalar,
    (rz / rLen) * missScene + uvz * approachScalar,
  ];

  const encounterPrimaryPos: [number, number, number] = burnOffsetUnits;
  const encounterGhostPos: [number, number, number] = [0, 0, 0];

  const viewMode: "orbit" | "encounter" = clampedT <= 1.15 ? "encounter" : "orbit";
  const encounterBlend = Math.max(0, Math.min(1, (1.35 - clampedT) / 0.4));

  const actualRisk = payload.outcome?.final_log10 ?? payload.prediction.final_log10;
  const impactRiskActive =
    clampedT <= 0.16 &&
    (payload.prediction.decision === "MANOEUVRE" || actualRisk >= -6.0);

  return {
    tDays: clampedT,
    stage: deriveStageFromTime(clampedT, payload.cutoff_days),
    viewMode,
    encounterBlend,
    arrivedCdms: arrived,
    latestCdm: safeLatest,
    currentMissDistanceMeters: currentMiss,
    currentSigmaPrimary,
    currentSigmaSecondary,
    primaryEllipsoidRadii,
    secondaryEllipsoidRadii,
    sigmaScaleNote: `Scaled for visibility (~1 unit = ${metersPerUnit} m)`,
    orbitPrimaryPos,
    orbitSecondaryPos,
    orbitBurnedPos,
    encounterPrimaryPos,
    encounterSecondaryPos,
    encounterGhostPos,
    burnActive,
    burnOffsetUnits,
    impactRiskActive,
  };
}
