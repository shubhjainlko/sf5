import { Link } from "react-router-dom";
import { Orbit } from "lucide-react";

interface SiteFooterProps {
  apiOnline: boolean;
  useMock: boolean;
}

export function SiteFooter({ apiOnline, useMock }: SiteFooterProps) {
  const statusDotClass = apiOnline
    ? "bg-[#2BB3A8]"
    : useMock
      ? "bg-[#F2A93B]"
      : "bg-slate-400";

  const statusText = apiOnline
    ? "All systems operational"
    : useMock
      ? "Illustrative mock mode"
      : "Backend offline";

  return (
    <footer id="docs" className="relative overflow-hidden border-t border-subtle bg-surface/50 pt-16">
      <div className="relative z-10 mx-auto max-w-6xl px-4 pb-12 sm:px-6">
        <div className="grid gap-10 md:grid-cols-4">
          <div>
            <Link to="/" className="inline-flex items-center gap-2.5 text-ink">
              <Orbit className="h-5 w-5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
              <span className="font-display text-base font-bold">OrbitGuard AI</span>
            </Link>
            <p className="mt-3 text-xs leading-relaxed text-secondary">
              Decision support only. Final-CDM risk is a modeled proxy, not an observed physical collision.
              Operators approve every action.
            </p>
          </div>

          <div>
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-secondary">
              Platform
            </h3>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link to="/dashboard" className="text-ink/85 hover:text-[#22D3EE]">
                  Mission Control
                </Link>
              </li>
              <li>
                <Link to="/dashboard/events" className="text-ink/85 hover:text-[#22D3EE]">
                  Collision Center
                </Link>
              </li>
              <li>
                <Link to="/dashboard/stability" className="text-ink/85 hover:text-[#22D3EE]">
                  Stability Lab
                </Link>
              </li>
              <li>
                <Link to="/dashboard/tradeoff" className="text-ink/85 hover:text-[#22D3EE]">
                  Cost Trade-off
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-secondary">
              Project
            </h3>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link to="/dashboard/replay" className="text-ink/85 hover:text-[#22D3EE]">
                  Mission Replay
                </Link>
              </li>
              <li>
                <Link to="/dashboard/evaluation" className="text-ink/85 hover:text-[#22D3EE]">
                  Evaluation
                </Link>
              </li>
              <li>
                <Link to="/dashboard/audit" className="text-ink/85 hover:text-[#22D3EE]">
                  Audit Log
                </Link>
              </li>
              <li>
                <Link to="/login" className="text-ink/85 hover:text-[#22D3EE]">
                  Operator Sign In
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-secondary">
              Resources
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-secondary">
              <li>ESA Kelvins Challenge Dataset</li>
              <li>T-48h Firewall Enforcement</li>
              <li>TreeSHAP Driver Attribution</li>
              <li>5-Probe Stability Matrix</li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-subtle pt-6 text-xs text-secondary">
          <span>Neural Knights · StarForge SW-5</span>
          <div className="inline-flex items-center gap-2 font-mono text-xs text-ink">
            <span className={`h-2 w-2 rounded-full ${statusDotClass}`} aria-hidden="true" />
            <span>{statusText}</span>
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden text-center font-display text-[clamp(3.2rem,14vw,11rem)] font-bold leading-none tracking-tighter text-ink/[0.04]"
      >
        ORBITGUARD
      </div>
    </footer>
  );
}
