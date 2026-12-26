import { Link } from "@tanstack/react-router";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

export type OriginLogoVariant = "lockup" | "icon";
export type OriginLogoSize = "xs" | "sm" | "md" | "lg";
export type OriginLogoTone = "dark" | "light";

const LOCKUP_DIMENSIONS: Record<OriginLogoSize, { width: number; height: number }> = {
  xs: { width: 92, height: 20 },
  sm: { width: 119, height: 26 },
  md: { width: 156, height: 34 },
  lg: { width: 211, height: 46 },
};

const ICON_DIMENSIONS: Record<OriginLogoSize, { width: number; height: number }> = {
  xs: { width: 18, height: 18 },
  sm: { width: 24, height: 24 },
  md: { width: 32, height: 32 },
  lg: { width: 44, height: 44 },
};

export interface OriginLogoProps {
  variant?: OriginLogoVariant;
  size?: OriginLogoSize;
  tone?: OriginLogoTone;
  /** Route destination when wrapped in a link; pass false to render non-clickable markup. */
  to?: "/" | false;
  eager?: boolean;
  alt?: string;
  className?: string;
  imgClassName?: string;
}

export function OriginLogo({
  variant = "lockup",
  size = "sm",
  tone = "dark",
  to = "/",
  eager = false,
  alt = BRAND.displayName,
  className,
  imgClassName,
}: OriginLogoProps) {
  const isIcon = variant === "icon";
  const dims = isIcon ? ICON_DIMENSIONS[size] : LOCKUP_DIMENSIONS[size];
  const src = isIcon
    ? BRAND.assets.icon
    : tone === "light"
      ? BRAND.assets.logoLight
      : BRAND.assets.logoDark;

  const image = (
    <img
      src={src}
      alt={alt}
      width={dims.width}
      height={dims.height}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={cn("block shrink-0 select-none object-contain", imgClassName)}
    />
  );

  if (to === false) {
    return <span className={cn("inline-flex items-center", className)}>{image}</span>;
  }

  return (
    <Link
      to={to}
      aria-label={`${BRAND.displayName} home`}
      className={cn(
        "inline-flex items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className,
      )}
    >
      {image}
    </Link>
  );
}
