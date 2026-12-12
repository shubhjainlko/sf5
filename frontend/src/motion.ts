import type { Transition, Variants } from "framer-motion";

/**
 * Shared OrbitGuard AI animation timings and Framer Motion variants.
 * Enforces 300-450ms ease-out page transitions, 900ms chart draw,
 * 0.97 press feedback, and automatic degradation under reduced motion / Lite mode.
 */

export const MOTION_EASE_OUT = [0.22, 1, 0.36, 1] as const;

export const MOTION_TIMINGS = {
  pageEnterSec: 0.38,
  pageReducedSec: 0.18,
  microSec: 0.18,
  chartDrawSec: 0.9,
  chipStaggerSec: 0.08,
  pulseDurationSec: 2.2,
  countUpSec: 0.65,
} as const;

export const PAGE_TRANSITION: Transition = {
  duration: MOTION_TIMINGS.pageEnterSec,
  ease: MOTION_EASE_OUT,
};

export const REDUCED_PAGE_TRANSITION: Transition = {
  duration: MOTION_TIMINGS.pageReducedSec,
  ease: "easeOut",
};

export const CHART_DRAW_TRANSITION: Transition = {
  duration: MOTION_TIMINGS.chartDrawSec,
  ease: MOTION_EASE_OUT,
};

export function getPageVariants(reducedMotion: boolean): Variants {
  if (reducedMotion) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: REDUCED_PAGE_TRANSITION },
      exit: { opacity: 0, transition: REDUCED_PAGE_TRANSITION },
    };
  }
  return {
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0, transition: PAGE_TRANSITION },
    exit: { opacity: 0, y: -8, transition: { duration: 0.25, ease: MOTION_EASE_OUT } },
  };
}

export const STAGGER_LIST_VARIANTS: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: MOTION_TIMINGS.chipStaggerSec,
    },
  },
};

export const STAGGER_ITEM_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 8, scale: 0.98 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.32, ease: MOTION_EASE_OUT },
  },
};

export function getPressProps(reducedMotion: boolean) {
  if (reducedMotion) {
    return {};
  }
  return {
    whileHover: { y: -2, transition: { duration: MOTION_TIMINGS.microSec, ease: MOTION_EASE_OUT } },
    whileTap: { scale: 0.97, transition: { duration: 0.1, ease: "easeOut" } },
  } as const;
}

export function getVerdictPulseAnimation(isManoeuvre: boolean, allowAmbient: boolean) {
  if (!isManoeuvre || !allowAmbient) {
    return { scale: 1, opacity: 0.5 };
  }
  return {
    scale: [1, 1.09, 1],
    opacity: [0.65, 0.2, 0.65],
    transition: {
      duration: MOTION_TIMINGS.pulseDurationSec,
      repeat: Infinity,
      ease: "easeInOut" as const,
    },
  };
}
