import { describe, expect, test } from "vitest";
import { allocateRefund, leaveQuote, monthlyCents, monthsBegun, pausedWithin, tierAt, unusedCents } from "../../convex/leave";
import { addMonths } from "../../convex/allowance";

const DAY = 86_400_000;
const start = Date.UTC(2026, 0, 15, 12);

describe("leaving a prepaid plan early (user, 10 Dec 2026)", () => {
  test("a month that has begun counts in full", () => {
    expect(monthsBegun(start, start)).toBe(1); // the first day is month 1
    expect(monthsBegun(start, start - 1)).toBe(0);
    expect(monthsBegun(start, addMonths(start, 1) - 1)).toBe(1);
    expect(monthsBegun(start, addMonths(start, 1))).toBe(2);
    expect(monthsBegun(start, addMonths(start, 10) + DAY)).toBe(11);
  });

  test("yearly Studio left in month 11: 11 × $40 = $440 owed, more than the $250 paid, so nothing back", () => {
    // $250 paid; 11 months at the monthly $40 is $440, more than was paid.
    const q = leaveQuote({ paidCents: 25_000, start, now: addMonths(start, 10) + DAY, steps: [{ at: start, tier: "studio" }] });
    expect(q).toMatchObject({ months: 11, owedCents: 44_000, paidCents: 25_000, backCents: 0 });
  });

  test("yearly Studio left in month 3: 3 × $40 = $120 owed, $130 back", () => {
    const q = leaveQuote({ paidCents: 25_000, start, now: addMonths(start, 2) + DAY, steps: [{ at: start, tier: "studio" }] });
    expect(q).toMatchObject({ months: 3, owedCents: 12_000, backCents: 13_000 });
    expect(q.lines).toEqual([{ tier: "studio", months: 3, monthlyCents: 4_000 }]);
  });

  test("leaving never pays back more than a monthly plan would have kept", () => {
    for (let m = 0; m < 12; m++) {
      const q = leaveQuote({ paidCents: 25_000, start, now: addMonths(start, m) + DAY, steps: [{ at: start, tier: "studio" }] });
      expect(q.paidCents - q.backCents).toBeGreaterThanOrEqual(Math.min(25_000, (m + 1) * monthlyCents("studio")));
    }
  });

  test("each month is charged at the tier it began on", () => {
    const up = addMonths(start, 2) + 5 * DAY; // Solo → Studio during month 3
    const steps = [{ at: start, tier: "solo" as const }, { at: up, tier: "studio" as const }];
    expect(tierAt(steps, addMonths(start, 2))).toBe("solo");
    expect(tierAt(steps, addMonths(start, 3))).toBe("studio");
    const q = leaveQuote({ paidCents: 25_000, start, now: addMonths(start, 4) + DAY, steps });
    expect(q.lines).toEqual([
      { tier: "solo", months: 3, monthlyCents: 2_000 },
      { tier: "studio", months: 2, monthlyCents: 4_000 },
    ]);
    expect(q.owedCents).toBe(14_000);
    expect(q.backCents).toBe(11_000);
  });

  test("paused days don't count as months had", () => {
    const now = addMonths(start, 1) + DAY; // month 2 has just begun…
    const paused = pausedWithin(start, now, now - 3 * DAY, now - DAY); // …but 2 of those days were paused
    expect(paused).toBe(2 * DAY);
    expect(leaveQuote({ paidCents: 25_000, start, now, steps: [{ at: start, tier: "studio" }], pausedMs: paused }).months).toBe(1);
    expect(pausedWithin(start, now, undefined, undefined)).toBe(0);
    expect(pausedWithin(start, now, start - 10 * DAY, start - 5 * DAY)).toBe(0); // before this term
  });

  test("Founding, moved up from yearly: the yearly months count and both payments are what was paid", () => {
    // Yearly Studio from `start` ($250); moved to Founding in month 4 with $166 credit, paid $334.
    const moved = addMonths(start, 3) + DAY;
    const steps = [{ at: start, tier: "studio" as const }, { at: moved, tier: "studio" as const }];
    // Left in month 13: 13 × $40 = $520 owed of $584 paid → $64 back.
    const q = leaveQuote({ paidCents: 33_400 + 25_000, start, now: addMonths(start, 12) + DAY, steps });
    expect(q).toMatchObject({ months: 13, owedCents: 52_000, backCents: 6_400 });
  });

  test("Founding left at 18 months: 18 × $40 = $720 is more than $500, nothing back", () => {
    const q = leaveQuote({ paidCents: 50_000, start, now: addMonths(start, 17) + DAY, steps: [{ at: start, tier: "studio" }] });
    expect(q.backCents).toBe(0);
    // Break-even: month 12 still gives something back, month 13 doesn't.
    expect(leaveQuote({ paidCents: 50_000, start, now: addMonths(start, 11) + DAY, steps: [{ at: start, tier: "studio" }] }).backCents).toBe(2_000);
    expect(leaveQuote({ paidCents: 50_000, start, now: addMonths(start, 12) + DAY, steps: [{ at: start, tier: "studio" }] }).backCents).toBe(0);
  });
});

describe("Solo Founding ($300, 11 Dec 2026)", () => {
  test("each month at Solo's $20: something back through month 14, nothing from month 15", () => {
    const steps = [{ at: start, tier: "solo" as const }];
    expect(leaveQuote({ paidCents: 30_000, start, now: addMonths(start, 13) + DAY, steps }).backCents).toBe(2_000);
    expect(leaveQuote({ paidCents: 30_000, start, now: addMonths(start, 14) + DAY, steps }).backCents).toBe(0);
  });
});

describe("moving up: credit for the unused part, at the price paid", () => {
  test("pro-rata by time, never negative, never more than paid", () => {
    const end = addMonths(start, 12);
    expect(unusedCents({ paidCents: 25_000, start, end, now: start })).toBe(25_000);
    expect(unusedCents({ paidCents: 25_000, start, end, now: end })).toBe(0);
    expect(unusedCents({ paidCents: 25_000, start, end, now: end + DAY })).toBe(0);
    const half = start + (end - start) / 2;
    expect(unusedCents({ paidCents: 25_000, start, end, now: half })).toBe(12_500);
    expect(unusedCents({ paidCents: 0, start, end, now: half })).toBe(0);
  });
});

describe("refunds come from the newest payments first", () => {
  test("split across payments, each capped at what it holds", () => {
    const pays = [
      { id: "pi_old", cents: 25_000, at: 1 },
      { id: "pi_new", cents: 33_400, at: 2 },
    ];
    expect(allocateRefund(6_400, pays)).toEqual([{ id: "pi_new", cents: 6_400 }]);
    expect(allocateRefund(40_000, pays)).toEqual([{ id: "pi_new", cents: 33_400 }, { id: "pi_old", cents: 6_600 }]);
    expect(allocateRefund(0, pays)).toEqual([]);
    expect(allocateRefund(99_999, pays).reduce((s, p) => s + p.cents, 0)).toBe(58_400);
  });
});
