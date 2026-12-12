import { hashEventSeed } from "./geometry";
import { SCENE_CONFIG } from "./sceneConfig";
import type { ReplayCDM } from "./types";

export type Vec3 = [number, number, number];

export interface OrbitState {
  position: Vec3;
  velocity: Vec3;
}

export const DEFAULT_ORBIT_INCLINATION_RAD = 0.24;
export const DEFAULT_COMPRESS_K = 3.2;
export const DEFAULT_COMPRESS_D0_KM = 2.0;
export const ORBIT_OMEGA_RAD_PER_DAY =
  (2 * Math.PI * SCENE_CONFIG.TOTAL_REVOLUTIONS) / SCENE_CONFIG.T0_DAYS;

const _scratchSatPos: Vec3 = [0, 0, 0];
const _scratchSatVel: Vec3 = [0, 0, 0];

/**
 * Compute orbital phase angle (radians) at countdown tDays.
 * Advances 3 full revolutions across T-7d -> T-0d.
 */
export function thetaOfTDays(tDays: number, theta0 = 0): number {
  const safeT = Number.isFinite(tDays) ? tDays : SCENE_CONFIG.T0_DAYS;
  return theta0 + ORBIT_OMEGA_RAD_PER_DAY * (SCENE_CONFIG.T0_DAYS - safeT);
}

/**
 * Compute satellite position and forward orbital velocity vector (along increasing theta)
 * at tDays. Accepts optional pre-allocated output tuples for zero-allocation render loops.
 */
export function orbitPosition(
  tDays: number,
  radius = SCENE_CONFIG.ORBIT_RADIUS,
  inclinationRad = DEFAULT_ORBIT_INCLINATION_RAD,
  theta0 = 0,
  outPos?: Vec3,
  outVel?: Vec3,
  outResult?: OrbitState
): OrbitState {
  const theta = thetaOfTDays(tDays, theta0);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const sinI = Math.sin(inclinationRad);
  const cosI = Math.cos(inclinationRad);
  const speed = ORBIT_OMEGA_RAD_PER_DAY * radius;

  const px = radius * cosT;
  const py = radius * sinT * sinI;
  const pz = radius * sinT * cosI;

  // Forward velocity tangent vector: d(pos)/d(theta) * omega = d(pos)/d(-tDays)
  const vx = -speed * sinT;
  const vy = speed * cosT * sinI;
  const vz = speed * cosT * cosI;

  const position: Vec3 = outPos ?? [0, 0, 0];
  position[0] = px;
  position[1] = py;
  position[2] = pz;

  const velocity: Vec3 = outVel ?? [0, 0, 0];
  velocity[0] = vx;
  velocity[1] = vy;
  velocity[2] = vz;

  if (outResult) {
    outResult.position = position;
    outResult.velocity = velocity;
    return outResult;
  }

  return { position, velocity };
}

/**
 * Odd-symmetric logarithmic distance compressor mapping kilometers to scene units.
 */
export function compressDistance(
  dKm: number,
  k = DEFAULT_COMPRESS_K,
  d0 = DEFAULT_COMPRESS_D0_KM
): number {
  if (!Number.isFinite(dKm) || dKm === 0) return 0;
  const safeK = k > 0 && Number.isFinite(k) ? k : DEFAULT_COMPRESS_K;
  const safeD0 = d0 > 0 && Number.isFinite(d0) ? d0 : DEFAULT_COMPRESS_D0_KM;
  return Math.sign(dKm) * safeK * Math.log1p(Math.abs(dKm) / safeD0);
}

/**
 * Exact inverse of compressDistance mapping scene units back to kilometers.
 */
export function decompressDistance(
  u: number,
  k = DEFAULT_COMPRESS_K,
  d0 = DEFAULT_COMPRESS_D0_KM
): number {
  if (!Number.isFinite(u) || u === 0) return 0;
  const safeK = k > 0 && Number.isFinite(k) ? k : DEFAULT_COMPRESS_K;
  const safeD0 = d0 > 0 && Number.isFinite(d0) ? d0 : DEFAULT_COMPRESS_D0_KM;
  return Math.sign(u) * safeD0 * Math.expm1(Math.abs(u) / safeK);
}

/**
 * Transform CDM RTN relative position and velocity into deterministic 3D world coordinates
 * relative to orbitPosition(tDays). Debris enters far outside the orbit at T-7..T-5 and
 * closes steadily toward a near-orbit gap at T-2.0 freeze without frame allocations.
 */
export function heroDebrisOrbitPosition(
  cdm: ReplayCDM | null,
  tDays: number,
  eventId: string,
  outPos?: Vec3
): Vec3 {
  const safeT = Number.isFinite(tDays) ? Math.max(0, tDays) : SCENE_CONFIG.T0_DAYS;
  orbitPosition(
    safeT,
    SCENE_CONFIG.ORBIT_RADIUS,
    DEFAULT_ORBIT_INCLINATION_RAD,
    0,
    _scratchSatPos,
    _scratchSatVel
  );

  const sx = _scratchSatPos[0];
  const sy = _scratchSatPos[1];
  const sz = _scratchSatPos[2];
  const vx = _scratchSatVel[0];
  const vy = _scratchSatVel[1];
  const vz = _scratchSatVel[2];

  // Instantaneous RTN orthonormal basis at satellite
  const rMag = Math.hypot(sx, sy, sz) || 1;
  const erX = sx / rMag;
  const erY = sy / rMag;
  const erZ = sz / rMag;

  const vMag = Math.hypot(vx, vy, vz) || 1;
  const etX = vx / vMag;
  const etY = vy / vMag;
  const etZ = vz / vMag;

  // Normal unit vector eN = eR x eT
  const enX = erY * etZ - erZ * etY;
  const enY = erZ * etX - erX * etZ;
  const enZ = erX * etY - erY * etX;

  let relPosR = 0;
  let relPosT = 0;
  let relPosN = 0;
  let uvR = 0;
  let uvT = 0;
  let uvN = 0;

  if (cdm) {
    relPosR = cdm.rel_pos[0];
    relPosT = cdm.rel_pos[1];
    relPosN = cdm.rel_pos[2];

    const rvMag = Math.hypot(cdm.rel_vel[0], cdm.rel_vel[1], cdm.rel_vel[2]) || 1;
    uvR = cdm.rel_vel[0] / rvMag;
    uvT = cdm.rel_vel[1] / rvMag;
    uvN = cdm.rel_vel[2] / rvMag;
  } else {
    // Deterministic pre-CDM fallback matching geometry.ts RTN reconstruction with zero allocations
    const seed = hashEventSeed(eventId);
    const missAzimuth = seed * Math.PI * 2;
    const rawVR = 0.28 * Math.sin(missAzimuth * 1.3);
    const rawVT = 0.94;
    const rawVN = 0.2 * Math.cos(missAzimuth * 0.9);
    const rawVNorm = Math.hypot(rawVR, rawVT, rawVN) || 1;
    uvR = rawVR / rawVNorm;
    uvT = rawVT / rawVNorm;
    uvN = rawVN / rawVNorm;

    const rawPerpR = -uvT * Math.cos(missAzimuth) + 0.15;
    const rawPerpT = uvR * Math.cos(missAzimuth) + uvN * Math.sin(missAzimuth);
    const rawPerpN = Math.sin(missAzimuth);
    const dot = rawPerpR * uvR + rawPerpT * uvT + rawPerpN * uvN;
    const orthoR = rawPerpR - dot * uvR;
    const orthoT = rawPerpT - dot * uvT;
    const orthoN = rawPerpN - dot * uvN;
    const orthoLen = Math.hypot(orthoR, orthoT, orthoN) || 1;

    const fallbackMissM = 800;
    relPosR = (orthoR / orthoLen) * fallbackMissM;
    relPosT = (orthoT / orthoLen) * fallbackMissM;
    relPosN = (orthoN / orthoLen) * fallbackMissM;
  }

  // Orthogonal miss vector component in km (invariant to CDM observation timestamp)
  const dotRv = relPosR * uvR + relPosT * uvT + relPosN * uvN;
  const missR_km = (relPosR - dotRv * uvR) / 1000;
  const missT_km = (relPosT - dotRv * uvT) / 1000;
  const missN_km = (relPosN - dotRv * uvN) / 1000;

  // Approach corridor unit direction: always enters outside orbit (+R) and ahead of satellite (+T)
  const appR = Math.max(0.48, Math.abs(uvR) + 0.35);
  const appT = Math.max(0.65, Math.abs(uvT));
  const appN = uvN;
  const appNorm = Math.hypot(appR, appT, appN) || 1;
  const aR = appR / appNorm;
  const aT = appT / appNorm;
  const aN = appN / appNorm;

  // Approach lead in km: ~71.5 km at T-7d, ~26.6 km at T-5d, ~2.07 km at T-2d, 0 km at TCA
  const tRatio = safeT / SCENE_CONFIG.T0_DAYS;
  const approachKm = 0.22 * safeT + 70 * tRatio * tRatio * tRatio;

  const rtnR_km = missR_km + aR * approachKm;
  const rtnT_km = missT_km + aT * approachKm;
  const rtnN_km = missN_km + aN * approachKm;

  // Compress each RTN offset into scene units; prevent clipping inside planet radius
  const minRadialOffset = -(SCENE_CONFIG.ORBIT_RADIUS - SCENE_CONFIG.PLANET_RADIUS - 1.5);
  const uR = Math.max(minRadialOffset, compressDistance(rtnR_km));
  const uT = compressDistance(rtnT_km);
  const uN = compressDistance(rtnN_km);

  const out: Vec3 = outPos ?? [0, 0, 0];
  out[0] = sx + uR * erX + uT * etX + uN * enX;
  out[1] = sy + uR * erY + uT * etY + uN * enY;
  out[2] = sz + uR * erZ + uT * etZ + uN * enZ;
  return out;
}
