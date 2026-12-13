import { useState } from "react";
import { HelpCircle, X } from "lucide-react";

interface ConfidenceExplainerProps {
  compact?: boolean;
}

/**
 * Plain-English explainer clarifying P(high risk) vs. composite Confidence and Bayes threshold.
 * Shared consistently across Collision Center, Replay, and Trade-off views.
 */
export function ConfidenceExplainer({ compact = false }: ConfidenceExplainerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="What does P(high risk) vs Confidence mean?"
        className={`inline-flex items-center gap-1 rounded-lg border border-subtle bg-elevated px-2 py-1 text-xs font-medium text-[#0284C7] transition hover:border-accentCyan/60 dark:text-[#22D3EE] focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan ${
          compact ? "min-h-[30px]" : "min-h-[36px]"
        }`}
      >
        <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>What does this mean?</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Probability and Confidence glossary"
          className="glass-overlay absolute right-0 top-[calc(100%+6px)] z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-subtle p-4 text-left text-xs text-ink shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-display text-sm font-bold text-ink">
              P(high risk) vs. Confidence
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close glossary popover"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-secondary hover:bg-elevated hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <dl className="space-y-2.5 leading-relaxed">
            <div>
              <dt className="font-semibold text-[#0284C7] dark:text-[#22D3EE]">
                Calibrated P(high risk)
              </dt>
              <dd className="text-secondary">
                Estimated probability that the final recorded CDM risk will reach or exceed{" "}
                <strong className="font-mono text-ink">-6 log10</strong> (1 in 1,000,000) using only
                T-48h history.
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-[#0F766E] dark:text-[#2BB3A8]">
                Recommendation Confidence
              </dt>
              <dd className="text-secondary">
                Operational certainty of the call (<strong className="text-ink">HIGH / MEDIUM / LOW</strong>):
                combines how far <span className="font-mono text-ink">P</span> sits from the active
                cost trigger (<span className="font-mono text-ink">1 / (1 + R)</span>) with Stability
                Lab probe agreement.
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
