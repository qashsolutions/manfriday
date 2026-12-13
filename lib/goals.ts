/** What the founder wants from Friday (plan_oct04 Phase 7 step 1b, signed off
 *  10 Dec 2026; design: screens artifact, page "First day + Today (goals)").
 *
 *  The goal → behaviour lookup table lives here, and only here: Convex reads it
 *  to rank picks, choose where links land, book a launch run and lead Today;
 *  the render worker receives its output (pattern weights, prompt lines) from
 *  Convex instead of keeping its own copy. No model decides any of this.
 *  Goals reach the words of a video through the existing slot-fill call only. */

export const GOAL_KEYS = ["firstUsers", "launch", "markets", "customers", "buildInPublic", "everyDay"] as const;
export type GoalKey = (typeof GOAL_KEYS)[number];
export const MAX_GOALS = 3;

export type Landing = "signup" | "pricing" | "home";

export type GoalSpec = {
  key: GoalKey;
  title: string;
  /** One plain line a child could read in five seconds (Settings tiles). */
  plain: string;
  /** Card body: what Friday does for this goal. */
  blurb: string;
  /** Card footer: what the founder gets back. */
  youGet: string;
  /** Short name for "Tuned for" lines. */
  short: string;
  /** Hook patterns (trend library) this goal brings forward in Picks. */
  patterns: string[];
  /** Where a viewer's tap lands when this is the top goal. */
  landing: Landing;
  /** What Today leads with when this is the top goal. */
  leads: "signups" | "pricing" | "views" | "visits";
};

export const GOALS: readonly GoalSpec[] = [
  {
    key: "firstUsers",
    title: "Get my first users",
    plain: "More people sign up and try it.",
    blurb: "Demo and before/after videos, each ending on “try it free”. Your link page collects emails.",
    youGet: "Sign-up page visits, counted per video.",
    short: "First users",
    patterns: ["tool-demo", "before-after", "pov"],
    landing: "signup",
    leads: "signups",
  },
  {
    key: "launch",
    title: "Launch something new",
    plain: "Get people excited before launch day.",
    blurb: "Videos planned around your launch date: teaser, reveal, demo.",
    youGet: "Your launch week, scheduled in one go.",
    short: "Launch",
    patterns: ["curiosity-gap-reveal", "tool-demo"],
    landing: "home",
    leads: "visits",
  },
  {
    key: "markets",
    title: "Reach other markets",
    plain: "Videos in the languages your buyers speak.",
    blurb: "Every keep offers your other languages; some picks arrive already in them.",
    youGet: "One idea in every market, clicks per language.",
    short: "Other markets",
    patterns: [],
    landing: "home",
    leads: "visits",
  },
  {
    key: "customers",
    title: "Turn visitors into customers",
    plain: "Help visitors decide to pay.",
    blurb: "Leads with proof from your own facts. Links open your pricing page.",
    youGet: "Pricing visits per video. Sales per video come later.",
    short: "Customers",
    patterns: ["bold-claim-receipts", "before-after", "tool-demo"],
    landing: "pricing",
    leads: "pricing",
  },
  {
    key: "buildInPublic",
    title: "Build in public",
    plain: "Share your progress as you build.",
    blurb: "Build logs, lessons and honest stumbles, with your photo if you add one.",
    youGet: "A steady presence, measured in views and clicks.",
    short: "Build in public",
    patterns: ["day-n-buildlog", "confession-turn", "wish-i-knew"],
    landing: "home",
    leads: "views",
  },
  {
    key: "everyDay",
    title: "Post every day without filming",
    plain: "One video a day. No camera needed.",
    blurb: "One video booked a day at your time. Approving it is your daily minute.",
    youGet: "A post a day, for about a minute’s work.",
    short: "Every day",
    patterns: [],
    landing: "home",
    leads: "visits",
  },
];

export function goalSpec(key: GoalKey): GoalSpec {
  return GOALS.find((g) => g.key === key)!;
}

export function isGoalKey(raw: string): raw is GoalKey {
  return (GOAL_KEYS as readonly string[]).includes(raw);
}

/** Known keys only, first mention wins, at most three, in the founder's order. */
export function cleanGoals(raw: readonly string[]): GoalKey[] {
  const out: GoalKey[] = [];
  for (const g of raw) if (isGoalKey(g) && !out.includes(g)) out.push(g);
  return out.slice(0, MAX_GOALS);
}

/** Tap a card: add it at the end, or take it out (the rest move up). With three
 *  already picked, a fourth replaces number three. */
export function toggleGoal(goals: readonly GoalKey[], key: GoalKey): GoalKey[] {
  if (goals.includes(key)) return goals.filter((g) => g !== key);
  const next = goals.length >= MAX_GOALS ? goals.slice(0, MAX_GOALS - 1) : [...goals];
  return [...next, key];
}

/** Settings ↑ / ↓. */
export function moveGoal(goals: readonly GoalKey[], key: GoalKey, by: -1 | 1): GoalKey[] {
  const i = goals.indexOf(key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= goals.length) return [...goals];
  const next = [...goals];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Pick-mix weights: a pattern from the top goal counts 3, from #2 counts 2,
 *  from #3 counts 1 (a pattern shared by two goals keeps the higher). */
export function patternWeights(goals: readonly GoalKey[]): Record<string, number> {
  const out: Record<string, number> = {};
  goals.slice(0, MAX_GOALS).forEach((g, rank) => {
    const w = MAX_GOALS - rank;
    for (const p of goalSpec(g).patterns) out[p] = Math.max(out[p] ?? 0, w);
  });
  return out;
}

/** A pick serves the founder's goals when its hook pattern is one a goal asked
 *  for, or it belongs to the launch run. (The success check compares keep
 *  rates on these against the rest.) */
export function goalMatched(goals: readonly GoalKey[], hookPattern: string | undefined, launchRole?: string | null): boolean {
  if (launchRole && goals.includes("launch")) return true;
  return !!hookPattern && (patternWeights(goals)[hookPattern] ?? 0) > 0;
}

/** Which of the founder's goals a pick serves (the highest-ranked one), for
 *  "Why this pick": a launch-run pick serves the launch; otherwise the first
 *  goal whose patterns include the pick's shape. Null: it serves none. */
export function servesGoal(goals: readonly GoalKey[], hookPattern: string | undefined, launchRole?: string | null): GoalKey | null {
  if (launchRole && goals.includes("launch")) return "launch";
  if (!hookPattern) return null;
  return goals.find((g) => goalSpec(g).patterns.includes(hookPattern)) ?? null;
}

// ── launch ──────────────────────────────────────────────────────────────────

export const LAUNCH_WHENS = ["out", "week", "twoWeeks", "month", "unsure", "date"] as const;
export type LaunchWhen = (typeof LAUNCH_WHENS)[number];
export const LAUNCH_CHIPS: readonly { when: LaunchWhen; label: string; days?: number }[] = [
  { when: "out", label: "Already out" },
  { when: "week", label: "In a week", days: 7 },
  { when: "twoWeeks", label: "In 2 weeks", days: 14 },
  { when: "month", label: "In a month", days: 30 },
  { when: "unsure", label: "Not sure" },
];

export const LAUNCH_ROLES = ["teaser", "reveal", "demo"] as const;
export type LaunchRole = (typeof LAUNCH_ROLES)[number];
/** Days from the launch day: teaser five days before, reveal on the day, demo the day after. */
export const LAUNCH_OFFSETS: Record<LaunchRole, number> = { teaser: -5, reveal: 0, demo: 1 };
export const LAUNCH_ROLE_LABEL: Record<LaunchRole, string> = { teaser: "Teaser", reveal: "Reveal", demo: "Demo" };
/** Hook patterns that suit each role (preferred, not required). */
export const LAUNCH_ROLE_PATTERNS: Record<LaunchRole, string[]> = {
  teaser: ["curiosity-gap-reveal", "pov"],
  reveal: ["tool-demo", "bold-claim-receipts", "pov"],
  demo: ["tool-demo", "before-after"],
};

/** "YYYY-MM-DD" plus whole days, on the calendar (no time zone involved). */
export function addDays(dayKey: string, days: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The launch day a chip means, counted from the founder's today. */
// ── a launch day in the founder's own words ("Pick a date") ─────────────────
// No calendar pop-up (D6): a typed date, read here, shown back before saving.

export const LAUNCH_MAX_DAYS = 365;
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const monthOf = (word: string): number => (word.length >= 3 ? MONTH_NAMES.findIndex((m) => m.startsWith(word)) + 1 : 0);
const pad = (n: number) => String(n).padStart(2, "0");

function dayKeyOf(y: number, m: number, d: number): string | null {
  if (!m || !d || d > 31) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** "24 Dec", "dec 24", "December 24th, 2027", "2027-01-15", "24/12",
 *  "tomorrow", "friday", "next friday" (the one after) → a day key; without a
 *  year, the next time that date comes round. All-number dates read day first
 *  unless `dayFirst` is false (US); a part over 12 settles it either way. The
 *  screen reads the day back before it is set. Null when it can't be read. */
export function parseLaunchDay(text: string, todayKey: string, dayFirst = true): string | null {
  const t = text.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/[,.]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t === "today") return todayKey;
  if (t === "tomorrow") return addDays(todayKey, 1);
  const year = Number(todayKey.slice(0, 4));
  const nextOf = (m: number, d: number) => {
    const key = dayKeyOf(year, m, d);
    return key && key < todayKey ? dayKeyOf(year + 1, m, d) : key;
  };
  let g = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (g) return dayKeyOf(+g[1], +g[2], +g[3]);
  g = t.match(/^(\d{1,2})[/\- ](\d{1,2})(?:[/\- ](\d{2}|\d{4}))?$/);
  if (g) {
    const [a, b] = [+g[1], +g[2]];
    const [d, m] = a > 12 ? [a, b] : b > 12 ? [b, a] : dayFirst ? [a, b] : [b, a];
    const y = g[3] ? (g[3].length === 2 ? 2000 + +g[3] : +g[3]) : null;
    return y ? dayKeyOf(y, m, d) : nextOf(m, d);
  }
  g = t.match(/^(\d{1,2}) ([a-z]+)(?: (\d{4}))?$/);
  if (g) return g[3] ? dayKeyOf(+g[3], monthOf(g[2]), +g[1]) : nextOf(monthOf(g[2]), +g[1]);
  g = t.match(/^([a-z]+) (\d{1,2})(?: (\d{4}))?$/);
  if (g) return g[3] ? dayKeyOf(+g[3], monthOf(g[1]), +g[2]) : nextOf(monthOf(g[1]), +g[2]);
  g = t.match(/^(next |this |on )?([a-z]{3,})$/);
  if (g) {
    const want = WEEKDAY_NAMES.findIndex((w) => w.startsWith(g![2]));
    if (want < 0) return null;
    const [y, m, d] = todayKey.split("-").map(Number);
    const now = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const coming = ((want - now + 7) % 7) || 7;
    return addDays(todayKey, g[1] === "next " ? coming + 7 : coming);
  }
  return null;
}

/** Why a typed launch day can't be used, in plain words; null when it can. */
export function launchDayProblem(day: string, todayKey: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !dayKeyOf(+day.slice(0, 4), +day.slice(5, 7), +day.slice(8, 10))) return "That isn’t a date Friday can read.";
  if (day < todayKey) return "That day has passed. If you’ve launched, pick “Already out”.";
  if (day > addDays(todayKey, LAUNCH_MAX_DAYS)) return "Pick a day within the next year.";
  return null;
}

export function launchDayFor(when: LaunchWhen, todayKey: string): string | undefined {
  const chip = LAUNCH_CHIPS.find((c) => c.when === when);
  return chip?.days !== undefined ? addDays(todayKey, chip.days) : undefined;
}

/** The run still ahead: each role on its day, never in the past. A teaser
 *  whose day has gone moves to tomorrow while that is still before the launch;
 *  otherwise it is dropped. Reveal and demo keep their days or are dropped. */
export function launchRun(launchDay: string | undefined, todayKey: string): { role: LaunchRole; day: string }[] {
  if (!launchDay || launchDay < todayKey) {
    // Launched already: only a demo the day after can still be ahead.
    if (launchDay && addDays(launchDay, 1) >= todayKey) return [{ role: "demo", day: addDays(launchDay, 1) }];
    return [];
  }
  const out: { role: LaunchRole; day: string }[] = [];
  const teaser = addDays(launchDay, LAUNCH_OFFSETS.teaser);
  if (teaser > todayKey) out.push({ role: "teaser", day: teaser });
  else if (addDays(todayKey, 1) < launchDay) out.push({ role: "teaser", day: addDays(todayKey, 1) });
  out.push({ role: "reveal", day: launchDay });
  out.push({ role: "demo", day: addDays(launchDay, 1) });
  return out;
}

/** What slot-fill is told for a pick that belongs to the launch run. */
export function launchRoleNote(role: LaunchRole, dayLabel: string): string {
  switch (role) {
    case "teaser":
      return `This is the TEASER of a launch run: it posts before the launch on ${dayLabel}. Build curiosity about what is coming and when; tease, don't reveal. Only hint at what the brief says the product does.`;
    case "reveal":
      return `This is the REVEAL of a launch run: it posts on launch day, ${dayLabel}. Say plainly that it is out today and what it does for the audience, using only the brief.`;
    case "demo":
      return `This is the DEMO of a launch run: it posts the day after the launch (${dayLabel}). Show it working: one concrete flow from the brief, start to finish.`;
  }
}

// ── where viewers land ──────────────────────────────────────────────────────

export type SiteLinks = { signup?: string; pricing?: string };
export type LandingUrls = Partial<Record<GoalKey, string>>;

/** The page a viewer's tap opens. The top goal alone decides; the founder's
 *  own choice for that goal wins, then the page Friday found on the site, then
 *  the product's address. */
export function landingFor(b: { url: string; goals?: readonly string[] | null; landing?: LandingUrls | null; siteLinks?: SiteLinks | null }): string {
  const top = (b.goals ?? []).find(isGoalKey);
  if (!top) return b.url;
  const chosen = b.landing?.[top];
  if (chosen) return chosen;
  const kind = goalSpec(top).landing;
  if (kind === "signup" && b.siteLinks?.signup) return b.siteLinks.signup;
  if (kind === "pricing" && b.siteLinks?.pricing) return b.siteLinks.pricing;
  return b.url;
}

/** How Friday found the landing page, for the line under it. */
export function landingSource(b: { url: string; goals?: readonly string[] | null; landing?: LandingUrls | null; siteLinks?: SiteLinks | null }): "chosen" | "found" | "home" {
  const top = (b.goals ?? []).find(isGoalKey);
  if (top && b.landing?.[top]) return "chosen";
  const url = landingFor(b);
  return url !== b.url ? "found" : "home";
}

/** "loopnote.app/signup" — the address without the scheme, query or trailing slash. */
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "");
    return `${u.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return url;
  }
}

// ── posting time (Every day) ────────────────────────────────────────────────

export const DEFAULT_POST_MINUTES = 17 * 60 + 30;
export const POST_TIME_CHIPS: readonly { minutes: number; label: string }[] = [
  { minutes: 8 * 60, label: "08:00" },
  { minutes: 12 * 60 + 30, label: "12:30" },
  { minutes: 17 * 60 + 30, label: "17:30" },
  { minutes: 20 * 60 + 30, label: "20:30" },
];
export function timeLabel(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// ── what the goals change (the "Friday will" list) ──────────────────────────

/** True when the brief's own facts say there is a free plan or trial: only
 *  then may a video end on "try it free" (slot-fill honesty rules). */
export function saysFree(facts: readonly string[] | null | undefined): boolean {
  return (facts ?? []).some((f) => /\bfree\b|\btrial\b/i.test(f));
}

export type EffectsInput = {
  goals: readonly GoalKey[];
  product: string;
  /** False while Friday is still reading the site: no brief yet, so nothing
   *  is claimed about a free plan or a sign-up page. Default true. */
  briefRead?: boolean;
  free: boolean;
  landingUrl: string;
  launchDay?: string;
  launchWhen?: LaunchWhen;
  todayKey: string;
  marketNames: string[];
  hasPresenter: boolean;
  postMinutes: number;
};

export function endingLine(product: string, free: boolean): string {
  return free ? `Try ${product} free` : `Try ${product}`;
}

/** Plain lines for the summary beside the goal cards and in Settings. */
export function goalEffects(i: EffectsInput, dayLabel: (dayKey: string) => string): { title: string; detail: string }[] {
  const out: { title: string; detail: string }[] = [];
  const has = (g: GoalKey) => i.goals.includes(g);
  const top = i.goals[0];
  const firstPatterns = i.goals.flatMap((g) => goalSpec(g).patterns).length > 0;
  if (firstPatterns) {
    const what =
      top === "firstUsers" ? "product demos and before/afters"
      : top === "customers" ? "proof from your own facts"
      : top === "buildInPublic" ? "build logs, lessons and honest stumbles"
      : top === "launch" ? "teasers and demos"
      : "the videos your goals call for";
    out.push({ title: `Pick ${what} first`, detail: "Your next ten picks are written for your goals. The ones already drafted are sorted by them." });
  }
  const read = i.briefRead !== false;
  if (has("firstUsers")) {
    out.push(
      !read
        ? { title: `End every video on “Try ${i.product}”`, detail: "Friday adds “free” only if your site says there is a free way in." }
        : { title: `End every video on “${endingLine(i.product, i.free)}”`, detail: i.free ? "Your site says there is a free way in." : "Your brief doesn’t mention a free plan, so Friday leaves “free” out." },
    );
  }
  out.push(
    !read
      ? { title: `Viewers land on ${shortUrl(i.landingUrl)}`, detail: top ? "Or its sign-up or pricing page, if Friday finds one there. Clicks count per video." : "Clicks count per video." }
      : { title: `Viewers land on ${shortUrl(i.landingUrl)}`, detail: top ? "Set by your top goal. Clicks still count per video." : "Your product’s address. Clicks count per video." },
  );
  if (has("launch")) {
    const run = launchRun(i.launchDay, i.todayKey);
    if (run.length > 0) {
      out.push({ title: "Plan your launch week", detail: `${run.map((r) => `${LAUNCH_ROLE_LABEL[r.role]} ${dayLabel(r.day)}`).join(" · ")}. Friday drafts each one. Nothing posts until you approve it.` });
    } else if (i.launchWhen === "out") {
      out.push({ title: "Show what you launched", detail: "Demos first, while it’s new." });
    } else {
      out.push({ title: "Pick a launch date to plan the run", detail: "A teaser, the reveal and a demo, booked around it." });
    }
  }
  if (has("markets")) {
    out.push(
      i.marketNames.length > 0
        ? { title: `Offer ${i.marketNames.join(" and ")} after each keep`, detail: "Some picks arrive already in them. Each extra language is one more video." }
        : { title: "Add the languages you sell in", detail: "Friday offers them after each keep." },
    );
  }
  if (has("buildInPublic") && !i.hasPresenter) out.push({ title: "Add your photo to open videos as you", detail: "Settings › Your presenter. Optional." });
  if (has("everyDay")) out.push({ title: `Book one video a day at ${timeLabel(i.postMinutes)}`, detail: "Each one waits for your Approve. That’s your daily minute." });
  if (has("firstUsers")) out.push({ title: "Collect emails on your link page", detail: "On for now. Change it any time in Settings." });
  if (top) {
    const lead = goalSpec(top).leads;
    out.push({
      title: "Your home leads with " + (lead === "signups" ? "sign-up page visits" : lead === "pricing" ? "pricing page visits" : lead === "views" ? "views and clicks" : "visits per video"),
      detail: "Change any of this in Settings › What you want.",
    });
  }
  return out;
}

/** Prompt lines for slot-fill (call site 2). Honesty rules still win. */
export function goalPromptLines(goals: readonly GoalKey[], o: { product: string; free: boolean; landingUrl: string }): string[] {
  if (goals.length === 0) return [];
  const lines = [`The founder's goals, most important first: ${goals.map((g, i) => `${i + 1}. ${goalSpec(g).title}`).join("; ")}. Write for these goals.`];
  const top = goals[0];
  if (goals.includes("firstUsers")) {
    lines.push(`Every closing card (a slot named cta) says "${endingLine(o.product, o.free)}" or a close variant in the content language.${o.free ? "" : " Never say free: the brief doesn't mention a free plan."}`);
  }
  if (top === "customers") lines.push("Lead with proof: a specific result or capability taken only from the brief's facts. The closing card points viewers to the pricing page.");
  if (top === "buildInPublic" || goals.includes("buildInPublic")) lines.push("Where the template allows, speak as the maker sharing honest progress: what was built, what broke, what was learned. Never invent events.");
  lines.push(`Viewers who tap land on ${shortUrl(o.landingUrl)}.`);
  return lines;
}

// ── landing checks ──────────────────────────────────────────────────────────

/** App stores a founder may send viewers to instead of their own site. */
const STORE_HOSTS = ["apps.apple.com", "testflight.apple.com", "play.google.com", "chromewebstore.google.com", "addons.mozilla.org", "microsoftedge.microsoft.com"];

/** "loopnote.app" from app.loopnote.app; keeps the country pair (example.co.uk, example.com.br). */
export function siteBase(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const [sld, tld] = parts.slice(-2);
  const countryPair = tld.length === 2 && sld.length <= 3;
  return parts.slice(countryPair ? -3 : -2).join(".");
}

/** Why `url` can't be where viewers land for a product at `productUrl`, or null.
 *  A tracked link redirects through manfriday.app, so it may only lead to the
 *  founder's own site or to their listing in an app store. */
export function landingProblem(url: string, productUrl: string): string | null {
  let u: URL;
  let p: URL;
  try {
    u = new URL(url);
    p = new URL(productUrl);
  } catch {
    return "That isn’t a web address.";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "Use a web address starting with https://";
  const host = u.hostname.toLowerCase();
  if (STORE_HOSTS.includes(host)) return null;
  const base = siteBase(p.hostname);
  if (host === base || host.endsWith(`.${base}`)) return null;
  return `Use a page on ${base}, or your app’s store listing.`;
}

/** "Wed 23 Dec" for a "YYYY-MM-DD" day (calendar words, no time zone). */
export function shortDay(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, d)))
    .replace(",", "");
}

/** Whole days from one day key to another. */
export function daysBetween(fromKey: string, toKey: string): number {
  const [a, b] = [fromKey, toKey].map((k) => {
    const [y, m, d] = k.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  });
  return Math.round((b - a) / 86_400_000);
}

// ── testing an idea (no website yet; lib/idea.ts) ───────────────────────────

/** What an idea brand's videos are made of. It isn't one of the goal cards:
 *  an idea brand has this instead of goals. Styles that need a working
 *  product (a demo, a before/after, proof) are left out, and the rest lean
 *  on the shapes that ask a question or tell a story. */
export const IDEA_GOAL = {
  patternWeights: { pov: 3, "curiosity-gap-reveal": 3, "confession-turn": 2, "unpopular-opinion": 2, "day-n-buildlog": 1 } as Record<string, number>,
  excludePatterns: ["tool-demo", "before-after", "bold-claim-receipts"],
};

/** Slot-fill lines for an idea brand (honesty rules, worker IDEA_RULES, still win). */
export function ideaPromptLines(o: { pageUrl: string }): string[] {
  return [
    "This is a test of an idea that is NOT built yet. Friday makes a few videos for each pitch, and the pitch that gets the most people to join the list wins.",
    'Every closing card (a slot named cta) invites viewers to join the list to hear first, e.g. "Join the list" or "Want it? Join the list". Never "try it", "download", "sign up now" or "available".',
    `Viewers who tap land on ${shortUrl(o.pageUrl)}, a page that says the product doesn't exist yet.`,
  ];
}

/** What slot-fill is told about the one pitch a video tests. */
export function pitchNote(mode: "idea" | "problem", n: number, p: { name: string; promise: string; audience: string }): string {
  return mode === "idea"
    ? `This video tests PITCH ${n} of the idea — "${p.name}": ${p.promise} (${p.audience}). Write only for this audience and this promise.`
    : `This video tests PRODUCT IDEA ${n}, called "${p.name}": ${p.promise} (${p.audience}). Call the product "${p.name}" in this video, not the brief's name.`;
}
