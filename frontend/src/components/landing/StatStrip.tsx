import { motion, type Variants } from "framer-motion";
import { buildHeroStats } from "../../content/hero";
import { CountUp } from "./CountUp";

export interface HeroStatStripProps {
  heldOutEventCount: number | null | undefined;
  variants?: Variants;
  className?: string;
}

export function StatStrip({
  heldOutEventCount,
  variants,
  className = "",
}: HeroStatStripProps) {
  const stats = buildHeroStats(heldOutEventCount);
  const colsClass = stats.length >= 4 ? "sm:grid-cols-4" : "sm:grid-cols-3";

  return (
    <motion.div
      variants={variants}
      data-testid="hero-stat-strip"
      className={`grid grid-cols-2 gap-x-5 gap-y-4 border-t border-[#1B2A44] pt-6 ${colsClass} ${className}`}
    >
      {stats.map((item) => (
        <div key={item.id} data-testid={`hero-stat-${item.id}`} className="min-w-0">
          <div className="font-mono text-[20px] font-semibold leading-tight tracking-tight text-ink tabular-nums">
            {item.numericValue !== undefined ? (
              <CountUp value={item.numericValue} />
            ) : (
              item.value
            )}
          </div>
          <div className="mt-1 font-mono text-[11px] uppercase tracking-wider text-secondary">
            {item.label}
          </div>
        </div>
      ))}
    </motion.div>
  );
}
