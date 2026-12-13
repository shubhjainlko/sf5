import { useState } from "react";

interface EarthBackdropProps {
  src?: string;
}

export function EarthBackdrop({ src = "/earth-orbit-bg.gif" }: EarthBackdropProps) {
  const [hasError, setHasError] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 select-none overflow-hidden bg-[#070C16]"
    >
      {/* Fallback orbital glow sits behind motion-reduce:hidden or failed image loads */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_75%_50%,rgba(92,194,242,0.22),rgba(7,12,22,0.95)_60%)]" />

      {!hasError && (
        <img
          src={src}
          alt=""
          loading="eager"
          decoding="async"
          onError={() => setHasError(true)}
          className="relative h-full w-full object-cover object-center opacity-85 motion-reduce:hidden lg:object-right"
        />
      )}

      {/* Directional scrim keeps left hero copy high-contrast while showcasing Earth on the right */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#070C16] via-[#070C16]/80 to-[#070C16]/20" />

      {/* Smooth top and bottom fades */}
      <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#070C16] to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#070C16] to-transparent" />
    </div>
  );
}
