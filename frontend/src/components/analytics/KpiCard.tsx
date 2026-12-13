import { ArrowUpRight, type LucideIcon } from "lucide-react";
import { AnimatedNumber } from "./AnimatedNumber";

interface KpiCardProps {
  label: string;
  value: number | string;
  subtext: string;
  icon: LucideIcon;
  accent?: "cyan" | "red" | "amber" | "teal";
  onClick?: () => void;
  actionLabel?: string;
}

export function KpiCard({
  label,
  value,
  subtext,
  icon: Icon,
  accent = "cyan",
  onClick,
  actionLabel,
}: KpiCardProps) {
  const accentText =
    accent === "red"
      ? "text-[#B91C1C] dark:text-[#F87171]"
      : accent === "amber"
        ? "text-[#B45309] dark:text-[#F2A93B]"
        : accent === "teal"
          ? "text-[#0F766E] dark:text-[#2BB3A8]"
          : "text-[#0284C7] dark:text-[#22D3EE]";

  const content = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
          {label}
        </span>
        <Icon className={`h-4 w-4 shrink-0 ${accentText}`} aria-hidden="true" />
      </div>
      <div className={`mt-3 font-display text-3xl font-bold tabular-nums tracking-tight ${accentText}`}>
        {typeof value === "number" ? <AnimatedNumber value={value} /> : value}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-xs text-secondary">{subtext}</p>
        {onClick && actionLabel && (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-[#0284C7] dark:text-[#22D3EE]">
            <span>{actionLabel}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full rounded-2xl border border-subtle bg-surface p-5 text-left transition hover:border-accentCyan/55 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
      >
        {content}
      </button>
    );
  }

  return (
    <article className="rounded-2xl border border-subtle bg-surface p-5 transition hover:border-accentCyan/40">
      {content}
    </article>
  );
}

