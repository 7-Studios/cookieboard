/** A chess board of 2x2 squares, drawn like the Tabler outline icons. */
export function IconBoard({
  size = 24,
  stroke = 2,
  className,
}: {
  size?: number | string;
  stroke?: number | string;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 4h6a2 2 0 0 1 2 2v6h-8zM12 20H6a2 2 0 0 1-2-2v-6h8z" fill="currentColor" />
      <rect x="4" y="4" width="16" height="16" rx="2" />
    </svg>
  );
}
