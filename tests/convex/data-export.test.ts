/**
 * Settings › Your data › Download (convex/dataExport.ts): your own data, all
 * of it, page by page, and never a secret or someone else's row.
 */
import { describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import { CLERK_ID, OTHER_CLERK_ID, harness, openSignupLists, seed, type Id } from "./setup";

type T = ReturnType<typeof harness>;
const me = (t: T) => t.withIdentity({ subject: CLERK_ID });
const other = (t: T) => t.withIdentity({ subject: OTHER_CLERK_ID });
type Part = "picks" | "posts" | "usage" | "requests" | "signups" | "taps";

async function collect(t: T, as: ReturnType<typeof me>, part: Part, of?: string) {
  const rows: unknown[] = [];
  let cursor: string | null = null;
  let pages = 0;
  for (;;) {
    const r: { page: unknown[]; isDone: boolean; continueCursor: string } = await as.query(api.dataExport.exportRows, {
      part,
      of,
      paginationOpts: { numItems: 200, cursor },
    });
    rows.push(...r.page);
    pages += 1;
    if (r.isDone) return { rows, pages };
    cursor = r.continueCursor;
  }
}

/** The owner's account with a bit of everything, and a stranger with their own. */
async function world(t: T) {
  const s = await seed(t);
  return await t.run(async (ctx) => {
    await ctx.db.patch("users", s.userId, { emailToken: "unsub-secret-123", stripeCustomerId: "cus_secret", stripeSubscriptionId: "sub_secret" });
    await ctx.db.patch("brands", s.brandId, { linkHandle: "loopnote", linkEmails: true, facts: ["Used by 40 teams"] });
    const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId: s.conceptId, publishAt: 1, captionByPlatform: { youtube: "Hi" }, approvedAt: 2 });
    const pubId = await ctx.db.insert("publications", {
      postId, accountId: s.youtube, platform: "youtube", status: "live", platformPostId: "abc123", publishAt: 1, attempts: 1, idempotencyKey: "k1",
    });
    await ctx.db.insert("metrics", { publicationId: pubId, views: 1500, likes: 1, comments: 0, shares: 0, capturedAt: 3 });
    const linkId = await ctx.db.insert("trackedLinks", { postId, slug: "mine1", targetUrl: "https://loopnote.app", clickCount: 2 });
    for (let i = 0; i < 2; i++) await ctx.db.insert("linkClicks", { linkId, clickedAt: 10 + i, referrerPlatform: "youtube", visitor: `visitor-hash-${i}` });
    await ctx.db.insert("linkSignups", { brandId: s.brandId, email: "fan@example.com", visitor: "visitor-hash-signup", pitchId: undefined });
    await ctx.db.insert("creditLedger", { userId: s.userId, delta: -1, reason: "final_render", refId: "internal-ref" });
    await ctx.db.insert("pipelineRequests", { userId: s.userId, url: "https://loopnote.app", status: "done" });
    await ctx.db.insert("feedback", { userId: s.userId, email: "owner@example.com", page: "/picks", message: "Love it" });

    const otherId = await ctx.db.insert("users", { clerkId: OTHER_CLERK_ID, email: "other@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
    const otherBrand = await ctx.db.insert("brands", {
      userId: otherId, url: "https://other.example.com", name: "Other", oneLiner: "x", audience: [], tone: [], niche: "solo-saas",
      language: "en", screenshotIds: [], status: "ready", briefVersion: 1, linkHandle: "other", linkEmails: true,
    });
    await ctx.db.insert("linkSignups", { brandId: otherBrand, email: "their-fan@example.com" });
    const otherLink = await ctx.db.insert("trackedLinks", { brandId: otherBrand, slug: "theirs", targetUrl: "https://other.example.com", clickCount: 1 });
    await ctx.db.insert("linkClicks", { linkId: otherLink, clickedAt: 5 });
    return { ...s, postId, linkId, otherId, otherBrand, otherLink };
  });
}

describe("download your data", () => {
  test("signed out is refused; an account being deleted is refused", async () => {
    const t = harness();
    const s = await seed(t);
    await expect(t.query(api.dataExport.exportStart, {})).rejects.toThrow(/Sign in/);
    await expect(t.query(api.dataExport.exportRows, { part: "picks", paginationOpts: { numItems: 10, cursor: null } })).rejects.toThrow(/Sign in/);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { deletingAt: Date.now() }));
    await expect(me(t).query(api.dataExport.exportStart, {})).rejects.toThrow(/being deleted/);
  });

  test("everything of yours is in it, and nothing secret", async () => {
    const t = harness();
    const w = await world(t);
    const start = await me(t).query(api.dataExport.exportStart, {});
    expect(start.account).toMatchObject({ email: "owner@example.com", timezone: "UTC", plan: "free" });
    expect(start.products).toHaveLength(1);
    expect(start.products[0]).toMatchObject({ name: expect.any(String), facts: ["Used by 40 teams"], linkPage: { address: "https://manfriday.app/p/loopnote", emailSignups: true } });
    expect(start.connectedAccounts).toEqual([expect.objectContaining({ platform: "youtube", name: "Demo Channel", status: "connected" })]);
    expect(start.reports).toEqual([expect.objectContaining({ screen: "/picks", message: "Love it" })]);

    const posts = (await collect(t, me(t), "posts")).rows as Array<{ platforms: unknown[]; link: { id: string; taps: number } }>;
    expect(posts).toHaveLength(1);
    expect(posts[0].platforms).toEqual([expect.objectContaining({ platform: "youtube", url: "https://www.youtube.com/shorts/abc123", views: 1500 })]);
    expect(posts[0].link).toMatchObject({ url: "https://manfriday.app/l/mine1", taps: 2 });
    const taps = (await collect(t, me(t), "taps", posts[0].link.id)).rows;
    expect(taps).toEqual([{ at: 10, cameFrom: "youtube" }, { at: 11, cameFrom: "youtube" }]);
    await openSignupLists(t); // the passkey/2FA check is tested in signup-lock.test.ts
    const signups = (await collect(t, me(t), "signups", w.brandId)).rows;
    expect(signups).toEqual([expect.objectContaining({ email: "fan@example.com" })]);
    const usage = (await collect(t, me(t), "usage")).rows;
    expect(usage).toEqual([expect.objectContaining({ change: -1, reason: "final_render" })]);
    const requests = (await collect(t, me(t), "requests")).rows;
    expect(requests).toEqual([expect.objectContaining({ url: "https://loopnote.app", status: "done" })]);
    const picks = (await collect(t, me(t), "picks")).rows;
    expect(picks.length).toBeGreaterThan(0);

    // The whole file, as the browser would assemble it: no secret anywhere.
    const file = JSON.stringify({ start, posts, taps, signups, usage, requests, picks });
    for (const secret of [
      "ya29.secret", "1//secret", // posting tokens
      "unsub-secret-123", // email unsubscribe token
      CLERK_ID, "cus_secret", "sub_secret", // sign-in and Stripe ids
      "visitor-hash", // other people's daily codes
      "internal-ref", "costCents",
      "their-fan@example.com", "other@example.com", "theirs", // someone else's
    ]) {
      expect(file, secret).not.toContain(secret);
    }
  });

  test("someone else's list or link gives nothing, even by its exact id", async () => {
    const t = harness();
    const w = await world(t);
    // Both lists open, so only ownership stands in the way.
    await openSignupLists(t);
    await openSignupLists(t, OTHER_CLERK_ID);
    expect((await collect(t, me(t), "signups", w.otherBrand)).rows).toEqual([]);
    expect((await collect(t, me(t), "taps", w.otherLink)).rows).toEqual([]);
    expect((await collect(t, me(t), "signups", "not-an-id")).rows).toEqual([]);
    expect((await collect(t, me(t), "taps", undefined)).rows).toEqual([]);
    // …and the stranger can't read the owner's.
    expect((await collect(t, other(t), "signups", w.brandId)).rows).toEqual([]);
    expect((await collect(t, other(t), "taps", w.linkId)).rows).toEqual([]);
    const theirs = await other(t).query(api.dataExport.exportStart, {});
    expect(theirs.account.email).toBe("other@example.com");
    expect(JSON.stringify(theirs)).not.toContain("loopnote");
  });

  test("a big account comes out whole, a page at a time", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run(async (ctx) => {
      const src = (await ctx.db.get("concepts", s.conceptId))!;
      const { _id, _creationTime, ...rest } = src;
      for (let i = 0; i < 450; i++) await ctx.db.insert("concepts", { ...rest, batchId: `b-${i}` });
      for (let i = 0; i < 650; i++) await ctx.db.insert("linkSignups", { brandId: s.brandId, email: `f${i}@example.com` });
    });
    const picks = await collect(t, me(t), "picks");
    expect(picks.rows).toHaveLength(451);
    expect(picks.pages).toBeGreaterThan(2);
    await openSignupLists(t);
    const signups = await collect(t, me(t), "signups", s.brandId as Id<"brands">);
    expect(new Set((signups.rows as Array<{ email: string }>).map((r) => r.email)).size).toBe(650);
  });
});
