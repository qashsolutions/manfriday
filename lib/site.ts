export const SITE = {
  name: "Man Friday",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://manfriday.app",
  tagline: "You build. Friday posts.",
  description:
    "Paste your product's URL and Friday studies what's trending in your niche, drafts the videos, and posts them to TikTok and YouTube Shorts — every day. You approve with a swipe.",
} as const;

/** D4 v4 (6 Sep 2026): Free tier replaces the timed trial — card only at checkout. */
export const POLICY = {
  pauseMaxDays: 3,
  inactivityLogoutMinutes: 60,
} as const;

/** Free plan: try Friday with no card. One-time allowance, not monthly. */
export const FREE = {
  name: "Free",
  videosTotal: 3, // any format
} as const;

/** Anyone can make an account (user, 12 Dec 2026; was invite-only). Keep it in
 *  step with Clerk › Configure › Restrictions › Access mode: true = Open; false =
 *  Waitlist (then /signup shows Clerk's waitlist to anyone without an invite). */
export const SIGNUP_OPEN: boolean = true;

/** Guest accounts for friends testing the product (21 Nov 2026): invite-only,
 *  at most `cap` at a time, deleted — data and sign-in — `days` after first
 *  sign-in. The invite link itself lapses after `inviteDays`. */
export const GUEST = {
  cap: 10,
  days: 21,
  videos: 25,
  inviteDays: 7,
} as const;

/** D5 v6 (15 Sep 2026): the visible unit is VIDEOS per month, any format — no sub-caps.
 *  Credits remain internal metering only — never user-facing. */
export type Tier = {
  id: "solo" | "studio";
  name: string;
  monthly: number;
  quarterly: number;
  annual: number;
  /** Founding only: three years paid today (leaving early: convex/leave.ts). null = this tier has no
   *  founding plan (Studio $500 since 10 Dec 2026; Solo $300 added 11 Dec). */
  threeYear: number | null;
  videos: number; // rendered videos per month, any format mix
  highlight: boolean;
};

export const TIERS: readonly Tier[] = [
  {
    id: "solo",
    name: "Solo",
    monthly: 20,
    quarterly: 50,
    annual: 150,
    threeYear: 300, // 11 Dec 2026 (user): Solo Founding, $300 = two yearly Solo plans
    videos: 20,
    highlight: false,
  },
  {
    id: "studio",
    name: "Studio",
    monthly: 40,
    quarterly: 100,
    annual: 250,
    threeYear: 500,
    videos: 100,
    highlight: true,
  },
] as const;

export const TOPUP = { videos: 10, price: 5 } as const;

/** The 3-year deal: first N customers (100 since 10 Dec 2026, user), paid today.
 *  Leaving early follows convex/leave.ts. */
export const FOUNDING = { cap: 100, label: "Founding 100", months: 36 } as const;

/** Leaving a 3-month, yearly or Founding plan early (convex/leave.ts): every
 *  month had is charged at the monthly price, the rest is refunded. Not "the
 *  unused part": a year left after one month returns less than eleven twelfths. */
export const LEAVE_EARLY = "leave early and pay only for the months you used, at the monthly price";

/** The tiers that carry a founding plan, in TIERS order. */
export const FOUNDING_TIERS = TIERS.filter((t): t is Tier & { threeYear: number } => t.threeYear !== null);

/** One short line for the founding offer that stays true whichever tiers carry
 *  it: "3 years of Studio · $500" for one tier, "3 years from $300" for several. */
export function foundingLine(): string {
  if (FOUNDING_TIERS.length === 1) return `3 years of ${FOUNDING_TIERS[0].name} · $${FOUNDING_TIERS[0].threeYear}`;
  return `3 years from $${Math.min(...FOUNDING_TIERS.map((t) => t.threeYear))}`;
}

/** Every line here must describe something that works today (21 Nov 2026 audit:
 *  "2 workspaces", "hands-free", "direct publish to TikTok" and "more like this"
 *  were advertised but never built, and confused testers). */
export const SHARED_FEATURES = [
  { key: "formats", title: "Three video formats", line: "Slideshows, faceless videos, and presenter videos that open on your photo" },
  { key: "youtube", title: "YouTube Shorts", line: "Friday posts at the time you approve" },
  { key: "tiktok", title: "TikTok", line: "Friday sends the video to your TikTok inbox. You tap post" },
  { key: "links", title: "Tracked links", line: "See which post sent people to your product" },
  { key: "trends", title: "Trends for your niche", line: "A library curated from posts that did well in your niche" },
  { key: "stats", title: "Plain stats", line: "Link clicks for every post, plus YouTube view counts" },
  { key: "languages", title: "All 14 languages", line: "Any content language, Hinglish included" },
] as const;
export type FeatureKey = (typeof SHARED_FEATURES)[number]["key"];

/** What uses up a video, and what doesn't. Mirrors convex/allowance.ts + convex/feed.ts. */
export const VIDEO_RULES = {
  picksPerBatch: 10, // worker/pipeline/generate.py default count
  counts: [
    { key: "keep", title: "Keeping a pick", line: "Friday renders it in full quality" },
    { key: "language", title: "Each extra language", line: "of a video you kept (“also in”)" },
  ],
  free: [
    { key: "preview", title: "Previews and skips", line: "Browse every pick as long as you like" },
    { key: "both", title: "Posting to both platforms", line: "One video on TikTok and YouTube counts once" },
    { key: "retry", title: "A render that fails", line: "The video is given back automatically" },
  ],
  note: "Deleting a video you kept doesn't give it back. Skip in Picks instead.",
} as const;

/** D6 v2 (5 Sep 2026): launch content languages. */
export const LANGUAGES = [
  { code: "en", name: "English", native: "English" },
  { code: "es", name: "Spanish", native: "Español" },
  { code: "pt-BR", name: "Portuguese (Brazil)", native: "Português" },
  { code: "id", name: "Indonesian", native: "Bahasa Indonesia" },
  { code: "hi", name: "Hindi", native: "हिन्दी" },
  { code: "bn", name: "Bengali", native: "বাংলা" },
  { code: "ta", name: "Tamil", native: "தமிழ்" },
  { code: "te", name: "Telugu", native: "తెలుగు" },
  { code: "mr", name: "Marathi", native: "मराठी" },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ" },
  { code: "ml", name: "Malayalam", native: "മലയാളം" },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી" },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "or", name: "Odia", native: "ଓଡ଼ିଆ" },
] as const;
