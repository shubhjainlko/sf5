import { motion } from "framer-motion";
import { ArrowRight, Play, ShieldCheck, UserCheck } from "lucide-react";
import { useState } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { DESIGN_TOKENS } from "../design-tokens";
import { MOTION_EASE_OUT, getPressProps } from "../motion";
import { HeroScene } from "../components/HeroScene";
import { MissionSequence } from "../components/MissionSequence";

interface LandingViewProps {
  callsign: string;
  onCallsignChange: (next: string) => void;
  onEnterMissionControl: () => void;
  showingIllustrative: boolean;
}

export function LandingView({
  callsign,
  onCallsignChange,
  onEnterMissionControl,
  showingIllustrative,
}: LandingViewProps) {
  const { motionReduced } = useLiteMode();
  const [autoPlayTrigger, setAutoPlayTrigger] = useState(0);
  const pressProps = getPressProps(motionReduced);

  function handleWatchDemo() {
    setAutoPlayTrigger((prev) => prev + 1);
    const target = document.getElementById("mission-sequence");
    target?.scrollIntoView({ behavior: motionReduced ? "auto" : "smooth", block: "center" });
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    onEnterMissionControl();
  }

  return (
    <div className="space-y-8 pb-6">
      {/* Full-Viewport Cinematic Hero */}
      <section
        aria-label="OrbitGuard AI Introduction"
        className="relative isolate flex min-h-[540px] items-center overflow-hidden rounded-2xl border border-[#243554] bg-[#070C16] lg:min-h-[600px]"
      >
        {/* Background 3D Scene (or 2D Fallback) */}
        <div className="absolute inset-0 z-0 lg:pl-[22%]">
          <HeroScene />
        </div>

        {/* Contrast Vignette Scrim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-[#070C16] via-[#070C16]/88 to-[#070C16]/15"
        />

        {/* Editorial Content */}
        <div className="relative z-20 max-w-2xl px-6 py-12 sm:px-12 lg:py-16">
          <motion.div
            initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
            animate={motionReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
            transition={{ duration: motionReduced ? 0.16 : 0.42, ease: MOTION_EASE_OUT }}
            className="space-y-6"
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#94A3B8]">
                <ShieldCheck className="h-4 w-4 text-[#5CC2F2]" aria-hidden="true" />
                T-48H CONJUNCTION TRIAGE
              </span>

              {showingIllustrative && (
                <span className="inline-flex items-center rounded-full border border-[#F2A93B]/50 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F2A93B]">
                  Illustrative
                </span>
              )}
            </div>

            <h1 className="font-display text-4xl font-bold leading-[1.03] tracking-tight text-[#F1F5F9] sm:text-6xl lg:text-[68px]">
              {DESIGN_TOKENS.editorialHero.headlineLead}{" "}
              <em className="font-serifAccent font-normal italic text-[#F2A93B]">
                {DESIGN_TOKENS.editorialHero.headlineAccent}
              </em>
            </h1>

            <p className="max-w-lg text-base leading-relaxed text-[#CBD5E1] sm:text-lg">
              {DESIGN_TOKENS.editorialHero.supportLine}
            </p>

            {/* Lightweight Operator Callsign + Primary & Secondary Actions */}
            <form onSubmit={handleSubmit} className="space-y-4 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex min-h-[44px] items-center rounded-xl border border-[#243554] bg-[#111A2D]/90 px-3 focus-within:border-[#5CC2F2]">
                  <UserCheck
                    className="mr-2 h-4 w-4 shrink-0 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <label htmlFor="operator-callsign" className="sr-only">
                    Operator callsign
                  </label>
                  <input
                    id="operator-callsign"
                    name="callsign"
                    type="text"
                    maxLength={24}
                    value={callsign}
                    onChange={(e) => onCallsignChange(e.target.value)}
                    placeholder="Callsign (e.g. FD-01)"
                    className="w-40 bg-transparent font-mono text-sm text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none"
                  />
                </div>

                <motion.button
                  type="submit"
                  data-testid="enter-mission-control-btn"
                  {...pressProps}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-6 py-2.5 text-sm font-semibold text-[#070C16] shadow-lg shadow-[#F2A93B]/15 hover:bg-[#f5b656]"
                >
                  <span>{DESIGN_TOKENS.editorialHero.primaryCta}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </motion.button>

                <motion.button
                  type="button"
                  data-testid="watch-demo-btn"
                  {...pressProps}
                  onClick={handleWatchDemo}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#243554] bg-[#111A2D]/70 px-4 py-2.5 text-sm font-medium text-[#CBD5E1] hover:border-[#5CC2F2]/60 hover:text-[#F1F5F9]"
                >
                  <Play className="h-3.5 w-3.5 text-[#5CC2F2]" aria-hidden="true" />
                  <span>{DESIGN_TOKENS.editorialHero.secondaryLink}</span>
                </motion.button>
              </div>
            </form>
          </motion.div>
        </div>
      </section>

      {/* 4-Step Subtitle Story Sequence */}
      <MissionSequence
        autoPlayTrigger={autoPlayTrigger}
        onEnterConsole={onEnterMissionControl}
      />
    </div>
  );
}
