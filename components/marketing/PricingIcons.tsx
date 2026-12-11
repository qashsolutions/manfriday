/** Line icons for the pricing page: one picture per idea, so a tile reads
 *  before its words do. Platform tiles show what Friday does (posts on time,
 *  drops in your inbox), never a platform's own mark. */
const PATHS: Record<string, React.ReactNode> = {
  // every plan includes
  formats: (
    <>
      <rect x="3" y="4" width="7" height="16" rx="2" />
      <rect x="14" y="4" width="7" height="16" rx="2" />
      <path d="M6.5 9.5v5M17.5 10l-2 1.6 2 1.6" />
    </>
  ),
  youtube: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4M12 13.5v3l2 1.2" />
    </>
  ),
  tiktok: (
    <>
      <path d="M3 13.5 5.6 6.3A2 2 0 0 1 7.5 5h9a2 2 0 0 1 1.9 1.3L21 13.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4.5Z" />
      <path d="M3 13.5h5l1.5 2.5h5l1.5-2.5h5" />
    </>
  ),
  links: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  trends: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  stats: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  languages: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
    </>
  ),
  // what uses a video
  keep: <path d="M20 6 9 17l-5-5" />,
  language: (
    <>
      <path d="M4 5h8M8 3v2M10 5c-.6 3.4-2.8 6-6 7.5M6 8.5c1 1.8 2.6 3.2 4.5 4" />
      <path d="m12.5 21 4-9 4 9M14 17.5h5" />
    </>
  ),
  preview: (
    <>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  both: (
    <>
      <rect x="2.5" y="6" width="8" height="14" rx="2" />
      <rect x="13.5" y="6" width="8" height="14" rx="2" />
      <path d="M12 2v6M9.5 5.5 12 8l2.5-2.5" />
    </>
  ),
  retry: <path d="M3 12a9 9 0 0 1 15.4-6.4L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.4 6.4L3 16M3 21v-5h5" />,
  // good to know
  card: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="2.5" />
      <path d="M2 10h20M6 15h4" />
    </>
  ),
  refill: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4" />
      <path d="M9 15.5h6" />
    </>
  ),
  topup: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  pause: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 9v6M14 9v6" />
    </>
  ),
  product: (
    <>
      <path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z" />
      <path d="M3 7.5v9L12 21l9-4.5v-9M12 12v9" />
    </>
  ),
  slideshow: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="2" />
      <path d="M3 6v12M21 6v12M10 12h4" />
    </>
  ),
  up: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16V8M8.5 11.5 12 8l3.5 3.5" />
    </>
  ),
  down: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8.5 12.5 12 16l3.5-3.5" />
    </>
  ),
  leave: <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 16l-4-4 4-4M5 12h10" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  shield: <path d="M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6l-8-3Z" />,
  spark: <path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2Z" />,
};

export function PricingIcon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name] ?? PATHS.spark}
    </svg>
  );
}
