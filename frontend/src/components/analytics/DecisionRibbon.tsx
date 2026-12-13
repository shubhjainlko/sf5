import { useEffect, useState } from "react";
import { Clock, ShieldCheck } from "lucide-react";
import { fetchEventLeadTime } from "../../api/client";
import { useBackendHealthQuery } from "../../api/queries";
import { useLiteMode } from "../../context/LiteModeContext";
import type { EventLeadTimeResponse } from "../../types/api";

export interface DecisionRibbonProps {
  eventId: string;
  apiOnline?: boolean;
  isMockMode?: boolean;
  /** Optional replay playhead (days remaining to TCA). Sweeps ribbon highlight from T-6 down to T-2. */
  activeDaysToTca?: number | null;
}

export function DecisionRibbon({
  eventId,
  apiOnline = true,
  isMockMode = false,
  activeDaysToTca = null,
}: DecisionRibbonProps) {
  const { motionReduced } = useLiteMode();
  const health = useBackendHealthQuery();
  const canLoad = apiOnline && health.isSuccess && health.data.leadtime_available !== false && !isMockMode;
  const [data, setData] = useState<EventLeadTimeResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!eventId || !canLoad) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchEventLeadTime(eventId)
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, canLoad]);

  if (!canLoad || (!loading && !data)) {
    return null;
  }

  return (
    <section
      aria-label="Decision lead-time ribbon"
      data-testid="decision-ribbon"
      className="rounded-2xl border border-subtle bg-surface px-4 py-3 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-ink">
            Decision Evolution Ribbon (T-6d → T-2d)
          </h3>
        </div>

        {data && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              data-testid="ribbon-earliest-stable"
              className="inline-flex items-center gap-1 rounded-full border border-[#0284C7]/40 bg-[#0284C7]/10 px-2.5 py-0.5 font-mono font-semibold text-[#0284C7] dark:border-[#22D3EE]/40 dark:bg-[#22D3EE]/10 dark:text-[#22D3EE]"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Earliest stable:{" "}
                {data.earliest_stable !== null ? `T-${data.earliest_stable}d` : "n/a"}
              </span>
            </span>
            <span className="rounded-full border border-subtle bg-elevated px-2.5 py-0.5 font-mono text-secondary tabular-nums">
              Flips: {data.flips}
            </span>
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="mt-2.5 grid grid-cols-5 gap-2">
          {[6, 5, 4, 3, 2].map((c) => (
            <div
              key={c}
              className="h-14 animate-pulse rounded-xl border border-subtle bg-elevated/60"
            />
          ))}
        </div>
      ) : data ? (
        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {data.cutoffs.map((pt) => {
            const isReached =
              activeDaysToTca === null || pt.c >= activeDaysToTca - 0.05;
            const isCurrentActive =
              activeDaysToTca !== null &&
              Math.abs(pt.c - Math.max(2, Math.min(6, Math.round(activeDaysToTca)))) <= 0.55;

            let badgeTone =
              "border-subtle bg-elevated/55 text-secondary";
            let label = "n/a";
            if (pt.available && pt.decision === "MANOEUVRE") {
              badgeTone =
                "border-[#B91C1C]/45 bg-[#B91C1C]/12 text-[#B91C1C] dark:border-[#E5533D]/55 dark:bg-[#E5533D]/15 dark:text-[#FCA5A5]";
              label = "MANOEUVRE";
            } else if (pt.available && pt.decision === "NO_MANOEUVRE") {
              badgeTone =
                "border-[#0F766E]/45 bg-[#0F766E]/10 text-[#0F766E] dark:border-[#2BB3A8]/50 dark:bg-[#2BB3A8]/12 dark:text-[#5EEAD4]";
              label = "NO MANOEUVRE";
            }

            return (
              <div
                key={pt.c}
                data-testid={`ribbon-chip-T-${pt.c}d`}
                className={`rounded-xl border px-3 py-2 ${badgeTone} ${
                  motionReduced ? "" : "transition-all duration-300"
                } ${isReached ? "opacity-100" : "opacity-40"} ${
                  isCurrentActive
                    ? "ring-2 ring-[#0284C7] dark:ring-[#22D3EE]"
                    : ""
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-semibold">
                  <span>T-{pt.c}d</span>
                  {pt.p_high !== null && (
                    <span className="tabular-nums opacity-85">
                      {(pt.p_high * 100).toFixed(0)}%
                    </span>
                  )}
                </div>
                <div className="mt-1 truncate font-mono text-[11px] font-bold tracking-tight">
                  {label}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
