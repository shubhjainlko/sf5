// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "../context/ThemeContext";
import { LiteModeProvider } from "../context/LiteModeContext";
import { MOCK_EVALUATION } from "../mocks/sampleEvents";
import { LandingPage } from "./LandingPage";

describe("LandingPage", () => {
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

    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      value: MockIntersectionObserver,
    });
    Object.defineProperty(window, "ResizeObserver", {
      writable: true,
      value: MockResizeObserver,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders navbar, editorial hero, 4-step pipeline, and dynamic archive count", () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <LiteModeProvider>
            <LandingPage
              evaluation={MOCK_EVALUATION}
              apiOnline={true}
              useMock={false}
              pitchDemoEventId="11953"
            />
          </LiteModeProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByText("ORBITGUARD AI")).toBeTruthy();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /See every conjunction before it becomes a collision\./i,
      })
    ).toBeTruthy();
    expect(screen.getByTestId("landing-archive-stat").textContent).toContain(
      MOCK_EVALUATION.test_event_count.toLocaleString()
    );
    expect(screen.getByText("01")).toBeTruthy();
    expect(screen.getByText("Track")).toBeTruthy();
    expect(screen.getByText("02")).toBeTruthy();
    expect(screen.getByText("Freeze T-48h")).toBeTruthy();
    expect(screen.getByText("04")).toBeTruthy();
    expect(screen.getByText("Resolve")).toBeTruthy();
    expect(screen.getByTestId("landing-hero-visual")).toBeTruthy();
    const heroImg = screen.getByRole("img", {
      name: /OrbitGuard AI — AI-Powered Space Collision Risk Intelligence/i,
    });
    expect(heroImg.getAttribute("src")).toBe("/orbitguard-hero.jpg");
    const backdropImg = document.querySelector('img[src="/earth-orbit-bg.gif"]');
    expect(backdropImg).toBeTruthy();
    expect(screen.queryByText(/Live Triage Console Preview/i)).toBeNull();
  });

  it("falls back to ESA CDM label when live evaluation count is unavailable", () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <LiteModeProvider>
            <LandingPage
              evaluation={null}
              apiOnline={false}
              useMock={true}
            />
          </LiteModeProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId("landing-archive-stat").textContent).toContain("ESA CDM");
  });
});
