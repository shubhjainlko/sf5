// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { LiteModeProvider } from "../../context/LiteModeContext";
import { ThemeProvider } from "../../context/ThemeContext";
import { MOCK_EVALUATION, MOCK_EVENT_DETAILS } from "../../mocks/sampleEvents";
import type { AuditLogEntry } from "../../types/api";
import { AuditLogView } from "../../views/AuditLogView";
import { ContextBreadcrumb } from "../layout/ContextBreadcrumb";
import { computeConfidenceReadout } from "../../utils/format";
import { TradeoffSlider } from "./TradeoffSlider";
import { VerdictCard } from "./VerdictCard";

describe("Decision sign-off, operating curve, and deduplicated audit views", () => {
  afterEach(() => {
    cleanup();
  });

  it("VerdictCard blocks empty rationale, accepts meaningful rationale, and toggles explainer", async () => {
    const onApprove = vi.fn().mockResolvedValue(undefined);
    const onOverride = vi.fn().mockResolvedValue(undefined);
    const onDefer = vi.fn();
    const summary = MOCK_EVENT_DETAILS["EVT-00042"]!.summary;

    render(
      <ThemeProvider>
        <LiteModeProvider>
          <VerdictCard
            summary={summary}
            decisionThreshold={0.0476}
            submitting={false}
            onApprove={onApprove}
            onOverride={onOverride}
            onDefer={onDefer}
            onOpenWhy={() => undefined}
          />
        </LiteModeProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByTestId("approve-btn"));
    expect(screen.getByRole("alert").textContent).toContain("at least 5 characters");
    expect(onApprove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /What does P\(high risk\) vs Confidence mean\?/i }));
    expect(screen.getByRole("dialog", { name: /Probability and Confidence glossary/i })).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Audit Rationale/i), {
      target: { value: "Verified upward risk slope at T-48h cutoff; manoeuvre prudent." },
    });
    fireEvent.click(screen.getByTestId("approve-btn"));

    await waitFor(() => {
      expect(onApprove).toHaveBeenCalledWith(
        "Verified upward risk slope at T-48h cutoff; manoeuvre prudent."
      );
    });

    fireEvent.click(screen.getByTestId("defer-btn"));
    expect(onDefer).toHaveBeenCalledTimes(1);
  });

  it("TradeoffSlider renders Operating Curve path, active marker, and table toggle for event 6124", () => {
    const selected6124 = {
      ...MOCK_EVENT_DETAILS["EVT-00042"]!.summary,
      event_id: "6124",
      manoeuvre_probability: 0.0078,
      decision: "SAFE" as const,
    };

    render(
      <ThemeProvider>
        <LiteModeProvider>
          <TradeoffSlider
            activeCostRatio={20}
            defaultCostRatio={20}
            onCostRatioChange={() => undefined}
            selectedEvent={selected6124}
            evaluationReport={MOCK_EVALUATION}
            loadingEvaluation={false}
            showingIllustrative={false}
            onRunEvaluation={() => undefined}
          />
        </LiteModeProvider>
      </ThemeProvider>
    );

    expect(screen.getByText(/Event 6124/i)).toBeTruthy();
    expect(screen.getByText(/Current \(20:1\)/i)).toBeTruthy();
    expect(screen.getByRole("img", { name: /operating trade-off curve/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Data table/i }));
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("AuditLogView separates completed actions from repeated pending assessments and verifies hashes", async () => {
    const digestHex = "a".repeat(64);
    const entries: AuditLogEntry[] = [
      {
        id: 1,
        event_id: "11953",
        action: "PENDING",
        recommended_decision: "MANOEUVRE",
        final_decision: "MANOEUVRE",
        manoeuvre_probability: 0.78,
        predicted_final_log10_risk: -5.2,
        decision_threshold: 0.0476,
        cost_ratio: 20,
        model_version: "og-phase4c-6bcce1e51daf-48h",
        data_hash: digestHex,
        operator_note: "Pending operator sign-off.",
        created_at: "2026-12-13T00:01:00Z",
      },
      {
        id: 2,
        event_id: "11953",
        action: "PENDING",
        recommended_decision: "MANOEUVRE",
        final_decision: "MANOEUVRE",
        manoeuvre_probability: 0.78,
        predicted_final_log10_risk: -5.2,
        decision_threshold: 0.0476,
        cost_ratio: 20,
        model_version: "og-phase4c-6bcce1e51daf-48h",
        data_hash: digestHex,
        operator_note: "Pending operator sign-off.",
        created_at: "2026-12-13T00:02:00Z",
      },
      {
        id: 3,
        event_id: "6124",
        action: "APPROVE",
        recommended_decision: "SAFE",
        final_decision: "SAFE",
        manoeuvre_probability: 0.0078,
        predicted_final_log10_risk: -21.7,
        decision_threshold: 0.0476,
        cost_ratio: 20,
        model_version: "og-phase4c-6bcce1e51daf-48h",
        data_hash: digestHex,
        operator_note: "Confirmed low collision risk and nominal covariance.",
        created_at: "2026-12-13T00:05:00Z",
      },
    ];

    render(
      <MemoryRouter>
        <ThemeProvider>
          <LiteModeProvider>
            <AuditLogView
              entries={entries}
              loading={false}
              onRefresh={() => undefined}
              onInspectEvent={() => undefined}
              detail={MOCK_EVENT_DETAILS["EVT-00042"]!}
              evaluationReport={MOCK_EVALUATION}
              activeCostRatio={20}
              onCostRatioChange={() => undefined}
              apiOnline
              isMockMode={false}
              onRunEvaluation={() => undefined}
            />
          </LiteModeProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByText(/Recorded Operator Decisions \(1\)/i)).toBeTruthy();
    expect(screen.getAllByText(/Confirmed low collision risk/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Pending operator sign-off/i)).toBeNull();

    const verifyButtons = screen.getAllByRole("button", { name: /Check hash format/i });
    fireEvent.click(verifyButtons[0]!);
    await waitFor(() => {
      expect(screen.getAllByText(/Valid.*format/i).length).toBeGreaterThan(0);
    });
  });

  it("demotes confidence band when stability is FRAGILE and renders 3 dynamic demo preset buttons", () => {
    const firm = computeConfidenceReadout(0.00005, 0.0476, 5, "FIRM");
    const fragile = computeConfidenceReadout(0.00005, 0.0476, 5, "FRAGILE");
    expect(firm.label).toBe("HIGH");
    expect(fragile.label).toBe("MEDIUM");

    const onSelectEvent = vi.fn();
    render(
      <MemoryRouter>
        <ContextBreadcrumb
          sectionGroup="Monitor"
          pageLabel="Mission Control"
          events={[MOCK_EVENT_DETAILS["EVT-00042"]!.summary]}
          curatedDemos={{
            low_risk_event_id: "860",
            rising_risk_event_id: "EVT-DEMO-THREAT",
            fragile_event_id: "7477",
          }}
          selectedEventId="EVT-DEMO-THREAT"
          selectedSummary={MOCK_EVENT_DETAILS["EVT-00042"]!.summary}
          onSelectEvent={onSelectEvent}
        />
      </MemoryRouter>
    );

    expect(screen.getByTestId("preset-btn-low_risk").textContent).toContain("1: No Manoeuvre (860)");
    expect(screen.getByTestId("preset-btn-rising_risk").textContent).toContain(
      "2: Manoeuvre / Baseline Miss (EVT-DEMO-THREAT)"
    );
    expect(screen.getByTestId("preset-btn-fragile").textContent).toContain(
      "3: Fragile / Slider Flip (7477)"
    );

    fireEvent.click(screen.getByTestId("preset-btn-fragile"));
    expect(onSelectEvent).toHaveBeenCalledWith("7477");
  });
});
