/** YouTube Data API quota arithmetic (compliance rule 7: stay within granted quota).
 *
 * Google meters each Cloud project in two daily buckets, both reset at midnight
 * Pacific time (developers.google.com/youtube/v3/docs/videos/insert and the
 * revision history, 1 Jun 2026; re-checked 10 Dec 2026):
 *  - Video Uploads: videos.insert has its own bucket, 1 unit per call, default
 *    100 uploads a day (and 100 a minute) per project. We count it in uploads
 *    under "youtube-uploads:<day>", limit YOUTUBE_DAILY_UPLOADS. This is the
 *    one that gates scheduling, across ALL users.
 *  - Everything else we call (videos.list for stats, channels.list at connect):
 *    10,000 units a day, counted under "youtube:<day>", limit YOUTUBE_DAILY_QUOTA.
 *    We use a few units a day, so this is a ledger, not a gate.
 * When Google grants more, raise the env var in the Convex dashboard; no code
 * change. Never raise the defaults here above Google's published defaults.
 * Everything here is pure arithmetic so it can run inside mutations and be unit-tested.
 */

/** Google's default Video Uploads bucket: uploads per project per Pacific day. */
export const DEFAULT_DAILY_UPLOADS = 100;
/** Google's default for every other Data API call: units per project per Pacific day. */
export const DEFAULT_DAILY_LIMIT = 10_000;
const PT = "America/Los_Angeles";
const DAY_MS = 24 * 60 * 60 * 1000;

const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: PT, year: "numeric", month: "2-digit", day: "2-digit" });

/** "YYYY-MM-DD" of the Pacific-time quota day containing `ts`. */
export function quotaDay(ts: number): string {
  return fmt.format(new Date(ts));
}

/** Ledger key for the general (non-upload) units of the quota day containing `ts`. */
export function quotaKey(ts: number): string {
  return `youtube:${quotaDay(ts)}`;
}

/** Counter key for the uploads made in the quota day containing `ts`. */
export function uploadsKey(ts: number): string {
  return `youtube-uploads:${quotaDay(ts)}`;
}

/** [start, end) in ms of the Pacific quota day containing `ts`. */
export function quotaDayBounds(ts: number): { start: number; end: number } {
  const day = quotaDay(ts);
  const [y, m, d] = day.split("-").map(Number);
  // Pacific midnight is 07:00 or 08:00 UTC depending on daylight saving.
  const start = [7, 8].map((h) => Date.UTC(y, m - 1, d, h)).find((c) => quotaDay(c) === day && quotaDay(c - 1) !== day)!;
  const next = [7, 8].map((h) => Date.UTC(y, m - 1, d + 1, h)).find((c) => quotaDay(c) !== day && quotaDay(c - 1) === day)!;
  return { start, end: next };
}

/** First moment of the next quota day, plus a five-minute margin. */
export function nextQuotaDayStart(ts: number): number {
  return quotaDayBounds(ts).end + 5 * 60 * 1000;
}

/** The same wall-clock moment `days` later (DST may shift it by an hour — fine). */
export function shiftDays(ts: number, days: number): number {
  return ts + days * DAY_MS;
}

function positive(envValue: string | undefined, fallback: number): number {
  const n = Number(envValue);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** General units a day (YOUTUBE_DAILY_QUOTA). */
export function dailyLimit(envValue: string | undefined): number {
  return positive(envValue, DEFAULT_DAILY_LIMIT);
}

/** Uploads a day (YOUTUBE_DAILY_UPLOADS). */
export function dailyUploadLimit(envValue: string | undefined): number {
  return Math.floor(positive(envValue, DEFAULT_DAILY_UPLOADS));
}
