import { Moon, Sun } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";

interface ThemeToggleProps {
  variant?: "segmented" | "icon";
  className?: string;
  testId?: string;
}

export function ThemeToggle({
  variant = "icon",
  className = "",
  testId = "theme-toggle",
}: ThemeToggleProps) {
  const { theme, setTheme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  if (variant === "segmented") {
    return (
      <div
        role="group"
        aria-label="Color theme switcher"
        data-testid={testId}
        className={`inline-flex min-h-[44px] items-center rounded-xl border border-subtle bg-canvas/75 p-1 ${className}`}
      >
        <button
          type="button"
          onClick={() => setTheme("dark")}
          aria-pressed={isDark}
          aria-label="Use dark mode"
          className={`flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan ${
            isDark
              ? "bg-elevated text-ink shadow-sm"
              : "text-secondary hover:text-ink"
          }`}
        >
          <Moon className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Dark</span>
        </button>
        <button
          type="button"
          onClick={() => setTheme("light")}
          aria-pressed={!isDark}
          aria-label="Use light mode"
          className={`flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan ${
            !isDark
              ? "bg-surface text-ink shadow-sm"
              : "text-secondary hover:text-ink"
          }`}
        >
          <Sun className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Light</span>
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      data-testid={testId}
      aria-pressed={isDark}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={`flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-full border border-subtle bg-elevated/80 text-ink transition hover:border-accentCyan/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan ${className}`}
    >
      {isDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
