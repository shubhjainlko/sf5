import { Link, useLocation } from "react-router-dom";
import { motion, type MotionValue, type Variants, useReducedMotion, useTransform } from "framer-motion";
import { ArrowRight, PlayCircle } from "lucide-react";
import { useLiteMode } from "../../context/LiteModeContext";
import { HERO_COPY, resolveHeroHeadlineVariant } from "../../content/hero";
import type { EvaluationReportResponse } from "../../types/api";
import { StatStrip } from "./StatStrip";

export interface HeroProps {
  evaluation: EvaluationReportResponse | null;
  scrollProgress?: MotionValue<number>;
}

const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as const;

export function Hero({ evaluation, scrollProgress }: HeroProps) {
  const { search } = useLocation();
  const { motionReduced: liteReduced } = useLiteMode();
  const osReduced = useReducedMotion();
  const reducedMotion = liteReduced || Boolean(osReduced);

  const fallbackScrollY = useTransform(
    () => (scrollProgress ? scrollProgress.get() * (reducedMotion ? 0 : -48) : 0)
  );
  const fallbackOpacity = useTransform(
    () => (scrollProgress && !reducedMotion ? Math.max(0, 1 - scrollProgress.get() / 0.75) : 1)
  );

  const variant = resolveHeroHeadlineVariant(search);

  const parentVariants: Variants = reducedMotion
    ? {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { duration: 0.15, ease: "linear" },
        },
      }
    : {
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.12,
          },
        },
      };

  const badgeVariants: Variants = reducedMotion
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0, y: 16 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.48, ease: EASE_OUT_EXPO },
        },
      };

  const headlineContainerVariants: Variants = reducedMotion
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.12,
          },
        },
      };

  const lineVariants: Variants = reducedMotion
    ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
    : {
        hidden: { opacity: 0, y: 24 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.6, ease: EASE_OUT_EXPO },
        },
      };

  const blockItemVariants = (delaySec: number): Variants =>
    reducedMotion
      ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
      : {
          hidden: { opacity: 0, y: 18 },
          visible: {
            opacity: 1,
            y: 0,
            transition: { duration: 0.55, delay: delaySec, ease: EASE_OUT_EXPO },
          },
        };

  return (
    <motion.div
      style={scrollProgress ? { y: fallbackScrollY, opacity: fallbackOpacity } : undefined}
      variants={parentVariants}
      initial="hidden"
      animate="visible"
      className="relative z-10 flex flex-col items-start"
    >
      {/* Badge */}
      <motion.div
        variants={badgeVariants}
        className="inline-flex items-center gap-2 rounded-full border border-[#1B2A44] bg-surface/85 px-3.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#0284C7] dark:text-[#22D3EE]"
      >
        <span
          className={`h-2 w-2 rounded-full bg-[#0284C7] dark:bg-[#22D3EE] ${
            reducedMotion ? "" : "animate-pulse"
          }`}
          aria-hidden="true"
        />
        <span>{HERO_COPY.badge}</span>
      </motion.div>

      {/* Headline (h1 reserved min-height prevents CLS during font-display: swap) */}
      <motion.h1
        variants={headlineContainerVariants}
        className="mt-[20px] min-h-[3.06em] max-w-[15ch] font-display text-[clamp(2.5rem,5.2vw,4.6rem)] font-bold leading-[1.02] tracking-[-0.02em] text-ink [text-wrap:balance] lg:max-w-none"
      >
        {variant.lines.map((line, idx) => {
          const isGradient = idx === variant.gradientLineIndex;
          return (
            <motion.span
              key={`${variant.id}-${idx}`}
              variants={lineVariants}
              className={
                isGradient
                  ? `block bg-gradient-to-r from-cyan-400 to-violet-400 bg-clip-text text-transparent lg:whitespace-nowrap ${
                      reducedMotion ? "" : "hero-shimmer-once"
                    }`
                  : "block lg:whitespace-nowrap"
              }
            >
              {line}
              {idx < variant.lines.length - 1 ? " " : null}
            </motion.span>
          );
        })}
      </motion.h1>

      {/* Subline */}
      <motion.p
        variants={blockItemVariants(0.24)}
        className="mt-[24px] max-w-[46ch] font-sans text-[18px] leading-[1.5] text-[#475569] dark:text-[#9FB0CC] sm:text-[20px]"
      >
        {HERO_COPY.subline}
      </motion.p>

      {/* Primary & Secondary CTAs */}
      <motion.div
        variants={blockItemVariants(0.24)}
        className="mt-[32px] flex flex-wrap items-center gap-3.5"
      >
        <Link
          to={HERO_COPY.primaryCta.href}
          className="group inline-flex h-12 min-h-[48px] min-w-[44px] items-center gap-2.5 rounded-full border border-[#0284C7] bg-[#0284C7]/10 px-6 text-sm font-semibold text-ink transition hover:bg-[#0284C7]/20 hover:shadow-[0_0_24px_rgba(34,211,238,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B] focus-visible:ring-offset-2 focus-visible:ring-offset-canvas dark:border-[#22D3EE] dark:bg-[#22D3EE]/12 dark:hover:bg-[#22D3EE]/22"
        >
          <span>{HERO_COPY.primaryCta.label}</span>
          <ArrowRight
            className="h-4 w-4 text-[#0284C7] transition-transform duration-200 group-hover:translate-x-1 dark:text-[#22D3EE]"
            aria-hidden="true"
          />
        </Link>

        <Link
          to={HERO_COPY.secondaryCta.href}
          className="inline-flex h-12 min-h-[48px] min-w-[44px] items-center gap-2 rounded-full border border-subtle bg-surface/75 px-5 text-sm font-medium text-secondary transition hover:border-[#22D3EE]/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B] focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
        >
          <PlayCircle className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <span>{HERO_COPY.secondaryCta.label}</span>
        </Link>
      </motion.div>

      {/* Stat Strip */}
      <StatStrip
        heldOutEventCount={evaluation?.test_event_count}
        variants={blockItemVariants(0.24)}
        className="mt-[40px] w-full"
      />
    </motion.div>
  );
}
