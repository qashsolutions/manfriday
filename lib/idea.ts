/** Idea start: test an idea before there is a website (plan + design signed
 *  off 12 Dec 2026; artboards design/Idea*.dc.html).
 *
 *  The questions, their tap-to-choose options, the limits and the "how sure"
 *  maths live here, shared by Convex, the onboarding screens and Today. Pure
 *  functions, no I/O, no model: Claude sees the answers once (call site 1,
 *  worker/pipeline/idea.py) and never decides anything below. */

export type IdeaMode = "idea" | "problem";
export const IDEA_MODES: readonly IdeaMode[] = ["idea", "problem"];

export type IdeaField = "idea" | "who" | "problem" | "now" | "different";
export type IdeaAnswers = Partial<Record<IdeaField, string>>;

export const IDEA_LIMITS: Record<IdeaField, number> = { idea: 200, who: 120, problem: 300, now: 160, different: 200 };
export const PITCH_LIMITS = { name: 60, promise: 120, audience: 80 } as const;
export const MAX_PITCHES = 3;

/** Idea briefs (one Claude call each) per account per day (UTC day). */
export const IDEA_BRIEFS_PER_DAY = 5;
/** A pitch's videos must be seen this many times before Friday compares it. */
export const IDEA_MIN_VIEWS = 1000;

export type IdeaQuestion = {
  field: IdeaField;
  title: string;
  help: string;
  placeholder: string;
  /** Tap-to-choose options. "starter" chips begin the sentence; the rest add words. */
  chips: readonly string[];
  starter?: boolean;
  /** A second set of options for the same box, with its own label. */
  more?: { label: string; chips: readonly string[] };
};

const PEOPLE = ["Freelancers", "Small shop owners", "Students", "Parents", "Developers", "Creators", "Small teams"] as const;
const GOES_WRONG = ["It takes too long", "It costs too much", "It's confusing", "They forget", "They do it by hand", "No good tool for it"] as const;
const USE_NOW = ["Spreadsheets", "Pen and paper", "An app they don't like", "Nothing"] as const;

export const IDEA_QUESTIONS: Record<IdeaMode, readonly IdeaQuestion[]> = {
  idea: [
    {
      field: "idea",
      title: "What's your idea? Say it in one line.",
      help: "Tap a start, or write your own.",
      placeholder: "An app that sends an invoice when you just say it out loud.",
      chips: ["An app that", "A tool that", "A service that"],
      starter: true,
    },
    {
      field: "who",
      title: "Who is it for?",
      help: "Tap any that fit, or write your own.",
      placeholder: "Freelancers who bill clients every week.",
      chips: PEOPLE,
    },
    {
      field: "problem",
      title: "What goes wrong for them today?",
      help: "Tap any that fit, or write your own.",
      placeholder: "They forget to send invoices, then chase clients who pay late.",
      chips: GOES_WRONG,
      more: { label: "What do they use now?", chips: USE_NOW },
    },
    {
      field: "different",
      title: "What makes yours different?",
      help: "Tap any that fit, or write your own.",
      placeholder: "You say it out loud and it's done. No forms.",
      chips: ["Faster", "Cheaper", "Simpler", "Made just for them", "Works on your phone"],
    },
  ],
  problem: [
    {
      field: "problem",
      title: "What problem do you know well?",
      help: "Tap a start, or write your own.",
      placeholder: "Freelancers wait weeks to get paid.",
      chips: ["People waste time on", "It's hard to"],
      starter: true,
    },
    {
      field: "who",
      title: "Who has this problem?",
      help: "Tap any that fit, or write your own.",
      placeholder: "Photographers and video editors working alone.",
      chips: PEOPLE,
    },
    {
      field: "now",
      title: "What do they do about it today?",
      help: "Tap any that fit, or write your own.",
      placeholder: "They send reminder emails and hope.",
      chips: USE_NOW,
      more: { label: "What goes wrong with that?", chips: GOES_WRONG },
    },
  ],
};

/** Plain text only: control and invisible characters out, spaces collapsed, capped. */
export function cleanText(raw: string, max: number): string {
  return raw
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

export function requiredFields(mode: IdeaMode): IdeaField[] {
  return IDEA_QUESTIONS[mode].map((q) => q.field);
}

/** The answers as stored: only the fields this start asks, each cleaned and capped. */
export function cleanAnswers(mode: IdeaMode, raw: IdeaAnswers): IdeaAnswers {
  const out: IdeaAnswers = {};
  for (const f of requiredFields(mode)) out[f] = cleanText(raw[f] ?? "", IDEA_LIMITS[f]);
  return out;
}

/** Why these answers can't be sent yet, in plain words, or null. */
export function answersProblem(mode: IdeaMode, answers: IdeaAnswers): string | null {
  for (const q of IDEA_QUESTIONS[mode]) {
    const v = (answers[q.field] ?? "").trim();
    if (v.length < 3) return `Please answer: ${q.title}`;
  }
  return null;
}

/** Tap a chip: a starter begins the box ("An app that "); any other chip adds
 *  its words, or takes them out again if they are already there. */
export function toggleChip(text: string, chip: string, starter = false, max = 300): string {
  if (starter) {
    const rest = text.replace(/^(an app that|a tool that|a service that|people waste time on|it's hard to)\s*/i, "");
    return `${chip} ${rest}`.slice(0, max);
  }
  if (chipOn(text, chip)) {
    const re = new RegExp(`(^|[,.;]\\s*)${escapeRe(chip)}(?=$|[,.;])`, "i");
    const left = text.replace(re, "$1").replace(/^[,.;]\s*/, "").replace(/\s*[,;]\s*$/, "").replace(/\s*,\s*,/g, ",").trim();
    return left.charAt(0).toUpperCase() + left.slice(1);
  }
  const base = text.trim().replace(/[,;]$/, "");
  // Reads as one sentence: "They forget, they do it by hand, spreadsheets".
  const word = base ? chip.charAt(0).toLowerCase() + chip.slice(1) : chip;
  return (base ? `${base}, ${word}` : word).slice(0, max);
}

export function chipOn(text: string, chip: string): boolean {
  return new RegExp(`(^|[,.;]\\s*)${escapeRe(chip)}(?=$|[,.;])`, "i").test(text.trim());
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ── pitches ─────────────────────────────────────────────────────────────────

export type Pitch = { id: string; name: string; promise: string; audience: string; on: boolean };

export function cleanPitch(p: Pitch): Pitch {
  return {
    id: p.id,
    name: cleanText(p.name, PITCH_LIMITS.name),
    promise: cleanText(p.promise, PITCH_LIMITS.promise),
    audience: cleanText(p.audience, PITCH_LIMITS.audience),
    on: p.on,
  };
}

/** "Pitch 2" — numbered in the order Friday wrote them. */
export function pitchNumber(pitches: readonly { id: string }[], id: string | undefined | null): number | null {
  const i = pitches.findIndex((p) => p.id === id);
  return i >= 0 ? i + 1 : null;
}

/** The one line every idea page shows: true until the founder builds it. */
export function notBuiltLine(name: string): string {
  return `${name} doesn't exist yet. Join the list to hear first if it gets built.`;
}

// ── how sure Friday is ──────────────────────────────────────────────────────

/** The chance that the pitch with the best sign-up rate really has the best
 *  rate, from sign-ups and views alone. Each pitch's rate is uncertain: with s
 *  sign-ups from v views it is spread as Beta(1 + s, 1 + v − s) (a flat start,
 *  then the counts). The chance is P(leader's rate > every other rate),
 *  integrated on a fine fixed grid: plain arithmetic, the same answer every
 *  time. Returns the leader's index and the chance (0–1). */
export function chanceLeaderBest(rows: readonly { views: number; signups: number }[]): { leader: number; chance: number } | null {
  if (rows.length < 2) return null;
  const dists = rows.map((r) => {
    const s = Math.max(0, Math.floor(r.signups));
    const v = Math.max(s, Math.floor(r.views));
    const a = 1 + s;
    const b = 1 + v - s;
    const mean = a / (a + b);
    const sd = Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)));
    return { a, b, mean, sd };
  });
  let leader = 0;
  dists.forEach((d, i) => {
    if (d.mean > dists[leader].mean) leader = i;
  });
  const lo = Math.max(0, Math.min(...dists.map((d) => d.mean - 12 * d.sd)));
  const hi = Math.min(1, Math.max(...dists.map((d) => d.mean + 12 * d.sd)));
  const N = 8000;
  const h = (hi - lo) / N;
  if (!(h > 0)) return { leader, chance: 1 / rows.length };
  // Each density on the grid's midpoints, scaled so it sums to 1 (no gamma function needed).
  const pdfs = dists.map((d) => {
    const logs = new Float64Array(N);
    let max = -Infinity;
    for (let k = 0; k < N; k++) {
      const x = lo + (k + 0.5) * h;
      const l = (d.a - 1) * Math.log(x) + (d.b - 1) * Math.log1p(-x);
      logs[k] = l;
      if (l > max) max = l;
    }
    const p = new Float64Array(N);
    let sum = 0;
    for (let k = 0; k < N; k++) {
      p[k] = Math.exp(logs[k] - max);
      sum += p[k];
    }
    for (let k = 0; k < N; k++) p[k] /= sum;
    return p;
  });
  // P(X_leader > X_j for every j) = Σ_k p_leader(k) · Π_j CDF_j(k).
  const cdf = dists.map(() => 0);
  let chance = 0;
  for (let k = 0; k < N; k++) {
    let prod = 1;
    for (let j = 0; j < dists.length; j++) {
      if (j === leader) continue;
      prod *= cdf[j] + pdfs[j][k] / 2; // half of this cell: the midpoint rule
    }
    chance += pdfs[leader][k] * prod;
    for (let j = 0; j < dists.length; j++) cdf[j] += pdfs[j][k];
  }
  return { leader, chance: Math.min(1, Math.max(0, chance)) };
}

/** "5 in 10", rounded DOWN so it never says more than it knows, never "10 in 10". */
export function inTen(chance: number): number {
  return Math.min(9, Math.max(0, Math.floor(chance * 10 + 1e-9)));
}

export type PitchCounts = { id: string; views: number; signups: number };

export type IdeaVerdict =
  | { kind: "none" } // nothing posted yet
  | { kind: "early" } // fewer than two pitches seen by IDEA_MIN_VIEWS people
  | { kind: "close" | "leaning" | "clear"; leaderId: string; inTen: number };

/** What Today says about the test as a whole. */
export function ideaVerdict(rows: readonly (PitchCounts & { posted: number })[]): IdeaVerdict {
  if (!rows.some((r) => r.posted > 0)) return { kind: "none" };
  const seen = rows.filter((r) => r.views >= IDEA_MIN_VIEWS);
  if (seen.length < 2) return { kind: "early" };
  const res = chanceLeaderBest(seen)!;
  const n = inTen(res.chance);
  return { kind: n >= 9 ? "clear" : n >= 7 ? "leaning" : "close", leaderId: seen[res.leader].id, inTen: n };
}

export const VERDICT_WORDS: Record<"close" | "leaning" | "clear", string> = {
  close: "Too close to call",
  leaning: "Leaning",
  clear: "Clear winner",
};
