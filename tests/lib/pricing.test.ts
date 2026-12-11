import { describe, expect, test } from "vitest";
import { billedLine, foundingView, money, perVideo, savingLabel, termView } from "../../lib/pricing";
import { FOUNDING_TIERS, TIERS, foundingLine } from "../../lib/site";

const [solo, studio] = TIERS;

describe("pricing page numbers", () => {
  test("money: whole dollars plain, cents with two places, thousands grouped", () => {
    expect(money(20)).toBe("$20");
    expect(money(12.5)).toBe("$12.50");
    expect(money(250 / 12)).toBe("$20.83");
    expect(money(1440)).toBe("$1,440");
  });

  test("per video: a dollar or more in dollars, under a dollar in cents", () => {
    expect(perVideo(20, 20)).toBe("$1");
    expect(perVideo(40, 100)).toBe("40¢");
    expect(perVideo(150 / 12, 20)).toBe("63¢");
    expect(perVideo(500, 3600)).toBe("14¢");
  });

  test("each billing period: per month and saving against monthly", () => {
    expect(termView(solo, "monthly")).toEqual({ billed: 20, months: 1, perMonth: 20, save: 0 });
    expect(termView(solo, "annual")).toMatchObject({ billed: 150, save: 90 });
    expect(termView(studio, "quarterly")).toMatchObject({ billed: 100, save: 20 });
    expect(billedLine(studio, "annual")).toBe("$250 a year · you save $230");
    expect(billedLine(solo, "monthly")).toBe("Billed monthly · cancel anytime");
  });

  test("the switch says 'up to' only when tiers save different amounts", () => {
    expect(savingLabel("monthly")).toBe("");
    expect(savingLabel("quarterly")).toBe("save 17%");
    expect(savingLabel("annual")).toBe("save up to 48%");
  });

  test("Founding is Studio only, $500 for 3 years: two yearly plans, year 3 free (10 Dec 2026)", () => {
    expect(FOUNDING_TIERS.map((t) => t.id)).toEqual(["studio"]);
    expect(foundingLine()).toBe("3 years of Studio · $500");
    expect(foundingView(FOUNDING_TIERS[0])).toEqual({ price: 500, perMonth: 500 / 36, totalVideos: 3600, perVideo: "14¢", save: 940, saveVsYearly: 250, yearsPaid: 2 });
  });
});
