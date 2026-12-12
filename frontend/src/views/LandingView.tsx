import { useRef } from "react";
import { useScroll } from "framer-motion";
import type { EvaluationReportResponse } from "../types/api";
import { LandingNav } from "../components/LandingNav";
import { Hero } from "../components/landing/Hero";
import { HeroEarth } from "../components/HeroEarth";
import { ScrollSteps } from "../components/ScrollSteps";
import { StatStrip } from "../components/StatStrip";
import { CtaBand } from "../components/CtaBand";
import { SiteFooter } from "../components/SiteFooter";

interface LandingViewProps {
  evaluation: EvaluationReportResponse | null;
  apiOnline: boolean;
  useMock: boolean;
}

export function LandingView({ evaluation, apiOnline, useMock }: LandingViewProps) {
  const heroRef = useRef<HTMLElement>(null);

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });

  return (
    <div className="bg-starfield min-h-screen bg-canvas text-ink">
      <LandingNav />

      <main className="relative">
        <section
          id="product"
          ref={heroRef}
          className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 pb-16 pt-28 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:pb-24 lg:pt-32"
        >
          <div className="lg:col-span-6">
            <Hero evaluation={evaluation} scrollProgress={scrollYProgress} />
          </div>

          <div className="lg:col-span-6">
            <HeroEarth scrollProgress={scrollYProgress} />
          </div>
        </section>

        <ScrollSteps />

        <StatStrip variant="cyan-feature" evaluation={evaluation} useMock={useMock} />

        <CtaBand />
      </main>

      <SiteFooter apiOnline={apiOnline} useMock={useMock} />
    </div>
  );
}
