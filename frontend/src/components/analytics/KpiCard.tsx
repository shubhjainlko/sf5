import type { LucideIcon } from "lucide-react";
import { AnimatedNumber } from "./AnimatedNumber";

interface KpiCardProps {
  label: string;
  value: number | string;
  subtext: string;
  icon: LucideIcon;
  accent?: "cyan" | "red" | "amber" | "teal";
}

export function KpiCard({
  label,
  value,
  subtext,
  icon: Icon,
  accent = "cyan",
}: KpiCardProps) {
  const accentText =
    accent === "red"
      ? "text-[#B91C1C] dark:text-[#F87171]"
      : accent === "amber"
        ? "text-[#B45309] dark:text-[#F2A93B]"
        : accent === "teal"
          ? "text-[#0F766E] dark:text-[#2BB3A8]"
          : "text-[#0284C7] dark:text-[#22D3EE]";

  return (
    <article className="rounded-2xl border border-subtle bg-surface p-5 transition hover:border-accentCyan/40">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-widest text-secondary">
          {label}
        </span>
        <Icon className={`h-4 w-4 ${accentText}`} aria-hidden="true" />
      </div>
      <div className={`mt-3 font-display text-3xl font-bold tabular-nums tracking-tight ${accentText}`}>
        {typeof value === "number" ? <AnimatedNumber value={value} /> : value}
      </div>
      <p className="mt-1.5 text-xs text-secondary">{subtext}</p>
    </article>
  );
}
