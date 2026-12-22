import Image from "next/image";

/** The full Switchy logo (mark and wordmark), light on dark. 604×140 artwork. */
export function Logo({ height = 40 }: { height?: number }) {
  return (
    <Image
      src="/brand/switchy-logo-on-dark.svg"
      alt="Switchy"
      width={Math.round((height * 604.4) / 139.6)}
      height={height}
      priority
      unoptimized
    />
  );
}

/** The Switchy mark alone, light on dark. */
export function Mark({ size = 32, decorative = false }: { size?: number; decorative?: boolean }) {
  return (
    <Image
      src="/brand/switchy-mark-on-dark.svg"
      alt={decorative ? "" : "Switchy"}
      width={size}
      height={size}
      unoptimized
    />
  );
}
