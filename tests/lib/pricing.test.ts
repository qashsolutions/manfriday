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

  test("Founding: Solo $300 and Studio $500 for 3 years, each two yearly plans with year 3 free", () => {
    expect(FOUNDING_TIERS.map((t) => t.id)).toEqual(["solo", "studio"]);
    expect(foundingLine()).toBe("3 years from $300");
    const [solo, studio] = FOUNDING_TIERS;
    expect(foundingView(solo)).toEqual({ price: 300, perMonth: 300 / 36, totalVideos: 720, perVideo: "42¢", save: 420, saveVsYearly: 150, yearsPaid: 2 });
    expect(foundingView(studio)).toEqual({ price: 500, perMonth: 500 / 36, totalVideos: 3600, perVideo: "14¢", save: 940, saveVsYearly: 250, yearsPaid: 2 });
  });
});
