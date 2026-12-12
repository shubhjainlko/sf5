import { deriveStageFromTime } from "../../replay/geometry";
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

  let caption = "Telemetry streams as approach updates arrive.";
  if (captionOverride) {
    caption = captionOverride;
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
