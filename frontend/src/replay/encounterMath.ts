import { SCENE_CONFIG } from "./sceneConfig";
import type { ReplayCDM } from "./types";

export type Vec3 = [number, number, number];

export const ENCOUNTER_VIEW_RADIUS = 5.5;
const USABLE_ENCOUNTER_RADIUS = ENCOUNTER_VIEW_RADIUS * 0.9;

export interface BurnResult {
  primaryOffsetKm: Vec3;
  newRelPosKm: Vec3;
  missBeforeKm: number;
  missAfterKm: number;
}

export interface IllustrativeDeltaV {
  deltaVms: number;
  fuelPercent: number;
}

export interface ScaleBarSpec {
  meters: number;
  label: string;
  widthPx: number;
}

function cleanZero(n: number): number {
  return n === 0 ? 0 : n;
}

/**
 * Map RTN vector [R, T, N] into local LVLH encounter scene coordinates [X=R, Y=N, Z=T].
 * Supports optional pre-allocated output tuple (safe even when out === rtn).
 */
export function rtnToScene(rtn: readonly [number, number, number], out?: Vec3): Vec3 {
  const r = rtn[0];
  const t = rtn[1];
  const n = rtn[2];
  const res: Vec3 = out ?? [0, 0, 0];
  res[0] = r;
  res[1] = n;
  res[2] = t;
  return res;
}

/**
 * Combine primary and secondary RTN 1-sigma uncertainties via diagonal quadrature:
 * sigma_rel[i] = sqrt(p[i]^2 + s[i]^2).
 * Diagonal covariance approximation assumes uncorrelated primary/secondary RTN blocks.
 */
export function combineSigmas(
  sigmaPrimary: readonly [number, number, number],
  sigmaSecondary: readonly [number, number, number],
  out?: Vec3
): Vec3 {
  const s0 = Math.hypot(sigmaPrimary[0], sigmaSecondary[0]);
  const s1 = Math.hypot(sigmaPrimary[1], sigmaSecondary[1]);
  const s2 = Math.hypot(sigmaPrimary[2], sigmaSecondary[2]);
  const res: Vec3 = out ?? [0, 0, 0];
  res[0] = s0;
  res[1] = s1;
  res[2] = s2;
  return res;
}

function fallbackOrthogonalUnit(ux: number, uy: number, uz: number): Vec3 {
  // Choose a reference axis least aligned with u_v, then compute u_v x ref
  const ax = Math.abs(ux);
  const ay = Math.abs(uy);
  const az = Math.abs(uz);
  let rx = 1;
  let ry = 0;
  let rz = 0;
  if (ax > ay && ax > az) {
    rx = 0;
    ry = 1;
    rz = 0;
  }
  const cx = uy * rz - uz * ry;
  const cy = uz * rx - ux * rz;
  const cz = ux * ry - uy * rx;
  const cMag = Math.hypot(cx, cy, cz) || 1;
  return [cx / cMag, cy / cMag, cz / cMag];
}

/**
 * Extract the closest-approach (TCA) relative miss vector in meters from a CDM.
 * If |hypot(rel_pos) - miss_distance| <= 1, returns rel_pos; otherwise strips the
 * along-velocity lead component (rel_pos - dot(rel_pos, uv) * uv) and normalizes to
 * miss_distance so |missVec| === miss_distance.
 */
export function extractTcaRelPosMeters(cdm: ReplayCDM, out?: Vec3): Vec3 {
  const rx = cdm.rel_pos[0];
  const ry = cdm.rel_pos[1];
  const rz = cdm.rel_pos[2];
  const posMag = Math.hypot(rx, ry, rz);
  const targetMiss = Math.max(0, cdm.miss_distance);
  const res: Vec3 = out ?? [0, 0, 0];

  if (Math.abs(posMag - targetMiss) <= 1) {
    res[0] = rx;
    res[1] = ry;
    res[2] = rz;
    return res;
  }

  const vx = cdm.rel_vel[0];
  const vy = cdm.rel_vel[1];
  const vz = cdm.rel_vel[2];
  const vMag = Math.hypot(vx, vy, vz);

  if (vMag <= 1e-9) {
    if (posMag > 1e-9) {
      const scale = targetMiss / posMag;
      res[0] = rx * scale;
      res[1] = ry * scale;
      res[2] = rz * scale;
    } else {
      res[0] = targetMiss;
      res[1] = 0;
      res[2] = 0;
    }
    return res;
  }

  const uvX = vx / vMag;
  const uvY = vy / vMag;
  const uvZ = vz / vMag;
  const dot = rx * uvX + ry * uvY + rz * uvZ;

  const ox = rx - dot * uvX;
  const oy = ry - dot * uvY;
  const oz = rz - dot * uvZ;
  const oMag = Math.hypot(ox, oy, oz);

  if (oMag > 1e-6) {
    const scale = targetMiss / oMag;
    res[0] = ox * scale;
    res[1] = oy * scale;
    res[2] = oz * scale;
    return res;
  }

  const ortho = fallbackOrthogonalUnit(uvX, uvY, uvZ);
  res[0] = ortho[0] * targetMiss;
  res[1] = ortho[1] * targetMiss;
  res[2] = ortho[2] * targetMiss;
  return res;
}

/**
 * Exact linear relative trajectory p(tau) = relPos + relVel * tauSec.
 * Satisfies p(0) === relPos identically.
 */
export function secondaryPositionAtTau(
  relPos: readonly [number, number, number],
  relVel: readonly [number, number, number],
  tauSec: number,
  out?: Vec3
): Vec3 {
  const px = relPos[0] + relVel[0] * tauSec;
  const py = relPos[1] + relVel[1] * tauSec;
  const pz = relPos[2] + relVel[2] * tauSec;
  const res: Vec3 = out ?? [0, 0, 0];
  res[0] = px;
  res[1] = py;
  res[2] = pz;
  return res;
}

/**
 * Shift primary satellite perpendicular to relVel and away from relPosKm by offsetKm.
 * Because secondary relative position is (secondary - primary), shifting primary by
 * primaryOffsetKm = -uPerp * offsetKm yields newRelPosKm = relPosKm + uPerp * offsetKm,
 * strictly increasing miss distance for any offsetKm > 0 and leaving it unchanged for 0.
 */
export function applyBurn(
  relPosKm: readonly [number, number, number],
  relVel: readonly [number, number, number],
  offsetKm: number
): BurnResult {
  const rx = relPosKm[0];
  const ry = relPosKm[1];
  const rz = relPosKm[2];
  const missBeforeKm = Math.hypot(rx, ry, rz);

  const safeOffset = Number.isFinite(offsetKm) && offsetKm > 0 ? offsetKm : 0;
  if (safeOffset === 0) {
    return {
      primaryOffsetKm: [0, 0, 0],
      newRelPosKm: [rx, ry, rz],
      missBeforeKm,
      missAfterKm: missBeforeKm,
    };
  }

  const vx = relVel[0];
  const vy = relVel[1];
  const vz = relVel[2];
  const vMag = Math.hypot(vx, vy, vz);

  let uPerpX = 1;
  let uPerpY = 0;
  let uPerpZ = 0;

  if (vMag > 1e-9) {
    const uvX = vx / vMag;
    const uvY = vy / vMag;
    const uvZ = vz / vMag;
    const dot = rx * uvX + ry * uvY + rz * uvZ;
    const perpX = rx - dot * uvX;
    const perpY = ry - dot * uvY;
    const perpZ = rz - dot * uvZ;
    const perpMag = Math.hypot(perpX, perpY, perpZ);
    if (perpMag > 1e-9) {
      uPerpX = perpX / perpMag;
      uPerpY = perpY / perpMag;
      uPerpZ = perpZ / perpMag;
    } else {
      const ortho = fallbackOrthogonalUnit(uvX, uvY, uvZ);
      uPerpX = ortho[0];
      uPerpY = ortho[1];
      uPerpZ = ortho[2];
    }
  } else if (missBeforeKm > 1e-9) {
    uPerpX = rx / missBeforeKm;
    uPerpY = ry / missBeforeKm;
    uPerpZ = rz / missBeforeKm;
  }

  const primaryOffsetKm: Vec3 = [
    cleanZero(-uPerpX * safeOffset),
    cleanZero(-uPerpY * safeOffset),
    cleanZero(-uPerpZ * safeOffset),
  ];
  const newRelPosKm: Vec3 = [
    rx - primaryOffsetKm[0],
    ry - primaryOffsetKm[1],
    rz - primaryOffsetKm[2],
  ];
  const missAfterKm = Math.hypot(newRelPosKm[0], newRelPosKm[1], newRelPosKm[2]);

  return {
    primaryOffsetKm,
    newRelPosKm,
    missBeforeKm,
    missAfterKm,
  };
}

/**
 * Illustrative phasing delta-v (m/s) and propellant estimate (%) for a cross-track/radial
 * miss-distance shift offsetKm given initial miss distance missBeforeKm.
 */
export function estimateIllustrativeDeltaV(
  offsetKm: number,
  missBeforeKm: number
): IllustrativeDeltaV {
  const safeOffset = Number.isFinite(offsetKm) && offsetKm > 0 ? offsetKm : 0;
  if (safeOffset === 0) {
    return { deltaVms: 0, fuelPercent: 0 };
  }
  const safeMiss = Number.isFinite(missBeforeKm) && missBeforeKm >= 0 ? missBeforeKm : 0.5;
  const proximityFactor = 1 + 0.35 / Math.max(0.25, safeMiss + 0.2);
  const deltaVms = Number((safeOffset * 1.35 * proximityFactor).toFixed(2));
  const fuelPercent = Number(Math.min(15, deltaVms * 1.4).toFixed(2));
  return { deltaVms, fuelPercent };
}

/**
 * Compute per-event uniform worldScale (scene units per meter) keeping
 * max(|rel_pos|, 3 * sigma_rel, extraExtentMeters) comfortably inside ENCOUNTER_VIEW_RADIUS.
 */
export function computeAutoScale(
  cdms: ReadonlyArray<ReplayCDM>,
  extraExtentMeters = 0
): number {
  const safeExtra =
    Number.isFinite(extraExtentMeters) && extraExtentMeters > 0 ? extraExtentMeters : 0;

  if (cdms.length === 0) {
    const fallbackMeters = Math.max(100, safeExtra);
    return USABLE_ENCOUNTER_RADIUS / fallbackMeters;
  }

  let maxExtent = Math.max(0.5, safeExtra);
  const scratchSigma: Vec3 = [0, 0, 0];

  for (let i = 0; i < cdms.length; i += 1) {
    const cdm = cdms[i];
    if (!cdm) continue;

    const relMag = Math.hypot(cdm.rel_pos[0], cdm.rel_pos[1], cdm.rel_pos[2]);
    const missAbs = Math.abs(cdm.miss_distance);
    const sig = combineSigmas(cdm.sigma_primary, cdm.sigma_secondary, scratchSigma);
    const threeSigmaMax = 3 * Math.max(sig[0], sig[1], sig[2]);

    if (relMag > maxExtent) maxExtent = relMag;
    if (missAbs > maxExtent) maxExtent = missAbs;
    if (threeSigmaMax > maxExtent) maxExtent = threeSigmaMax;
  }

  return USABLE_ENCOUNTER_RADIUS / maxExtent;
}

function formatMetricLength(meters: number): string {
  if (meters >= 1000) {
    const km = meters / 1000;
    return `${Number.isInteger(km) ? km : Number(km.toFixed(1))} km`;
  }
  if (meters >= 1) {
    return `${Number.isInteger(meters) ? meters : Number(meters.toFixed(1))} m`;
  }
  return `${Number(meters.toFixed(2))} m`;
}

/**
 * Choose a human-readable 1/2/5 * 10^k metric scale bar length and pixel width
 * matching the encounter worldScale.
 */
export function computeScaleBarSpec(
  worldScale: number,
  pixelsPerSceneUnit = 80
): ScaleBarSpec {
  const safeScale = Number.isFinite(worldScale) && worldScale > 0 ? worldScale : 0.001;
  const safePpu =
    Number.isFinite(pixelsPerSceneUnit) && pixelsPerSceneUnit > 0
      ? pixelsPerSceneUnit
      : 80;

  const targetSceneUnits = 1.25;
  const idealMeters = targetSceneUnits / safeScale;
  const exp = Math.floor(Math.log10(idealMeters));
  const pow10 = Math.pow(10, exp);
  const multipliers = [1, 2, 5, 10];

  let bestMeters = pow10;
  let bestLogDist = Infinity;

  for (let i = 0; i < multipliers.length; i += 1) {
    const m = multipliers[i];
    if (m === undefined) continue;
    const candidate = m * pow10;
    const logDist = Math.abs(Math.log(candidate / idealMeters));
    if (logDist < bestLogDist) {
      bestLogDist = logDist;
      bestMeters = candidate;
    }
  }

  const widthPx = Math.max(24, Math.round(bestMeters * safeScale * safePpu));
  return {
    meters: bestMeters,
    label: formatMetricLength(bestMeters),
    widthPx,
  };
}

/**
 * Map log10 collision probability to OrbitGuard semantic risk color:
 * < -7: teal (#2BB3A8), [-7, -6): amber (#F2A93B), >= -6: red (#E5533D).
 */
export function riskToColorHex(riskLog10: number): string {
  if (!Number.isFinite(riskLog10) || riskLog10 < -7) {
    return SCENE_CONFIG.COLORS.teal;
  }
  if (riskLog10 < -6) {
    return SCENE_CONFIG.COLORS.amber;
  }
  return SCENE_CONFIG.COLORS.red;
}
