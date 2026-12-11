/** The goal → behaviour lookup table (lib/goals.ts; plan Phase 7 step 1b). */
import { describe, expect, test } from "vitest";
import {
  cleanGoals,
  daysBetween,
  goalEffects,
  goalMatched,
  goalPromptLines,
  landingFor,
  landingProblem,
  landingSource,
  launchDayFor,
  launchRun,
  moveGoal,
  patternWeights,
  shortDay,
  shortUrl,
  siteBase,
  toggleGoal,
  type GoalKey,
} from "../../lib/goals";
import { marketsFromAudience } from "../../lib/languages";
import { localDayKey, nextSlot, slotOnDay, zonedTimeToUtc } from "../../lib/schedule";

describe("ranking", () => {
  test("known goals only, first mention wins, three at most, order kept", () => {
    expect(cleanGoals(["launch", "nope", "launch", "firstUsers", "markets", "customers"])).toEqual(["launch", "firstUsers", "markets"]);
  });
  test("a tap adds at the end; a second tap takes it out; a fourth replaces number three", () => {
    let g: GoalKey[] = [];
    g = toggleGoal(g, "firstUsers");
    g = toggleGoal(g, "launch");
    g = toggleGoal(g, "markets");
    expect(g).toEqual(["firstUsers", "launch", "markets"]);
    expect(toggleGoal(g, "customers")).toEqual(["firstUsers", "launch", "customers"]);
    expect(toggleGoal(g, "firstUsers")).toEqual(["launch", "markets"]);
  });
  test("up and down swap neighbours and stop at the ends", () => {
    const g: GoalKey[] = ["firstUsers", "launch", "markets"];
    expect(moveGoal(g, "launch", -1)).toEqual(["launch", "firstUsers", "markets"]);
    expect(moveGoal(g, "firstUsers", -1)).toEqual(g);
    expect(moveGoal(g, "markets", 1)).toEqual(g);
  });
});

describe("pick mix", () => {
  test("the top goal's patterns weigh most; a shared pattern keeps the higher weight", () => {
    const w = patternWeights(["customers", "firstUsers"]);
    expect(w["bold-claim-receipts"]).toBe(3);
    expect(w["tool-demo"]).toBe(3); // in both: customers (#1) wins
    expect(w["pov"]).toBe(2);
    expect(w["day-n-buildlog"]).toBeUndefined();
  });
  test("goal-matched: a pattern a goal asked for, or a launch-run pick under the launch goal", () => {
    expect(goalMatched(["firstUsers"], "tool-demo")).toBe(true);
    expect(goalMatched(["firstUsers"], "listicle")).toBe(false);
    expect(goalMatched(["launch"], "listicle", "teaser")).toBe(true);
    expect(goalMatched(["firstUsers"], "listicle", "teaser")).toBe(false);
  });
});

describe("the launch run", () => {
  test("chips count from the founder's today", () => {
    expect(launchDayFor("week", "2026-12-16")).toBe("2026-12-23");
    expect(launchDayFor("month", "2026-12-16")).toBe("2027-01-15");
    expect(launchDayFor("out", "2026-12-16")).toBeUndefined();
    expect(launchDayFor("unsure", "2026-12-16")).toBeUndefined();
  });
  test("teaser five days before, reveal on the day, demo the day after", () => {
    expect(launchRun("2026-12-23", "2026-12-10")).toEqual([
      { role: "teaser", day: "2026-12-18" },
      { role: "reveal", day: "2026-12-23" },
      { role: "demo", day: "2026-12-24" },
    ]);
  });
  test("a teaser whose day has gone moves to tomorrow, while that is before the launch", () => {
    expect(launchRun("2026-12-23", "2026-12-20")[0]).toEqual({ role: "teaser", day: "2026-12-21" });
    expect(launchRun("2026-12-23", "2026-12-22").map((r) => r.role)).toEqual(["reveal", "demo"]);
  });
  test("after the launch only the demo can still be ahead; then nothing", () => {
    expect(launchRun("2026-12-23", "2026-12-24")).toEqual([{ role: "demo", day: "2026-12-24" }]);
    expect(launchRun("2026-12-23", "2026-12-26")).toEqual([]);
    expect(launchRun(undefined, "2026-12-26")).toEqual([]);
  });
  test("day words", () => {
    expect(shortDay("2026-12-23")).toBe("Wed 23 Dec");
    expect(daysBetween("2026-12-16", "2026-12-23")).toBe(7);
  });
});

describe("where viewers land", () => {
  const brand = { url: "https://loopnote.app/", siteLinks: { signup: "https://loopnote.app/signup", pricing: "https://loopnote.app/pricing" } };
  test("the top goal decides: sign-up, pricing, or the product's address", () => {
    expect(landingFor({ ...brand, goals: [] })).toBe("https://loopnote.app/");
    expect(landingFor({ ...brand, goals: ["firstUsers", "customers"] })).toBe("https://loopnote.app/signup");
    expect(landingFor({ ...brand, goals: ["customers", "firstUsers"] })).toBe("https://loopnote.app/pricing");
    expect(landingFor({ ...brand, goals: ["buildInPublic"] })).toBe("https://loopnote.app/");
  });
  test("the founder's own choice for the top goal wins over what Friday found", () => {
    const b = { ...brand, goals: ["firstUsers"], landing: { firstUsers: "https://app.loopnote.app/join" } };
    expect(landingFor(b)).toBe("https://app.loopnote.app/join");
    expect(landingSource(b)).toBe("chosen");
    expect(landingSource({ ...brand, goals: ["firstUsers"] })).toBe("found");
    expect(landingSource({ url: brand.url, goals: ["firstUsers"] })).toBe("home");
  });
  test("only the product's own site or an app store listing", () => {
    expect(landingProblem("https://app.loopnote.app/signup", "https://loopnote.app")).toBeNull();
    expect(landingProblem("https://apps.apple.com/app/id1", "https://loopnote.app")).toBeNull();
    expect(landingProblem("https://evil.example/phish", "https://loopnote.app")).toMatch(/loopnote\.app/);
    expect(landingProblem("https://notloopnote.app/x", "https://loopnote.app")).not.toBeNull();
    expect(landingProblem("javascript:alert(1)", "https://loopnote.app")).not.toBeNull();
    expect(siteBase("app.example.co.uk")).toBe("example.co.uk");
    expect(siteBase("www.loopnote.app")).toBe("loopnote.app");
    expect(shortUrl("https://www.loopnote.app/signup/?utm_source=x")).toBe("loopnote.app/signup");
  });
});

describe("what the goals change", () => {
  const base = {
    product: "Loopnote",
    landingUrl: "https://loopnote.app/signup",
    todayKey: "2026-12-16",
    marketNames: ["Español", "Português"],
    hasPresenter: false,
    postMinutes: 17 * 60 + 30,
  };
  test("an ending says free only when the brief's facts do", () => {
    const withFree = goalEffects({ ...base, goals: ["firstUsers"], free: true }, shortDay).map((e) => e.title);
    const without = goalEffects({ ...base, goals: ["firstUsers"], free: false }, shortDay).map((e) => e.title);
    expect(withFree).toContain("End every video on “Try Loopnote free”");
    expect(without).toContain("End every video on “Try Loopnote”");
    expect(goalPromptLines(["firstUsers"], { product: "Loopnote", free: false, landingUrl: base.landingUrl }).join(" ")).toMatch(/Never say free/);
  });
  test("the launch line lists the run's days", () => {
    const e = goalEffects({ ...base, goals: ["launch"], free: false, launchDay: "2026-12-23", launchWhen: "week" }, shortDay);
    expect(e.find((x) => x.title === "Plan your launch week")?.detail).toMatch(/^Teaser Fri 18 Dec · Reveal Wed 23 Dec · Demo Thu 24 Dec/);
  });
  test("no goals: no prompt lines, so the batch is written as before", () => {
    expect(goalPromptLines([], { product: "x", free: true, landingUrl: "https://x.app" })).toEqual([]);
  });
});

describe("markets the brief names", () => {
  test("countries and languages map to launch languages, never the brand's own", () => {
    expect(marketsFromAudience(["indie founders in Mexico and Brazil"], "en")).toEqual(["es", "pt-BR"]);
    expect(marketsFromAudience(["SaaS teams in the US and India"], "en")).toEqual(["hi"]);
    expect(marketsFromAudience(["Brazilian agencies"], "pt-BR")).toEqual([]);
  });
});

describe("posting time", () => {
  test("the founder's time replaces 17:30", () => {
    const tz = "Asia/Kolkata";
    const now = zonedTimeToUtc(tz, "2026-12-10", 6, 0);
    const at = nextSlot(tz, now, [], 60, 8 * 60);
    expect(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(at))).toBe("08:00");
    expect(localDayKey(tz, at)).toBe("2026-12-10");
  });
  test("a launch day too close to post on gives no slot", () => {
    const tz = "UTC";
    expect(slotOnDay(tz, "2026-12-10", Date.UTC(2026, 11, 10, 17, 20))).toBeNull();
    expect(slotOnDay(tz, "2026-12-11", Date.UTC(2026, 11, 10, 17, 20))).toBe(Date.UTC(2026, 11, 11, 17, 30));
  });
});

describe("which goal a pick serves (Why this pick)", () => {
  test("the launch run serves the launch; otherwise the highest-ranked goal that asked for the shape", async () => {
    const { servesGoal } = await import("../../lib/goals");
    expect(servesGoal(["customers", "launch"], "pov", "teaser")).toBe("launch");
    expect(servesGoal(["customers", "firstUsers"], "tool-demo")).toBe("customers");
    expect(servesGoal(["buildInPublic", "firstUsers"], "tool-demo")).toBe("firstUsers");
    expect(servesGoal(["firstUsers"], "listicle")).toBeNull();
    expect(servesGoal([], "tool-demo", "reveal")).toBeNull();
  });
});


describe("Picks order (goalOrder)", () => {
  test("the launch run leads, teaser then reveal then demo, then the rest by goal", async () => {
    const { goalOrder } = await import("../../convex/feed");
    type Row = Parameters<typeof goalOrder>[0][number];
    const row = (id: string, pattern: string, launchRole?: "teaser" | "reveal" | "demo") =>
      ({ _id: id, batchId: "b1", launchRole, pattern }) as unknown as Row;
    const rows = [row("demo", "tool-demo", "demo"), row("plain", "listicle"), row("reveal", "tool-demo", "reveal"), row("demoShape", "tool-demo"), row("teaser", "curiosity-gap-reveal", "teaser")];
    const out = goalOrder(rows, () => ["launch", "customers"], (c) => (c as unknown as { pattern: string }).pattern);
    expect(out.map((c) => c._id)).toEqual(["teaser", "reveal", "demo", "demoShape", "plain"]);
  });
});

describe("the onboarding summary before Friday has read the site", () => {
  test("claims nothing about a free plan or a sign-up page; names the address being read", async () => {
    const { goalEffects } = await import("../../lib/goals");
    const base = { goals: ["firstUsers"] as const, product: "acme.io", free: false, landingUrl: "https://acme.io", todayKey: "2026-12-10", marketNames: [], hasPresenter: false, postMinutes: 1050 };
    const before = goalEffects({ ...base, briefRead: false }, (d) => d);
    expect(before.map((e) => e.title)).toContain("End every video on “Try acme.io”");
    expect(before.map((e) => e.detail).join(" ")).not.toMatch(/doesn’t mention a free plan|Set by your top goal/);
    expect(before.find((e) => e.title.startsWith("Viewers land"))?.detail).toMatch(/if Friday finds one/);
    const after = goalEffects({ ...base, product: "Acme" }, (d) => d);
    expect(after.map((e) => e.detail).join(" ")).toMatch(/doesn’t mention a free plan/);
  });
});

describe("Pick a date: the launch day in the founder's own words", () => {
  test("reads the usual ways of writing a date; without a year, the next time it comes round", async () => {
    const { parseLaunchDay } = await import("../../lib/goals");
    const today = "2026-12-10"; // a Thursday
    expect(parseLaunchDay("24 Dec", today)).toBe("2026-12-24");
    expect(parseLaunchDay("dec 24", today)).toBe("2026-12-24");
    expect(parseLaunchDay("December 24th, 2026", today)).toBe("2026-12-24");
    expect(parseLaunchDay("jan 15", today)).toBe("2027-01-15");
    expect(parseLaunchDay("5 dec", today)).toBe("2027-12-05");
    expect(parseLaunchDay("2027-01-15", today)).toBe("2027-01-15");
    expect(parseLaunchDay("tomorrow", today)).toBe("2026-12-11");
    expect(parseLaunchDay("monday", today)).toBe("2026-12-14");
    expect(parseLaunchDay("thursday", today)).toBe("2026-12-17");
    expect(parseLaunchDay("friday", today)).toBe("2026-12-11");
    expect(parseLaunchDay("next friday", today)).toBe("2026-12-18");
    // All-number dates: a part over 12 settles it; otherwise day first, or month first (US).
    expect(parseLaunchDay("24/12", today)).toBe("2026-12-24");
    expect(parseLaunchDay("12/24", today)).toBe("2026-12-24");
    expect(parseLaunchDay("5/1", today)).toBe("2027-01-05");
    expect(parseLaunchDay("5/1", today, false)).toBe("2027-05-01");
    expect(parseLaunchDay("24.12.2026", today)).toBe("2026-12-24");
    expect(parseLaunchDay("24-12-27", today)).toBe("2027-12-24");
    for (const bad of ["31 feb", "march", "hello", "13/13", "31/2", ""]) expect(parseLaunchDay(bad, today)).toBeNull();
  });

  test("only days from today to a year ahead", async () => {
    const { launchDayProblem } = await import("../../lib/goals");
    const today = "2026-12-10";
    expect(launchDayProblem("2026-12-10", today)).toBeNull();
    expect(launchDayProblem("2027-12-10", today)).toBeNull();
    expect(launchDayProblem("2026-12-09", today)).toMatch(/passed/);
    expect(launchDayProblem("2027-12-11", today)).toMatch(/year/);
    expect(launchDayProblem("2026-02-31", today)).toMatch(/read/);
    expect(launchDayProblem("next week", today)).toMatch(/read/);
  });
});

