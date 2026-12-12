import { useEffect, useState } from "react";
import { deriveStageFromTime } from "../../replay/geometry";
import { ENCOUNTER_START_DAYS } from "../../replay/shots";
import { useReplayStore } from "../../replay/useReplayStore";

interface CaptionBarProps {
  largeType?: boolean;
}

export function CaptionBar({ largeType = false }: CaptionBarProps) {
  const payload = useReplayStore((s) => s.payload);
  const tDays = useReplayStore((s) => s.tDays);
  const burnApproved = useReplayStore((s) => s.burnApproved);
  const captionOverride = useReplayStore((s) => s.captionOverride);
  const storeCaption = useReplayStore((s) => s.caption);
  const cdmIndex = useReplayStore((s) => s.cdmIndex);
  const cdmPulseAt = useReplayStore((s) => s.cdmPulseAt);
  const reviewHoldActive = useReplayStore((s) => s.reviewHoldActive);

  const [transientCdmCaption, setTransientCdmCaption] = useState<string | null>(null);

  useEffect(() => {
    if (
      cdmPulseAt === null ||
      cdmIndex < 0 ||
      tDays > ENCOUNTER_START_DAYS ||
      reviewHoldActive
    ) {
      setTransientCdmCaption(null);
      return;
    }

    setTransientCdmCaption(`CDM ${cdmIndex + 1} received. Uncertainty shrinks.`);
    const timer = window.setTimeout(() => {
      setTransientCdmCaption(null);
    }, 1600);

    return () => {
      window.clearTimeout(timer);
    };
  }, [cdmPulseAt, cdmIndex, reviewHoldActive]);

  useEffect(() => {
    if (tDays > ENCOUNTER_START_DAYS || reviewHoldActive) {
      setTransientCdmCaption(null);
    }
  }, [tDays, reviewHoldActive]);

  const isSafePassAftermath =
    tDays <= 0 &&
    payload?.prediction.decision === "NO_MANOEUVRE" &&
    !payload.prediction.review_flag;

  let caption = "Telemetry streams as approach updates arrive.";
  if (captionOverride) {
    caption = captionOverride;
  } else if (reviewHoldActive && storeCaption) {
    caption = storeCaption;
  } else if (isSafePassAftermath) {
    caption = "Safe pass. No fuel spent.";
  } else if (transientCdmCaption) {
    caption = transientCdmCaption;
  } else if (storeCaption) {
    caption = storeCaption;
  } else if (payload) {
    const stage = deriveStageFromTime(tDays, payload.cutoff_days);
    const isFragile = payload.prediction.review_flag;
    const isManoeuvre = payload.prediction.decision === "MANOEUVRE" && (!isFragile || burnApproved);

    if (stage === "track") {
      caption = "Warnings arrive. Covariance uncertainty ellipsoids shrink.";
    } else if (stage === "freeze") {
      caption = isFragile
        ? "T-48h: data frozen. Stability drops to 1/5."
        : payload.prediction.decision === "MANOEUVRE"
          ? "T-48h: data frozen. OrbitGuard detects rising threat."
          : "T-48h: data frozen. Both confirm nominal pass.";
    } else if (stage === "decide") {
      caption = isFragile && !burnApproved
        ? "Human review raised. Burn requires operator verification."
        : isManoeuvre
          ? "Operator approves manoeuvre. Thrusters shift orbital ring."
          : "No manoeuvre required. Onboard propellant preserved.";
    } else {
      caption = isManoeuvre
        ? "Burn clears debris safely. Without action: collision."
        : isFragile && !burnApproved
          ? "Uncertain call escalated cleanly to human oversight."
          : "Closest approach clears safely. Fuel conserved.";
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="replay-caption-bar"
      className="glass-overlay mx-auto rounded-full border border-[#1B2A44] px-5 py-2.5 text-center shadow-2xl"
    >
      <p
        className={`font-display font-medium text-[#F1F5F9] ${
          largeType ? "text-lg sm:text-xl" : "text-sm sm:text-base"
        }`}
      >
        {caption}
      </p>
    </div>
  );
}
