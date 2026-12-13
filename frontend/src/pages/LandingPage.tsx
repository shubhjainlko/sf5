import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Database,
  FileCheck2,
  Lock,
  Menu,
  Orbit,
  PlayCircle,
  Radar,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { OrbitGuardBrand } from "../components/common/OrbitGuardBrand";
import { LandingCinematicScene } from "../components/globe/LandingCinematicScene";
import type { EvaluationReportResponse, HealthResponse } from "../types/api";
import { useLiteMode } from "../context/LiteModeContext";
import { getScrollRevealVariants } from "../motion";
import { ThemeToggle } from "../components/layout/ThemeToggle";
import { SiteFooter } from "../components/layout/SiteFooter";

export interface LandingPageProps {
  evaluation: EvaluationReportResponse | null;
  health?: HealthResponse | null;
  totalEvents?: number;
  leadtimeHeadline?: string | null;
  pitchDemoEventId?: string | null;
  apiOnline: boolean;
  useMock: boolean;
  onSelectPitchDemo?: (eventId: string) => void;
}

const PIPELINE_STEPS = [
  {
    number: "01",
    title: "Track",
    description:
      "Ingest sequential radar Conjunction Data Messages with miss distance and covariance trends.",
    icon: Radar,
  },
  {
    number: "02",
    title: "Freeze T-48h",
    description:
      "Enforce a hard 48-hour firewall dropping post-cutoff messages so zero future telemetry leaks in.",
    icon: Lock,
  },
  {
    number: "03",
    title: "Decide",
    description:
      "Score final recorded CDM risk with calibrated uncertainty, TreeSHAP drivers, and stability probes.",
    icon: SlidersHorizontal,
  },
  {
    number: "04",
    title: "Resolve",
    description:
      "A human operator approves, overrides, or defers with mandatory rationale hashed to SQLite.",
    icon: FileCheck2,
  },
] as const;

const TOUR_STEPS: ReadonlyArray<{
  step: string;
  title: string;
  body: string;
  routeLabel: string;
  routePath: string;
}> = [
  {
    step: "Step 1 of 4 · T-48h Firewall",
    title: "Temporal isolation guarantees zero future leakage",
    body: "OrbitGuard truncates every CDM history at time_to_tca >= 2.0 days before computing engineered trajectory slopes or model features.",
    routeLabel: "Explore Collision Center",
    routePath: "/dashboard/events",
  },
  {
    step: "Step 2 of 4 · Calibrated Prediction",
    title: "P(high risk) vs. Confidence under cost policy R",
    body: "Calibrated probabilities trigger manoeuvre advisories when P >= 1 / (1 + R), separating physical threat likelihood from decision certainty.",
    routeLabel: "Inspect Cost Trade-off",
    routePath: "/dashboard/tradeoff",
  },
  {
    step: "Step 3 of 4 · Decision Stability Lab",
    title: "Flag fragile predictions before spending propellant",
    body: "Each event runs perturbation probes (drop latest CDMs, covariance jitter, policy checks) to isolate unstable calls for priority human review.",
    routeLabel: "Open Stability Lab",
    routePath: "/dashboard/stability",
  },
  {
    step: "Step 4 of 4 · Replay & SHA-256 Audit",
    title: "Verify hidden TCA outcome & immutable sign-off",
    body: "After freezing at T-48h and signing an audited rationale, operators can unlock post-cutoff CDMs in Mission Replay to inspect the actual outcome.",
    routeLabel: "Open Mission Replay",
    routePath: "/dashboard/replay",
  },
];

export function LandingPage({
  evaluation,
  health = null,
  totalEvents = 0,
  leadtimeHeadline = null,
  pitchDemoEventId = null,
  apiOnline,
  useMock,
  onSelectPitchDemo,
}: LandingPageProps) {
  const navigate = useNavigate();
  const { motionReduced, render3D, allowAmbientMotion } = useLiteMode();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);

  const liveEventCount =
    evaluation?.test_event_count ??
    (typeof health?.metrics.events === "number" ? health.metrics.events : null) ??
    (!useMock && totalEvents > 0 ? totalEvents : null);

  const archiveMetricValue =
    liveEventCount !== null && liveEventCount > 0
      ? liveEventCount.toLocaleString()
      : "ESA CDM";

  const primaryBenchmark =
    evaluation?.models.find((m) => m.is_primary) ??
    evaluation?.models.find((m) => !m.model.toLowerCase().includes("persistence")) ??
    null;

  const recallValue = primaryBenchmark
    ? `${(primaryBenchmark.recall * 100).toFixed(1)}%`
    : "Evaluated";
  const recallCiSub = primaryBenchmark?.recall_ci
    ? `95% CI ${(primaryBenchmark.recall_ci[0] * 100).toFixed(0)}–${(
        primaryBenchmark.recall_ci[1] * 100
      ).toFixed(0)}%`
    : "Bootstrap CI on demand";

  const resampleCount = evaluation?.bootstrap_resamples?.toLocaleString() ?? "Unavailable";

  const resolvedPitchEventId =
    pitchDemoEventId ?? (useMock ? "EVT-00042" : "11953");

  const currentTourStep = TOUR_STEPS[tourStep] ?? TOUR_STEPS[0];

  function handleLaunchPitchEvent() {
    setTourOpen(false);
    onSelectPitchDemo?.(resolvedPitchEventId);
    navigate(`/dashboard/events/${encodeURIComponent(resolvedPitchEventId)}`);
  }

  return (
    <div className="landing-page bg-starfield min-h-screen text-ink">
      <header className="sticky top-3 z-50 px-3 sm:top-4 sm:px-6">
        <nav
          aria-label="Primary Navigation"
          className="landing-nav mx-auto flex max-w-7xl items-center justify-between rounded-full border px-4 py-2"
        >
          <Link
            to="/"
            className="flex min-h-[44px] items-center gap-2.5 rounded-full px-1.5 text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5CC2F2]"
          >
            <OrbitGuardBrand variant="lockup" size="md" label="ORBITGUARD AI" />
          </Link>

          <div className="hidden items-center gap-1 xl:flex">
            <a
              href="#overview"
              className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-medium text-secondary transition hover:text-ink"
            >
              Overview
            </a>
            <a
              href="#pipeline"
              className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-medium text-secondary transition hover:text-ink"
            >
              How it works
            </a>
            <Link
              to="/dashboard/stability"
              className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-medium text-secondary transition hover:text-ink"
            >
              Stability Lab
            </Link>
            <Link
              to="/dashboard"
              className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-semibold text-[#0284C7] transition hover:text-ink dark:text-[#5CC2F2]"
            >
              Mission Control
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle variant="icon" testId="landing-theme-toggle" />

            <Link
              to="/dashboard"
              className="hidden min-h-[44px] items-center gap-1.5 rounded-full bg-slate-900 px-4 text-sm font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-slate-950 sm:inline-flex focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5CC2F2]"
            >
              <span>Launch Console</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              className="flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-full border border-subtle bg-surface/80 text-ink xl:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </nav>

        {mobileMenuOpen && (
          <div className="mx-auto mt-2 max-w-6xl rounded-2xl border border-subtle bg-surface/95 p-3 shadow-2xl backdrop-blur-md xl:hidden">
            <div className="flex flex-col gap-1">
              <a
                href="#overview"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm text-ink hover:bg-elevated"
              >
                Overview
              </a>
              <a
                href="#pipeline"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm text-ink hover:bg-elevated"
              >
                How it works
              </a>
              <Link
                to="/dashboard/stability"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm text-ink hover:bg-elevated"
              >
                Stability Lab
              </Link>
              <Link
                to="/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="mt-1 flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-semibold text-white dark:bg-white dark:text-slate-950"
              >
                <span>Launch Console</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* Full-bleed orbital scene with the existing editorial hero and routes. */}
        <section
          id="overview"
          className={`landing-hero landing-cinematic-hero relative isolate min-h-[calc(100svh-5.5rem)] overflow-hidden ${
            motionReduced ? "landing-motion-reduced" : ""
          }`}
        >
          <LandingCinematicScene
            render3D={render3D}
            motionEnabled={allowAmbientMotion}
          />
          <div className="landing-cinematic-shade" aria-hidden="true" />
          <div
            className={`landing-cinematic-hud ${allowAmbientMotion ? "is-animated" : ""}`}
            aria-hidden="true"
          >
            <div className="landing-hud-top">
              <span>ORBITAL ENVIRONMENT</span>
              <span>SIMULATION / 04</span>
            </div>
            <div className="landing-hud-reticle">
              <span>ILLUSTRATIVE CONJUNCTION</span>
            </div>
            <div className="landing-hud-bottom">
              <span>LOW EARTH ORBIT · MODEL VIEW</span>
              <span className="landing-hud-warning">NOT LIVE TRACKING</span>
            </div>
          </div>

          <div className="landing-cinematic-content">
            <div className="landing-hero-copy flex max-w-[720px] flex-col items-start">
              <div className="landing-hero-kicker inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-slate-950/45 px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.18em] text-cyan-100 shadow-sm backdrop-blur-md">
                <OrbitGuardBrand
                  variant="icon"
                  size="sm"
                  label="OrbitGuard AI"
                  className="landing-hero-mark"
                />
                <span
                  className={`h-2 w-2 rounded-full bg-[#0284C7] dark:bg-[#5CC2F2] ${
                    allowAmbientMotion ? "animate-pulse" : ""
                  }`}
                  aria-hidden="true"
                />
                <span>ORBITGUARD AI&nbsp; / &nbsp;SPACE SAFETY INTELLIGENCE</span>
              </div>

              <h1 className="landing-hero-title mt-7 max-w-[11ch] font-display font-semibold text-white">
                <motion.span
                  className="landing-title-mask"
                  initial={motionReduced ? false : { clipPath: "inset(0 0 100% 0)", y: 24 }}
                  animate={{ clipPath: "inset(0 0 0% 0)", y: 0 }}
                  transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1], delay: 0.18 }}
                >
                  Predict Early.
                </motion.span>
                <motion.span
                  className="landing-title-mask"
                  initial={motionReduced ? false : { clipPath: "inset(0 0 100% 0)", y: 24 }}
                  animate={{ clipPath: "inset(0 0 0% 0)", y: 0 }}
                  transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1], delay: 0.42 }}
                >
                  Decide Wisely.
                </motion.span>
                <motion.span
                  className="landing-title-mask hero-accent"
                  initial={motionReduced ? false : { clipPath: "inset(0 0 100% 0)", y: 24 }}
                  animate={{ clipPath: "inset(0 0 0% 0)", y: 0 }}
                  transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1], delay: 0.66 }}
                >
                  Protect Space.
                </motion.span>
              </h1>

              <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
                Advanced satellite collision risk prediction powered by machine learning and
                authentic ESA conjunction data. Every recommendation stays under human review.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  to="/dashboard"
                  className="landing-primary-cta group relative inline-flex min-h-[50px] items-center gap-2 overflow-hidden rounded-full bg-cyan-300 px-6 text-sm font-bold text-slate-950 shadow-[0_0_34px_rgba(34,211,238,0.24)] transition hover:bg-cyan-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                >
                  <span>Launch Mission Control</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>

                <a
                  href="#pipeline"
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-full border border-white/20 bg-white/[0.04] px-5 text-sm font-semibold text-white transition hover:border-cyan-200/50 hover:bg-white/[0.08] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                >
                  <span>Explore Technology</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  data-testid="run-pitch-demo-btn"
                  onClick={() => {
                    setTourStep(0);
                    setTourOpen(true);
                  }}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-full px-3 text-sm font-medium text-slate-300 transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                >
                  <PlayCircle className="h-4 w-4 text-cyan-200" aria-hidden="true" />
                  <span>Guided demo</span>
                </button>
                <Link
                  to={`/dashboard/events/${encodeURIComponent(resolvedPitchEventId)}`}
                  className="landing-queue-cta inline-flex min-h-[50px] items-center gap-2 rounded-full px-3 text-sm font-medium text-cyan-100 transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200"
                >
                  <span>Open Live Queue</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              <div className="landing-hero-provenance mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">
                <span>Neural Knights · StarForge SW-5</span>
                <span className="landing-provenance-separator" aria-hidden="true" />
                <span>Human-reviewed recommendations</span>
              </div>
            </div>
          </div>
        </section>

        <section
          aria-label="Model and data evidence"
          className="landing-metrics-strip mx-auto grid max-w-[1680px] grid-cols-2 gap-3 px-4 pb-8 sm:grid-cols-4 sm:px-8 lg:grid-cols-5 lg:px-12"
        >
          <div className="landing-metric rounded-xl border px-4 py-3.5">
            <div className="font-mono text-lg font-bold tabular-nums text-white">T-48h</div>
            <div className="mt-0.5 text-xs font-medium text-slate-400">Zero-leakage firewall</div>
          </div>
          <div
            data-testid="landing-archive-stat"
            className="landing-metric rounded-xl border px-4 py-3.5"
          >
            <div className="font-mono text-lg font-bold tabular-nums text-cyan-200">
              {archiveMetricValue}
            </div>
            <div className="mt-0.5 text-xs font-medium text-slate-400">Held-out events</div>
          </div>
          <div className="landing-metric rounded-xl border px-4 py-3.5">
            <div className="font-mono text-lg font-bold tabular-nums text-emerald-300">{recallValue}</div>
            <div className="mt-0.5 text-xs font-medium text-slate-400">{recallCiSub}</div>
          </div>
          <div className="landing-metric rounded-xl border px-4 py-3.5">
            <div className="font-mono text-lg font-bold tabular-nums text-amber-300">{resampleCount}</div>
            <div className="mt-0.5 text-xs font-medium text-slate-400">Bootstrap resamples</div>
          </div>
          {leadtimeHeadline && (
            <div
              data-testid="landing-leadtime-stat"
              className="landing-metric rounded-xl border px-4 py-3.5"
            >
              <div className="font-mono text-lg font-bold tabular-nums text-cyan-200">
                {leadtimeHeadline}
              </div>
              <div className="mt-0.5 text-xs font-medium text-slate-400">Early threat recall</div>
            </div>
          )}
        </section>

        {/* How it works — 4-Step Pipeline */}
        <section id="pipeline" className="landing-section mx-auto max-w-7xl px-4 py-20 sm:px-8 lg:py-28">
          <div className="mb-9 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0284C7] dark:text-[#5CC2F2]">
              How It Works
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-4xl">
              From radar tracking to audited sign-off
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PIPELINE_STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <motion.article
                  key={step.number}
                  variants={getScrollRevealVariants(motionReduced, index * 0.08)}
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true, amount: 0.2 }}
                  className="landing-section-card group rounded-2xl border p-6 backdrop-blur-md"
                >
                  <div className="mb-5 flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold tracking-widest text-slate-600 dark:text-slate-300">
                      {step.number}
                    </span>
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-[#0284C7] dark:border-white/10 dark:bg-[#111D34] dark:text-[#5CC2F2]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {step.description}
                  </p>
                </motion.article>
              );
            })}
          </div>
        </section>

        <section id="mission" className="landing-section mx-auto max-w-7xl px-4 pb-20 sm:px-8 lg:pb-28">
          <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Mission brief
              </p>
              <h2 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">
                A clearer decision window for every close approach.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-secondary sm:text-base">
                OrbitGuard evaluates cutoff-eligible conjunction histories, forecasts final
                recorded CDM risk, and gives operators time to review the evidence before acting.
                It is decision support, not an autonomous spacecraft command system.
              </p>
              <Link
                to="/dashboard/evaluation"
                className="mt-6 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-cyan-300 transition hover:text-white"
              >
                <span>Review evaluation evidence</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Link
                to="/dashboard/leadtime"
                className="landing-section-card rounded-2xl border p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                    Four prediction horizons
                  </span>
                  <Orbit className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                </div>
                <div className="mt-5 grid grid-cols-4 gap-2 font-mono text-sm font-semibold tabular-nums text-ink">
                  {[48, 72, 96, 120].map((hours) => (
                    <span
                      key={hours}
                      className="rounded-lg border border-subtle bg-elevated/70 px-2 py-2 text-center"
                    >
                      {hours}h
                    </span>
                  ))}
                </div>
                <p className="mt-3 text-xs leading-relaxed text-secondary">
                  Explore the lead-time sweep and its measured cutoffs.
                </p>
              </Link>

              <Link
                to="/dashboard/events/11953"
                className="landing-section-card rounded-2xl border p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                    Explainable predictions
                  </span>
                  <SlidersHorizontal className="h-4 w-4 text-indigo-300" aria-hidden="true" />
                </div>
                <h3 className="mt-4 font-display text-lg font-semibold text-ink">
                  Risk with context
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-secondary">
                  Inspect model drivers, uncertainty and policy thresholds alongside each advisory.
                </p>
              </Link>

              <Link
                to="/dashboard/stability"
                className="landing-section-card rounded-2xl border p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                    Decision Stability Lab
                  </span>
                  <ShieldCheck className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                </div>
                <h3 className="mt-4 font-display text-lg font-semibold text-ink">
                  Probe fragile calls
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-secondary">
                  Compare advisory changes under controlled perturbation and review scenarios.
                </p>
              </Link>

              <Link
                to="/dashboard/evaluation"
                className="landing-section-card rounded-2xl border p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                    Provenance &amp; oversight
                  </span>
                  <Database className="h-4 w-4 text-amber-300" aria-hidden="true" />
                </div>
                <h3 className="mt-4 font-display text-lg font-semibold text-ink">
                  Evidence before action
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-secondary">
                  ESA Kelvins CDM data, held-out evaluation and mandatory operator approval.
                </p>
              </Link>
            </div>
          </div>
        </section>

        {/* Closing Gradient CTA Banner */}
        <section id="stability" className="landing-section mx-auto max-w-7xl px-4 pb-24 pt-4 sm:px-8">
          <div className="landing-section-card landing-final-cta relative overflow-hidden rounded-3xl border px-6 py-14 text-center sm:px-12">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[440px] -translate-x-1/2 rounded-full bg-gradient-to-r from-[#5CC2F2]/20 via-[#8B8CF8]/18 to-[#F2A93B]/18 blur-3xl"
            />
            <h2 className="relative mx-auto max-w-3xl font-display text-3xl font-bold tracking-tight sm:text-5xl">
              <span className="landing-final-headline">
              Predict Early. Decide Wisely. Protect Space.
              </span>
            </h2>
            <p className="relative mx-auto mt-4 max-w-xl text-sm text-slate-600 dark:text-slate-300 sm:text-base">
              Advisory conjunction triage built for human operators — transparent explanations,
              perturbation stability checks, and SHA-256 audited records.
            </p>
            <div className="relative mt-8 flex flex-wrap justify-center gap-3.5">
              <Link
                to="/dashboard"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-slate-900 px-6 text-sm font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-slate-950"
              >
                <span>Open Mission Control</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/dashboard/stability"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-slate-300 bg-white/80 px-6 text-sm font-semibold text-slate-800 transition hover:border-[#0284C7] dark:border-white/15 dark:bg-[#111D34] dark:text-slate-100"
              >
                <span>Explore Stability Lab</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter apiOnline={apiOnline} useMock={useMock} />

      {/* Guided Interactive Pitch Demo Tour Overlay */}
      {tourOpen && currentTourStep && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="OrbitGuard Live Pitch Guided Tour"
          data-testid="pitch-tour-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setTourOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-subtle bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-subtle pb-3">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0284C7] dark:text-[#22D3EE]">
                {currentTourStep.step}
              </span>
              <button
                type="button"
                onClick={() => setTourOpen(false)}
                aria-label="Close guided tour"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-secondary hover:bg-elevated hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <h3 className="mt-4 font-display text-xl font-bold text-ink">
              {currentTourStep.title}
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-secondary">
              {currentTourStep.body}
            </p>

            <div className="mt-5 flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {TOUR_STEPS.map((st, idx) => (
                  <button
                    key={st.step}
                    type="button"
                    aria-label={`Jump to tour step ${idx + 1}`}
                    onClick={() => setTourStep(idx)}
                    className={`h-2.5 rounded-full transition-all ${
                      idx === tourStep
                        ? "w-7 bg-[#0284C7] dark:bg-[#22D3EE]"
                        : "w-2.5 bg-subtle hover:bg-secondary"
                    }`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-2">
                {tourStep > 0 && (
                  <button
                    type="button"
                    onClick={() => setTourStep((prev) => prev - 1)}
                    className="min-h-[40px] rounded-xl border border-subtle bg-elevated px-3.5 text-xs font-semibold text-ink hover:border-accentCyan/50"
                  >
                    Back
                  </button>
                )}

                {tourStep < TOUR_STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setTourStep((prev) => prev + 1)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0284C7] px-4 text-xs font-semibold text-white hover:bg-[#0369A1] dark:bg-[#22D3EE] dark:text-[#05080F]"
                  >
                    <span>Next Step</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleLaunchPitchEvent}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white hover:opacity-90 dark:bg-[#2BB3A8] dark:text-[#05080F]"
                  >
                    <span>Open Demo Event ({resolvedPitchEventId})</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

