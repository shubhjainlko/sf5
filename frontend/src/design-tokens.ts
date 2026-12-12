/**
 * Single source of truth for OrbitGuard AI visual design tokens (StarForge SW-5).
 * Deep-navy aerospace telemetry surface paired with WCAG AA signal accents.
 */

export const DESIGN_TOKENS = {
  colors: {
    canvas: "#070C16",
    panel: "#111A2D",
    panelElevated: "#18243D",
    overlay: "rgba(17, 26, 45, 0.86)",
    border: "#243554",
    borderStrong: "#354C75",
    text: {
      primary: "#F1F5F9",
      secondary: "#CBD5E1",
      muted: "#94A3B8",
      inverse: "#070C16",
    },
    accent: {
      /** Brand / CTA / Review Flag (9.5:1 on #070C16; pair with dark #070C16 text on solid fill) */
      amber: "#F2A93B",
      /** Safe / NO MANOEUVRE (8.1:1 on #070C16, 6.9:1 on #111A2D) */
      teal: "#2BB3A8",
      /** Manoeuvre ring / solid CTA fill (#FFFFFF text = 5.04:1 AA; ring = 3.01:1 on #111A2D) */
      red: "#C8412D",
      /** Accessible coral-red tint for small body text (<18px) on #111A2D (>= 5.8:1 AA) */
      redText: "#F27D6D",
      /** Telemetry / Orbit data / Observed trajectory (8.2:1 on #111A2D) */
      blue: "#5CC2F2",
    },
    chart: {
      plotBg: "#0B1324",
      grid: "#243554",
      axis: "#CBD5E1",
      hiddenZone: "rgba(30, 58, 138, 0.35)",
      revealedZone: "rgba(43, 179, 168, 0.12)",
      pillBg: "#1E293B",
      pillBorder: "#354C75",
    },
  },
  typography: {
    display: '"Space Grotesk", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    body: '"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    serifAccent: '"Instrument Serif", Georgia, "Times New Roman", serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    minBodyPx: 14,
    minLabelPx: 12,
  },
  layout: {
    minTouchTargetPx: 44,
    panelRadiusPx: 12,
    borderWidthPx: 1,
    maxContentWidthPx: 1440,
  },
  editorialHero: {
    headlineLead: "ORBITS COLLIDE IN",
    headlineAccent: "SILENCE.",
    supportLine:
      "OrbitGuard AI predicts collision risk at T-48h so flight teams manoeuvre only when needed.",
    primaryCta: "Enter Mission Control",
    secondaryLink: "Watch 30-sec demo",
  },
} as const;

export type DesignTokens = typeof DESIGN_TOKENS;
