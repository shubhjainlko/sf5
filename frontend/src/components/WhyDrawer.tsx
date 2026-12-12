import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useState } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT } from "../motion";
import type { FeatureDriver } from "../types/api";

interface WhyDrawerProps {
  open: boolean;
  eventId: string;
  drivers: FeatureDriver[];
  showingIllustrative?: boolean;
  onClose: () => void;
  onOpenStability: () => void;
}

function toPlainEnglishDriver(featureName: string): string {
  const key = featureName.toLowerCase();
  if (key === "last_miss_distance") return "Latest miss distance";
  if (key === "min_miss_distance") return "Closest miss distance";
  if (key === "miss_distance_delta") return "Miss distance narrowing";
  if (key === "risk_delta") return "Recent risk change";
  if (key.includes("slope")) return "Risk trend rising";
  if (key.includes("mahalanobis")) return "Uncertainty bubble overlap";
  if (key === "last_max_risk_estimate") return "Worst-case risk estimate";
  if (key.includes("max_risk")) return "Peak observed risk";
  if (key === "last_risk") return "Latest CDM risk";
  if (key.includes("cdm_count")) return "Radar update count";
  return featureName.replace(/_/g, " ");
}

export function WhyDrawer({
  open,
  eventId,
  drivers,
  showingIllustrative = false,
  onClose,
  onOpenStability,
}: WhyDrawerProps) {
  const { motionReduced } = useLiteMode();
  const [showTechnical, setShowTechnical] = useState(false);

  const visibleDrivers = drivers.slice(0, 5);
  const maxMagnitude = Math.max(
    0.05,
    ...visibleDrivers.map((d) => Math.abs(d.shap_value))
  );

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#070C16]/75 backdrop-blur-sm">
          <motion.aside
            data-testid="why-drawer"
            initial={motionReduced ? { opacity: 0 } : { opacity: 0, x: 36 }}
            animate={motionReduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={motionReduced ? { opacity: 0 } : { opacity: 0, x: 28 }}
            transition={{ duration: motionReduced ? 0.14 : 0.28, ease: MOTION_EASE_OUT }}
            aria-label="Why OrbitGuard made this recommendation"
            className="flex h-full w-full max-w-md flex-col justify-between border-l border-[#243554] bg-[#111A2D] p-6 shadow-2xl"
          >
            <div className="space-y-4 overflow-y-auto pr-1">
              <div className="flex items-start justify-between gap-3 border-b border-[#243554] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-lg font-bold text-[#F1F5F9]">
                      Why This Decision
                    </h3>
                    {showingIllustrative && (
                      <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2 py-0.5 text-xs font-semibold text-[#F2A93B]">
                        Illustrative
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-[#5CC2F2]">{eventId}</p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close explanation drawer"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#243554] text-[#CBD5E1] hover:border-[#5CC2F2] hover:text-[#F1F5F9]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-3">
                {visibleDrivers.map((driver) => {
                  const pushesManoeuvre = driver.shap_value >= 0;
                  const widthPct = Math.round(
                    (Math.abs(driver.shap_value) / maxMagnitude) * 100
                  );
                  return (
                    <div
                      key={driver.feature}
                      className="rounded-xl border border-[#243554] bg-[#0B1324] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#F1F5F9]">
                          {toPlainEnglishDriver(driver.feature)}
                        </span>
                        <span
                          className={`font-mono text-xs font-semibold ${
                            pushesManoeuvre ? "text-[#F27D6D]" : "text-[#2BB3A8]"
                          }`}
                        >
                          {pushesManoeuvre ? "Raises risk" : "Lowers risk"}
                        </span>
                      </div>

                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#18243D]">
                        <div
                          style={{ width: `${Math.max(8, widthPct)}%` }}
                          className={`h-full rounded-full ${
                            pushesManoeuvre ? "bg-[#C8412D]" : "bg-[#2BB3A8]"
                          }`}
                        />
                      </div>

                      {showTechnical && (
                        <div className="mt-2 flex items-center justify-between font-mono text-xs text-[#94A3B8]">
                          <span>{driver.feature}</span>
                          <span>
                            SHAP {driver.shap_value >= 0 ? "+" : ""}
                            {driver.shap_value.toFixed(3)} · z {driver.z_score.toFixed(2)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowTechnical((prev) => !prev)}
                className="inline-flex min-h-[44px] w-full items-center justify-between rounded-xl border border-[#243554] bg-[#0B1324]/70 px-3.5 py-2 text-xs font-semibold text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <span>Technical SHAP values</span>
                {showTechnical ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="border-t border-[#243554] pt-4">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenStability();
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#5CC2F2]/50 bg-[#18243D] px-4 py-2 text-sm font-semibold text-[#5CC2F2] hover:bg-[#5CC2F2]/15"
              >
                Inspect Stability Lab
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
