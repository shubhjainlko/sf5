interface OrbitGuardBrandProps {
  variant?: "icon" | "lockup";
  size?: "sm" | "md" | "lg";
  label?: string;
  className?: string;
}

const ICON_BOX_SIZES: Record<"sm" | "md" | "lg", string> = {
  sm: "h-8 w-8 rounded-lg p-1",
  md: "h-9 w-9 rounded-xl p-1",
  lg: "h-11 w-11 rounded-xl p-1.5",
};

const LOCKUP_HEIGHTS: Record<"sm" | "md" | "lg", string> = {
  sm: "h-6 w-auto",
  md: "h-7 w-auto sm:h-8",
  lg: "h-9 w-auto",
};

export function OrbitGuardBrand({
  variant = "icon",
  size = "md",
  label = "ORBITGUARD AI",
  className = "",
}: OrbitGuardBrandProps) {
  if (variant === "lockup") {
    return (
      <span
        className={`inline-flex items-center rounded-full bg-[#070C16] px-2.5 py-1 shadow-sm dark:bg-transparent dark:px-0 dark:py-0 dark:shadow-none ${className}`}
      >
        <img
          src="/orbitguard-logo.png"
          alt={label}
          className={`${LOCKUP_HEIGHTS[size]} select-none object-contain`}
        />
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border border-[#0284C7]/45 bg-[#070C16] shadow-sm dark:border-[#22D3EE]/35 dark:bg-[#0B1324]/90 ${ICON_BOX_SIZES[size]} ${className}`}
    >
      <img
        src="/orbitguard-icon.png"
        alt={label}
        className="h-full w-full select-none object-contain"
      />
    </span>
  );
}
