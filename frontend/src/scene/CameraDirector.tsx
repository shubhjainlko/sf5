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
import { selectCameraShot, type CameraShotOutput } from "../replay/shots";
import type { ReplayCDM } from "../replay/types";
import { useReplayStore } from "../replay/useReplayStore";

export interface CameraDirectorProps {
  motionReduced: boolean;
}

const SPRING_OMEGA = 7.5;
const MIN_CAMERA_PLANET_RADIUS = SCENE_CONFIG.PLANET_RADIUS + 0.65;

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

export function CameraDirector({ motionReduced }: CameraDirectorProps) {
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

  // Saved manual OrbitControls placement preserved across Auto <-> Free Orbit toggles
  const hasSavedManualRef = useRef(false);
  const freeEntryPosRef = useRef(new THREE.Vector3());
  const savedManualPosRef = useRef(new THREE.Vector3());
  const savedManualTargetRef = useRef(new THREE.Vector3());

  // Zero-allocation scratch buffers for selectCameraShot & orbitMath
  const tmpSatPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpSatVelRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpDebrisPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpCamPosRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpLookAtRef = useRef<[number, number, number]>([0, 0, 0]);
  const tmpShotOutRef = useRef<CameraShotOutput>({
    id: "establishing",
    position: tmpCamPosRef.current,
    lookAt: tmpLookAtRef.current,
    fov: 42,
    caption: "",
    desaturate: 0,
  });

  function evaluateShot(
    days: number,
    inHold: boolean
  ): CameraShotOutput {
    const state = useReplayStore.getState();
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

    return selectCameraShot(
      days,
      inHold,
      {
        satPos: orbit.position,
        satVel: orbit.velocity,
        debrisPos,
      },
      tmpCamPosRef.current,
      tmpLookAtRef.current,
      tmpShotOutRef.current
    );
  }

  // Initialize camera framing synchronously before first rendered frame
  useLayoutEffect(() => {
    if (initializedRef.current) return;
    const initial = evaluateShot(tDays, freezeHoldActive);
    camPosRef.current.set(
      initial.position[0],
      initial.position[1],
      initial.position[2]
    );
    camVelRef.current.set(0, 0, 0);
    lookPosRef.current.set(
      initial.lookAt[0],
      initial.lookAt[1],
      initial.lookAt[2]
    );
    lookVelRef.current.set(0, 0, 0);
    fovRef.current = initial.fov;
    fovVelRef.current = 0;

    camera.position.copy(camPosRef.current);
    camera.lookAt(lookPosRef.current);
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
  }

  // Handle seamless transition into and out of Free Orbit while preserving manual camera state across toggles
  useLayoutEffect(() => {
    const wasFree = lastLayoutFreeRef.current;
    lastLayoutFreeRef.current = freeOrbit;

    if (!wasFree && freeOrbit && controlsRef.current) {
      lastFrameFreeRef.current = true;
      const controls = controlsRef.current;
      // Flush any residual damping momentum before restoring saved manual pose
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

    const shot = evaluateShot(state.tDays, state.freezeHoldActive);

    // Write cameraShot & caption to store ONLY when changed
    if (state.cameraShot !== shot.id || state.caption !== shot.caption) {
      setShotAndCaption(shot.id, shot.caption);
    }

    const dt = Math.min(0.05, Math.max(0.001, delta));
    const camPos = camPosRef.current;
    const camVel = camVelRef.current;
    const lookPos = lookPosRef.current;
    const lookVel = lookVelRef.current;

    if (motionReducedRef.current) {
      camPos.set(shot.position[0], shot.position[1], shot.position[2]);
      camVel.set(0, 0, 0);
      lookPos.set(shot.lookAt[0], shot.lookAt[1], shot.lookAt[2]);
      lookVel.set(0, 0, 0);
      fovRef.current = shot.fov;
      fovVelRef.current = 0;
    } else {
      stepCriticalSpringVec3(camPos, camVel, shot.position, SPRING_OMEGA, dt);
      stepCriticalSpringVec3(lookPos, lookVel, shot.lookAt, SPRING_OMEGA, dt);
      const [nextFov, nextFovVel] = stepCriticalSpringAxis(
        fovRef.current,
        fovVelRef.current,
        shot.fov,
        SPRING_OMEGA,
        dt
      );
      fovRef.current = nextFov;
      fovVelRef.current = nextFovVel;
    }

    camera.position.copy(camPos);
    camera.lookAt(lookPos);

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
      minDistance={2.5}
      maxDistance={68}
      onChange={() => {
        const dist = camera.position.length();
        if (dist > 1e-4 && dist < MIN_CAMERA_PLANET_RADIUS) {
          camera.position.multiplyScalar(MIN_CAMERA_PLANET_RADIUS / dist);
        }
      }}
    />
  );
}
