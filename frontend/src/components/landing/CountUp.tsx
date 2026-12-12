import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "framer-motion";
import { useLiteMode } from "../../context/LiteModeContext";

export interface CountUpProps {
  value: number;
  durationMs?: number;
  className?: string;
}

export function CountUp({ value, durationMs = 650, className }: CountUpProps) {
  const { motionReduced: liteReduced } = useLiteMode();
  const osReduced = useReducedMotion();
  const reducedMotion = liteReduced || Boolean(osReduced);

  const spanRef = useRef<HTMLSpanElement>(null);
  const inView = useInView(spanRef, { once: true, amount: 0.25 });
  const hasAnimatedRef = useRef(false);
  const [display, setDisplay] = useState<number>(reducedMotion ? value : 0);

  useEffect(() => {
    if (reducedMotion) {
      hasAnimatedRef.current = true;
      setDisplay(value);
      return;
    }
    if (!inView || hasAnimatedRef.current) {
      return;
    }

    hasAnimatedRef.current = true;
    const startTime = performance.now();
    let frameId = 0;

    function step(now: number) {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(Math.round(value * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      }
    }

    frameId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [value, durationMs, inView, reducedMotion]);

  return (
    <span ref={spanRef} className={className}>
      {display.toLocaleString("en-US")}
    </span>
  );
}
