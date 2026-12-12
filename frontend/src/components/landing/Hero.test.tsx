// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { LiteModeProvider } from "../../context/LiteModeContext";
import { MOCK_EVALUATION } from "../../mocks/sampleEvents";
import { Hero } from "./Hero";

function renderHero(options?: {
  route?: string;
  evaluation?: typeof MOCK_EVALUATION | null;
}) {
  const route = options?.route ?? "/";
  const evaluation = options?.evaluation === undefined ? MOCK_EVALUATION : options.evaluation;

  return render(
    <MemoryRouter initialEntries={[route]}>
      <LiteModeProvider>
        <Hero evaluation={evaluation} />
      </LiteModeProvider>
    </MemoryRouter>
  );
}

describe("landing/Hero", () => {
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    class MockIntersectionObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      value: MockIntersectionObserver,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the three headline lines in exact order with gradient on the second line", () => {
    renderHero();

    const heading = screen.getByRole("heading", { level: 1 });
    const lineSpans = Array.from(heading.querySelectorAll(":scope > span"));
    expect(lineSpans).toHaveLength(3);
    expect(lineSpans.map((el) => el.textContent?.trim())).toEqual([
      "Every warning.",
      "One clear call.",
      "48 hours early.",
    ]);

    const secondLine = lineSpans[1];
    expect(secondLine).toBeDefined();
    expect(secondLine?.className).toContain("bg-gradient-to-r");
    expect(secondLine?.className).toContain("from-cyan-400");
    expect(secondLine?.className).toContain("to-violet-400");
    expect(secondLine?.className).toContain("bg-clip-text");
    expect(secondLine?.className).toContain("text-transparent");
  });

  it("hides held-out events stat when evaluation is unavailable and displays real count when provided", () => {
    const first = renderHero({ evaluation: null });
    expect(screen.queryByTestId("hero-stat-heldOut")).toBeNull();
    expect(screen.getByTestId("hero-stat-firewall")).toBeTruthy();
    expect(screen.getByTestId("hero-stat-stressTests")).toBeTruthy();
    expect(screen.getByTestId("hero-stat-auditTrail")).toBeTruthy();
    first.unmount();

    renderHero({ evaluation: MOCK_EVALUATION });
    const heldOut = screen.getByTestId("hero-stat-heldOut");
    expect(heldOut.textContent).toContain("Held-out events tested");
  });

  it("renders primary and secondary CTAs with exact href targets and supports A/B headline variants", () => {
    const view1 = renderHero({ route: "/" });
    const primary = screen.getByRole("link", { name: /Open Mission Control/i });
    const secondary = screen.getByRole("link", { name: /Watch the 60-sec replay/i });
    expect(primary.getAttribute("href")).toBe("/dashboard");
    expect(secondary.getAttribute("href")).toBe("/dashboard/replay?autoplay=1");
    view1.unmount();

    const view2 = renderHero({ route: "/?h=2" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Turn every warning");
    view2.unmount();

    renderHero({ route: "/?h=3" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Stay in command.");
  });
});
