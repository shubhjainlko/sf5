import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, ShieldCheck } from "lucide-react";
import { OrbitGuardBrand } from "../components/common/OrbitGuardBrand";
import { useLiteMode } from "../context/LiteModeContext";
import { PAGE_TRANSITION, getPressProps } from "../motion";

export const CALLSIGN_STORAGE_KEY = "orbitguard-callsign";

export function readStoredCallsign(): string {
  if (typeof window === "undefined") {
    return "FD-OPS-01";
  }
  try {
    const saved = window.localStorage.getItem(CALLSIGN_STORAGE_KEY);
    return saved && saved.trim().length > 0 ? saved.trim() : "FD-OPS-01";
  } catch {
    return "FD-OPS-01";
  }
}

export function LoginView() {
  const navigate = useNavigate();
  const { motionReduced, liteMode, toggleLiteMode } = useLiteMode();
  const pressProps = getPressProps(motionReduced);
  const [callsign, setCallsign] = useState<string>(readStoredCallsign);
  const [consoleRole, setConsoleRole] = useState<"Flight Dynamics" | "Conjunction Analyst">("Flight Dynamics");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = callsign.trim() || "FD-OPS-01";
    try {
      window.localStorage.setItem(CALLSIGN_STORAGE_KEY, cleaned);
    } catch {
      // Ignore storage failures
    }
    navigate("/dashboard");
  }

  return (
    <div className="bg-starfield flex min-h-screen flex-col justify-center bg-canvas px-4 py-12 text-ink">
      <motion.div
        initial={motionReduced ? { opacity: 0 } : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={PAGE_TRANSITION}
        className="mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl"
      >
        <div className="relative bg-[#05080F]">
          <img
            src="/orbitguard-hero.jpg"
            alt="OrbitGuard AI Orbital Conjunction Intelligence"
            className="block aspect-[21/9] w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#05080F]/90 to-transparent"
          />
        </div>

        <div className="p-7">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <OrbitGuardBrand variant="icon" size="lg" label="OrbitGuard AI" />
            <div>
              <h1 className="font-display text-lg font-bold text-ink">OrbitGuard AI</h1>
              <p className="font-mono text-[11px] uppercase tracking-wider text-secondary">
                Operator Console Sign-In
              </p>
            </div>
          </div>

          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 text-xs font-medium text-secondary hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Overview
          </Link>
        </div>

        <form onSubmit={handleSubmit} className="mt-7 space-y-5">
          <div>
            <label
              htmlFor="operator-callsign"
              className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-secondary"
            >
              Operator Callsign (Logged to Audit Trail)
            </label>
            <input
              id="operator-callsign"
              type="text"
              value={callsign}
              onChange={(e) => setCallsign(e.target.value)}
              maxLength={24}
              placeholder="FD-OPS-01"
              className="mt-2 h-11 w-full rounded-xl border border-subtle bg-elevated px-3.5 font-mono text-sm text-ink focus:border-accentCyan focus:outline-none"
            />
          </div>

          <div>
            <span className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-secondary">
              Desk Assignment
            </span>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(["Flight Dynamics", "Conjunction Analyst"] as const).map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setConsoleRole(role)}
                  aria-pressed={consoleRole === role}
                  className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition ${
                    consoleRole === role
                      ? "border-accentCyan bg-accentCyan/12 text-ink"
                      : "border-subtle bg-elevated text-secondary hover:text-ink"
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-subtle bg-elevated/65 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-semibold text-ink">Lite Graphics Mode</div>
              <div className="text-[11px] text-secondary">Swap 3D WebGL globes for static vector views</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Lite graphics mode"
              aria-checked={liteMode}
              onClick={toggleLiteMode}
              className={`min-h-[44px] min-w-[64px] rounded-full border px-3 font-mono text-xs font-semibold transition ${
                liteMode
                  ? "border-accentCyan bg-accentCyan/20 text-ink"
                  : "border-subtle bg-surface text-secondary"
              }`}
            >
              {liteMode ? "ON" : "OFF"}
            </button>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-subtle bg-canvas/70 px-3.5 py-3 text-xs text-secondary">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E] dark:text-[#2BB3A8]" aria-hidden="true" />
            <span>Recommendation only. An operator approves every manoeuvre decision.</span>
          </div>

          <motion.button
            {...pressProps}
            type="submit"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-slate-900 px-6 text-sm font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            Enter Mission Control
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </motion.button>
        </form>
        </div>
      </motion.div>
    </div>
  );
}
