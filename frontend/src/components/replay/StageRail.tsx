import { Pause, Play, RotateCcw } from "lucide-react";
import { DEMO_CONFIG } from "../../replay/adapter";
import { estimateIllustrativeDeltaV } from "../../replay/encounterMath";
import { computeDeltaVMetersPerSec, deriveStageFromTime } from "../../replay/geometry";
import { SCENE_CONFIG } from "../../replay/sceneConfig";
import { MIN_TDAYS, TOTAL_REPLAY_SECONDS } from "../../replay/timeWarp";
import { useReplayStore } from "../../replay/useReplayStore";
import type { StageKey } from "../../replay/types";

const STAGES: ReadonlyArray<{ id: StageKey; label: string; hint: string }> = [
  { id: "track", label: "01 Track", hint: "Pre-48h CDMs arrive" },
  { id: "freeze", label: "02 Freeze T-48h", hint: "Data firewall cutoff" },
  { id: "decide", label: "03 Decide", hint: "Human + Model verdict" },
  { id: "resolve", label: "04 Resolve", hint: "Encounter & outcome" },
];

export function StageRail({ largeType = false }: { largeType?: boolean }) {
  const payload = useReplayStore((s) => s.payload);
  const tDays = useReplayStore((s) => s.tDays);
  const startDays = useReplayStore((s) => s.startDays);
  const playSeconds = useReplayStore((s) => s.playSeconds);
  const playing = useReplayStore((s) => s.playing);
  const speed = useReplayStore((s) => s.speed);
  const burnSizeScale = useReplayStore((s) => s.burnSizeScale);
  const burnState = useReplayStore((s) => s.burnState);
  const missBeforeKm = useReplayStore((s) => s.missBeforeKm);
  const missAfterKm = useReplayStore((s) => s.missAfterKm);
  const revealedOutcome = useReplayStore((s) => s.revealedOutcome);

  const togglePlay = useReplayStore((s) => s.togglePlay);
  const resetReplay = useReplayStore((s) => s.resetReplay);
  const setTDays = useReplayStore((s) => s.setTDays);
  const setSpeed = useReplayStore((s) => s.setSpeed);
  const setBurnSizeScale = useReplayStore((s) => s.setBurnSizeScale);

  const minDays = MIN_TDAYS;
  const scrubSpan = Math.max(0.5, startDays - minDays);
  const cutoff = payload?.cutoff_days ?? SCENE_CONFIG.FREEZE_DAYS;
  const activeStage = deriveStageFromTime(tDays, cutoff);
  const stageIdx = STAGES.findIndex((s) => s.id === activeStage);
  const replayFinished = playSeconds >= TOTAL_REPLAY_SECONDS - 0.01;

  const arrivedPool = payload
    ? [
        ...payload.cdms.filter((c) => c.time_to_tca >= tDays - 0.001),
        ...(revealedOutcome
          ? payload.post_cutoff_cdms.filter((c) => c.time_to_tca >= tDays - 0.001)
          : []),
      ].sort((a, b) => a.time_to_tca - b.time_to_tca)
    : [];

  const latestMiss = arrivedPool[0]?.miss_distance ?? payload?.cdms[payload.cdms.length - 1]?.miss_distance ?? 500;
  const defaultOffsetKm = DEMO_CONFIG.default_burn_offset_km ?? 0.45;
  const dvInfo =
    burnState !== "none" && missBeforeKm !== null
      ? estimateIllustrativeDeltaV(
          burnState === "pending_review" ? 0 : defaultOffsetKm * burnSizeScale,
          missBeforeKm
        )
      : computeDeltaVMetersPerSec(
          payload?.prediction.decision ?? "NO_MANOEUVRE",
          burnSizeScale,
          latestMiss
        );

  const countdownLabel =
    tDays > 0.001
      ? tDays >= 1.0
        ? `T-${tDays.toFixed(1)} d`
        : `T-${(tDays * 24).toFixed(1)} h`
      : tDays >= -0.001
        ? "TCA"
        : `T+${(Math.abs(tDays) * 24).toFixed(1)} h`;

  return (
    <aside
      aria-label="Mission Stage Rail"
      className="flex h-full flex-col justify-between gap-3.5 rounded-2xl border border-[#1B2A44] bg-[#0C1424] p-4"
    >
      {/* Countdown & Play Controls */}
      <div>
        <div className="flex items-baseline justify-between">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#94A3B8]">
            Replay Clock
          </span>
          <span
            data-testid="replay-countdown"
            className={`font-mono font-bold tabular-nums text-[#22D3EE] ${
              largeType ? "text-2xl" : "text-lg"
            }`}
          >
            {countdownLabel}
          </span>
        </div>

        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            data-testid="replay-play-toggle"
            onClick={togglePlay}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#22D3EE] px-3 text-xs font-bold text-[#05080F] transition hover:opacity-90"
          >
            {playing ? (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{replayFinished ? "Replay" : "Play"}</span>
              </>
            )}
          </button>

          <button
            type="button"
            aria-label="Reset replay to start"
            onClick={resetReplay}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#1B2A44] bg-[#070D19] text-[#CBD5E1] transition hover:border-[#22D3EE]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Time Scrubber (T-7.0d -> TCA -> Aftermath) */}
        <div className="mt-3">
          <label htmlFor="replay-scrubber" className="sr-only">
            Scrub mission timeline
          </label>
          <input
            id="replay-scrubber"
            type="range"
            min={0}
            max={scrubSpan}
            step={0.025}
            value={Number(Math.max(0, Math.min(scrubSpan, startDays - tDays)).toFixed(3))}
            onChange={(e) => setTDays(startDays - Number(e.target.value))}
            className="cost-slider h-9 w-full cursor-pointer"
          />
          <div className="flex justify-between font-mono text-[10px] text-[#94A3B8]">
            <span>T-{startDays.toFixed(0)}d</span>
            <span className="text-[#F2A93B]">T-{cutoff.toFixed(0)}d</span>
            <span>TCA</span>
            <span>T+{(Math.abs(MIN_TDAYS) * 24).toFixed(1)}h</span>
          </div>
        </div>

        {/* Speed Selector */}
        <div className="mt-2 flex items-center gap-1.5">
          {[0.5, 1, 2].map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSpeed(sp)}
              className={`min-h-[36px] flex-1 rounded-lg border font-mono text-xs font-semibold transition ${
                speed === sp
                  ? "border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]"
                  : "border-[#1B2A44] bg-[#070D19] text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              {sp}x
            </button>
          ))}
        </div>
      </div>

      {/* 4 Mission Stages */}
      <ol className="space-y-1.5 border-y border-[#1B2A44] py-3">
        {STAGES.map((st, idx) => {
          const isCurrent = st.id === activeStage;
          const completed = idx < stageIdx;
          return (
            <li
              key={st.id}
              className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
                isCurrent
                  ? "border-[#22D3EE]/70 bg-[#22D3EE]/12 text-[#F1F5F9]"
                  : completed
                    ? "border-[#1B2A44] bg-[#070D19]/70 text-[#CBD5E1]"
                    : "border-transparent bg-[#070D19]/40 text-[#64748B]"
              }`}
            >
              <div>
                <div className="font-mono font-bold">{st.label}</div>
                <div className="text-[11px] opacity-80">{st.hint}</div>
              </div>
              <span
                className={`h-2 w-2 rounded-full ${
                  isCurrent ? "bg-[#22D3EE]" : completed ? "bg-[#2BB3A8]" : "bg-[#1B2A44]"
                }`}
                aria-hidden="true"
              />
            </li>
          );
        })}
      </ol>

      {/* What-If Burn Size Slider (Illustrative) + Δv Readout */}
      <div className="rounded-xl border border-[#1B2A44] bg-[#070D19] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Burn Size (Δv)
          </span>
          <span className="rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2 py-0.5 font-mono text-[9px] font-semibold text-[#F2A93B]">
            Illustrative
          </span>
        </div>

        <input
          aria-label="What-if thruster burn size multiplier"
          type="range"
          min={0.5}
          max={2.2}
          step={0.1}
          value={burnSizeScale}
          onChange={(e) => setBurnSizeScale(Number(e.target.value))}
          className="cost-slider mt-1.5 h-8 w-full cursor-pointer"
        />

        <div className="flex items-center justify-between font-mono text-xs tabular-nums">
          <span className="text-[#F1F5F9]">Δv {dvInfo.deltaVms.toFixed(2)} m/s</span>
          <span className="text-[#2BB3A8]">Fuel {dvInfo.fuelPercent.toFixed(1)}%</span>
        </div>

        {burnState !== "none" && missBeforeKm !== null && missAfterKm !== null && (
          <div
            data-testid="stage-burn-miss-delta"
            className="mt-2 space-y-1 border-t border-[#1B2A44] pt-2 font-mono text-[11px]"
          >
            <div className="flex items-center justify-between text-[#F2A93B]">
              <span>Operator approves (demo)</span>
              <span className="rounded bg-[#F2A93B]/15 px-1.5 py-0.5 text-[9px] uppercase">
                Illustrative
              </span>
            </div>
            <div className="flex items-center justify-between tabular-nums text-[#CBD5E1]">
              <span>Miss clearance</span>
              <span className="font-semibold text-[#2BB3A8]">
                {Math.round(missBeforeKm * 1000)} m → {Math.round(missAfterKm * 1000)} m
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Live CDM Arrival Log */}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-[#1B2A44] bg-[#070D19] p-2.5">
        <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#94A3B8]">
          CDM Log ({arrivedPool.length} arrived)
        </div>
        <div className="space-y-1 font-mono text-[11px]">
          {arrivedPool.slice(0, 6).map((c) => (
            <div
              key={c.time_to_tca}
              className="flex items-center justify-between border-b border-[#1B2A44]/60 py-1 last:border-none"
            >
              <span className="text-[#22D3EE]">T-{c.time_to_tca.toFixed(2)}d</span>
              <span className="text-[#F1F5F9] tabular-nums">{c.miss_distance.toFixed(0)}m</span>
              <span className="text-[#94A3B8] tabular-nums">σT:{c.sigma_primary[1].toFixed(0)}</span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
