import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { fetchPolicies } from "../api/client";
import type { PolicyDefinition, PolicyId } from "../types/api";

interface PolicyContextValue {
  policies: PolicyDefinition[];
  activePolicyId: PolicyId;
  activePolicy: PolicyDefinition | null;
  customRedLog10: number;
  customWatchLog10: number | null;
  loadingPolicies: boolean;
  setActivePolicyId: (id: PolicyId) => void;
  setCustomRedLog10: (value: number) => void;
  setCustomWatchLog10: (value: number | null) => void;
}

const FALLBACK_POLICIES: PolicyDefinition[] = [
  {
    id: "kelvins_esa",
    name: "Kelvins / ESA Convention",
    description: "High-risk conjunction threshold at final log10(Pc) >= -6.0 (1e-6).",
    red_log10: -6.0,
    red_pc: 1e-6,
    watch_log10: null,
    watch_pc: null,
    attention_log10: null,
    attention_pc: null,
    source_note:
      "ESA Kelvins Collision Avoidance Challenge convention; high-risk defined as final recorded CDM risk >= -6.0 log10.",
    cost_ratio_default: 20.0,
    allow_custom_threshold: false,
  },
  {
    id: "nasa_cara",
    name: "NASA CARA-Style",
    description: "Red manoeuvre threshold at Pc >= 1e-4 (-4.0); Watch/Plan tier at Pc >= 7e-5 (-4.155).",
    red_log10: -4.0,
    red_pc: 1e-4,
    watch_log10: -4.154901959985743,
    watch_pc: 7e-5,
    attention_log10: -7.0,
    attention_pc: 1e-7,
    source_note:
      "NASA CARA-style, as publicly documented; thresholds can be mission-specific. Does not reproduce NASA's operational process.",
    cost_ratio_default: 20.0,
    allow_custom_threshold: false,
  },
  {
    id: "custom",
    name: "Custom Threshold",
    description: "Operator-specified red threshold and optional watch threshold using validation residual CDF.",
    red_log10: -5.5,
    red_pc: 10 ** -5.5,
    watch_log10: null,
    watch_pc: null,
    attention_log10: null,
    attention_pc: null,
    source_note:
      "Operator-defined threshold; probabilities use regression-based validation residual CDF estimate.",
    cost_ratio_default: 20.0,
    allow_custom_threshold: true,
  },
];

const PolicyContext = createContext<PolicyContextValue | undefined>(undefined);

export function PolicyProvider({ children }: { children: ReactNode }) {
  const [policies, setPolicies] = useState<PolicyDefinition[]>(FALLBACK_POLICIES);
  const [activePolicyId, setActivePolicyId] = useState<PolicyId>("kelvins_esa");
  const [customRedLog10, setCustomRedLog10] = useState<number>(-5.5);
  const [customWatchLog10, setCustomWatchLog10] = useState<number | null>(null);
  const [loadingPolicies, setLoadingPolicies] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    fetchPolicies()
      .then((res) => {
        if (active && res.policies.length > 0) {
          setPolicies(res.policies);
        }
      })
      .catch(() => {
        // Keep fallback definitions when backend is offline.
      })
      .finally(() => {
        if (active) setLoadingPolicies(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activePolicy = useMemo(
    () => policies.find((item) => item.id === activePolicyId) ?? policies[0] ?? null,
    [policies, activePolicyId]
  );

  return (
    <PolicyContext.Provider
      value={{
        policies,
        activePolicyId,
        activePolicy,
        customRedLog10,
        customWatchLog10,
        loadingPolicies,
        setActivePolicyId,
        setCustomRedLog10,
        setCustomWatchLog10,
      }}
    >
      {children}
    </PolicyContext.Provider>
  );
}

export function usePolicy(): PolicyContextValue {
  const ctx = useContext(PolicyContext);
  if (!ctx) {
    throw new Error("usePolicy must be used inside PolicyProvider");
  }
  return ctx;
}

export function useOptionalPolicy(): PolicyContextValue {
  const ctx = useContext(PolicyContext);
  if (ctx) return ctx;
  return {
    policies: FALLBACK_POLICIES,
    activePolicyId: "kelvins_esa",
    activePolicy: FALLBACK_POLICIES[0] ?? null,
    customRedLog10: -5.5,
    customWatchLog10: null,
    loadingPolicies: false,
    setActivePolicyId: () => undefined,
    setCustomRedLog10: () => undefined,
    setCustomWatchLog10: () => undefined,
  };
}
