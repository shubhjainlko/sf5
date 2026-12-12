/**
 * Single source of truth for OrbitGuard AI visual design tokens ("Space Traffic" Redesign).
 */

export const DESIGN_TOKENS = {
  colors: {
    dark: {
      canvas: "#05080F",
      surface: "#0C1424",
      elevated: "#111C33",
      border: "#1B2A44",
      textPrimary: "#F1F5F9",
      textSecondary: "#94A3B8",
      cyan: "#22D3EE",
      violet: "#8B8CF8",
      amber: "#F2A93B",
      red: "#E5533D",
      redText: "#F87171",
      teal: "#2BB3A8",
    },
    light: {
      canvas: "#F4F7FB",
      surface: "#FFFFFF",
      elevated: "#EAF0F8",
      border: "#CBD5E1",
      textPrimary: "#0F172A",
      textSecondary: "#475569",
      cyan: "#0284C7",
      violet: "#6D28D9",
      amber: "#B45309",
      red: "#B91C1C",
      redText: "#B91C1C",
      teal: "#0F766E",
    },
  },
  typography: {
    display: '"Space Grotesk", system-ui, sans-serif',
    body: '"Inter", system-ui, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    minBodyPx: 14,
    minLabelPx: 11,
  },
  layout: {
    minTouchTargetPx: 44,
    sidebarExpandedPx: 236,
    sidebarCollapsedPx: 72,
    maxContentWidthPx: 1440,
  },
  heroCopy: {
    headlineAlternates: [
      "Predict every close approach before it becomes a collision.",
      "Guard every orbital window 48 hours before impact.",
      "See rising orbital threats hours before the burn window.",
    ] as const,
    supportLine:
      "OrbitGuard AI freezes Conjunction Data Messages at T-48h, forecasts final collision risk with calibrated confidence, and keeps every manoeuvre under human approval.",
    primaryCta: "Continue to dashboard",
    secondaryCta: "View source",
  },
} as const;

export type DesignTokens = typeof DESIGN_TOKENS;
