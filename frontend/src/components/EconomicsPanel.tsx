import { SlidersHorizontal } from "lucide-react";

interface EconomicsPanelProps {
  activeCostRatio: number;
  defaultCostRatio: number;
  activeThreshold: number;
  onCostRatioChange: (next: number) => void;
}

export function EconomicsPanel({
  activeCostRatio,
  defaultCostRatio,
  activeThreshold,
  onCostRatioChange,
}: EconomicsPanelProps) {
  return (
    <div className="rounded-xl border border-subtle bg-surface px-4 py-2.5 shadow-sm dark:shadow-none">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[#0369A1] dark:text-[#38BDF8]" />
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
            Cost-Ratio Slider (R):
          </span>
        </div>

        <div className="flex min-w-[240px] flex-1 items-center gap-3 font-mono text-xs">
          <span className="shrink-0 text-muted">10:1</span>
          <input
            id="cost-ratio-slider"
            name="cost-ratio-slider"
            type="range"
            min={10}
            max={100}
            step={5}
            value={activeCostRatio}
            onChange={(e) => onCostRatioChange(Number(e.target.value))}
            className="cost-slider h-1.5 w-full cursor-pointer rounded-lg bg-elevated"
          />
          <span className="shrink-0 text-muted">100:1</span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <span className="rounded border border-subtle bg-elevated px-2 py-0.5 font-bold text-[#B45309] dark:text-[#F59E0B]">
            {activeCostRatio.toFixed(0)}:1
          </span>
          <span className="font-semibold text-[#0369A1] dark:text-[#38BDF8]">
            Threshold P ≥ {activeThreshold.toFixed(4)} ({(activeThreshold * 100).toFixed(2)}%)
          </span>
          <button
            type="button"
            onClick={() => onCostRatioChange(defaultCostRatio)}
            className="text-[11px] font-medium text-muted hover:text-[#0369A1] hover:underline dark:hover:text-[#38BDF8]"
          >
            Reset ({defaultCostRatio}:1)
          </button>
        </div>
      </div>
    </div>
  );
}
