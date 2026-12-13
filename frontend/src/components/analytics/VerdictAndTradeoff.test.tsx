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
import { EvaluationView } from "../../views/EvaluationView";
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

  it("VerdictCard renders canonical 4/5 FIRM stability and confidence demotion note", () => {
    const summary = {
      ...MOCK_EVENT_DETAILS["EVT-00042"]!.summary,
      stability_status: "FIRM" as const,
      stability_score: 0.8,
      stability_passed: 4,
      stability_total: 5,
      confidence_band: "MEDIUM" as const,
      confidence_demoted: true,
    };

    render(
      <ThemeProvider>
        <LiteModeProvider>
          <VerdictCard
            summary={summary}
            decisionThreshold={0.0476}
            submitting={false}
            onApprove={async () => undefined}
            onOverride={async () => undefined}
            onOpenWhy={() => undefined}
          />
        </LiteModeProvider>
      </ThemeProvider>
    );

    expect(screen.getByTestId("verdict-stability-badge").textContent).toBe("4/5 FIRM");
    expect(screen.getByTestId("confidence-demotion-note").textContent).toContain(
      "Lowered 1 level due to stability review flag."
    );
  });

  it("EvaluationView renders live SQLite run provenance, low-power badge, and Not enough data for nulls", () => {
    const evalWithPhase1 = {
      ...MOCK_EVALUATION,
      phase1_evaluation: {
        run_id: "1b39ea70-c111-471e-a26f-ab38f0e78031",
        evaluated_at_utc: "2026-12-13T10:00:00Z",
        created_at_utc: "2026-12-13T10:00:00Z",
        split_name: "test",
        model_version: "og-39134641b33c-48h",
        dataset_sha256: "abc123",
        dataset_label: "ESA Kelvins Zenodo 4463683",
        is_synthetic: false,
        n_events_total: 1792,
        n_events_eligible: 1261,
        n_events: 1261,
        n_pos: 9,
        low_positive_warning: true,
        bootstrap_resamples: 1000,
        bootstrap_seed: 42,
        cost_ratio: 20,
        decision_threshold: 0.0476,
        eligibility_filter: "max(time_to_tca) >= 2.0 and min(time_to_tca) < 1.0",
        calibration_method: "sigmoid",
        calibration_diagnostics: null,
        models: {
          orbitguard_ai: {
            model_label: "OrbitGuard AI",
            n_events: 1261,
            n_pos: 9,
            low_positive_warning: true,
            missed_threats: 3,
            unnecessary_burns: 12,
            recall: 0.667,
            precision: 0.333,
            pr_auc: 0.217,
            f2: 0.373,
            brier_score: null,
            ece: null,
            mse_hr: 11.78,
            rmse: null,
            kelvins_loss_L: 31.58,
            ci_95: {},
            empirical_90_coverage_active: null,
            empirical_90_coverage_unclipped: null,
            residual_q05: null,
            residual_q95: null,
          },
        },
        lomo_summary: { available: false },
        stability_lab_audit: {
          flagged_events: 100,
          unflagged_events: 1161,
          error_rate_flagged: 0.05,
          error_rate_unflagged: 0.01,
          error_rate_difference: null,
          error_rate_difference_95_ci: null,
        },
        multi_tier_policies: [
          {
            policy_name: "NASA CARA Red (-4)",
            threshold_log10: -4.0,
            n_events: 1261,
            n_pos: 0,
            low_positive_warning: true,
            missed_threats: 0,
            unnecessary_burns: 0,
            recall: null,
            precision: null,
          },
        ],
        selective_risk_coverage: {
          n_events: 1261,
          retained_count: 0,
          coverage: null,
          selective_risk: null,
          aurc: null,
          baseline_aurc: null,
          trust_cutoff: 0.5,
          curve: [],
        },
        analyst_workload: {
          n_events: 1261,
          n_pos: 9,
          auto_cleared_count: 900,
          human_review_count: 361,
          auto_cleared_pct: 71.4,
          human_review_pct: 28.6,
          threats_caught_or_escalated_pct: 88.9,
        },
        advisory_notice: "Recommendation only. An operator approves every action.",
        dataset_caveats: ["Final recorded CDM risk is a proxy label, not an observed collision."],
      },
    };

    render(
      <MemoryRouter>
        <ThemeProvider>
          <LiteModeProvider>
            <EvaluationView
              report={evalWithPhase1}
              loading={false}
              error={null}
              activeCostRatio={20}
              showingIllustrative={false}
              onRunEvaluation={() => undefined}
            />
          </LiteModeProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId("phase1-evaluation-sections")).toBeTruthy();
    expect(screen.getByTestId("low-positive-power-badge").textContent).toContain("positives = 9 < 30");
    expect(screen.getAllByText("Not enough data").length).toBeGreaterThan(0);
    expect(screen.getByText(/Uriot et al\. 2022/i)).toBeTruthy();
  });
});
