import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
import { getPressProps, getScrollRevealVariants } from "../../motion";

export function CtaBand() {
  const { motionReduced } = useLiteMode();
  const pressProps = getPressProps(motionReduced);

  return (
    <section id="stability" className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
      <motion.div
        variants={getScrollRevealVariants(motionReduced)}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true, amount: 0.25 }}
        className="relative overflow-hidden rounded-3xl border border-subtle bg-surface px-6 py-14 text-center sm:px-12 sm:py-16"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[420px] -translate-x-1/2 rounded-full bg-gradient-to-r from-[#22D3EE]/15 via-[#8B8CF8]/15 to-[#22D3EE]/15 blur-3xl"
        />

        <span className="relative inline-flex items-center gap-2 rounded-full border border-subtle bg-elevated px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-widest text-[#0284C7] dark:text-[#22D3EE]">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Human-in-the-Loop Orbital Triage
        </span>

        <h2 className="relative mx-auto mt-6 max-w-2xl font-display text-3xl font-bold tracking-tight text-ink sm:text-5xl">
          Every burn window demands{" "}
          <span className="bg-gradient-to-r from-[#22D3EE] to-[#8B8CF8] bg-clip-text text-transparent">
            verifiable certainty.
          </span>
        </h2>

        <p className="relative mx-auto mt-4 max-w-xl text-sm text-secondary sm:text-base">
          Inspect live conjunction queues, stress-test borderline recommendations, and audit every decision.
        </p>

        <div className="relative mt-8 flex justify-center">
          <motion.div {...pressProps}>
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-slate-900 px-7 py-3 text-sm font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
            >
              Open Mission Control
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </motion.div>
        </div>
      </motion.div>
    </section>
  );
}
