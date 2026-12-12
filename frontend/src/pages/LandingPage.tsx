import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowRight,
  FileCheck2,
  Menu,
  Orbit,
  PlayCircle,
  Radar,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { EvaluationReportResponse, HealthResponse } from "../types/api";
import { useLiteMode } from "../context/LiteModeContext";
import { getScrollRevealVariants } from "../motion";
import { OrbitalGlobe3D } from "../components/globe/OrbitalGlobe3D";
import { ThemeToggle } from "../components/layout/ThemeToggle";
import { SiteFooter } from "../components/layout/SiteFooter";

export interface LandingPageProps {
  evaluation: EvaluationReportResponse | null;
  health?: HealthResponse | null;
  totalEvents?: number;
  pitchDemoEventId?: string | null;
  apiOnline: boolean;
  useMock: boolean;
  onSelectPitchDemo?: (eventId: string) => void;
}

const PIPELINE_STEPS = [
  {
    number: "01",
    title: "Ingest & Firewall",
    description:
      "Truncate Conjunction Data Messages strictly at T-48h before closest approach to block temporal data leakage.",
    icon: Radar,
  },
  {
    number: "02",
    title: "Dual-Model Predict",
    description:
      "Forecast final recorded CDM risk log10 with conformal bounds and calibrated manoeuvre probability.",
    icon: ShieldAlert,
  },
  {
    number: "03",
    title: "Stability Stress-Test",
    description:
      "Perturb CDM sequences and cost policies in Stability Lab to catch fragile calls before burn planning.",
    icon: SlidersHorizontal,
  },
  {
    number: "04",
    title: "Human Decision & Audit",
    description:
      "Operators approve or override every advisory warning with SHA-256 provenance logged to SQLite.",
    icon: FileCheck2,
  },
] as const;

export function LandingPage({
  evaluation,
  health = null,
  totalEvents = 0,
  pitchDemoEventId = null,
  apiOnline,
  useMock,
  onSelectPitchDemo,
}: LandingPageProps) {
  const navigate = useNavigate();
  const { motionReduced } = useLiteMode();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const liveEventCount =
    evaluation?.test_event_count ??
    (typeof health?.metrics.events === "number" ? health.metrics.events : null) ??
    (!useMock && totalEvents > 0 ? totalEvents : null);

  const archiveMetricValue =
    liveEventCount !== null && liveEventCount > 0
      ? liveEventCount.toLocaleString()
      : "ESA CDM";

  const resolvedPitchEventId =
    pitchDemoEventId ?? (useMock ? "EVT-00042" : "11953");

  function handleRunPitchDemo() {
    onSelectPitchDemo?.(resolvedPitchEventId);
    navigate(`/dashboard/events/${encodeURIComponent(resolvedPitchEventId)}`);
  }

  return (
    <div className="bg-starfield min-h-screen bg-[#F4F7FB] text-slate-900 dark:bg-[#050914] dark:text-slate-100">
      {/* Floating Glassmorphic Pill Navbar */}
      <header className="sticky top-3 z-50 px-3 sm:top-4 sm:px-6">
        <nav
          aria-label="Primary Navigation"
          className="mx-auto flex max-w-6xl items-center justify-between rounded-full border border-slate-300/70 bg-white/80 px-4 py-2 shadow-[0_14px_40px_rgba(15,23,42,0.12)] backdrop-blur-md dark:border-white/10 dark:bg-[#0B1324]/80 dark:shadow-[0_18px_48px_rgba(2,6,23,0.55)]"
        >
          <Link
            to="/"
            className="flex min-h-[44px] items-center gap-2.5 rounded-full px-1.5 text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5CC2F2]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#0284C7]/40 bg-[#0284C7]/10 text-[#0284C7] dark:border-[#5CC2F2]/40 dark:bg-[#5CC2F2]/10 dark:text-[#5CC2F2]">
              <Orbit className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display text-sm font-bold tracking-tight sm:text-base">
              ORBITGUARD AI
            </span>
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
              Pipeline
            </a>
            <Link
              to="/dashboard/stability"
              className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-medium text-secondary transition hover:text-ink"
            >
              Stability Lab
            </Link>
            <Link
              to="/dashboard"
              className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-medium text-[#0284C7] transition hover:text-ink dark:text-[#5CC2F2]"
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
                Pipeline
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
        {/* Split Hero Section */}
        <section
          id="overview"
          className="mx-auto grid min-h-[calc(100vh-5.5rem)] max-w-7xl items-center gap-8 px-4 pb-12 pt-8 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:pb-16"
        >
          <div className="flex flex-col items-start lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#0284C7]/35 bg-white/80 px-3.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0284C7] shadow-sm dark:border-[#5CC2F2]/30 dark:bg-[#0B1324]/85 dark:text-[#5CC2F2]">
              <span
                className={`h-2 w-2 rounded-full bg-[#0284C7] dark:bg-[#5CC2F2] ${
                  motionReduced ? "" : "animate-pulse"
                }`}
                aria-hidden="true"
              />
              <span>STARFORGE SW-5 · T-48H CONJUNCTION INTELLIGENCE</span>
            </div>

            <h1 className="mt-5 font-display text-4xl font-bold leading-[1.04] tracking-tight text-slate-950 dark:text-white sm:text-5xl lg:text-6xl">
              See every conjunction{" "}
              <span className="bg-gradient-to-r from-[#0284C7] via-[#38BDF8] to-[#F2A93B] bg-clip-text text-transparent dark:from-[#5CC2F2] dark:via-[#22D3EE] dark:to-[#F2A93B]">
                before it becomes a collision.
              </span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:text-lg">
              Enforce a hard 48-hour data firewall, score final CDM risk trajectories with
              calibrated uncertainty, and stress-test advisory decisions before committing thruster fuel.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Link
                to="/dashboard"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#0284C7] px-6 text-sm font-semibold text-white shadow-[0_8px_28px_rgba(2,132,199,0.32)] transition hover:bg-[#0369A1] dark:bg-[#5CC2F2] dark:text-slate-950 dark:shadow-[0_0_28px_rgba(92,194,242,0.32)] dark:hover:bg-[#7DD3FC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
              >
                <span>Continue to Mission Control</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>

              <button
                type="button"
                onClick={handleRunPitchDemo}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-slate-300 bg-white/80 px-5 text-sm font-medium text-slate-800 transition hover:border-[#0284C7] dark:border-white/15 dark:bg-[#0B1324]/80 dark:text-slate-100 dark:hover:border-[#5CC2F2]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A93B]"
              >
                <PlayCircle className="h-4 w-4 text-[#B45309] dark:text-[#F2A93B]" aria-hidden="true" />
                <span>Run Live Pitch Demo</span>
              </button>
            </div>

            {/* 4-Column Architectural Metrics Strip */}
            <div className="mt-10 grid w-full grid-cols-2 gap-3 border-t border-slate-300/70 pt-6 dark:border-white/10 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200/80 bg-white/75 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/70">
                <div className="font-mono text-lg font-bold tabular-nums text-slate-950 dark:text-white">
                  T-48 HRS
                </div>
                <div className="mt-0.5 text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Strict Leakage Firewall
                </div>
              </div>

              <div
                data-testid="landing-archive-stat"
                className="rounded-xl border border-slate-200/80 bg-white/75 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/70"
              >
                <div className="font-mono text-lg font-bold tabular-nums text-[#0284C7] dark:text-[#5CC2F2]">
                  {archiveMetricValue}
                </div>
                <div className="mt-0.5 text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Conjunction Archive
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-white/75 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/70">
                <div className="font-mono text-lg font-bold tabular-nums text-[#B45309] dark:text-[#F2A93B]">
                  5+ CHECKS
                </div>
                <div className="mt-0.5 text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Decision Stability Lab
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-white/75 px-3.5 py-3 dark:border-white/10 dark:bg-[#0B1324]/70">
                <div className="font-mono text-lg font-bold tabular-nums text-[#0F766E] dark:text-[#2BB3A8]">
                  HUMAN-FIRST
                </div>
                <div className="mt-0.5 text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  Audited Go / No-Go
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Seamless 3D Revolving Earth + Assembling Modular Satellites */}
          <div className="lg:col-span-6">
            <OrbitalGlobe3D mode="hero" heightClassName="h-[380px] sm:h-[470px] lg:h-[560px]" />
          </div>
        </section>

        {/* 4-Step Pipeline Section */}
        <section id="pipeline" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="mb-10 max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#0284C7] dark:text-[#5CC2F2]">
              Zero-Leakage Triage Pipeline
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-4xl">
              From raw CDM to auditable decision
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
                    <span className="font-mono text-xs font-semibold tracking-widest text-slate-500 dark:text-slate-400">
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
    </div>
  );
}
