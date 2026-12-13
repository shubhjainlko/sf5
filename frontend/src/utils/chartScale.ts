export interface AdaptiveAxisScale {
  min: number;
  max: number;
  ticks: number[];
}

const NICE_FRACTIONS = [1, 1.5, 2, 2.5, 3, 4, 5, 8, 10] as const;

function niceCeilStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) {
    return 0.01;
  }
  const exponent = Math.floor(Math.log10(rawStep));
  const pow10 = Math.pow(10, exponent);
  const fraction = rawStep / pow10;
  const picked = NICE_FRACTIONS.find((candidate) => candidate >= fraction) ?? 10;
  return picked * pow10;
}

/**
 * Compute adaptive zero-anchored rate bounds and cleanly spaced ticks in [0, 1]
 * so low burn/missed-threat curves never collapse into a blank corner.
 */
export function computeAdaptiveRateScale(
  values: ReadonlyArray<number>,
  options?: {
    minUpper?: number;
    maxUpper?: number;
    tickCount?: number;
    headroom?: number;
  }
): AdaptiveAxisScale {
  const minUpper = options?.minUpper ?? 0.04;
  const maxUpper = options?.maxUpper ?? 1.0;
  const targetIntervals = Math.max(3, (options?.tickCount ?? 5) - 1);
  const headroom = options?.headroom ?? 1.15;

  const finiteMax = values.reduce((acc, v) => {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      return Math.max(acc, v);
    }
    return acc;
  }, 0);

  const desiredTop = Math.min(maxUpper, Math.max(minUpper, finiteMax * headroom));
  const step = niceCeilStep(desiredTop / targetIntervals);
  const top = Math.min(maxUpper, Math.max(step, Math.ceil(desiredTop / step) * step));

  const ticks: number[] = [];
  const count = Math.round(top / step);
  for (let i = 0; i <= count; i += 1) {
    const val = Number((i * step).toFixed(6));
    if (val <= maxUpper + 1e-6) {
      ticks.push(Math.min(maxUpper, val));
    }
  }
  if (ticks.length < 2) {
    return { min: 0, max: desiredTop, ticks: [0, desiredTop] };
  }
  const last = ticks[ticks.length - 1] ?? top;
  return { min: 0, max: last, ticks };
}

export function formatRatePercentLabel(rate: number): string {
  const pct = rate * 100;
  if (pct === 0) return "0%";
  if (pct < 1) return `${pct.toFixed(1)}%`;
  if (Math.abs(pct - Math.round(pct)) < 0.05) {
    return `${Math.round(pct)}%`;
  }
  return `${pct.toFixed(1)}%`;
}
