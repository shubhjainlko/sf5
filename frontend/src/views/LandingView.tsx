import { useRef } from "react";
import { Link } from "react-router-dom";
import { motion, useScroll, useTransform } from "framer-motion";
import { ArrowRight, Github } from "lucide-react";
import { DESIGN_TOKENS } from "../design-tokens";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps } from "../motion";
import type { EvaluationReportResponse } from "../types/api";
import { LandingNav } from "../components/LandingNav";
import { HeroEarth } from "../components/HeroEarth";
import { ScrollSteps } from "../components/ScrollSteps";
import { StatStrip } from "../components/StatStrip";
import { CtaBand } from "../components/CtaBand";
import { SiteFooter } from "../components/SiteFooter";

interface LandingViewProps {
  evaluation: EvaluationReportResponse | null;
  apiOnline: boolean;
  useMock: boolean;
}

const HEADLINE_LINES = [
  [
    { text: "Predict", accent: false },
    { text: "every", accent: false },
  ],
  [
    { text: "close", accent: true },
    { text: "approach", accent: true },
    { text: "before", accent: false },
  ],
  [
    { text: "it", accent: false },
    { text: "becomes", accent: false },
    { text: "a", accent: false },
    { text: "collision.", accent: true },
  ],
] as const;

export function LandingView({ evaluation, apiOnline, useMock }: LandingViewProps) {
  const { motionReduced } = useLiteMode();
  const pressProps = getPressProps(motionReduced);
  const heroRef = useRef<HTMLElement>(null);

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });

  const textY = useTransform(scrollYProgress, [0, 1], [0, motionReduced ? 0 : -48]);
  const textOpacity = useTransform(scrollYProgress, [0, 0.75], [1, motionReduced ? 1 : 0]);

  return (
    <div className="bg-starfield min-h-screen bg-canvas text-ink">
      <LandingNav />

      <main className="relative">
        <section
          id="product"
          ref={heroRef}
          className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 pb-16 pt-28 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:pb-24 lg:pt-32"
        >
          <motion.div
            style={{ y: textY, opacity: textOpacity }}
            className="relative z-10 space-y-6 lg:col-span-6"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-subtle bg-surface/85 px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-widest text-[#0284C7] dark:text-[#22D3EE]">
              T-48h Conjunction Triage
            </div>

            <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl lg:text-[3.45rem]">
              {HEADLINE_LINES.map((line, lineIndex) => (
                <span key={lineIndex} className="block">
                  {line.map((word, wordIndex) => {
                    const globalIndex = lineIndex * 4 + wordIndex;
                    return (
                      <motion.span
                        key={`${lineIndex}-${word.text}`}
                        initial={motionReduced ? { opacity: 1 } : { opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.42,
                          delay: motionReduced ? 0 : globalIndex * 0.045,
                          ease: MOTION_EASE_OUT,
                        }}
                        className={`mr-3 inline-block ${
                          word.accent
                            ? "animate-gradient-shimmer bg-gradient-to-r from-[#22D3EE] via-[#8B8CF8] to-[#22D3EE] bg-clip-text text-transparent"
                            : "text-ink"
                        }`}
                      >
                        {word.text}
                      </motion.span>
                    );
                  })}
                </span>
              ))}
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-secondary sm:text-base">
              {DESIGN_TOKENS.heroCopy.supportLine}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <motion.div {...pressProps}>
                <Link
                  to="/dashboard"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#0284C7] bg-[#0284C7]/10 px-6 py-2.5 text-sm font-semibold text-ink transition hover:bg-[#0284C7]/20 dark:border-[#22D3EE] dark:bg-[#22D3EE]/12 dark:hover:bg-[#22D3EE]/22 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
                >
                  {DESIGN_TOKENS.heroCopy.primaryCta}
                  <ArrowRight className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
                </Link>
              </motion.div>

              <motion.div {...pressProps}>
                <a
                  href="#docs"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-subtle bg-surface/75 px-5 py-2.5 text-sm font-medium text-secondary transition hover:border-subtle hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
                >
                  <Github className="h-4 w-4" aria-hidden="true" />
                  {DESIGN_TOKENS.heroCopy.secondaryCta}
                </a>
              </motion.div>
            </div>

            <StatStrip variant="hero-slim" evaluation={evaluation} useMock={useMock} />
          </motion.div>

          <div className="lg:col-span-6">
            <HeroEarth scrollProgress={scrollYProgress} />
          </div>
        </section>

        <ScrollSteps />

        <StatStrip variant="cyan-feature" evaluation={evaluation} useMock={useMock} />

        <CtaBand />
      </main>

      <SiteFooter apiOnline={apiOnline} useMock={useMock} />
    </div>
  );
}
