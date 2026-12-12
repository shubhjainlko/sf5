import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Menu, Moon, Orbit, Sun, X } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { useLiteMode } from "../../context/LiteModeContext";

const SECTION_LINKS = [
  { label: "Product", href: "#product" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Stability", href: "#stability" },
  { label: "Docs", href: "#docs" },
] as const;

export function LandingNav() {
  const { theme, toggleTheme } = useTheme();
  const { liteMode } = useLiteMode();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    function handleScroll() {
      setScrolled(window.scrollY > 24);
    }
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  return (
    <header className="fixed inset-x-0 top-3 z-50 px-3 sm:top-4 sm:px-6">
      <nav
        aria-label="Primary Navigation"
        className={`mx-auto flex max-w-6xl items-center justify-between rounded-full border px-4 py-2 transition-all duration-300 ${
          scrolled || mobileOpen
            ? "glass-overlay border-subtle shadow-[0_18px_48px_rgba(2,6,23,0.45)]"
            : "border-subtle/50 bg-surface/55 backdrop-blur-md"
        }`}
      >
        <Link
          to="/"
          className="flex min-h-[44px] items-center gap-2.5 rounded-full px-1.5 text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-accentCyan/40 bg-accentCyan/10 text-[#0284C7] dark:text-[#22D3EE]">
            <Orbit className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="font-display text-sm font-bold tracking-tight sm:text-base">
            OrbitGuard AI
          </span>
          {liteMode && (
            <span className="hidden rounded-full border border-subtle px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-secondary sm:inline-flex">
              Lite
            </span>
          )}
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          {SECTION_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-medium text-secondary transition hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
            >
              {item.label}
            </a>
          ))}
          <Link
            to="/dashboard"
            className="flex min-h-[44px] items-center rounded-full px-3 text-sm font-medium text-[#0284C7] transition hover:text-ink dark:text-[#22D3EE] focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            Dashboard
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            data-testid="landing-theme-toggle"
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-subtle bg-elevated/70 text-ink transition hover:border-accentCyan/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <Link
            to="/login"
            className="hidden min-h-[44px] items-center justify-center rounded-full bg-slate-900 px-5 text-sm font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-slate-950 sm:inline-flex focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
          >
            Sign In
          </Link>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-subtle bg-elevated/70 text-ink md:hidden"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </nav>

      {mobileOpen && (
        <div className="glass-overlay mx-auto mt-2 max-w-6xl rounded-2xl border border-subtle p-3 shadow-2xl md:hidden">
          <div className="flex flex-col gap-1">
            {SECTION_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium text-secondary hover:bg-elevated hover:text-ink"
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/dashboard"
              onClick={() => setMobileOpen(false)}
              className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-[#0284C7] hover:bg-elevated dark:text-[#22D3EE]"
            >
              Dashboard
            </Link>
            <Link
              to="/login"
              onClick={() => setMobileOpen(false)}
              className="mt-1 flex min-h-[44px] items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-white dark:text-slate-950"
            >
              Sign In
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
