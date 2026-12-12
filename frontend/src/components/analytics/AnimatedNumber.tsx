import { useEffect, useRef, useState } from "react";
import { useLiteMode } from "../../context/LiteModeContext";
import { MOTION_TIMINGS } from "../../motion";

interface AnimatedNumberProps {
  value: number;
  className?: string;
}

export function AnimatedNumber({ value, className }: AnimatedNumberProps) {
  const { motionReduced } = useLiteMode();
  const [display, setDisplay] = useState<number>(value);
  const prevValueRef = useRef<number>(0);

  useEffect(() => {
    if (motionReduced) {
      prevValueRef.current = value;
      setDisplay(value);
      return;
    }

    const startValue = prevValueRef.current;
    const endValue = value;
    prevValueRef.current = value;
    const durationMs = MOTION_TIMINGS.countUpSec * 1000;
    const startTime = performance.now();
    let frameId = 0;

    function tick(now: number) {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(Math.round(startValue + (endValue - startValue) * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    frameId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [value, motionReduced]);

  return <span className={className}>{display.toLocaleString()}</span>;
}
