import { motion } from "framer-motion";
import { useLiteMode } from "../../context/LiteModeContext";
import { getScrollRevealVariants } from "../../motion";
import type { EvaluationReportResponse } from "../../types/api";
import { AnimatedNumber } from "../analytics/AnimatedNumber";

interface StatStripProps {
  variant: "hero-slim" | "cyan-feature";
  evaluation: EvaluationReportResponse | null;
  useMock: boolean;
}

export function StatStrip({ variant, evaluation, useMock }: StatStripProps) {
  const { motionReduced } = useLiteMode();

  const orbitGuardModel =
    evaluation?.models.find(
      (m) =>
        m.model.toLowerCase().includes("xgboost") ||
        m.model.toLowerCase().includes("orbitguard")
    ) ?? null;
  const baselineModel =
    evaluation?.models.find((m) => m.model.toLowerCase().includes("persistence")) ?? null;

  if (variant === "hero-slim") {
    const items = [
      { value: "T-48h", label: "Data Firewall" },
      {
        value: evaluation ? `${evaluation.test_event_count.toLocaleString()} events` : "Human Review",
        label: evaluation ? (useMock ? "Illustrative Cohort" : "Held-out Evaluation") : "No Auto-Burns",
      },
      { value: "5 Probes", label: "Stability Matrix" },
      { value: "SHA-256", label: "Audit Trail" },
    ];

    return (
      <div className="grid grid-cols-2 gap-4 border-t border-subtle pt-5 sm:grid-cols-4">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <div className="font-mono text-sm font-semibold text-ink sm:text-base">
              {item.value}
            </div>
            <div className="mt-0.5 font-mono text-[11px] uppercase tracking-wider text-secondary">
              {item.label}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const featureCards =
    evaluation && orbitGuardModel && baselineModel
      ? [
          {
            numeric: Math.round(orbitGuardModel.recall * 100),
            suffix: "%",
            label: "OrbitGuard Recall",
            note: useMock ? "Illustrative" : "Held-out offline test",
          },
          {
            numeric: Math.max(0, baselineModel.fn - orbitGuardModel.fn),
            suffix: "",
            label: "Baseline Misses Avoided",
            note: useMock ? "Illustrative" : `vs Persistence (${baselineModel.fn} missed)`,
          },
          {
            numeric: evaluation.test_event_count,
            suffix: "",
            label: "Test Conjunctions",
            note: useMock ? "Illustrative" : "Frozen before T-48h",
          },
          {
            numeric: evaluation.bootstrap_resamples,
            suffix: "",
            label: "Bootstrap Resamples",
            note: useMock ? "Illustrative" : "95% confidence bounds",
          },
        ]
      : [
          {
            staticValue: "T-48h",
            label: "Strict Temporal Cutoff",
            note: "Pre-burn horizon enforced",
          },
          {
            staticValue: "5 / 5",
            label: "Stability Perturbations",
            note: "Fragile calls flagged",
          },
          {
            staticValue: "1 : R",
            label: "Bayes Decision Boundary",
            note: "Burn cost vs asset risk",
          },
          {
            staticValue: "SHA-256",
            label: "Audit Provenance",
            note: "Human approves every action",
          },
        ];

  return (
    <section className="border-y border-subtle bg-surface/65 py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {featureCards.map((card, index) => (
            <motion.div
              key={card.label}
              variants={getScrollRevealVariants(motionReduced, index * 0.08)}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.3 }}
              className="flex flex-col"
            >
              <div className="font-display text-4xl font-bold tracking-tight text-[#0284C7] dark:text-[#22D3EE] sm:text-5xl">
                {"numeric" in card ? (
                  <>
                    <AnimatedNumber value={card.numeric} />
                    <span>{card.suffix}</span>
                  </>
                ) : (
                  card.staticValue
                )}
              </div>
              <div className="mt-2 font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                {card.label}
              </div>
              <div className="mt-1 text-xs text-secondary">{card.note}</div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
