import { useId } from "react";
import { useTheme } from "../context/ThemeContext";
import type { CDMRecord } from "../types/api";

interface RiskTimelineChartProps {
  cdms: CDMRecord[];
  predictedFinalRisk: number;
  riskConfidenceInterval?: [number, number];
  cutoffDays: number;
  revealedPostCdms?: CDMRecord[] | null;
  hideForecast?: boolean;
  lockedBadgeText?: string;
}

export function RiskTimelineChart({
  cdms,
  predictedFinalRisk,
  riskConfidenceInterval,
  cutoffDays,
  revealedPostCdms = null,
  hideForecast = false,
  lockedBadgeText = "Hidden from Model",
}: RiskTimelineChartProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const rawMaskId = useId();
  const maskId = `replay-mask-${rawMaskId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const palette = isDark
    ? {
        surface: "#111A2D",
        chartBg: "var(--chart-bg, #0B1324)",
        pointBorder: "#0B1324",
        grid: "var(--chart-grid, #243554)",
        axisText: "var(--chart-axis, #CBD5E1)",
        hiddenZone: "var(--zone-hidden, rgba(30, 58, 138, 0.35))",
        revealedZone: "var(--zone-revealed, rgba(20, 184, 166, 0.10))",
        observed: "#38BDF8",
        amber: "#F59E0B",
        danger: "#FB7185",
        safeTeal: "#14B8A6",
        lockFill: "#1E293B",
        lockBorder: "#334155",
        lockTitle: "#F1F5F9",
        lockSub: "#CBD5E1",
      }
    : {
        surface: "#FFFFFF",
        chartBg: "var(--chart-bg, #FFFFFF)",
        pointBorder: "#FFFFFF",
        grid: "var(--chart-grid, #E2E8F0)",
        axisText: "var(--chart-axis, #334155)",
        hiddenZone: "var(--zone-hidden, rgba(37, 99, 235, 0.12))",
        revealedZone: "var(--zone-revealed, rgba(15, 118, 110, 0.08))",
        observed: "#0369A1",
        amber: "#B45309",
        danger: "#B91C1C",
        safeTeal: "#0F766E",
        lockFill: "#FFFFFF",
        lockBorder: "#CBD5E1",
        lockTitle: "#0F172A",
        lockSub: "#475569",
      };

  const width = 680;
  const height = 258;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 40;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const postPoints = revealedPostCdms
    ? [...revealedPostCdms].sort((a, b) => b.time_to_tca - a.time_to_tca)
    : [];

  const maxDays = Math.max(7.0, ...cdms.map((c) => c.time_to_tca));
  const xScale = (tca: number): number =>
    padLeft + ((maxDays - tca) / maxDays) * plotWidth;

  const ciLow = riskConfidenceInterval?.[0];
  const ciHigh = riskConfidenceInterval?.[1];

  const minRisk =
    Math.min(
      -20,
      ...cdms.map((c) => c.risk),
      ...postPoints.map((c) => c.risk),
      predictedFinalRisk,
      ciLow ?? predictedFinalRisk
    ) - 1.5;
  const clampedMinRisk = Math.max(-32, Math.floor(minRisk));
  const maxRisk = 0;
  const yScale = (riskVal: number): number => {
    const clamped = Math.max(clampedMinRisk, Math.min(maxRisk, riskVal));
    return padTop + ((maxRisk - clamped) / (maxRisk - clampedMinRisk)) * plotHeight;
  };

  const sorted = [...cdms].sort((a, b) => b.time_to_tca - a.time_to_tca);
  const pathD = sorted
    .map(
      (pt, idx) =>
        `${idx === 0 ? "M" : "L"} ${xScale(pt.time_to_tca).toFixed(1)} ${yScale(pt.risk).toFixed(1)}`
    )
    .join(" ");

  const cutoffX = xScale(cutoffDays);
  const dangerY = yScale(-6.0);
  const tcaX = xScale(0.0);
  const predY = yScale(predictedFinalRisk);

  const lastCdm = sorted[sorted.length - 1];
  const forecastPathD =
    lastCdm !== undefined && !hideForecast
      ? `M ${xScale(lastCdm.time_to_tca).toFixed(1)} ${yScale(lastCdm.risk).toFixed(1)} L ${tcaX.toFixed(1)} ${predY.toFixed(1)}`
      : "";

  const replayChain = lastCdm !== undefined && postPoints.length > 0 ? [lastCdm, ...postPoints] : [];
  const lastPostPoint = postPoints[postPoints.length - 1];
  const replayIsHighRisk = lastPostPoint !== undefined && lastPostPoint.risk >= -6.0;
  const replayStrokeColor = replayIsHighRisk ? palette.danger : palette.safeTeal;
  const replayPathD = replayChain
    .map(
      (pt, idx) =>
        `${idx === 0 ? "M" : "L"} ${xScale(pt.time_to_tca).toFixed(1)} ${yScale(pt.risk).toFixed(1)}`
    )
    .join(" ");

  const yTicks = [0, -6, -12, -18, -24, -30].filter((v) => v >= clampedMinRisk);
  const diamondSize = 6;
  const diamondPoints = `${tcaX.toFixed(1)},${(predY - diamondSize).toFixed(1)} ${(tcaX + diamondSize).toFixed(1)},${predY.toFixed(1)} ${tcaX.toFixed(1)},${(predY + diamondSize).toFixed(1)} ${(tcaX - diamondSize).toFixed(1)},${predY.toFixed(1)}`;

  const hasCiBar = ciLow !== undefined && ciHigh !== undefined && !hideForecast;
  const ciTopY = hasCiBar ? yScale(ciHigh) : predY;
  const ciBotY = hasCiBar ? yScale(ciLow) : predY;

  return (
    <div className="rounded-xl border border-subtle bg-surface p-4 shadow-sm dark:shadow-none">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
            Risk History (log10) vs Days to TCA
          </h3>
          <p className="text-[11px] text-muted">
            {postPoints.length > 0
              ? `Mission Replay revealed: animating ${postPoints.length} actual post-48h CDMs through TCA.`
              : `Strict T-${cutoffDays * 24}h data firewall active — post-cutoff region shaded & locked.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-ink">
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: palette.observed }}
            />
            Observed CDMs
          </span>
          {!hideForecast && (
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rotate-45"
                style={{ backgroundColor: palette.amber }}
              />
              Forecast (±CI)
            </span>
          )}
          {postPoints.length > 0 && (
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block h-0.5 w-4 border-t-2 border-dashed"
                style={{ borderColor: replayStrokeColor }}
              />
              Actual Post-48h Trajectory
            </span>
          )}
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible">
        <defs>
          {replayPathD && (
            <mask id={maskId}>
              <path
                key={replayPathD}
                d={replayPathD}
                pathLength={100}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={12}
                strokeDasharray={100}
                className="replay-mask-sweep"
              />
            </mask>
          )}
        </defs>

        {/* Plot Background bound to --chart-bg */}
        <rect
          x={padLeft}
          y={padTop}
          width={plotWidth}
          height={plotHeight}
          rx={4}
          fill={palette.chartBg}
          stroke={palette.grid}
          strokeOpacity={0.6}
          strokeWidth={1}
        />

        {/* Shaded < 2.0 days Post-Cutoff Zone */}
        <rect
          x={cutoffX}
          y={padTop}
          width={Math.max(0, tcaX - cutoffX)}
          height={plotHeight}
          fill={postPoints.length > 0 ? palette.revealedZone : palette.hiddenZone}
        />

        {yTicks.map((tick) => {
          const y = yScale(tick);
          const isDanger = tick === -6;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke={isDanger ? palette.danger : palette.grid}
                strokeOpacity={isDanger ? 0.9 : isDark ? 0.55 : 0.75}
                strokeWidth={isDanger ? 1.5 : 1}
                strokeDasharray={isDanger ? "5 4" : undefined}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill={isDanger ? palette.danger : palette.axisText}
                className={`font-mono text-[10px] ${isDanger ? "font-semibold" : ""}`}
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Vertical T-48h Cutoff Line */}
        <line
          x1={cutoffX}
          x2={cutoffX}
          y1={padTop}
          y2={padTop + plotHeight}
          stroke={palette.amber}
          strokeWidth={1.8}
          strokeDasharray="5 3"
        />
        <text
          x={cutoffX - 6}
          y={padTop + 12}
          textAnchor="end"
          fill={palette.amber}
          className="font-mono text-[10px] font-semibold"
        >
          T-48h CUTOFF ({cutoffDays.toFixed(1)}d)
        </text>

        {postPoints.length === 0 ? (
          <g>
            <rect
              x={(cutoffX + tcaX) / 2 - 63}
              y={padTop + 4}
              width={126}
              height={32}
              rx={5}
              fill={palette.lockFill}
              stroke={palette.lockBorder}
              strokeWidth={1}
            />
            <text
              x={(cutoffX + tcaX) / 2}
              y={padTop + 17}
              textAnchor="middle"
              fill={palette.lockTitle}
              className="font-mono text-[10px] font-semibold"
            >
              {lockedBadgeText}
            </text>
            <text
              x={(cutoffX + tcaX) / 2}
              y={padTop + 30}
              textAnchor="middle"
              fill={palette.lockSub}
              className="font-mono text-[9px]"
            >
              (Post-Cutoff &lt; 2.0d)
            </text>
          </g>
        ) : (
          <text
            x={(cutoffX + tcaX) / 2}
            y={padTop + 14}
            textAnchor="middle"
            fill={palette.safeTeal}
            className="font-mono text-[10px] font-semibold"
          >
            TCA REVEALED
          </text>
        )}

        <text
          x={padLeft + 6}
          y={dangerY - 5}
          textAnchor="start"
          fill={palette.danger}
          className="font-mono text-[10px] font-semibold"
        >
          High-Risk Threshold (-6)
        </text>

        {/* Pre-48h CDM line & forecast trajectory */}
        {pathD && <path d={pathD} fill="none" stroke={palette.observed} strokeWidth={2.4} />}
        {forecastPathD && (
          <path
            d={forecastPathD}
            fill="none"
            stroke={palette.amber}
            strokeWidth={1.8}
            strokeDasharray="4 4"
          />
        )}

        {/* Revealed dashed true trajectory animating smoothly from T-48h to T-0h */}
        {replayPathD && (
          <path
            key={`path-${replayPathD}`}
            d={replayPathD}
            fill="none"
            stroke={replayStrokeColor}
            strokeWidth={2.5}
            strokeDasharray="6 4"
            mask={`url(#${maskId})`}
          />
        )}

        {/* Predicted Final Risk 90% CI whisker bar at TCA */}
        {hasCiBar && (
          <g>
            <line
              x1={tcaX}
              x2={tcaX}
              y1={ciTopY}
              y2={ciBotY}
              stroke={palette.amber}
              strokeWidth={1.8}
              strokeOpacity={0.8}
            />
            <line
              x1={tcaX - 4}
              x2={tcaX + 4}
              y1={ciTopY}
              y2={ciTopY}
              stroke={palette.amber}
              strokeWidth={1.6}
            />
            <line
              x1={tcaX - 4}
              x2={tcaX + 4}
              y1={ciBotY}
              y2={ciBotY}
              stroke={palette.amber}
              strokeWidth={1.6}
            />
          </g>
        )}

        {/* Observed Pre-48h CDM points */}
        {sorted.map((pt, idx) => (
          <circle
            key={`pre-${pt.time_to_tca}-${idx}`}
            cx={xScale(pt.time_to_tca)}
            cy={yScale(pt.risk)}
            r={3.5}
            fill={palette.observed}
            stroke={palette.surface}
            strokeWidth={1.5}
          >
            <title>
              {`T-${pt.time_to_tca.toFixed(2)}d | log10(risk)=${pt.risk.toFixed(2)} | miss=${pt.miss_distance.toFixed(0)}m`}
            </title>
          </circle>
        ))}

        {/* Revealed Post-48h CDM points */}
        {postPoints.map((pt, idx) => (
          <circle
            key={`post-${pt.time_to_tca}-${idx}`}
            cx={xScale(pt.time_to_tca)}
            cy={yScale(pt.risk)}
            r={4.2}
            fill={replayStrokeColor}
            stroke={palette.pointBorder}
            strokeWidth={1.5}
          >
            <title>
              {`[REVEALED] T-${pt.time_to_tca.toFixed(2)}d | log10(risk)=${pt.risk.toFixed(2)} | miss=${pt.miss_distance.toFixed(0)}m`}
            </title>
          </circle>
        ))}

        {/* Predicted Final Diamond at TCA */}
        {!hideForecast && (
          <polygon points={diamondPoints} fill={palette.amber} stroke={palette.pointBorder} strokeWidth={1.4}>
            <title>
              {`Predicted Final log10(risk) at TCA: ${predictedFinalRisk.toFixed(2)}${
                hasCiBar && ciLow !== undefined && ciHigh !== undefined
                  ? ` (90% CI [${ciLow.toFixed(1)}, ${ciHigh.toFixed(1)}])`
                  : ""
              }`}
            </title>
          </polygon>
        )}

        {/* Bottom Axis Baseline */}
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={padTop + plotHeight}
          y2={padTop + plotHeight}
          stroke={palette.grid}
          strokeWidth={1}
        />
        {[7, 5, 3, 2, 1, 0]
          .filter((d) => d <= maxDays)
          .map((d) => (
            <text
              key={d}
              x={xScale(d)}
              y={height - 17}
              textAnchor="middle"
              fill={palette.axisText}
              className="font-mono text-[10px]"
            >
              {d === 0 ? "TCA" : `${d}`}
            </text>
          ))}
        <text
          x={padLeft + plotWidth / 2}
          y={height - 4}
          textAnchor="middle"
          fill={palette.axisText}
          className="text-[9px] font-medium uppercase tracking-wider"
        >
          Days to Closest Approach (TCA)
        </text>
      </svg>
    </div>
  );
}
