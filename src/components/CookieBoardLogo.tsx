import { useId } from "react";

/** CookieBoard mark: the Cookie family's bitten caramel cookie with a dark pawn glyph. */
export function CookieBoardLogo({ size = 32 }: { size?: number }) {
  const maskId = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect width="64" height="64" fill="white" />
          <circle cx="57" cy="9" r="11" fill="black" />
          <circle cx="62" cy="24" r="6" fill="black" />
        </mask>
      </defs>
      <circle cx="32" cy="32" r="30" fill="var(--cb-caramel, #DCA574)" mask={`url(#${maskId})`} />
      <g fill="var(--cb-bg, #0C0D11)">
        <circle cx="30" cy="20" r="6.5" />
        <path d="M23.5 28.5h13l-2.5 4h-8z" />
        <path d="M25.5 33h9l3 11h-15z" />
        <rect x="18" y="45" width="24" height="5.5" rx="2.5" />
      </g>
    </svg>
  );
}
