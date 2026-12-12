import { motion } from "framer-motion";
import { FileCheck2, Radar, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
import { getScrollRevealVariants } from "../../motion";

const STEPS = [
  {
    number: "01",
    title: "Ingest",
    description: "Stream multi-day Conjunction Data Messages into a tamper-checked telemetry log.",
    icon: Radar,
  },
  {
    number: "02",
    title: "Predict",
    description: "Freeze history at T-48h and forecast final risk with calibrated bounds.",
    icon: ShieldAlert,
  },
  {
    number: "03",
    title: "Decide",
    description: "Weigh thruster burn cost against threat probability while probing prediction stability.",
    icon: SlidersHorizontal,
  },
  {
    number: "04",
    title: "Record",
    description: "Approve or override warnings in an immutable mission audit trail.",
    icon: FileCheck2,
  },
] as const;

export function ScrollSteps() {
  const { motionReduced } = useLiteMode();

  return (
    <section id="how-it-works" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
      <div className="mb-10 max-w-2xl">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#0284C7] dark:text-[#22D3EE]">
          How It Works
        </p>
        <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          From warning to decision
        </h2>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((step, index) => {
          const Icon = step.icon;
          return (
            <motion.article
              key={step.number}
              variants={getScrollRevealVariants(motionReduced, index * 0.09)}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.25 }}
              className="group rounded-2xl border border-subtle bg-surface p-6 transition hover:border-accentCyan/50"
            >
              <div className="mb-5 flex items-center justify-between">
                <span className="font-mono text-xs font-semibold tracking-widest text-secondary">
                  {step.number}
                </span>
                <motion.span
                  animate={
                    motionReduced
                      ? undefined
                      : {
                          rotate: [0, 4, 0],
                        }
                  }
                  transition={{
                    duration: 4.5,
                    repeat: Infinity,
                    ease: "easeInOut",
                    delay: index * 0.35,
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-subtle bg-elevated text-[#0284C7] transition group-hover:border-accentCyan/50 dark:text-[#22D3EE]"
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </motion.span>
              </div>
              <h3 className="font-display text-xl font-bold text-ink">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-secondary">{step.description}</p>
            </motion.article>
          );
        })}
      </div>
    </section>
  );
}
