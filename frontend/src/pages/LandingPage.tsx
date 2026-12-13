import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowRight,
  FileCheck2,
  Lock,
  Menu,
  PlayCircle,
  Radar,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { OrbitGuardBrand } from "../components/common/OrbitGuardBrand";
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
  const { motionReduced } = useLiteMode();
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

  const resampleCount =
    evaluation?.bootstrap_resamples !== undefined
      ? evaluation.bootstrap_resamples.toLocaleString()
      : "1,000";

  const resolvedPitchEventId =
    pitchDemoEventId ?? (useMock ? "EVT-00042" : "11953");

  const currentTourStep = TOUR_STEPS[tourStep] ?? TOUR_STEPS[0];

  function handleLaunchPitchEvent() {
    setTourOpen(false);
    onSelectPitchDemo?.(resolvedPitchEventId);
    navigate(`/dashboard/events/${encodeURIComponent(resolvedPitchEventId)}`);
  }

  return (
    <div className="bg-starfield min-h-screen bg-[#F4F7FB] text-slate-900 dark:bg-[#050914] dark:text-slate-100">
      {/* Floating Glassmorphic Pill Navbar */}
      <header className="sticky top-3 z-50 px-3 sm:top-4 sm:px-6">
        <nav
          aria-label="Primary Navigation"
          className="mx-auto flex max-w-6xl items-center justify-between rounded-full border border-slate-300/70 bg-white/85 px-4 py-2 shadow-[0_14px_40px_rgba(15,23,42,0.12)] backdrop-blur-md dark:border-white/10 dark:bg-[#0B1324]/85 dark:shadow-[0_18px_48px_rgba(2,6,23,0.55)]"
        >
          <Link
            to="/"
            className="flex min-h-[44px] items-center gap-2.5 rounded-full px-1.5 text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5CC2F2]"
          >
            <OrbitGuardBrand variant="lockup" size="md" label="ORBITGUARD AI" />
          </Link>

          <div className="hidden items-center gap-1 md:flex">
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
              className="flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-full border border-subtle bg-surface/80 text-ink md:hidden"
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
          <div className="mx-auto mt-2 max-w-6xl rounded-2xl border border-subtle bg-surface/95 p-3 shadow-2xl backdrop-blur-md md:hidden">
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
        {/* Split Hero Section: Editorial Value Prop + Live Mini-Console Preview */}
        <section
          id="overview"
          className="mx-auto grid max-w-7xl items-center gap-8 px-4 pb-12 pt-8 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:py-16"
        >
          <div className="flex flex-col items-start lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#0284C7]/35 bg-white/80 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-[#0284C7] shadow-sm dark:border-[#5CC2F2]/30 dark:bg-[#0B1324]/85 dark:text-[#5CC2F2]">
              <span
                className={`h-2 w-2 rounded-full bg-[#0284C7] dark:bg-[#5CC2F2] ${
                  motionReduced ? "" : "animate-pulse"
                }`}
                aria-hidden="true"
              />
              <span>StarForge SW-5 · T-48h Conjunction Triage</span>
            </div>

            <h1 className="mt-5 font-display text-4xl font-bold leading-[1.06] tracking-tight text-slate-950 dark:text-white sm:text-5xl">
              See every conjunction{" "}
              <span className="bg-gradient-to-r from-[#0284C7] via-[#38BDF8] to-[#F2A93B] bg-clip-text text-transparent dark:from-[#5CC2F2] dark:via-[#22D3EE] dark:to-[#F2A93B]">
                before it becomes a collision.
              </span>
            </h1>

            <p className="mt-4 max-w-lg text-base leading-relaxed text-slate-600 dark:text-slate-300">
              Freeze radar CDMs 48 hours early. Calibrated collision risk, verified under human sign-off.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3.5">
              <Link
                to="/dashboard"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#0284C7] px-6 text-sm font-semibold text-white shadow-[0_8px_28px_rgba(2,132,199,0.32)] transition hover:bg-[#0369A1] dark:bg-[#5CC2F2] dark:text-slate-950 dark:shadow-[0_0_28px_rgba(92,194,242,0.32)] dark:hover:bg-[#7DD3FC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
              >
                <span>Open Mission Control</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>

              <button
                type="button"
                data-testid="run-pitch-demo-btn"
                onClick={() => {
                  setTourStep(0);
                  setTourOpen(true);
                }}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-slate-300 bg-white/85 px-5 text-sm font-semibold text-slate-800 transition hover:border-[#0284C7] dark:border-white/15 dark:bg-[#0B1324]/85 dark:text-slate-100 dark:hover:border-[#5CC2F2]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
              >
                <PlayCircle className="h-4 w-4 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
                <span>Run Live Pitch Demo</span>
              </button>
            </div>

            {/* 4-Column Trust Signals Strip (+ optional 5th stored leadtime KPI) */}
            <div
              className={`mt-9 grid w-full grid-cols-2 gap-3 border-t border-slate-300/70 pt-6 dark:border-white/10 ${
                leadtimeHeadline ? "sm:grid-cols-5" : "sm:grid-cols-4"
              }`}
            >
              <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/75">
                <div className="font-mono text-lg font-bold tabular-nums text-slate-950 dark:text-white">
                  T-48h
                </div>
                <div className="mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  Zero-Leakage Firewall
                </div>
              </div>

              <div
                data-testid="landing-archive-stat"
                className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/75"
              >
                <div className="font-mono text-lg font-bold tabular-nums text-[#0284C7] dark:text-[#5CC2F2]">
                  {archiveMetricValue}
                </div>
                <div className="mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  Held-out events
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/75">
                <div className="font-mono text-lg font-bold tabular-nums text-[#0F766E] dark:text-[#2BB3A8]">
                  {recallValue}
                </div>
                <div className="mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  {recallCiSub}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/75">
                <div className="font-mono text-lg font-bold tabular-nums text-[#B45309] dark:text-[#F2A93B]">
                  {resampleCount}
                </div>
                <div className="mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  Bootstrap resamples
                </div>
              </div>

              {leadtimeHeadline && (
                <div
                  data-testid="landing-leadtime-stat"
                  className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/75"
                >
                  <div className="font-mono text-lg font-bold tabular-nums text-[#0284C7] dark:text-[#22D3EE]">
                    {leadtimeHeadline}
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                    Early threat recall
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Cinematic OrbitGuard AI Showcase Visual */}
          <div className="lg:col-span-6">
            <div className="relative">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-3 rounded-[2rem] bg-gradient-to-tr from-[#22D3EE]/20 via-transparent to-[#F2A93B]/15 blur-2xl"
              />
              <div
                data-testid="landing-hero-visual"
                className="relative overflow-hidden rounded-3xl border border-slate-300/80 bg-[#05080F] shadow-[0_24px_80px_rgba(2,6,23,0.45)] dark:border-white/15"
              >
                <img
                  src="/orbitguard-hero.jpg"
                  alt="OrbitGuard AI — AI-Powered Space Collision Risk Intelligence"
                  className="block aspect-[16/10] w-full object-cover"
                />
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#070C16]/90 px-5 py-3 text-xs">
                  <span className="font-mono font-medium uppercase tracking-wider text-slate-300">
                    T-48h Decision Intelligence
                  </span>
                  <Link
                    to={`/dashboard/events/${encodeURIComponent(resolvedPitchEventId)}`}
                    className="inline-flex items-center gap-1.5 font-semibold text-[#5CC2F2] transition hover:text-white"
                  >
                    <span>Open Live Queue</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How it works — 4-Step Pipeline */}
        <section id="pipeline" className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-18">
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
                  className="group rounded-2xl border border-slate-200 bg-white/90 p-6 shadow-sm backdrop-blur-md transition hover:border-[#0284C7]/50 dark:border-white/10 dark:bg-[#0C1424]/85 dark:hover:border-[#5CC2F2]/45"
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

        {/* Closing Gradient CTA Banner */}
        <section id="stability" className="mx-auto max-w-6xl px-4 pb-20 pt-4 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white/90 px-6 py-14 text-center shadow-lg dark:border-white/10 dark:bg-[#0B1324]/90 sm:px-12">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[440px] -translate-x-1/2 rounded-full bg-gradient-to-r from-[#5CC2F2]/20 via-[#8B8CF8]/18 to-[#F2A93B]/18 blur-3xl"
            />
            <h2 className="relative mx-auto max-w-3xl font-display text-3xl font-bold tracking-tight sm:text-5xl">
              <span className="bg-gradient-to-r from-[#0284C7] via-[#2563EB] to-[#D97706] bg-clip-text text-transparent dark:from-[#5CC2F2] dark:via-[#8B8CF8] dark:to-[#F2A93B]">
                Predict Early. Decide Intelligently. Preserve Satellites.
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

