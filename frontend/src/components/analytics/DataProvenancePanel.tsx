import { useState } from "react";
import { Database, HelpCircle, Lock, ShieldCheck } from "lucide-react";
import type { EvaluationReportResponse } from "../../types/api";
import { formatShortTimestamp } from "../../utils/audit";

interface DataProvenancePanelProps {
  report: EvaluationReportResponse;
  showingIllustrative: boolean;
}

const GLOSSARY_TERMS: ReadonlyArray<{ term: string; meaning: string }> = [
  {
    term: "PR-AUC",
    meaning:
      "Precision-Recall Area Under Curve — summarizes detection accuracy for rare high-risk conjunctions without being skewed by safe passes.",
  },
  {
    term: "Brier Score",
    meaning:
      "Mean squared error between predicted calibrated probabilities and actual binary outcomes; lower indicates better probability calibration.",
  },
  {
    term: "Bayes Cutoff",
    meaning:
      "Cost-optimal trigger 1 / (1 + R): recommends a burn whenever calibrated P(high risk) exceeds the relative cost of a missed collision.",
  },
  {
    term: "Mahalanobis Distance",
    meaning:
      "Miss distance normalized by combined positional covariance uncertainty ellipses between target and chaser.",
  },
];

export function DataProvenancePanel({
  report,
  showingIllustrative,
}: DataProvenancePanelProps) {
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const trainedFmt = report.trained_at_utc
    ? formatShortTimestamp(report.trained_at_utc)
    : null;

  return (
    <section
      aria-label="Data Provenance & Methodology"
      className="rounded-2xl border border-subtle bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-3.5">
        <div className="flex items-center gap-2.5">
          <Database className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Data Provenance &amp; Benchmark Scope
            </h2>
            <p className="text-xs text-secondary">
              Verified lineage separating offline model training partitions from T-48h frozen inference.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-subtle bg-elevated px-3 py-1 text-xs font-medium text-secondary"
            title="Live external feeds (NOAA Kp / Space-Track) are disabled during scored inference to prevent T-48h leakage"
          >
            <Lock className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#2BB3A8]" aria-hidden="true" />
            <span>External Weather / TLE Feeds Isolated (T-48h Clean)</span>
          </span>

          <button
            type="button"
            onClick={() => setGlossaryOpen((prev) => !prev)}
            aria-expanded={glossaryOpen}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 text-xs font-semibold text-[#0284C7] transition hover:border-accentCyan/60 dark:text-[#22D3EE]"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{glossaryOpen ? "Hide Metrics Glossary" : "Explain Metrics"}</span>
          </button>
        </div>
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-subtle bg-elevated/55 p-3.5">
          <dt className="text-xs font-semibold text-secondary">Dataset Source</dt>
          <dd className="mt-1 font-mono text-xs font-semibold text-ink">
            {showingIllustrative
              ? "Offline Illustrative Fixture"
              : (report.phase1_evaluation?.dataset_label ?? "ESA Kelvins Archive (Zenodo 4463683)")}
          </dd>
          <dd className="mt-0.5 text-xs text-secondary">
            Test: {report.test_event_count.toLocaleString()} events ({report.test_positive_count} positive)
          </dd>
        </div>

        <div className="rounded-xl border border-subtle bg-elevated/55 p-3.5">
          <dt className="text-xs font-semibold text-secondary">Historical holdout architecture</dt>
          <dd className="mt-1 font-mono text-xs font-semibold text-ink">
            {report.selected_classifier ?? "Unavailable"}
          </dd>
          <dd className="mt-0.5 font-mono text-xs text-secondary">
            Calib: {report.calibration_method ?? "Unavailable"}
          </dd>
        </div>

        <div className="rounded-xl border border-subtle bg-elevated/55 p-3.5">
          <dt className="text-xs font-semibold text-secondary">Split &amp; Validation Policy</dt>
          <dd className="mt-1 text-xs font-semibold text-ink">
            {report.split_method ? report.split_method.replace(/_/g, " ") : "Event-disjoint partition"}
          </dd>
          <dd className="mt-0.5 text-xs text-secondary">
            {report.validation_event_count
              ? `Validation curve: ${report.validation_event_count.toLocaleString()} events`
              : "Validation curve unavailable"}
          </dd>
        </div>

        <div className="rounded-xl border border-subtle bg-elevated/55 p-3.5">
          <dt className="text-xs font-semibold text-secondary">Artifact Timestamp</dt>
          <dd className="mt-1 flex items-center gap-1.5 font-mono text-xs font-semibold text-ink">
            <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#2BB3A8]" aria-hidden="true" />
            <span>{report.model_version}</span>
          </dd>
          <dd className="mt-0.5 text-xs text-secondary">
            {trainedFmt ? `Trained ${trainedFmt.absoluteUtc}` : "Frozen artifact release"}
          </dd>
        </div>
      </dl>

      {glossaryOpen && (
        <div className="mt-4 grid gap-3 border-t border-subtle pt-4 sm:grid-cols-2">
          {GLOSSARY_TERMS.map((item) => (
            <div key={item.term} className="rounded-xl border border-subtle bg-elevated/40 p-3 text-xs">
              <div className="font-semibold text-[#0284C7] dark:text-[#22D3EE]">{item.term}</div>
              <p className="mt-1 leading-relaxed text-secondary">{item.meaning}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
