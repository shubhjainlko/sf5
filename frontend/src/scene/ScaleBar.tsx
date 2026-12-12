import { SCENE_CONFIG } from "../replay/sceneConfig";

export interface ScaleBarProps {
  scaleBarLabel: string;
  scaleBarWidthPx: number;
  isEncounter: boolean;
}

export function ScaleBar({
  scaleBarLabel,
  scaleBarWidthPx,
  isEncounter,
}: ScaleBarProps) {
  const clampedWidthPx = Math.max(28, Math.min(200, Math.round(scaleBarWidthPx)));

  return (
    <div
      data-testid="replay-scale-bar"
      className="pointer-events-none inline-flex flex-col gap-1.5 rounded-xl border border-white/15 bg-[#0C1424]/85 px-3 py-2 font-mono text-[10px] text-slate-200 shadow-lg backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="uppercase tracking-wider text-slate-300">
          Scaled for visibility
        </span>
        {!isEncounter && (
          <span className="text-[9px] uppercase tracking-wider text-cyan-300/80">
            Log-compressed
          </span>
        )}
      </div>

      {isEncounter && (
        <div className="flex items-center gap-2">
          <div
            aria-label={`Scene scale bar ${scaleBarLabel}`}
            className="relative h-2 border-b border-l border-r border-cyan-300/90"
            style={{ width: `${clampedWidthPx}px` }}
          />
          <span className="font-semibold text-cyan-200">{scaleBarLabel}</span>
        </div>
      )}

      <div
        className="flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-1 text-[9px] text-slate-300"
        aria-label="Collision risk color legend"
      >
        <span className="inline-flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: SCENE_CONFIG.COLORS.teal }}
          />
          &lt; -7
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: SCENE_CONFIG.COLORS.amber }}
          />
          -7..-6
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: SCENE_CONFIG.COLORS.red }}
          />
          &ge; -6
        </span>
      </div>
    </div>
  );
}
