// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { PolicySelector } from "../components/layout/PolicySelector";
import { PolicyProvider } from "../context/PolicyContext";
import { ThemeProvider } from "../context/ThemeContext";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    fetchPolicies: vi.fn(async () => ({
      active_model_version: "og-phase4c-6bcce1e51daf-48h",
      policies: [
        {
          id: "kelvins_esa" as const,
          name: "Kelvins / ESA Convention",
          description: "High-risk conjunction threshold at final log10(Pc) >= -6.0 (1e-6).",
          red_log10: -6.0,
          red_pc: 1e-6,
          watch_log10: null,
          watch_pc: null,
          attention_log10: null,
          attention_pc: null,
          source_note: "ESA Kelvins convention",
          cost_ratio_default: 20.0,
          allow_custom_threshold: false,
        },
        {
          id: "nasa_cara" as const,
          name: "NASA CARA-Style",
          description: "Red manoeuvre threshold at Pc >= 1e-4 (-4.0); Watch/Plan tier at Pc >= 7e-5 (-4.155).",
          red_log10: -4.0,
          red_pc: 1e-4,
          watch_log10: -4.154901959985743,
          watch_pc: 7e-5,
          attention_log10: -7.0,
          attention_pc: 1e-7,
          source_note: "NASA CARA-style, as publicly documented; thresholds can be mission-specific.",
          cost_ratio_default: 20.0,
          allow_custom_threshold: false,
        },
      ],
    })),
  };
});

describe("PolicySelector", () => {
  it("opens source note popover and fires callback on policy switch", async () => {
    const onPolicySelected = vi.fn();
    render(
      <MemoryRouter>
        <ThemeProvider>
          <PolicyProvider>
            <PolicySelector onPolicySelected={onPolicySelected} />
          </PolicyProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    const select = await screen.findByTestId("policy-selector");
    fireEvent.change(select, { target: { value: "nasa_cara" } });
    expect(onPolicySelected).toHaveBeenCalledWith("nasa_cara", 20.0);

    fireEvent.click(screen.getByTestId("policy-source-info"));
    await waitFor(() => {
      expect(screen.getByTestId("policy-source-popover")).toBeInTheDocument();
    });
    expect(screen.getByText(/NASA CARA-style, as publicly documented/i)).toBeInTheDocument();
  });
});
