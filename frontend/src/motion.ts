import type { Transition, Variants } from "framer-motion";

export const MOTION_EASE_OUT = [0.22, 1, 0.36, 1] as const;

export const MOTION_TIMINGS = {
  pageEnterSec: 0.35,
  pageReducedSec: 0.16,
  microSec: 0.16,
  chartDrawSec: 0.9,
  chipStaggerSec: 0.08,
  pulseDurationSec: 2.2,
  countUpSec: 0.65,
} as const;

export const SIDEBAR_SPRING: Transition = {
  type: "spring",
  stiffness: 280,
  damping: 28,
};

export const PAGE_TRANSITION: Transition = {
  duration: MOTION_TIMINGS.pageEnterSec,
  ease: MOTION_EASE_OUT,
};

export function getPressProps(reducedMotion: boolean) {
  if (reducedMotion) {
    return {};
  }
  return {
    whileHover: { y: -1, transition: { duration: MOTION_TIMINGS.microSec, ease: MOTION_EASE_OUT } },
    whileTap: { scale: 0.97, transition: { duration: 0.1, ease: "easeOut" } },
  } as const;
}

export function getVerdictPulseAnimation(isManoeuvre: boolean, allowAmbient: boolean) {
  if (!isManoeuvre || !allowAmbient) {
    return { scale: 1, opacity: 0.55 };
  }
  return {
    scale: [1, 1.1, 1],
    opacity: [0.7, 0.22, 0.7],
    transition: {
      duration: MOTION_TIMINGS.pulseDurationSec,
      repeat: Infinity,
      ease: "easeInOut" as const,
    },
  };
}

export function getScrollRevealVariants(reducedMotion: boolean, delaySec = 0): Variants {
  if (reducedMotion) {
    return {
      hidden: { opacity: 0 },
      visible: { opacity: 1, transition: { duration: 0.15 } },
    };
  }
  return {
    hidden: { opacity: 0, y: 16 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.45, delay: delaySec, ease: MOTION_EASE_OUT },
    },
  };
}
