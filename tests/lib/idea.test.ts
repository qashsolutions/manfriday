import { describe, expect, test } from "vitest";
import {
  IDEA_MIN_VIEWS,
  answersProblem,
  chanceLeaderBest,
  chipOn,
  cleanAnswers,
  cleanText,
  ideaVerdict,
  inTen,
  notBuiltLine,
  toggleChip,
} from "../../lib/idea";

// The reference numbers come from a 200,000-draw simulation run on 12 Dec 2026
// (Beta(1+s, 1+v-s) per pitch): the grid integration must land on them.
describe("how sure Friday is", () => {
  test("the Today example is a coin flip: 5 in 10", () => {
    const r = chanceLeaderBest([{ views: 1810, signups: 14 }, { views: 1240, signups: 9 }])!;
    expect(r.leader).toBe(0);
    expect(r.chance).toBeGreaterThan(0.52);
    expect(r.chance).toBeLessThan(0.55);
    expect(inTen(r.chance)).toBe(5);
  });
  test("30 against 9 is a clear winner, shown as 9 in 10 (never 10)", () => {
    const r = chanceLeaderBest([{ views: 1810, signups: 30 }, { views: 1240, signups: 9 }])!;
    expect(r.chance).toBeGreaterThan(0.98);
    expect(r.chance).toBeLessThan(0.995);
    expect(inTen(r.chance)).toBe(9);
  });
  test("one sign-up against none at a few hundred views", () => {
    const r = chanceLeaderBest([{ views: 260, signups: 1 }, { views: 240, signups: 0 }])!;
    expect(r.chance).toBeGreaterThan(0.71);
    expect(r.chance).toBeLessThan(0.745);
  });
  test("a dead heat is about 5 in 10, whoever is listed first", () => {
    const r = chanceLeaderBest([{ views: 1000, signups: 10 }, { views: 1000, signups: 10 }])!;
    expect(Math.abs(r.chance - 0.5)).toBeLessThan(0.01);
  });
  test("the leader is the best rate, not the most sign-ups", () => {
    const r = chanceLeaderBest([{ views: 9000, signups: 20 }, { views: 1000, signups: 15 }])!;
    expect(r.leader).toBe(1);
    expect(r.chance).toBeGreaterThan(0.99);
  });
  test("three pitches, and the same answer every time", () => {
    const rows = [{ views: 5000, signups: 40 }, { views: 3000, signups: 20 }, { views: 2000, signups: 12 }];
    const a = chanceLeaderBest(rows)!;
    const b = chanceLeaderBest(rows)!;
    expect(a).toEqual(b);
    expect(a.leader).toBe(0);
    expect(a.chance).toBeGreaterThan(0.5);
    expect(a.chance).toBeLessThan(0.95);
  });
  test("huge counts and zero counts stay finite", () => {
    const big = chanceLeaderBest([{ views: 1_000_000, signups: 1000 }, { views: 1_000_000, signups: 900 }])!;
    expect(big.chance).toBeGreaterThan(0.98);
    const none = chanceLeaderBest([{ views: 1000, signups: 0 }, { views: 1000, signups: 0 }])!;
    expect(Number.isFinite(none.chance)).toBe(true);
    expect(inTen(none.chance)).toBeLessThanOrEqual(5);
  });
  test("more sign-ups than views (TikTok sign-ups, YouTube-only views) is clamped, not NaN", () => {
    const r = chanceLeaderBest([{ views: 10, signups: 40 }, { views: 1000, signups: 1 }])!;
    expect(Number.isFinite(r.chance)).toBe(true);
  });
});

describe("the verdict", () => {
  const row = (id: string, views: number, signups: number, posted = 1) => ({ id, views, signups, posted });
  test("nothing posted", () => expect(ideaVerdict([row("p1", 0, 0, 0), row("p2", 0, 0, 0)])).toEqual({ kind: "none" }));
  test("below the minimum: too early, even with sign-ups", () => {
    expect(ideaVerdict([row("p1", IDEA_MIN_VIEWS - 1, 50), row("p2", 5000, 1)]).kind).toBe("early");
  });
  test("one pitch past the minimum is still too early", () => {
    expect(ideaVerdict([row("p1", 5000, 40), row("p2", 200, 0)]).kind).toBe("early");
  });
  test("two past it: too close to call", () => {
    expect(ideaVerdict([row("p1", 1810, 14), row("p2", 1240, 9)])).toEqual({ kind: "close", leaderId: "p1", inTen: 5 });
  });
  test("two past it: a clear winner", () => {
    expect(ideaVerdict([row("p1", 1240, 9), row("p2", 1810, 30)])).toEqual({ kind: "clear", leaderId: "p2", inTen: 9 });
  });
  test("leaning sits between", () => {
    const v = ideaVerdict([row("p1", 1500, 18), row("p2", 1500, 10)]);
    expect(v.kind === "leaning" || v.kind === "clear" || v.kind === "close").toBe(true);
    if (v.kind === "leaning") expect([7, 8]).toContain(v.inTen);
  });
});

describe("answers and chips", () => {
  test("required answers per start", () => {
    expect(answersProblem("idea", { idea: "An app that bills", who: "Freelancers", problem: "They forget" })).toMatch(/different/);
    expect(answersProblem("idea", { idea: "An app that bills", who: "Freelancers", problem: "They forget", different: "Faster" })).toBeNull();
    expect(answersProblem("problem", { problem: "Late payments", who: "Photographers", now: "Emails" })).toBeNull();
    expect(answersProblem("problem", { problem: "Late payments", who: "  ", now: "Emails" })).toMatch(/Who has/);
  });
  test("cleaning keeps only the start's fields, plain text, capped", () => {
    const a = cleanAnswers("problem", { problem: "x".repeat(900), who: "a​b\n\nc", now: "z", idea: "dropped", different: "dropped" });
    expect(a.problem!.length).toBe(300);
    expect(a.who).toBe("a b c");
    expect(a.idea).toBeUndefined();
    expect(cleanText("<script>alert(1)</script>", 10)).toBe("<script>al"); // stored as text, never as HTML
  });
  test("chips add and remove their words", () => {
    let t = "";
    t = toggleChip(t, "They forget");
    t = toggleChip(t, "Spreadsheets");
    expect(t).toBe("They forget, spreadsheets");
    expect(chipOn(t, "Spreadsheets")).toBe(true);
    t = toggleChip(t, "They forget");
    expect(t).toBe("Spreadsheets");
    t = toggleChip(t, "They forget");
    expect(t).toBe("Spreadsheets, they forget");
    expect(chipOn(t, "They forget")).toBe(true);
    expect(toggleChip(t, "They forget")).toBe("Spreadsheets");
    expect(toggleChip("sends invoices by voice", "An app that", true)).toBe("An app that sends invoices by voice");
    expect(toggleChip("A tool that sends invoices", "An app that", true)).toBe("An app that sends invoices");
  });
  test("the page line never claims the product exists", () => {
    expect(notBuiltLine("TalkBill")).toBe("TalkBill doesn't exist yet. Join the list to hear first if it gets built.");
  });
});
