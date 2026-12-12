import { Moon, Sun } from "lucide-react";
import { useTheme } from "../context/ThemeContext";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <div
      role="group"
      aria-label="Color theme"
      data-testid="theme-toggle"
      className="inline-flex min-h-[44px] items-center gap-0.5 rounded-lg border border-subtle bg-elevated p-0.5 font-mono text-xs"
    >
      <button
        type="button"
        data-testid="theme-toggle-dark"
        onClick={() => setTheme("dark")}
        aria-pressed={isDark}
        aria-label="Activate Dark Mode (Mission Control)"
        title="Dark Mode (Mission Control Navy)"
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0369A1] dark:focus-visible:ring-[#38BDF8] ${
          isDark
            ? "bg-surface text-ink shadow-sm ring-1 ring-[#38BDF8]/50"
            : "text-muted hover:text-ink"
        }`}
      >
        <Moon
          className={`h-3.5 w-3.5 ${isDark ? "text-[#38BDF8]" : "text-muted"}`}
          aria-hidden="true"
        />
        <span>Dark</span>
      </button>

      <button
        type="button"
        data-testid="theme-toggle-light"
        onClick={() => setTheme("light")}
        aria-pressed={!isDark}
        aria-label="Activate Light Mode (Daylight Telemetry)"
        title="Light Mode (Daylight Telemetry)"
        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0369A1] dark:focus-visible:ring-[#38BDF8] ${
          !isDark
            ? "bg-surface text-ink shadow-sm ring-1 ring-[#0369A1]/40"
            : "text-muted hover:text-ink"
        }`}
      >
        <Sun
          className={`h-3.5 w-3.5 ${!isDark ? "text-[#B45309]" : "text-muted"}`}
          aria-hidden="true"
        />
        <span>Light</span>
      </button>
    </div>
  );
}
