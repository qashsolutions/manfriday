import { describe, expect, test } from "vitest";
import { bioUrlProblem, cleanBioUrl, cleanSource, handleProblem, isEmail, linkInBio, platformFromReferer, siteHost, tiktokCaption, tileDay, toHandle } from "../../lib/link-page";
import { statusLabel, destination } from "../../lib/queue-copy";

describe("link page rules", () => {
  test("a tile is dated the day the founder posted it, in their timezone", () => {
    const evening = Date.UTC(2026, 11, 4, 1, 30); // 17:30 on 3 Dec in Los Angeles
    expect(tileDay(evening, "America/Los_Angeles")).toBe("3 Dec");
    expect(tileDay(evening, "Asia/Kolkata")).toBe("4 Dec");
    expect(tileDay(evening, "Not/AZone")).toBe("4 Dec");
    expect(tileDay(evening, undefined)).toBe("4 Dec");
  });

  test("addresses are made from the product name and checked", () => {
    expect(toHandle("Loopnote AI!")).toBe("loopnote-ai");
    expect(toHandle("  Café Über  ")).toBe("cafe-uber");
    expect(toHandle("x".repeat(40))).toHaveLength(30);
    expect(handleProblem("loopnote")).toBeNull();
    expect(handleProblem("ab")).toMatch(/at least 3/);
    expect(handleProblem("Loop")).toMatch(/lower-case/);
    expect(handleProblem("loop--note")).toMatch(/single hyphens/);
    expect(handleProblem("manfriday")).toMatch(/reserved/);
  });

  test("emails", () => {
    expect(isEmail("a@example.com")).toBe(true);
    expect(isEmail("a@example")).toBe(false);
    expect(isEmail("a b@example.com")).toBe(false);
    expect(isEmail(`${"a".repeat(250)}@example.com`)).toBe(false);
  });

  test("the TikTok caption points to the bio in the post's language", () => {
    expect(linkInBio("en")).toBe("Link in bio.");
    expect(linkInBio("es")).toBe("Link en la bio.");
    expect(linkInBio("pt-BR")).toBe("Link na bio.");
    expect(linkInBio("hi")).toBe("Link in bio.");
  });

  test("the TikTok bio website is optional, cleaned, and checked", () => {
    expect(cleanBioUrl("  https://ManFriday.app/p/LoopNote/ ")).toBe("manfriday.app/p/LoopNote");
    expect(cleanBioUrl("WWW.Loopnote.App")).toBe("www.loopnote.app");
    expect(cleanBioUrl("   ")).toBe("");
    expect(bioUrlProblem("")).toBeNull();
    expect(bioUrlProblem("manfriday.app/p/loopnote")).toBeNull();
    expect(bioUrlProblem("linktr.ee/loopnote")).toBeNull();
    expect(bioUrlProblem("localhost:3000")).toMatch(/web address/);
    expect(bioUrlProblem("my site")).toMatch(/spaces/);
    expect(bioUrlProblem("loopnote")).toMatch(/web address/);
    expect(bioUrlProblem(`a.co/${"x".repeat(200)}`)).toMatch(/200/);
    expect(siteHost("https://www.loopnote.app/pricing")).toBe("loopnote.app");
  });

  test("a TikTok caption says Link in bio only when there is one", () => {
    const words = "Stop typing your to-do list. #productivity";
    const site = "https://www.loopnote.app/signup";
    expect(tiktokCaption(words, { language: "en", bio: "manfriday.app/p/loopnote", siteUrl: site })).toBe(`${words}\n\nLink in bio.`);
    expect(tiktokCaption(words, { language: "es", bio: "loopnote.app", siteUrl: site })).toBe(`${words}\n\nLink en la bio.`);
    // No bio website: the address viewers can type instead.
    expect(tiktokCaption(words, { language: "en", bio: null, siteUrl: site })).toBe(`${words}\n\nloopnote.app`);
    // ...unless the words already name it, or there's no product address at all.
    expect(tiktokCaption("Try Loopnote.app free", { language: "en", siteUrl: site })).toBe("Try Loopnote.app free");
    expect(tiktokCaption(words, { language: "en" })).toBe(words);
    expect(tiktokCaption("", { language: "en", siteUrl: site })).toBe("loopnote.app");
  });

  test("where a visitor came from", () => {
    expect(platformFromReferer("https://www.tiktok.com/@x")).toBe("tiktok");
    expect(platformFromReferer("https://m.youtube.com/shorts/abc")).toBe("youtube");
    expect(platformFromReferer("https://manfriday.app/p/demo")).toBe("linkpage");
    expect(platformFromReferer(null)).toBe("direct");
    expect(cleanSource("tiktok")).toBe("tiktok");
    expect(cleanSource("<script>")).toBeNull();
  });
});

describe("queue chips never call a private upload live", () => {
  const base = { platform: "youtube", status: "live", publishAt: Date.UTC(2026, 11, 4), deferred: false };
  test("labels", () => {
    expect(statusLabel({ ...base, visibility: "private" })).toBe("UPLOADED · PRIVATE");
    expect(statusLabel({ ...base, visibility: "public" })).toBe("LIVE · PUBLIC");
    expect(statusLabel({ ...base, visibility: "unlisted" })).toBe("LIVE · UNLISTED");
    expect(statusLabel({ ...base, status: "queued", approved: false })).toBe("NEEDS YOUR OK");
    expect(statusLabel({ ...base, platform: "tiktok", status: "draft_fallback" })).toBe("DRAFT IN TIKTOK");
  });
  test("lines", () => {
    expect(destination({ ...base, visibility: "private" })).toMatch(/only you can see it/);
    expect(destination({ ...base, status: "queued", visibility: "public" })).toMatch(/, public\.$/);
  });
});
