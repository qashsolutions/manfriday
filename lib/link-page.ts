/** The link page (manfriday.app/p/<handle>) and YouTube visibility: the rules
 *  shared by Convex, the public page and Settings. Pure functions, no I/O. */

export type YoutubeVisibility = "public" | "unlisted" | "private";
export const YOUTUBE_VISIBILITIES: YoutubeVisibility[] = ["public", "unlisted", "private"];
/** New posts go up public unless the user picks otherwise (decided 4 Dec 2026). */
export const DEFAULT_YOUTUBE_VISIBILITY: YoutubeVisibility = "public";
/** Posts created before the setting existed were uploaded private (hard-coded). */
export const LEGACY_YOUTUBE_VISIBILITY: YoutubeVisibility = "private";

export const LINK_PAGE_PATH = "/p/";
/** Newest published videos shown on the page. */
export const LINK_PAGE_TILES = 12;
/** The most sign-ups any one read counts or lists; past it the screen says "5,000+". */
export const SIGNUP_LIST_CAP = 5000;
/** Email sign-ups one visitor can leave on one page in a day (spam brake). */
export const SIGNUPS_PER_VISITOR_PER_DAY = 3;

const RESERVED = new Set([
  "admin", "api", "app", "friday", "help", "login", "manfriday", "man-friday", "privacy",
  "settings", "signup", "support", "terms", "www",
]);

/** "Loopnote AI!" → "loopnote-ai". Lower-case a–z, 0–9 and single hyphens. */
export function toHandle(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/g, "");
}

/** Why a handle can't be used, in one sentence, or null when it's fine. */
export function handleProblem(handle: string): string | null {
  if (handle.length < 3) return "Use at least 3 letters or numbers.";
  if (handle.length > 30) return "Keep it to 30 characters.";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(handle)) return "Use lower-case letters, numbers and single hyphens.";
  if (RESERVED.has(handle)) return "That address is reserved.";
  return null;
}

export function isEmail(raw: string): boolean {
  const e = raw.trim();
  // Control and invisible formatting characters (NUL, zero-width space and
  // joiner, direction marks) would let one address be listed many times.
  if (/[\p{Cc}\p{Cf}\p{Z}]/u.test(e)) return false;
  return e.length <= 254 && /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i.test(e);
}

/** The one form an address is stored in: full-width and other look-alike
 *  forms folded (NFKC), trimmed, lower-case. */
export function cleanEmail(raw: string): string {
  return raw.normalize("NFKC").trim().toLowerCase();
}

/** "Link in bio" as creators in each market write it; English where the
 *  market posts in English anyway. */
const LINK_IN_BIO: Record<string, string> = {
  en: "Link in bio.",
  es: "Link en la bio.",
  "pt-BR": "Link na bio.",
  id: "Link di bio.",
};
export function linkInBio(language: string): string {
  return LINK_IN_BIO[language] ?? LINK_IN_BIO.en;
}

/** The host people can type: "https://www.loopnote.app/x" → "loopnote.app". */
export function siteHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The website in the founder's TikTok bio. Optional: TikTok shows the
 *  website field only to some accounts (decided 9 Dec 2026). Kept without the
 *  scheme or a trailing slash; the host lower-cased. */
export const TIKTOK_BIO_MAX = 200;
export function cleanBioUrl(raw: string): string {
  const t = raw.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const slash = t.indexOf("/");
  return slash === -1 ? t.toLowerCase() : t.slice(0, slash).toLowerCase() + t.slice(slash);
}
/** Why a cleaned bio website can't be saved, or null (empty is fine: it clears). */
export function bioUrlProblem(clean: string): string | null {
  if (!clean) return null;
  if (clean.length > TIKTOK_BIO_MAX) return `Keep it under ${TIKTOK_BIO_MAX} characters.`;
  if (/\s/.test(clean)) return "A web address has no spaces.";
  if (!/^[^./?#@:]+(\.[^./?#@:]+)+(:\d+)?$/.test(clean.split("/")[0])) return "That doesn't look like a web address.";
  return null;
}

/** A TikTok caption with its last line. Links in TikTok captions can't be
 *  tapped, so: "Link in bio" when the founder has said their bio carries a
 *  website; otherwise the product's address, which viewers can type (left
 *  off if the words already name it). Worked out each time the caption is
 *  handed over, so a change to the bio setting reaches every video not yet
 *  posted. */
export function tiktokCaption(words: string, o: { language: string; bio?: string | null; siteUrl?: string | null }): string {
  const base = words.trim();
  const host = o.siteUrl ? siteHost(o.siteUrl) : "";
  const ending = o.bio ? linkInBio(o.language) : host && !base.toLowerCase().includes(host.toLowerCase()) ? host : "";
  if (!ending) return base;
  return base ? `${base}\n\n${ending}` : ending;
}

/** Where a visitor came from, by Referer host. */
export function platformFromReferer(referer: string | null | undefined): string {
  if (!referer) return "direct";
  try {
    const h = new URL(referer).hostname;
    if (h.includes("tiktok")) return "tiktok";
    if (h.includes("youtube") || h.includes("youtu.be")) return "youtube";
    if (h.includes("instagram")) return "instagram";
    if (h === "manfriday.app" || h.endsWith(".manfriday.app")) return "linkpage";
    return "other";
  } catch {
    return "other";
  }
}

const SOURCES = new Set(["tiktok", "youtube", "instagram", "direct", "other"]);
/** A platform carried on a link-page tile (?src=…): only known values pass. */
export function cleanSource(src: string | null | undefined): string | null {
  return src && SOURCES.has(src) ? src : null;
}

/** A tile's date on the link page ("3 Dec"), in the founder's own timezone:
 *  the day they posted it. Formatted on the server so the page never has to
 *  carry the timezone itself. An unknown zone falls back to UTC. */
export function tileDay(ms: number, timeZone: string | undefined): string {
  const fmt = (tz: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: tz }).format(new Date(ms));
  try {
    return fmt(timeZone || "UTC");
  } catch {
    return fmt("UTC");
  }
}
