import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  DEFAULT_ORBIT_INCLINATION_RAD,
  heroDebrisOrbitPosition,
  orbitPosition,
} from "../replay/orbitMath";
import { SCENE_CONFIG } from "../replay/sceneConfig";
import {
  ALL_SHOT_CAPTIONS,
  ENCOUNTER_FULL_DAYS,
  ENCOUNTER_START_DAYS,
  resolveCameraShotId,
  selectCameraShot,
  selectEncounterCameraShot,
  type CameraShotOutput,
  type EncounterShotOutput,
} from "../replay/shots";
import type { ReplayCDM } from "../replay/types";
import { useReplayStore } from "../replay/useReplayStore";

export interface EncounterFramingState {
  primaryPos: [number, number, number];
  secondaryPos: [number, number, number];
  alteredEndPos: [number, number, number];
  relVelDir: [number, number, number];
}

export interface CameraDirectorProps {
  motionReduced: boolean;
  encounterFramingRef?: React.RefObject<EncounterFramingState>;
}

const SPRING_OMEGA = 7.5;
const MIN_CAMERA_PLANET_RADIUS = SCENE_CONFIG.PLANET_RADIUS + 0.65;

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function smoothstep01(x: number): number {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
}

function isTransientCdmCaption(caption: string): boolean {
  return caption.startsWith("CDM ") && caption.endsWith("Uncertainty shrinks.");
}

function stepCriticalSpringAxis(
  current: number,
  velocity: number,
  target: number,
  omega: number,
  dt: number
): [number, number] {
  const expFactor = Math.exp(-omega * dt);
  const diff = current - target;
  const temp = (velocity + omega * diff) * dt;
  const nextVel = (velocity - omega * temp) * expFactor;
  const nextPos = target + (diff + temp) * expFactor;
  return [nextPos, nextVel];
}

function stepCriticalSpringVec3(
  pos: THREE.Vector3,
  vel: THREE.Vector3,
  target: readonly [number, number, number],
  omega: number,
  dt: number
): void {
  const expFactor = Math.exp(-omega * dt);

  const dx = pos.x - target[0];
  const tx = (vel.x + omega * dx) * dt;
  vel.x = (vel.x - omega * tx) * expFactor;
  pos.x = target[0] + (dx + tx) * expFactor;

  const dy = pos.y - target[1];
  const ty = (vel.y + omega * dy) * dt;
  vel.y = (vel.y - omega * ty) * expFactor;
  pos.y = target[1] + (dy + ty) * expFactor;

  const dz = pos.z - target[2];
  const tz = (vel.z + omega * dz) * dt;
  vel.z = (vel.z - omega * tz) * expFactor;
  pos.z = target[2] + (dz + tz) * expFactor;
}

function resolveLatestCdm(
  cdms: ReadonlyArray<ReplayCDM> | undefined,
  tDays: number
): ReplayCDM | null {
  if (!cdms || cdms.length === 0) return null;
  let latest: ReplayCDM | null = null;
  let bestT = Infinity;
  for (let i = 0; i < cdms.length; i += 1) {
    const item = cdms[i];
    if (!item) continue;
    if (item.time_to_tca >= tDays - 1e-6 && item.time_to_tca < bestT) {
      bestT = item.time_to_tca;
      latest = item;
    }
  }
  return latest;
}

export function CameraDirector({
  motionReduced,
  encounterFramingRef,
}: CameraDirectorProps) {
  const { camera } = useThree();
  const freeOrbit = useReplayStore((s) => s.freeOrbit);
  const tDays = useReplayStore((s) => s.tDays);
  const freezeHoldActive = useReplayStore((s) => s.freezeHoldActive);
  const setShotAndCaption = useReplayStore((s) => s.setShotAndCaption);

  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const motionReducedRef = useRef(motionReduced);
  motionReducedRef.current = motionReduced;

  // Critically damped spring states
  const initializedRef = useRef(false);
  const lastLayoutFreeRef = useRef(freeOrbit);
  const lastFrameFreeRef = useRef(freeOrbit);
  const camPosRef = useRef(new THREE.Vector3());
  const camVelRef = useRef(new THREE.Vector3());
  const lookPosRef = useRef(new THREE.Vector3());
  const lookVelRef = useRef(new THREE.Vector3());
  const fovRef = useRef(42);
  const fovVelRef = useRef(0);
  const rollRef = useRef(0);
  const rollVelRef = useRef(0);

  // Saved manual OrbitControls placement preserved across Auto <-> Free Orbit toggles
  const hasSavedManualRef = useRef(false);
  const freeEntryPosRef = useRef(new THREE.Vector3());
  const savedManualPosRef = useRef(new THREE.Vector3());
  const savedManualTargetRef = useRef(new THREE.Vector3());

  // Zero-allocation scratch buffers for selectCameraShot & selectEncounterCameraShot
  const tmpSatPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpSatVelRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpDebrisPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpOrbitCamPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpOrbitLookAtRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpOrbitShotOutRef = useRef<CameraShotOutput>({
    id: "establishing",
    position: tmpOrbitCamPosRef.current,
    lookAt: tmpOrbitLookAtRef.current,
    fov: 42,
    caption: "",
    desaturate: 0,
  });

  const tmpEncCamPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpEncLookAtRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpEncShotOutRef = useRef<EncounterShotOutput>({
    id: "encounter",
    position: tmpEncCamPosRef.current,
    lookAt: tmpEncLookAtRef.current,
    fov: 38,
    rollRad: 0,
    caption: "",
  });

  const tmpDefaultPrimaryRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpDefaultSecondaryRef = useRef<[number, number, number]>([0.4, 0, 0]);
  const tmpDefaultRelVelRef = useRef<[number, number, number]>([0, 0, 1]);

  const tmpBlendedPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpBlendedLookRef = useRef<[number, number, number]>([0, 0, 0]);

  function evaluateBlendedTarget(days: number, inHold: boolean): {
    pos: [number, number, number];
    look: [number, number, number];
    fov: number;
    rollRad: number;
  } {
    const state = useReplayStore.getState();
    const blend = smoothstep01(
      (ENCOUNTER_START_DAYS - days) / (ENCOUNTER_START_DAYS - ENCOUNTER_FULL_DAYS)
    );

    let orbitOut: CameraShotOutput | null = null;
    if (blend < 0.999) {
      const latestCdm = resolveLatestCdm(state.payload?.cdms, days);
      const orbit = orbitPosition(
        days,
        SCENE_CONFIG.ORBIT_RADIUS,
        DEFAULT_ORBIT_INCLINATION_RAD,
        0,
        tmpSatPosRef.current,
        tmpSatVelRef.current
      );
      const debrisPos = heroDebrisOrbitPosition(
        latestCdm,
        days,
        state.eventId,
        tmpDebrisPosRef.current
      );
      orbitOut = selectCameraShot(
        days,
        inHold,
        {
          satPos: orbit.position,
          satVel: orbit.velocity,
          debrisPos,
        },
        tmpOrbitCamPosRef.current,
        tmpOrbitLookAtRef.current,
        tmpOrbitShotOutRef.current
      );
    }

    let encOut: EncounterShotOutput | null = null;
    if (blend > 0.001) {
      const framing = encounterFramingRef?.current;
      encOut = selectEncounterCameraShot(
        days,
        {
          primaryPos: framing ? framing.primaryPos : tmpDefaultPrimaryRef.current,
          secondaryPos: framing ? framing.secondaryPos : tmpDefaultSecondaryRef.current,
          relVelDir: framing ? framing.relVelDir : tmpDefaultRelVelRef.current,
        },
        tmpEncCamPosRef.current,
        tmpEncLookAtRef.current,
        tmpEncShotOutRef.current
      );
    }

    if (orbitOut && !encOut) {
      return {
        pos: orbitOut.position,
        look: orbitOut.lookAt,
        fov: orbitOut.fov,
        rollRad: 0,
      };
    }

    if (encOut && !orbitOut) {
      return {
        pos: encOut.position,
        look: encOut.lookAt,
        fov: encOut.fov,
        rollRad: encOut.rollRad,
      };
    }

    const oPos = orbitOut ? orbitOut.position : tmpOrbitCamPosRef.current;
    const oLook = orbitOut ? orbitOut.lookAt : tmpOrbitLookAtRef.current;
    const oFov = orbitOut ? orbitOut.fov : 36;
    const ePos = encOut ? encOut.position : tmpEncCamPosRef.current;
    const eLook = encOut ? encOut.lookAt : tmpEncLookAtRef.current;
    const eFov = encOut ? encOut.fov : 38;
    const eRoll = encOut ? encOut.rollRad : 0;

    const bPos = tmpBlendedPosRef.current;
    bPos[0] = oPos[0] + (ePos[0] - oPos[0]) * blend;
    bPos[1] = oPos[1] + (ePos[1] - oPos[1]) * blend;
    bPos[2] = oPos[2] + (ePos[2] - oPos[2]) * blend;

    const bLook = tmpBlendedLookRef.current;
    bLook[0] = oLook[0] + (eLook[0] - oLook[0]) * blend;
    bLook[1] = oLook[1] + (eLook[1] - oLook[1]) * blend;
    bLook[2] = oLook[2] + (eLook[2] - oLook[2]) * blend;

    return {
      pos: bPos,
      look: bLook,
      fov: oFov + (eFov - oFov) * blend,
      rollRad: eRoll * blend,
    };
  }

  // Initialize camera framing synchronously before first rendered frame
  useLayoutEffect(() => {
    if (initializedRef.current) return;
    const initial = evaluateBlendedTarget(tDays, freezeHoldActive);
    camPosRef.current.set(initial.pos[0], initial.pos[1], initial.pos[2]);
    camVelRef.current.set(0, 0, 0);
    lookPosRef.current.set(initial.look[0], initial.look[1], initial.look[2]);
    lookVelRef.current.set(0, 0, 0);
    fovRef.current = initial.fov;
    fovVelRef.current = 0;
    rollRef.current = motionReducedRef.current ? 0 : initial.rollRad;
    rollVelRef.current = 0;

    camera.position.copy(camPosRef.current);
    camera.lookAt(lookPosRef.current);
    if (!motionReducedRef.current && Math.abs(rollRef.current) > 1e-5) {
      camera.rotateZ(rollRef.current);
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = initial.fov;
      camera.updateProjectionMatrix();
    }

    if (controlsRef.current) {
      controlsRef.current.target.copy(lookPosRef.current);
      controlsRef.current.update();
    }
    initializedRef.current = true;
  }, [camera, tDays, freezeHoldActive]);

  function captureFreeOrbitPose(): void {
    const controls = controlsRef.current;
    if (
      hasSavedManualRef.current ||
      camera.position.distanceToSquared(freeEntryPosRef.current) > 1e-6
    ) {
      savedManualPosRef.current.copy(camera.position);
      savedManualTargetRef.current.copy(controls ? controls.target : lookPosRef.current);
      hasSavedManualRef.current = true;
    }

    camPosRef.current.copy(camera.position);
    camVelRef.current.set(0, 0, 0);
    if (controls) {
      lookPosRef.current.copy(controls.target);
      lookVelRef.current.set(0, 0, 0);
    }
    fovVelRef.current = 0;
    rollRef.current = 0;
    rollVelRef.current = 0;
  }

  // Handle seamless transition into and out of Free Orbit while preserving manual camera state across toggles
  useLayoutEffect(() => {
    const wasFree = lastLayoutFreeRef.current;
    lastLayoutFreeRef.current = freeOrbit;

    if (!wasFree && freeOrbit && controlsRef.current) {
      lastFrameFreeRef.current = true;
      const controls = controlsRef.current;
      controls.enableDamping = false;
      controls.update();

      if (hasSavedManualRef.current) {
        camera.position.copy(savedManualPosRef.current);
        controls.target.copy(savedManualTargetRef.current);
        camera.lookAt(savedManualTargetRef.current);
      } else {
        controls.target.copy(lookPosRef.current);
      }
      controls.update();
      controls.enableDamping = !motionReducedRef.current;
      freeEntryPosRef.current.copy(camera.position);
    } else if (wasFree && !freeOrbit && lastFrameFreeRef.current) {
      captureFreeOrbitPose();
      lastFrameFreeRef.current = false;
    }
  }, [freeOrbit, camera]);

  useFrame((_, delta) => {
    const state = useReplayStore.getState();

    // Yield completely to OrbitControls while Free Orbit is active
    if (state.freeOrbit) {
      lastFrameFreeRef.current = true;
      return;
    }

    if (lastFrameFreeRef.current) {
      captureFreeOrbitPose();
      lastFrameFreeRef.current = false;
    }

    const shotId = resolveCameraShotId(state.tDays, state.freezeHoldActive);
    const isSafePassAftermath =
      shotId === "aftermath" &&
      state.payload?.prediction.decision === "NO_MANOEUVRE" &&
      !state.payload.prediction.review_flag;
    const defaultCaption = isSafePassAftermath
      ? "Safe pass. No fuel spent."
      : ALL_SHOT_CAPTIONS[shotId];
    if (
      !state.reviewHoldActive &&
      (state.cameraShot !== shotId ||
        (!isTransientCdmCaption(state.caption) && state.caption !== defaultCaption))
    ) {
      setShotAndCaption(shotId, defaultCaption);
    }

    const target = evaluateBlendedTarget(state.tDays, state.freezeHoldActive);
    const dt = Math.min(0.05, Math.max(0.001, delta));
    const camPos = camPosRef.current;
    const camVel = camVelRef.current;
    const lookPos = lookPosRef.current;
    const lookVel = lookVelRef.current;

    if (motionReducedRef.current) {
      camPos.set(target.pos[0], target.pos[1], target.pos[2]);
      camVel.set(0, 0, 0);
      lookPos.set(target.look[0], target.look[1], target.look[2]);
      lookVel.set(0, 0, 0);
      fovRef.current = target.fov;
      fovVelRef.current = 0;
      rollRef.current = 0;
      rollVelRef.current = 0;
    } else {
      stepCriticalSpringVec3(camPos, camVel, target.pos, SPRING_OMEGA, dt);
      stepCriticalSpringVec3(lookPos, lookVel, target.look, SPRING_OMEGA, dt);
      const [nextFov, nextFovVel] = stepCriticalSpringAxis(
        fovRef.current,
        fovVelRef.current,
        target.fov,
        SPRING_OMEGA,
        dt
      );
      fovRef.current = nextFov;
      fovVelRef.current = nextFovVel;

      const [nextRoll, nextRollVel] = stepCriticalSpringAxis(
        rollRef.current,
        rollVelRef.current,
        target.rollRad,
        SPRING_OMEGA,
        dt
      );
      rollRef.current = nextRoll;
      rollVelRef.current = nextRollVel;
    }

    camera.position.copy(camPos);
    camera.lookAt(lookPos);
    if (!motionReducedRef.current && Math.abs(rollRef.current) > 1e-5) {
      camera.rotateZ(rollRef.current);
    }

    if (
      camera instanceof THREE.PerspectiveCamera &&
      Math.abs(camera.fov - fovRef.current) > 1e-4
    ) {
      camera.fov = fovRef.current;
      camera.updateProjectionMatrix();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enabled={freeOrbit}
      enableDamping={!motionReduced}
      dampingFactor={0.08}
      minDistance={1.8}
      maxDistance={68}
      onChange={() => {
        if (useReplayStore.getState().tDays > ENCOUNTER_FULL_DAYS) {
          const dist = camera.position.length();
          if (dist > 1e-4 && dist < MIN_CAMERA_PLANET_RADIUS) {
            camera.position.multiplyScalar(MIN_CAMERA_PLANET_RADIUS / dist);
          }
        }
      }}
    />
  );
}
