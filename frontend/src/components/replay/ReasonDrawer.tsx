import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../../motion";
import { useReplayStore } from "../../replay/useReplayStore";

interface ReasonDrawerProps {
  open: boolean;
  onClose: () => void;
}

function humanizeShapFeature(feature: string, val: number): string {
  const key = feature.toLowerCase();
  if (key.includes("miss_distance_delta")) return "Miss distance narrowed rapidly pre-cutoff";
  if (key.includes("min_miss_distance")) return `Minimum projected separation: ${Math.round(val)} m`;
  if (key.includes("last_miss_distance")) return `Latest miss separation: ${Math.round(val)} m`;
  if (key.includes("cov_shrinkage")) return "Uncertainty bubble contracted sharply";
  if (key.includes("mahalanobis")) return `Covariance overlap separation (${val.toFixed(1)} sigma)`;
  if (key.includes("slope")) return "Pre-cutoff collision risk slope rising";
  if (key.includes("cdm_count")) return `Radar observations before freeze: ${Math.round(val)}`;
  return `${feature.replace(/_/g, " ")} (${val.toFixed(2)})`;
}

export function ReasonDrawer({ open, onClose }: ReasonDrawerProps) {
  const { motionReduced } = useLiteMode();
  const payload = useReplayStore((s) => s.payload);

  if (!payload) return null;

  const drivers = payload.key_drivers.slice(0, 5);
  const maxMag = Math.max(0.05, ...drivers.map((d) => Math.abs(d.shap_value)));

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#05080F]/75 backdrop-blur-sm">
          <motion.aside
            data-testid="replay-reason-drawer"
            initial={motionReduced ? { opacity: 0 } : { opacity: 0, x: 36 }}
            animate={motionReduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={motionReduced ? { opacity: 0 } : { opacity: 0, x: 28 }}
            transition={{ duration: motionReduced ? 0.14 : 0.25, ease: MOTION_EASE_OUT }}
            aria-label="SHAP Risk Drivers"
            className="flex h-full w-full max-w-md flex-col justify-between border-l border-[#1B2A44] bg-[#0C1424] p-6 shadow-2xl"
          >
            <div className="space-y-4 overflow-y-auto pr-1">
              <div className="flex items-start justify-between gap-3 border-b border-[#1B2A44] pb-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#F1F5F9]">
                    Why OrbitGuard Decided This
                  </h3>
                  <p className="mt-0.5 font-mono text-xs text-[#22D3EE]">
                    {payload.event_id} · TreeSHAP Attribution
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close SHAP drivers drawer"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#1B2A44] text-[#CBD5E1] hover:border-[#22D3EE]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-3">
                {drivers.map((driver) => {
                  const pushesBurn = driver.shap_value >= 0;
                  const pct = Math.max(8, Math.round((Math.abs(driver.shap_value) / maxMag) * 100));
                  return (
                    <div
                      key={driver.feature}
                      className="rounded-xl border border-[#1B2A44] bg-[#070D19] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#F1F5F9]">
                          {driver.value === null ? driver.narrative : humanizeShapFeature(driver.feature, driver.value)}
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            pushesBurn ? "text-[#F87171]" : "text-[#2BB3A8]"
                          }`}
                        >
                          {driver.shap_value >= 0 ? "+" : ""}
                          {driver.shap_value.toFixed(2)}
                        </span>
                      </div>

                      <p className="mt-1 text-xs text-[#94A3B8]">{driver.narrative}</p>

                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#0C1424]">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full ${
                            pushesBurn ? "bg-[#E5533D]" : "bg-[#22D3EE]"
                          }`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[#1B2A44] pt-4 text-xs text-[#94A3B8]">
              Features normalized at T-48h (<code className="font-mono text-[#CBD5E1]">time_to_tca &ge; 2.0d</code>). Zero post-cutoff telemetry enters model scoring.
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
