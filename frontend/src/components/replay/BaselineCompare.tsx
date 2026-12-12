import type { ReplayPayload } from "../../replay/types";

interface BaselineCompareProps {
  payload: ReplayPayload;
}

export function BaselineCompare({ payload }: BaselineCompareProps) {
  const baselineManoeuvre = payload.baseline.decision === "MANOEUVRE";
  const ogManoeuvre = payload.prediction.decision === "MANOEUVRE";
  const actualHighRisk = payload.outcome ? payload.outcome.final_log10 >= -6.0 : null;

  let note = "Agree with OrbitGuard assessment.";
  if (ogManoeuvre && !baselineManoeuvre) {
    note =
      actualHighRisk === true
        ? "Would miss this threat."
        : "Would miss rising pre-48h escalation.";
  } else if (!ogManoeuvre && !baselineManoeuvre) {
    note = "Both conserve thruster propellant.";
  } else if (!ogManoeuvre && baselineManoeuvre) {
    note = "Triggers false-alarm burn.";
  }

  return (
    <div className="rounded-xl border border-[#1B2A44] bg-[#070D19] p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#94A3B8]">
          Baseline (Latest CDM)
        </span>
        <span className="font-mono text-[11px] tabular-nums text-[#CBD5E1]">
          {payload.baseline.last_risk.toFixed(1)} log10
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <span
          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
            baselineManoeuvre
              ? "bg-[#E5533D]/20 text-[#F87171]"
              : "bg-[#1B2A44] text-[#CBD5E1]"
          }`}
        >
          {baselineManoeuvre ? "MANOEUVRE" : "NO MANOEUVRE"}
        </span>
      </div>

      <p
        className={`mt-2 text-xs leading-snug ${
          ogManoeuvre && !baselineManoeuvre ? "text-[#F2A93B]" : "text-[#94A3B8]"
        }`}
      >
        {note}
      </p>
    </div>
  );
}
