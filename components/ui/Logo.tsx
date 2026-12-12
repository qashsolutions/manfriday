export function Bolt({ size = 20, color = "var(--accent)" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" fill={color} />
    </svg>
  );
}

export function Wordmark({ size = 18 }: { size?: number }) {
  return (
    <span
      className="display"
      style={{ fontSize: `var(--wordmark, ${size}px)`, fontWeight: 900, letterSpacing: "0.04em", whiteSpace: "nowrap" }}
    >
      MAN FRIDAY
    </span>
  );
}

/** The app icon: the very artwork submitted to TikTok as the app icon and used
 *  for the favicon (design/manfriday-icon-1024.png → public/brand/app-icon.png,
 *  app/favicon.ico, app/icon.png). TikTok's review checks that the app icon,
 *  the website and the browser tab show the same icon, so the site's logo is
 *  this tile, never a bare bolt. Decorative: the wordmark beside it names it. */
export function AppIcon({ size = 28 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/app-icon.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      decoding="async"
      style={{ display: "block", flex: "none", borderRadius: Math.round(size * 0.24) }}
    />
  );
}
