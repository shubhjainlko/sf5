import { motion } from "framer-motion";
import { Suspense, lazy } from "react";
import { useLiteMode } from "../context/LiteModeContext";
import { WebGLBoundary } from "./WebGLBoundary";

const HeroSceneCanvas = lazy(() => import("./HeroSceneCanvas"));

function HeroFallback2D({
  badgeLabel,
  allowPulse,
}: {
  badgeLabel: string;
  allowPulse: boolean;
}) {
  return (
    <div
      data-testid="hero-2d-fallback"
      className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#070C16]"
    >
      <svg
        viewBox="0 0 820 560"
        className="h-full w-full max-w-[960px] select-none"
        role="img"
        aria-label="Orbital Earth with shaded continents, atmospheric halo, and converging satellite and debris trajectories"
      >
        <defs>
          <radialGradient id="earthOceanGrad" cx="62%" cy="38%" r="65%">
            <stop offset="0%" stopColor="#1E467A" />
            <stop offset="52%" stopColor="#0E254B" />
            <stop offset="86%" stopColor="#08142C" />
            <stop offset="100%" stopColor="#050C1B" />
          </radialGradient>
          <radialGradient id="earthTerminatorMask" cx="72%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#5CC2F2" stopOpacity="0.18" />
            <stop offset="58%" stopColor="#070C16" stopOpacity="0" />
            <stop offset="100%" stopColor="#030711" stopOpacity="0.72" />
          </radialGradient>
          <radialGradient id="earthAtmoHalo" cx="50%" cy="50%" r="50%">
            <stop offset="70%" stopColor="#5CC2F2" stopOpacity="0" />
            <stop offset="88%" stopColor="#5CC2F2" stopOpacity="0.30" />
            <stop offset="96%" stopColor="#2BB3A8" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#5CC2F2" stopOpacity="0" />
          </radialGradient>
          <clipPath id="globeClip">
            <circle cx="515" cy="285" r="168" />
          </clipPath>
          <linearGradient id="satArcGrad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#2BB3A8" stopOpacity="0.25" />
            <stop offset="55%" stopColor="#2BB3A8" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#5CC2F2" stopOpacity="1" />
          </linearGradient>
          <linearGradient id="debrisArcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F2A93B" stopOpacity="0.25" />
            <stop offset="65%" stopColor="#F2A93B" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#C8412D" stopOpacity="1" />
          </linearGradient>
        </defs>

        {/* Rich Starfield */}
        <g fill="#E2E8F0">
          <circle cx="88" cy="74" r="1.4" opacity="0.65" />
          <circle cx="176" cy="138" r="1.1" opacity="0.45" />
          <circle cx="255" cy="52" r="1.7" opacity="0.7" />
          <circle cx="348" cy="96" r="1" opacity="0.4" />
          <circle cx="430" cy="44" r="1.3" opacity="0.6" />
          <circle cx="670" cy="78" r="1.8" opacity="0.75" />
          <circle cx="742" cy="168" r="1.2" opacity="0.55" />
          <circle cx="775" cy="312" r="1.5" opacity="0.6" />
          <circle cx="115" cy="448" r="1.4" opacity="0.5" />
          <circle cx="290" cy="502" r="1.2" opacity="0.45" />
          <circle cx="715" cy="452" r="1.6" opacity="0.7" />
          <circle cx="600" cy="516" r="1.2" opacity="0.55" />
        </g>

        {/* Atmospheric Rim Halo */}
        <circle cx="515" cy="285" r="218" fill="url(#earthAtmoHalo)" />

        {/* Earth Ocean + Clipped Continents + Night Terminator */}
        <circle cx="515" cy="285" r="168" fill="url(#earthOceanGrad)" />
        <g clipPath="url(#globeClip)">
          {/* Telemetry Grid Lines */}
          <ellipse
            cx="515"
            cy="285"
            rx="168"
            ry="54"
            fill="none"
            stroke="#5CC2F2"
            strokeOpacity="0.12"
            strokeWidth="1"
            transform="rotate(-14 515 285)"
          />
          <ellipse
            cx="515"
            cy="285"
            rx="168"
            ry="112"
            fill="none"
            stroke="#5CC2F2"
            strokeOpacity="0.1"
            strokeWidth="1"
            transform="rotate(-14 515 285)"
          />
          <ellipse
            cx="515"
            cy="285"
            rx="72"
            ry="168"
            fill="none"
            stroke="#5CC2F2"
            strokeOpacity="0.12"
            strokeWidth="1"
            transform="rotate(-14 515 285)"
          />

          {/* Stylized Continents */}
          <path
            d="M 412 172 L 456 156 L 478 186 L 464 218 L 434 226 L 406 202 Z"
            fill="#163952"
            stroke="#2BB3A8"
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />
          <path
            d="M 454 248 L 492 256 L 512 292 L 492 348 L 468 378 L 452 332 L 444 276 Z"
            fill="#163952"
            stroke="#2BB3A8"
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />
          <path
            d="M 526 154 L 584 148 L 642 174 L 664 220 L 632 256 L 588 242 L 542 204 Z"
            fill="#173D57"
            stroke="#2BB3A8"
            strokeOpacity="0.6"
            strokeWidth="1.2"
          />
          <path
            d="M 524 236 L 566 238 L 594 272 L 584 328 L 552 356 L 530 308 L 518 262 Z"
            fill="#173D57"
            stroke="#2BB3A8"
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />
          <path
            d="M 622 316 L 662 324 L 668 358 L 638 372 L 616 344 Z"
            fill="#173D57"
            stroke="#2BB3A8"
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />

          {/* Subtle City Lights on Dark Limb */}
          <g fill="#F2A93B">
            <circle cx="445" cy="194" r="2" opacity="0.85" />
            <circle cx="458" cy="204" r="1.5" opacity="0.7" />
            <circle cx="484" cy="306" r="1.8" opacity="0.75" />
            <circle cx="556" cy="190" r="2.2" opacity="0.9" />
            <circle cx="572" cy="184" r="1.6" opacity="0.8" />
            <circle cx="628" cy="212" r="2.1" opacity="0.9" />
            <circle cx="644" cy="205" r="1.8" opacity="0.85" />
          </g>

          {/* Day/Night Terminator Overlay */}
          <circle cx="515" cy="285" r="168" fill="url(#earthTerminatorMask)" />
        </g>

        {/* Crisp Planetary Limb */}
        <circle
          cx="515"
          cy="285"
          r="168"
          fill="none"
          stroke="#5CC2F2"
          strokeOpacity="0.48"
          strokeWidth="1.6"
        />

        {/* Thin Reference Orbit Ring */}
        <ellipse
          cx="515"
          cy="285"
          rx="276"
          ry="104"
          fill="none"
          stroke="#354C75"
          strokeWidth="1.2"
          strokeDasharray="4 6"
          transform="rotate(-14 515 285)"
        />

        {/* Protected Satellite Trajectory (Teal) */}
        <path
          d="M 210 412 Q 430 272 710 176"
          fill="none"
          stroke="url(#satArcGrad)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Approaching Debris Trajectory (Amber) */}
        <path
          d="M 272 98 Q 485 152 695 352"
          fill="none"
          stroke="url(#debrisArcGrad)"
          strokeWidth="2.5"
          strokeDasharray="7 5"
          strokeLinecap="round"
        />

        {/* Kinetic Trail + Satellite Beacon */}
        <circle cx="388" cy="300" r="2.6" fill="#2BB3A8" opacity="0.45" />
        <circle cx="412" cy="288" r="3.8" fill="#2BB3A8" opacity="0.72" />
        <circle cx="442" cy="272" r="7" fill="#5CC2F2" stroke="#070C16" strokeWidth="2" />

        {/* Kinetic Trail + Debris Fragment */}
        <circle cx="408" cy="154" r="2.5" fill="#F2A93B" opacity="0.45" />
        <circle cx="430" cy="166" r="3.8" fill="#F2A93B" opacity="0.72" />
        <circle cx="456" cy="182" r="6.5" fill="#C8412D" stroke="#F2A93B" strokeWidth="1.6" />

        {/* TCA Convergence Reticle */}
        <g transform="translate(578 228)">
          {allowPulse ? (
            <motion.circle
              r="18"
              fill="none"
              stroke="#F2A93B"
              strokeWidth="1.6"
              animate={{ scale: [1, 1.24, 1], opacity: [0.85, 0.35, 0.85] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
            />
          ) : (
            <circle r="18" fill="none" stroke="#F2A93B" strokeWidth="1.6" strokeOpacity="0.85" />
          )}
          <circle r="5" fill="#F2A93B" />
        </g>
      </svg>

      <span className="pointer-events-none absolute right-4 top-4 rounded-md border border-[#243554] bg-[#111A2D]/85 px-2.5 py-1 font-mono text-xs font-semibold text-[#CBD5E1]">
        {badgeLabel}
      </span>
    </div>
  );
}

export function HeroScene() {
  const { render3D, allowAmbientMotion, liteMode, webglSupported } = useLiteMode();

  const fallbackBadge = liteMode
    ? "2D · Lite Mode"
    : !webglSupported
      ? "2D · Telemetry Fallback"
      : "2D Orbit View";

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#070C16]">
      {render3D ? (
        <WebGLBoundary
          fallback={<HeroFallback2D badgeLabel="2D · WebGL Fallback" allowPulse={allowAmbientMotion} />}
        >
          <Suspense
            fallback={<HeroFallback2D badgeLabel="Loading Orbit..." allowPulse={allowAmbientMotion} />}
          >
            <HeroSceneCanvas allowAmbientMotion={allowAmbientMotion} />
            <span className="pointer-events-none absolute right-4 top-4 rounded-md border border-[#243554] bg-[#111A2D]/85 px-2.5 py-1 font-mono text-xs font-semibold text-[#5CC2F2] backdrop-blur-md">
              3D
            </span>
          </Suspense>
        </WebGLBoundary>
      ) : (
        <HeroFallback2D badgeLabel={fallbackBadge} allowPulse={allowAmbientMotion} />
      )}
    </div>
  );
}
