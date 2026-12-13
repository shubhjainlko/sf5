import { useState } from "react";
import { ChevronDown, ChevronUp, Layers, Orbit } from "lucide-react";
import type { EventDetailResponse, EventSummary } from "../../types/api";
import { isWebGLSupported } from "../../utils/webgl";
import { OrbitalGlobe3D } from "./OrbitalGlobe3D";

interface OrbitalEncounterWidgetProps {
  selectedEvent: EventSummary | null;
  selectedDetail?: EventDetailResponse | null;
  defaultExpanded?: boolean;
  heightClassName?: string;
  title?: string;
  testId?: string;
}

/**
 * Single shared 3D / 2D orbital encounter panel shared across Mission Control and Collision Center.
 * Unmounts the Three.js scene when collapsed so zero GPU frames run while hidden.
 */
export function OrbitalEncounterWidget({
  selectedEvent,
  selectedDetail = null,
  defaultExpanded = false,
  heightClassName = "h-[320px]",
  title = "3D Orbital Encounter Geometry",
  testId = "shared-orbital-toggle",
}: OrbitalEncounterWidgetProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const webglAvailable = isWebGLSupported();

  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-subtle bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Orbit className="h-4 w-4 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <h2 className="font-display text-sm font-bold text-ink">{title}</h2>
          <span className="rounded-full border border-subtle bg-elevated px-2 py-0.5 text-xs text-secondary">
            {webglAvailable ? "Interactive WebGL" : "2D Schematic Fallback"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          data-testid={testId}
          aria-expanded={expanded}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-subtle bg-elevated px-3 text-xs font-semibold text-ink transition hover:border-accentCyan/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
        >
          <Layers className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
          <span>{expanded ? "Collapse View" : "Expand Geometry"}</span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="mt-3">
          <OrbitalGlobe3D
            mode="encounter"
            selectedEvent={selectedEvent}
            selectedDetail={selectedDetail}
            heightClassName={heightClassName}
          />
        </div>
      )}
    </section>
  );
}
