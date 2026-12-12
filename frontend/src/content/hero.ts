/**
 * Editable configuration and A/B headline variants for the OrbitGuard AI landing hero.
 * Honesty rules:
 * - Held-out event count must always come dynamically from GET /api/evaluation (or active mock).
 * - Never claim "prevents collisions", "autonomous control", or unverified accuracy metrics.
 */

export interface HeroCtaConfig {
  readonly label: string;
  readonly href: string;
}

export interface HeroHeadlineVariant {
  readonly id: "1" | "2" | "3";
  readonly lines: readonly [string, string, string];
  readonly gradientLineIndex: 0 | 1 | 2;
}

export type HeroStatId = "firewall" | "heldOut" | "stressTests" | "auditTrail";

export interface HeroStatItem {
  readonly id: HeroStatId;
  readonly label: string;
  readonly value: string;
  readonly numericValue?: number;
}

export interface HeroCopyConfig {
  readonly badge: string;
  readonly headlineLines: readonly [string, string, string];
  readonly gradientLineIndex: 0 | 1 | 2;
  readonly subline: string;
  readonly primaryCta: HeroCtaConfig;
  readonly secondaryCta: HeroCtaConfig;
  readonly statsTemplate: ReadonlyArray<{
    readonly id: HeroStatId;
    readonly label: string;
    readonly staticValue?: string;
    readonly numericValue?: number;
  }>;
  readonly variants: Record<"1" | "2" | "3", HeroHeadlineVariant>;
}

// Alternative hero headline options (kept for editorial comparison; ?h=2 and ?h=3 render in-browser):
// - "Turn every warning into a decision, 48 hours early."
// - "See the risk. Make the call. Stay in command."
// - "A recommendation you can stress-test."

export const HERO_COPY: HeroCopyConfig = {
  badge: "SATELLITE COLLISION-RISK TRIAGE · T−48H",
  headlineLines: ["Every warning.", "One clear call.", "48 hours early."],
  gradientLineIndex: 1,
  subline: "Frozen at T−48h. Scored with calibrated confidence. Approved by a human.",
  primaryCta: {
    label: "Open Mission Control",
    href: "/dashboard",
  },
  secondaryCta: {
    label: "Watch the 60-sec replay",
    href: "/dashboard/replay?autoplay=1",
  },
  statsTemplate: [
    {
      id: "firewall",
      staticValue: "T−48h",
      label: "No-leakage data firewall",
    },
    {
      id: "heldOut",
      label: "Held-out events tested",
    },
    {
      id: "stressTests",
      numericValue: 5,
      staticValue: "5",
      label: "Stress tests per decision",
    },
    {
      id: "auditTrail",
      staticValue: "SHA-256",
      label: "Tamper-evident audit trail",
    },
  ],
  variants: {
    "1": {
      id: "1",
      lines: ["Every warning.", "One clear call.", "48 hours early."],
      gradientLineIndex: 1,
    },
    "2": {
      id: "2",
      lines: ["Turn every warning", "into a decision,", "48 hours early."],
      gradientLineIndex: 1,
    },
    "3": {
      id: "3",
      lines: ["See the risk.", "Make the call.", "Stay in command."],
      gradientLineIndex: 1,
    },
  },
};

export function resolveHeroHeadlineVariant(search: string): HeroHeadlineVariant {
  const params = new URLSearchParams(search);
  const raw = params.get("h");
  if (raw === "2") return HERO_COPY.variants["2"];
  if (raw === "3") return HERO_COPY.variants["3"];
  return HERO_COPY.variants["1"];
}

export function buildHeroStats(heldOutEventCount: number | null | undefined): HeroStatItem[] {
  const hasRealCount =
    typeof heldOutEventCount === "number" &&
    Number.isFinite(heldOutEventCount) &&
    heldOutEventCount > 0;

  const items: HeroStatItem[] = [];
  for (const item of HERO_COPY.statsTemplate) {
    if (item.id === "heldOut") {
      if (hasRealCount) {
        items.push({
          id: item.id,
          label: item.label,
          value: heldOutEventCount.toLocaleString("en-US"),
          numericValue: heldOutEventCount,
        });
      }
      continue;
    }

    if (item.numericValue !== undefined) {
      items.push({
        id: item.id,
        label: item.label,
        value: item.numericValue.toLocaleString("en-US"),
        numericValue: item.numericValue,
      });
    } else if (item.staticValue !== undefined) {
      items.push({
        id: item.id,
        label: item.label,
        value: item.staticValue,
      });
    }
  }
  return items;
}
