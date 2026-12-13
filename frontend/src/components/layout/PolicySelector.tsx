import { useState } from "react";
import { Info, Scale, X } from "lucide-react";
import { usePolicy } from "../../context/PolicyContext";
import type { PolicyId } from "../../types/api";

interface PolicySelectorProps {
  onPolicySelected?: (policyId: PolicyId, defaultCostRatio: number) => void;
}

export function PolicySelector({ onPolicySelected }: PolicySelectorProps) {
  const { policies, activePolicyId, activePolicy, setActivePolicyId, customRedLog10, setCustomRedLog10 } =
    usePolicy();
  const [infoOpen, setInfoOpen] = useState(false);

  return (
    <div className="relative flex items-center gap-1.5">
      <div className="flex items-center gap-1.5 rounded-xl border border-[#293B5C] bg-[#16233B] px-2.5 py-1 dark:border-subtle dark:bg-elevated">
        <Scale className="h-3.5 w-3.5 shrink-0 text-[#5CC2F2] dark:text-[#22D3EE]" aria-hidden="true" />
        <label htmlFor="topbar-policy-select" className="sr-only">
          Decision Policy Preset
        </label>
        <select
          id="topbar-policy-select"
          data-testid="policy-selector"
          value={activePolicyId}
          onChange={(e) => {
            const nextId = e.target.value as PolicyId;
            setActivePolicyId(nextId);
            const matched = policies.find((p) => p.id === nextId);
            if (matched && onPolicySelected) {
              onPolicySelected(nextId, matched.cost_ratio_default);
            }
          }}
          className="h-8 max-w-[175px] bg-transparent text-xs font-semibold text-white focus:outline-none dark:text-ink"
          title={activePolicy?.description ?? "Select decision policy"}
        >
          {policies.map((policy) => (
            <option key={policy.id} value={policy.id} className="bg-[#0B1528] text-white dark:bg-surface dark:text-ink">
              {policy.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          data-testid="policy-source-info"
          aria-expanded={infoOpen}
          aria-label="Inspect policy threshold provenance and source note"
          onClick={() => setInfoOpen((prev) => !prev)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white dark:text-secondary dark:hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
        >
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {infoOpen && activePolicy && (
        <div
          role="dialog"
          aria-label="Policy Provenance & Thresholds"
          data-testid="policy-source-popover"
          className="glass-overlay absolute right-0 top-[calc(100%+8px)] z-50 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-subtle bg-surface p-4 text-left text-xs text-ink shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between border-b border-subtle pb-2">
            <span className="font-display text-sm font-bold text-ink">{activePolicy.name}</span>
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              aria-label="Close policy source note"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-secondary hover:bg-elevated hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <p className="mb-2 text-secondary">{activePolicy.description}</p>
          <dl className="space-y-1.5 rounded-xl border border-subtle bg-elevated/60 p-2.5 font-mono">
            <div className="flex justify-between gap-2">
              <dt className="text-secondary">Red (MANOEUVRE):</dt>
              <dd className="text-ink">
                {(activePolicy.allow_custom_threshold ? customRedLog10 : activePolicy.red_log10).toFixed(2)} log10 (
                {(10 ** (activePolicy.allow_custom_threshold ? customRedLog10 : activePolicy.red_log10)).toExponential(1)})
              </dd>
            </div>
            {activePolicy.watch_log10 !== null && (
              <div className="flex justify-between gap-2">
                <dt className="text-secondary">Watch / Plan:</dt>
                <dd className="text-ink">
                  {activePolicy.watch_log10.toFixed(3)} log10 ({activePolicy.watch_pc?.toExponential(1)})
                </dd>
              </div>
            )}
            {activePolicy.attention_log10 !== null && (
              <div className="flex justify-between gap-2">
                <dt className="text-secondary">Attention (context):</dt>
                <dd className="text-secondary">
                  {activePolicy.attention_log10.toFixed(1)} log10 ({activePolicy.attention_pc?.toExponential(0)})
                </dd>
              </div>
            )}
          </dl>

          {activePolicy.allow_custom_threshold && (
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <label htmlFor="popover-custom-red" className="text-secondary">
                Custom log10 τ:
              </label>
              <input
                id="popover-custom-red"
                type="number"
                min={-12}
                max={0}
                step={0.1}
                value={customRedLog10}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v <= 0 && v >= -20) setCustomRedLog10(v);
                }}
                className="w-24 rounded-lg border border-subtle bg-elevated px-2 py-1 font-mono text-xs text-ink"
              />
            </div>
          )}

          <p className="mt-2.5 rounded-lg border border-subtle/80 bg-elevated/40 p-2 text-[11px] leading-relaxed text-secondary">
            <strong className="text-ink">Source note:</strong> {activePolicy.source_note}
          </p>
        </div>
      )}
    </div>
  );
}
