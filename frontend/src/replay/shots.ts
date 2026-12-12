import { SCENE_CONFIG } from "./sceneConfig";

export type PhaseCShotId = "establishing" | "tracking" | "freeze";

export interface CameraShotSpec {
  readonly id: PhaseCShotId;
  readonly tStart: number;
  readonly tEnd: number;
  readonly fov: number;
  readonly caption: string;
}

export interface CameraShotContext {
  readonly satPos: readonly [number, number, number];
  readonly satVel: readonly [number, number, number];
  readonly debrisPos: readonly [number, number, number];
}

export interface CameraShotOutput {
  id: PhaseCShotId;
  position: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
  caption: string;
  desaturate: number;
}

export const SHOT_CAPTIONS: Record<PhaseCShotId, string> = {
  establishing: "A satellite on its orbit. Warnings start to arrive.",
  tracking: "Debris approaches. Each warning updates the risk.",
  freeze: "T-48 h: data frozen. The model decides.",
};

export const PHASE_C_SHOTS: ReadonlyArray<CameraShotSpec> = [
  {
    id: "establishing",
    tStart: 7.0,
    tEnd: 5.0,
    fov: 42,
    caption: SHOT_CAPTIONS.establishing,
  },
  {
    id: "tracking",
    tStart: 5.0,
    tEnd: 2.5,
    fov: 40,
    caption: SHOT_CAPTIONS.tracking,
  },
  {
    id: "freeze",
    tStart: 2.5,
    tEnd: 2.0,
    fov: 36,
    caption: SHOT_CAPTIONS.freeze,
  },
];

const MAX_FREEZE_DESATURATE = 0.45;
const EST_TO_TRK_START = 5.25;
const EST_TO_TRK_SPAN = 0.5;
const TRK_TO_FRZ_START = 2.65;
const TRK_TO_FRZ_SPAN = 0.3;

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function smoothstep01(x: number): number {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
}

/**
 * Resolve discrete Phase C shot ID for any tDays in [2, 7] with exact partition coverage.
 */
export function resolvePhaseCShotId(
  tDays: number,
  freezeHoldActive: boolean
): PhaseCShotId {
  if (freezeHoldActive || tDays <= 2.5) return "freeze";
  if (tDays <= 5.0) return "tracking";
  return "establishing";
}

/**
 * Evaluate Phase C camera framing (position, lookAt, fov, caption, id, desaturate)
 * with smooth boundary easing across shot transitions and optional zero-allocation
 * output buffers for R3F useFrame loops.
 */
export function selectCameraShot(
  tDays: number,
  freezeHoldActive: boolean,
  ctx: CameraShotContext,
  outPos?: [number, number, number],
  outLookAt?: [number, number, number],
  outResult?: CameraShotOutput
): CameraShotOutput {
  const safeT = Number.isFinite(tDays)
    ? Math.max(SCENE_CONFIG.FREEZE_DAYS, Math.min(SCENE_CONFIG.T0_DAYS, tDays))
    : SCENE_CONFIG.T0_DAYS;

  const sx = ctx.satPos[0];
  const sy = ctx.satPos[1];
  const sz = ctx.satPos[2];
  const vx = ctx.satVel[0];
  const vy = ctx.satVel[1];
  const vz = ctx.satVel[2];
  const dx = ctx.debrisPos[0];
  const dy = ctx.debrisPos[1];
  const dz = ctx.debrisPos[2];

  // Radial unit vector eR
  const sMag = Math.hypot(sx, sy, sz);
  const erX = sMag > 1e-6 ? sx / sMag : 1;
  const erY = sMag > 1e-6 ? sy / sMag : 0;
  const erZ = sMag > 1e-6 ? sz / sMag : 0;

  // Orthonormal transverse vector eT (Gram-Schmidt against eR)
  const vDotR = vx * erX + vy * erY + vz * erZ;
  let tx = vx - vDotR * erX;
  let ty = vy - vDotR * erY;
  let tz = vz - vDotR * erZ;
  let tMag = Math.hypot(tx, ty, tz);
  if (tMag <= 1e-6) {
    // Fallback tangent orthogonal to eR
    tx = -erZ;
    ty = 0;
    tz = erX;
    tMag = Math.hypot(tx, ty, tz);
    if (tMag <= 1e-6) {
      tx = 0;
      ty = 0;
      tz = 1;
      tMag = 1;
    }
  }
  const etX = tx / tMag;
  const etY = ty / tMag;
  const etZ = tz / tMag;

  // Orbit normal unit vector eN = eR x eT
  const enX = erY * etZ - erZ * etY;
  const enY = erZ * etX - erX * etZ;
  const enZ = erX * etY - erY * etX;

  // Shot 1: Establishing [7, 5] - wide orbital vista with Earth, orbit ring & satellite
  const estPosX = erX * 18.5 - etX * 12.0 + enX * 11.0;
  const estPosY = erY * 18.5 - etY * 12.0 + enY * 11.0;
  const estPosZ = erZ * 18.5 - etZ * 12.0 + enZ * 11.0;
  const estLookX = erX * 2.0 + etX * 1.5;
  const estLookY = erY * 2.0 + etY * 1.5;
  const estLookZ = erZ * 2.0 + etZ * 1.5;
  const estFov = 42;

  // Shot 2: Tracking [5, 2.5] - behind & above satellite, debris enters forward edge
  const trkPosX = sx - etX * 7.8 + erX * 3.8 + enX * 2.6;
  const trkPosY = sy - etY * 7.8 + erY * 3.8 + enY * 2.6;
  const trkPosZ = sz - etZ * 7.8 + erZ * 3.8 + enZ * 2.6;
  const fwdX = sx + etX * 2.8;
  const fwdY = sy + etY * 2.8;
  const fwdZ = sz + etZ * 2.8;
  const trkLookX = fwdX + (dx - fwdX) * 0.28;
  const trkLookY = fwdY + (dy - fwdY) * 0.28;
  const trkLookZ = fwdZ + (dz - fwdZ) * 0.28;
  const trkFov = 40;

  // Shot 3: Freeze [2.5, 2.0] - side-on framing both satellite and debris
  const midX = (sx + dx) * 0.5;
  const midY = (sy + dy) * 0.5;
  const midZ = (sz + dz) * 0.5;
  const sepX = dx - sx;
  const sepY = dy - sy;
  const sepZ = dz - sz;
  const sepLen = Math.hypot(sepX, sepY, sepZ);

  let sideX = sepY * erZ - sepZ * erY;
  let sideY = sepZ * erX - sepX * erZ;
  let sideZ = sepX * erY - sepY * erX;
  let sideLen = Math.hypot(sideX, sideY, sideZ);
  if (sideLen <= 1e-4) {
    sideX = enX;
    sideY = enY;
    sideZ = enZ;
    sideLen = 1;
  }
  sideX /= sideLen;
  sideY /= sideLen;
  sideZ /= sideLen;

  // Keep camera consistently on the +eN hemisphere to prevent cross-plane flips
  if (sideX * enX + sideY * enY + sideZ * enZ < 0) {
    sideX = -sideX;
    sideY = -sideY;
    sideZ = -sideZ;
  }

  const freezeDist = Math.max(5.5, Math.min(11.0, sepLen * 2.1 + 2.8));
  const frzPosX = midX + freezeDist * (0.92 * sideX + 0.36 * erX);
  const frzPosY = midY + freezeDist * (0.92 * sideY + 0.36 * erY);
  const frzPosZ = midZ + freezeDist * (0.92 * sideZ + 0.36 * erZ);
  const frzLookX = midX;
  const frzLookY = midY;
  const frzLookZ = midZ;
  const frzFov = 36;

  // Non-overlapping smoothstep blends across shot boundaries (5.0 and 2.5)
  const wTrack = smoothstep01((EST_TO_TRK_START - safeT) / EST_TO_TRK_SPAN);
  const wFreeze = freezeHoldActive
    ? 1
    : smoothstep01((TRK_TO_FRZ_START - safeT) / TRK_TO_FRZ_SPAN);

  const pos12X = estPosX + (trkPosX - estPosX) * wTrack;
  const pos12Y = estPosY + (trkPosY - estPosY) * wTrack;
  const pos12Z = estPosZ + (trkPosZ - estPosZ) * wTrack;

  const look12X = estLookX + (trkLookX - estLookX) * wTrack;
  const look12Y = estLookY + (trkLookY - estLookY) * wTrack;
  const look12Z = estLookZ + (trkLookZ - estLookZ) * wTrack;

  const fov12 = estFov + (trkFov - estFov) * wTrack;

  const finalPosX = pos12X + (frzPosX - pos12X) * wFreeze;
  const finalPosY = pos12Y + (frzPosY - pos12Y) * wFreeze;
  const finalPosZ = pos12Z + (frzPosZ - pos12Z) * wFreeze;

  const finalLookX = look12X + (frzLookX - look12X) * wFreeze;
  const finalLookY = look12Y + (frzLookY - look12Y) * wFreeze;
  const finalLookZ = look12Z + (frzLookZ - look12Z) * wFreeze;

  const finalFov = fov12 + (frzFov - fov12) * wFreeze;

  const id = resolvePhaseCShotId(safeT, freezeHoldActive);
  const caption = SHOT_CAPTIONS[id];
  const desaturate = freezeHoldActive
    ? MAX_FREEZE_DESATURATE
    : safeT <= 2.5
      ? MAX_FREEZE_DESATURATE * smoothstep01((2.5 - safeT) / 0.5)
      : 0;

  const pos: [number, number, number] = outPos ?? [0, 0, 0];
  pos[0] = finalPosX;
  pos[1] = finalPosY;
  pos[2] = finalPosZ;

  const look: [number, number, number] = outLookAt ?? [0, 0, 0];
  look[0] = finalLookX;
  look[1] = finalLookY;
  look[2] = finalLookZ;

  if (outResult) {
    outResult.id = id;
    outResult.position = pos;
    outResult.lookAt = look;
    outResult.fov = finalFov;
    outResult.caption = caption;
    outResult.desaturate = desaturate;
    return outResult;
  }

  return {
    id,
    position: pos,
    lookAt: look,
    fov: finalFov,
    caption,
    desaturate,
  };
}
