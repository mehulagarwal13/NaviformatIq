/**
 * Navi FormatiQ brandmark.
 *
 * Renders a teal rounded square containing a stylized "N" with a subtle
 * accent dot. Kept as inline SVG so it stays crisp at every density and
 * inherits the surrounding text color where useful.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect x="0" y="0" width="36" height="36" rx="9" fill="#0A5A66" />
      <path
        d="M10 26V10h3l8 11V10h3v16h-3l-8-11v11h-3z"
        fill="#FFFFFF"
      />
      <circle cx="27" cy="11" r="2" fill="#5EE6CB" />
    </svg>
  );
}
