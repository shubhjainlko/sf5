import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { MOTION_EASE_OUT, getPressProps } from "../motion";

interface MissionSequenceProps {
  autoPlayTrigger: number;
  onEnterConsole: () => void;
}

interface SequenceStep {
  code: string;
  caption: string;
}

const SEQUENCE_STEPS: ReadonlyArray<SequenceStep> = [
  { code: "01", caption: "Two objects approach." },
  { code: "02", caption: "Warnings arrive for days." },
  { code: "03", caption: "We freeze at T-48h and predict." },
  { code: "04", caption: "A human decides." },
];

const STEP_DURATION_MS = 7500;

function StepVisual({ stepIndex, reduced }: { stepIndex: number; reduced: boolean }) {
  return (
    <svg
      viewBox="0 0 880 300"
      className="h-full w-full max-w-[880px] select-none"
      role="img"
      aria-label={SEQUENCE_STEPS[stepIndex]?.caption ?? "Mission sequence step"}
    >
      {/* Subtle orbital grid baseline */}
      <line x1="60" y1="225" x2="820" y2="225" stroke="#243554" strokeWidth="1" />
      <line
        x1="60"
        y1="100"
        x2="820"
        y2="100"
        stroke="#243554"
        strokeDasharray="4 6"
        strokeWidth="1"
      />

      {/* Step 1: Two objects approach */}
      {stepIndex === 0 && (
        <g>
          <motion.path
            d="M 110 215 Q 430 140 730 135"
            fill="none"
            stroke="#2BB3A8"
            strokeWidth="3"
            strokeLinecap="round"
            initial={{ clipPath: reduced ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }}
            animate={{ clipPath: "inset(0 0% 0 0)" }}
            transition={{ duration: reduced ? 0.15 : 1.1, ease: MOTION_EASE_OUT }}
          />
          <motion.path
            d="M 140 72 Q 450 96 730 155"
            fill="none"
            stroke="#F2A93B"
            strokeWidth="2.6"
            strokeDasharray="7 5"
            strokeLinecap="round"
            initial={{ clipPath: reduced ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }}
            animate={{ clipPath: "inset(0 0% 0 0)" }}
            transition={{ duration: reduced ? 0.15 : 1.1, ease: MOTION_EASE_OUT }}
          />
          <circle cx="485" cy="148" r="8" fill="#5CC2F2" stroke="#070C16" strokeWidth="2" />
          <circle cx="515" cy="122" r="7" fill="#C8412D" stroke="#F2A93B" strokeWidth="1.5" />
          <circle
            cx="710"
            cy="142"
            r="26"
            fill="none"
            stroke="#F2A93B"
            strokeOpacity="0.5"
            strokeDasharray="3 4"
            strokeWidth="1.5"
          />
          <text
            x="710"
            y="188"
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="12"
            fontFamily="JetBrains Mono, monospace"
          >
            TCA
          </text>
        </g>
      )}

      {/* Step 2: Warnings arrive for days */}
      {stepIndex === 1 && (
        <g>
          <path
            d="M 110 198 C 230 195, 310 182, 490 154"
            fill="none"
            stroke="#5CC2F2"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {[
            { x: 145, y: 196, label: "T-6d" },
            { x: 255, y: 187, label: "T-5d" },
            { x: 365, y: 172, label: "T-3d" },
            { x: 485, y: 154, label: "T-2d" },
          ].map((ping, idx) => (
            <motion.g
              key={ping.label}
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{
                delay: reduced ? 0 : idx * 0.16,
                duration: reduced ? 0.12 : 0.35,
                ease: MOTION_EASE_OUT,
              }}
            >
              <circle
                cx={ping.x}
                cy={ping.y}
                r={26 - idx * 4}
                fill="#5CC2F2"
                fillOpacity="0.09"
                stroke="#5CC2F2"
                strokeOpacity="0.4"
              />
              <circle cx={ping.x} cy={ping.y} r="6" fill="#5CC2F2" />
              <text
                x={ping.x}
                y="246"
                textAnchor="middle"
                fill="#CBD5E1"
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
              >
                {ping.label}
              </text>
            </motion.g>
          ))}
        </g>
      )}

      {/* Step 3: We freeze at T-48h and predict */}
      {stepIndex === 2 && (
        <g>
          <rect x="520" y="54" width="240" height="171" rx="8" fill="#1E3A8A" fillOpacity="0.26" />
          <motion.line
            x1="520"
            y1="52"
            x2="520"
            y2="225"
            stroke="#F2A93B"
            strokeWidth="2.5"
            strokeDasharray="6 5"
            initial={{ clipPath: reduced ? "inset(0 0 0% 0)" : "inset(0 0 100% 0)" }}
            animate={{ clipPath: "inset(0 0 0% 0)" }}
            transition={{ duration: reduced ? 0.12 : 0.45, ease: MOTION_EASE_OUT }}
          />
          <path d="M 120 192 L 260 184 L 400 172 L 520 156" fill="none" stroke="#5CC2F2" strokeWidth="3" />
          <motion.path
            d="M 520 156 L 740 88"
            fill="none"
            stroke="#F2A93B"
            strokeWidth="3"
            strokeDasharray="6 4"
            initial={{ clipPath: reduced ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }}
            animate={{ clipPath: "inset(0 0% 0 0)" }}
            transition={{ delay: reduced ? 0 : 0.25, duration: reduced ? 0.15 : 0.7, ease: MOTION_EASE_OUT }}
          />
          <polygon points="740,78 750,88 740,98 730,88" fill="#F2A93B" />
          <text
            x="520"
            y="42"
            textAnchor="middle"
            fill="#F2A93B"
            fontSize="12"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
          >
            T-48h CUTOFF
          </text>
          <text
            x="640"
            y="148"
            textAnchor="middle"
            fill="#94A3B8"
            fontSize="12"
            fontFamily="JetBrains Mono, monospace"
          >
            HIDDEN &lt; 48H
          </text>
        </g>
      )}

      {/* Step 4: A human decides */}
      {stepIndex === 3 && (
        <g>
          <rect
            x="220"
            y="72"
            width="440"
            height="136"
            rx="16"
            fill="#111A2D"
            stroke="#C8412D"
            strokeWidth="2"
          />
          <circle
            cx="290"
            cy="140"
            r="34"
            fill="#C8412D"
            fillOpacity="0.18"
            stroke="#C8412D"
            strokeWidth="2.5"
          />
          <text
            x="355"
            y="130"
            fill="#F1F5F9"
            fontSize="24"
            fontWeight="700"
            fontFamily="Space Grotesk, sans-serif"
          >
            MANOEUVRE
          </text>
          <text
            x="355"
            y="162"
            fill="#CBD5E1"
            fontSize="13"
            fontFamily="Inter, sans-serif"
          >
            Operator review · Approve or Override
          </text>
          <rect x="355" y="175" width="96" height="22" rx="6" fill="#2BB3A8" />
          <text
            x="403"
            y="190"
            textAnchor="middle"
            fill="#070C16"
            fontSize="12"
            fontWeight="700"
            fontFamily="Inter, sans-serif"
          >
            APPROVE
          </text>
          <rect
            x="462"
            y="175"
            width="96"
            height="22"
            rx="6"
            fill="none"
            stroke="#354C75"
            strokeWidth="1.2"
          />
          <text
            x="510"
            y="190"
            textAnchor="middle"
            fill="#CBD5E1"
            fontSize="12"
            fontWeight="600"
            fontFamily="Inter, sans-serif"
          >
            OVERRIDE
          </text>
        </g>
      )}
    </svg>
  );
}

export function MissionSequence({ autoPlayTrigger, onEnterConsole }: MissionSequenceProps) {
  const { motionReduced } = useLiteMode();
  const [activeIndex, setActiveIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (autoPlayTrigger > 0) {
      setActiveIndex(0);
      setPlaying(true);
    }
  }, [autoPlayTrigger]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => {
        if (prev >= SEQUENCE_STEPS.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, STEP_DURATION_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [playing]);

  const currentStep = SEQUENCE_STEPS[activeIndex] ?? SEQUENCE_STEPS[0];
  const pressProps = getPressProps(motionReduced);

  function handleSelectStep(idx: number) {
    setPlaying(false);
    setActiveIndex(idx);
  }

  function handleTogglePlayback() {
    if (!playing && activeIndex >= SEQUENCE_STEPS.length - 1) {
      setActiveIndex(0);
    }
    setPlaying((prev) => !prev);
  }

  return (
    <section
      id="mission-sequence"
      aria-label="Mission Sequence"
      className="relative overflow-hidden rounded-2xl border border-[#243554] bg-[#0B1324]"
    >
      {/* Top 30s Sequence Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#243554] px-5 py-3">
        <div className="flex items-center gap-2">
          {SEQUENCE_STEPS.map((step, index) => {
            const selected = index === activeIndex;
            return (
              <button
                key={step.code}
                type="button"
                onClick={() => handleSelectStep(index)}
                aria-label={`Step ${step.code}: ${step.caption}`}
                aria-current={selected ? "step" : undefined}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-3 font-mono text-xs font-semibold transition-colors ${
                  selected
                    ? "border-[#F2A93B] bg-[#F2A93B]/15 text-[#F2A93B]"
                    : "border-[#243554] bg-[#111A2D] text-[#94A3B8] hover:border-[#354C75] hover:text-[#F1F5F9]"
                }`}
              >
                {step.code}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            {...pressProps}
            onClick={handleTogglePlayback}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#243554] bg-[#111A2D] px-4 py-2 text-xs font-semibold text-[#F1F5F9] hover:border-[#5CC2F2]/60"
          >
            {playing ? (
              <>
                <Pause className="h-4 w-4 text-[#F2A93B]" aria-hidden="true" />
                <span>Pause Story</span>
              </>
            ) : activeIndex >= SEQUENCE_STEPS.length - 1 ? (
              <>
                <RotateCcw className="h-4 w-4 text-[#5CC2F2]" aria-hidden="true" />
                <span>Replay Story</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 text-[#5CC2F2]" aria-hidden="true" />
                <span>Auto-Play (30s)</span>
              </>
            )}
          </motion.button>

          <motion.button
            type="button"
            {...pressProps}
            onClick={onEnterConsole}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-4 py-2 text-xs font-semibold text-[#070C16] hover:bg-[#f5b656]"
          >
            <span>Open Console</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </motion.button>
        </div>
      </div>

      {/* Stage */}
      <div className="relative flex min-h-[280px] flex-col items-center justify-center px-4 pb-20 pt-6 sm:min-h-[320px]">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeIndex}
            initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={motionReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={motionReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: motionReduced ? 0.16 : 0.36, ease: MOTION_EASE_OUT }}
            className="flex w-full justify-center"
          >
            <StepVisual stepIndex={activeIndex} reduced={motionReduced} />
          </motion.div>
        </AnimatePresence>

        {/* Single-line Black-Hole Subtitle Bar */}
        <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center px-4">
          <AnimatePresence mode="wait">
            <motion.p
              key={currentStep?.code}
              initial={{ opacity: 0, y: motionReduced ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: motionReduced ? 0 : -4 }}
              transition={{ duration: motionReduced ? 0.15 : 0.3, ease: MOTION_EASE_OUT }}
              className="glass-overlay rounded-full border border-[#243554] px-6 py-2.5 text-center font-display text-base font-medium tracking-wide text-[#F1F5F9] sm:text-lg"
            >
              {currentStep?.caption}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
