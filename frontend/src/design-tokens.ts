/**
 * Single source of truth for OrbitGuard AI visual design tokens.
 */

export const DESIGN_TOKENS = {
  colors: {
    dark: {
      canvas: "#080D16",
      surface: "#0D1522",
      elevated: "#111C2B",
      border: "#1D2B3D",
      textPrimary: "#F1F5F9",
      textSecondary: "#CBD5E1",
      textMuted: "#94A3B8",
      cyan: "#22D3EE",
      violet: "#818CF8",
      amber: "#F59E0B",
      red: "#EF4444",
      redText: "#F87171",
      teal: "#22C55E",
    },
    light: {
      canvas: "#EDF2F8",
      surface: "#FFFFFF",
      elevated: "#F6F8FB",
      border: "#D4DDE8",
      textPrimary: "#101A2A",
      textSecondary: "#334155",
      textMuted: "#475569",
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
    minLabelPx: 12,
  },
  spacing: {
    cardPadPx: 20,
    cardGapPx: 16,
    sectionGapPx: 24,
  },
  radius: {
    controlPx: 12,
    cardPx: 16,
    pillPx: 9999,
  },
  elevation: {
    lightCard: "0 1px 3px rgba(15, 23, 42, 0.06), 0 4px 12px rgba(15, 23, 42, 0.04)",
    darkCard: "0 10px 28px rgba(2, 6, 23, 0.38)",
  },
  motion: {
    fastMs: 140,
    baseMs: 220,
    chartDrawMs: 550,
  },
  layout: {
    minTouchTargetPx: 44,
    sidebarExpandedPx: 244,
    sidebarCollapsedPx: 74,
    maxContentWidthPx: 1440,
  },
  heroCopy: {
    headline: "Predict Early. Decide Wisely. Protect Space.",
    supportLine:
      "OrbitGuard AI freezes Conjunction Data Messages at T-48h, forecasts final recorded CDM risk with calibrated confidence, and keeps every manoeuvre under human approval.",
    primaryCta: "Launch Mission Control",
    secondaryCta: "Explore Technology",
  },
} as const;

export type DesignTokens = typeof DESIGN_TOKENS;

