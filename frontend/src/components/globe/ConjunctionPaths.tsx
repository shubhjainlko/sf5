import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { EventSummary } from "../../types/api";
import { classifyEventRisk } from "../../utils/format";

interface ConjunctionPathsProps {
  selectedEvent: EventSummary | null;
  allowAmbientMotion: boolean;
  visible: boolean;
}

function hashEventSeed(eventId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < eventId.length; i += 1) {
    hash ^= eventId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

export function ConjunctionPaths({
  selectedEvent,
  allowAmbientMotion,
  visible,
}: ConjunctionPathsProps) {
  const satMarkerRef = useRef<THREE.Mesh>(null);
  const debMarkerRef = useRef<THREE.Mesh>(null);

  const seed = selectedEvent ? hashEventSeed(selectedEvent.event_id) : 0.42;
  const riskClass = selectedEvent
    ? classifyEventRisk(
        selectedEvent.decision,
        selectedEvent.stability_status,
        selectedEvent.risk_tier
      )
    : "watch";

  const { satCurve, debCurve, satGeometry, debGeometry, tcaPoint, ringRotation } = useMemo(() => {
    const yaw = seed * Math.PI * 2;
    const tilt = 0.35 + (seed - 0.5) * 0.6;
    const altitude = 1.98;

    const rot = new THREE.Euler(tilt * 0.4, yaw * 0.25, tilt * 0.35);

    const makeOrbitPoint = (angle: number, inclination: number, phaseOffset: number) => {
      const r = altitude + 0.08 * Math.sin(angle * 2 + phaseOffset);
      const x = r * Math.cos(angle);
      const y = r * Math.sin(angle) * Math.sin(inclination);
      const z = r * Math.sin(angle) * Math.cos(inclination);
      return new THREE.Vector3(x, y, z).applyEuler(rot);
    };

    const meetAngle = 0.65 + seed * 1.1;
    const satInc = 0.62;
    const debInc = -0.58;

    const satPoints: THREE.Vector3[] = [];
    const debPoints: THREE.Vector3[] = [];
    const samples = 24;
    for (let i = 0; i < samples; i += 1) {
      const offset = (i / (samples - 1) - 0.5) * 2.2;
      satPoints.push(makeOrbitPoint(meetAngle + offset, satInc, 0.4));
      debPoints.push(makeOrbitPoint(meetAngle + offset, debInc, 1.8));
    }

    // Converge middle vertex smoothly toward shared TCA intersection point
    const mid = makeOrbitPoint(meetAngle, 0.05, 0.9);
    const midIdx = Math.floor(samples / 2);
    satPoints[midIdx] = mid.clone();
    debPoints[midIdx] = mid.clone();

    const sCurve = new THREE.CatmullRomCurve3(satPoints);
    const dCurve = new THREE.CatmullRomCurve3(debPoints);

    return {
      satCurve: sCurve,
      debCurve: dCurve,
      satGeometry: new THREE.TubeGeometry(sCurve, 64, 0.015, 8, false),
      debGeometry: new THREE.TubeGeometry(dCurve, 64, 0.015, 8, false),
      tcaPoint: mid,
      ringRotation: [tilt * 0.5, yaw * 0.2, 0.2] as [number, number, number],
    };
  }, [seed]);

  useEffect(() => {
    return () => {
      satGeometry.dispose();
      debGeometry.dispose();
    };
  }, [satGeometry, debGeometry]);

  useFrame((state) => {
    if (!visible) return;
    const phase = allowAmbientMotion ? (state.clock.getElapsedTime() * 0.22) % 1 : 0.38;
    if (satMarkerRef.current) {
      satMarkerRef.current.position.copy(satCurve.getPointAt(phase));
    }
    if (debMarkerRef.current) {
      debMarkerRef.current.position.copy(debCurve.getPointAt(phase));
    }
  });

  if (!visible || !selectedEvent) {
    return null;
  }

  const tcaColor =
    riskClass === "manoeuvre"
      ? "#E5533D"
      : riskClass === "review"
        ? "#F2A93B"
        : "#22D3EE";

  return (
    <group>
      <mesh rotation={ringRotation}>
        <torusGeometry args={[2.02, 0.005, 10, 96]} />
        <meshBasicMaterial color="#22D3EE" transparent opacity={0.22} />
      </mesh>

      <mesh geometry={satGeometry}>
        <meshBasicMaterial color="#22D3EE" transparent opacity={0.9} />
      </mesh>

      <mesh geometry={debGeometry}>
        <meshBasicMaterial color="#E5533D" transparent opacity={0.9} />
      </mesh>

      <mesh ref={satMarkerRef} position={satCurve.getPointAt(0.38)}>
        <sphereGeometry args={[0.048, 16, 16]} />
        <meshBasicMaterial color="#22D3EE" />
      </mesh>

      <mesh ref={debMarkerRef} position={debCurve.getPointAt(0.38)}>
        <sphereGeometry args={[0.044, 16, 16]} />
        <meshBasicMaterial color="#E5533D" />
      </mesh>

      <mesh position={tcaPoint}>
        <sphereGeometry args={[0.072, 20, 20]} />
        <meshBasicMaterial color={tcaColor} />
      </mesh>
    </group>
  );
}
