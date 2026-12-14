import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { CLERK_ID, OTHER_CLERK_ID, harness, seed, type Id, openSignupLists } from "./setup";

const SECRET = "ls_test_secret";

beforeEach(() => {
  process.env.LINK_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.LINK_SECRET;
  vi.unstubAllGlobals();
});

async function scheduled(t: ReturnType<typeof harness>, s: Awaited<ReturnType<typeof seed>>) {
  await t.withIdentity({ subject: CLERK_ID }).mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() });
  return await t.run(async (ctx) => {
    const post = (await ctx.db.query("posts").first())!;
    const link = (await ctx.db.query("trackedLinks").withIndex("by_postId", (q) => q.eq("postId", post._id)).first())!;
    const pubs = await ctx.db.query("publications").withIndex("by_postId", (q) => q.eq("postId", post._id)).collect();
    return { post, link, pubs };
  });
}

const clickRows = (t: ReturnType<typeof harness>) => t.run((ctx) => ctx.db.query("linkClicks").collect());

describe("counting clicks", () => {
  test("only our own server can count; anyone still gets redirected", async () => {
    const t = harness();
    const s = await seed(t);
    const { link } = await scheduled(t, s);
    const noSecret = await t.mutation(api.links.click, { slug: link.slug, count: true, visitor: "v1" });
    const wrong = await t.mutation(api.links.click, { slug: link.slug, count: true, secret: "guess", visitor: "v1" });
    expect(noSecret?.targetUrl).toContain("example.com/app");
    expect(wrong?.counted).toBe(false);
    expect(await clickRows(t)).toHaveLength(0);
    // Secret unset on the server: nothing counts, even with an empty secret.
    delete process.env.LINK_SECRET;
    expect((await t.mutation(api.links.click, { slug: link.slug, count: true, secret: "" }))?.counted).toBe(false);
  });

  test("one click per visitor per link per day, and never the owner's own", async () => {
    const t = harness();
    const s = await seed(t);
    const { link } = await scheduled(t, s);
    const tap = (visitor: string, viewerClerkId?: string) =>
      t.mutation(api.links.click, { slug: link.slug, count: true, secret: SECRET, visitor, referrerPlatform: "tiktok", viewerClerkId });
    expect((await tap("visitor-a"))?.counted).toBe(true);
    expect((await tap("visitor-a"))?.counted).toBe(false); // same person, same day
    expect((await tap("visitor-b"))?.counted).toBe(true);
    expect((await tap("visitor-c", CLERK_ID))?.counted).toBe(false); // the founder testing their own link
    expect((await tap("visitor-d", OTHER_CLERK_ID))?.counted).toBe(true); // another signed-in person
    expect(await clickRows(t)).toHaveLength(3);
    expect((await t.run((ctx) => ctx.db.get("trackedLinks", link._id)))?.clickCount).toBe(3);
  });
});

describe("the link page", () => {
  test("the address comes from the product name, stays put, and is unique", async () => {
    const t = harness();
    await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    expect((await me.mutation(api.linkPage.claim, {})).handle).toBe("demo");
    expect((await me.mutation(api.linkPage.claim, {})).handle).toBe("demo");
    // A second product called Demo gets the next free address.
    await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { clerkId: OTHER_CLERK_ID, email: "o@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
      await ctx.db.insert("brands", {
        userId, url: "https://other.example", name: "Demo", oneLiner: "y", audience: [], tone: [], niche: "solo-saas",
        language: "en", screenshotIds: [], status: "ready", briefVersion: 1,
      });
    });
    const other = t.withIdentity({ subject: OTHER_CLERK_ID });
    expect((await other.mutation(api.linkPage.claim, {})).handle).toBe("demo-2");
    await expect(other.mutation(api.linkPage.claim, { handle: "demo" })).rejects.toThrow(/taken/);
    await expect(other.mutation(api.linkPage.claim, { handle: "No Spaces" })).rejects.toThrow(/lower-case/);
    await expect(other.mutation(api.linkPage.claim, { handle: "admin" })).rejects.toThrow(/reserved/);
    expect((await other.mutation(api.linkPage.claim, { handle: "other-demo" })).handle).toBe("other-demo");
    // The page's own link exists and points at the product, tagged.
    const pageLinks = await t.run((ctx) => ctx.db.query("trackedLinks").collect());
    expect(pageLinks.filter((l) => l.brandId && !l.postId)).toHaveLength(2);
    expect(pageLinks.find((l) => l.targetUrl.startsWith("https://other.example"))?.targetUrl).toContain("utm_medium=linkpage");
  });

  test("shows only videos that went out where viewers could see them, and nothing private", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.linkPage.claim, {});
    const { link, pubs, post } = await scheduled(t, s);
    expect((await t.query(api.linkPage.publicPage, { handle: "demo" }))!.tiles).toHaveLength(0); // still queued
    await t.run((ctx) => ctx.db.patch("publications", pubs[0]._id, { status: "live" }));
    let page = (await t.query(api.linkPage.publicPage, { handle: "DEMO" }))!;
    expect(page.tiles.map((x) => x.slug)).toEqual([link.slug]);
    expect(page.tiles[0].hook).toBe("Nobody told me");
    expect(page.siteHost).toBe("example.com");
    expect(page.pageSlug).toBeTruthy();
    // Only what the founder already published: no ids, emails, tokens or settings.
    expect(Object.keys(page).sort()).toEqual(["emails", "idea", "name", "oneLiner", "pageSlug", "siteHost", "tiles"]);
    // A website brand's page has no idea part (idea pages: tests/convex/idea.test.ts).
    expect(page.idea).toBeNull();
    expect(Object.keys(page.tiles[0]).sort()).toEqual(["day", "hook", "slug", "thumbUrl"]);
    // A private YouTube upload isn't something a viewer saw.
    await t.run((ctx) => ctx.db.patch("posts", post._id, { youtubeVisibility: "private" }));
    page = (await t.query(api.linkPage.publicPage, { handle: "demo" }))!;
    expect(page.tiles).toHaveLength(0);
    expect(await t.query(api.linkPage.publicPage, { handle: "nobody" })).toBeNull();
  });

  test("a TikTok draft shows once the founder says they posted it; unlisted YouTube never does", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) =>
      ctx.db.insert("socialAccounts", {
        userId: s.userId, platform: "tiktok", handle: "@demo", accessToken: "act.secret", refreshToken: "rft.secret",
        expiresAt: Date.now() + 3600_000, status: "connected",
      }),
    );
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.linkPage.claim, {});
    const { pubs } = await scheduled(t, s);
    const tiktok = pubs.find((p) => p.platform === "tiktok")!;
    await t.run((ctx) => ctx.db.patch("publications", tiktok._id, { status: "draft_fallback" }));
    // Sitting in the TikTok inbox: not public yet.
    expect((await t.query(api.linkPage.publicPage, { handle: "demo" }))!.tiles).toHaveLength(0);
    const me = t.withIdentity({ subject: CLERK_ID });
    // Someone else can't mark it; a YouTube upload can't be marked.
    await expect(t.withIdentity({ subject: OTHER_CLERK_ID }).mutation(api.publishing.markTiktokPosted, { publicationId: tiktok._id, posted: true })).rejects.toThrow();
    const yt = pubs.find((p) => p.platform === "youtube");
    if (yt) await expect(me.mutation(api.publishing.markTiktokPosted, { publicationId: yt._id, posted: true })).rejects.toThrow(/TikTok draft/);
    await me.mutation(api.publishing.markTiktokPosted, { publicationId: tiktok._id, posted: true });
    expect((await t.query(api.linkPage.publicPage, { handle: "demo" }))!.tiles).toHaveLength(1);
    const row = (await me.query(api.publishing.myQueue, {})).flatMap((p) => p.publications).find((p) => p.id === tiktok._id);
    expect(row?.posted).toBe(true);
    // A mistaken tap can be undone.
    await me.mutation(api.publishing.markTiktokPosted, { publicationId: tiktok._id, posted: false });
    expect((await t.query(api.linkPage.publicPage, { handle: "demo" }))!.tiles).toHaveLength(0);
  });

  test("a YouTube upload shows only when public: unlisted and private stay off the page", async () => {
    const t = harness();
    const s = await seed(t);
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.linkPage.claim, {});
    const { post, pubs } = await scheduled(t, s);
    const yt = pubs.find((p) => p.platform === "youtube")!;
    await t.run((ctx) => ctx.db.patch("publications", yt._id, { status: "live", platformPostId: "vid1" }));
    for (const [visibility, shown] of [["unlisted", 0], ["private", 0], ["public", 1]] as const) {
      await t.run((ctx) => ctx.db.patch("posts", post._id, { youtubeVisibility: visibility }));
      expect((await t.query(api.linkPage.publicPage, { handle: "demo" }))!.tiles).toHaveLength(shown);
    }
  });
});

describe("email sign-ups", () => {
  test("off until the founder turns them on; then checked, deduplicated and rate-limited", async () => {
    const t = harness();
    await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.linkPage.claim, {});
    const join = (email: string, visitor = "v1", secret = SECRET) =>
      t.mutation(api.linkPage.signup, { handle: "demo", email, secret, visitor, referrerPlatform: "tiktok" });
    expect(await join("a@example.com")).toEqual({ ok: false, reason: "off" });
    await me.mutation(api.linkPage.setEmails, { on: true });
    expect(await join("a@example.com", "v1", "wrong")).toEqual({ ok: false, reason: "missing" });
    expect(await join("not-an-email")).toEqual({ ok: false, reason: "invalid" });
    expect(await join(" A@Example.com ")).toEqual({ ok: true });
    expect(await join("a@example.com", "v2")).toEqual({ ok: true }); // already there: same answer, no second row
    expect(await join("b@example.com")).toEqual({ ok: true });
    expect(await join("c@example.com")).toEqual({ ok: true });
    expect(await join("d@example.com")).toEqual({ ok: false, reason: "limit" }); // 4th from one visitor today
    // Locked until a passkey/2FA check opens it (signupLock.ts).
    expect(await me.query(api.linkPage.mySignups, {})).toBeNull();
    await openSignupLists(t);
    const list = (await me.query(api.linkPage.mySignups, {}))!;
    expect(list.map((r) => r.email).sort()).toEqual(["a@example.com", "b@example.com", "c@example.com"]);
    expect(list[0].from).toBe("tiktok");
    expect((await me.query(api.linkPage.mine, {}))!.signups).toBe(3);
    // Nobody else can read the list.
    expect(await t.withIdentity({ subject: OTHER_CLERK_ID }).query(api.linkPage.mySignups, {})).toEqual([]);
    expect(await t.query(api.linkPage.mySignups, {})).toEqual([]);
    await me.mutation(api.linkPage.deleteMySignups, {});
    expect(await me.query(api.linkPage.mySignups, {})).toEqual([]);
  });

  test("deleting the account deletes the list and the page's link", async () => {
    const t = harness();
    await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.linkPage.claim, {});
    await me.mutation(api.linkPage.setEmails, { on: true });
    await t.mutation(api.linkPage.signup, { handle: "demo", email: "fan@example.com", secret: SECRET });
    const pageLink = await t.run(async (ctx) => (await ctx.db.query("trackedLinks").first())!);
    await t.mutation(api.links.click, { slug: pageLink.slug, count: true, secret: SECRET, visitor: "v9" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await me.mutation(api.account.purgeMine, { confirm: "DELETE" });
    await t.finishAllScheduledFunctions(() => {});
    const left = await t.run(async (ctx) => ({
      signups: (await ctx.db.query("linkSignups").collect()).length,
      links: (await ctx.db.query("trackedLinks").collect()).length,
      clicks: (await ctx.db.query("linkClicks").collect()).length,
      brands: (await ctx.db.query("brands").collect()).length,
    }));
    expect(left).toEqual({ signups: 0, links: 0, clicks: 0, brands: 0 });
  });
});

describe("the TikTok bio website", () => {
  test("optional: captions end with the product's address until the founder says the bio has a link", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    const { pubs } = await scheduled(t, s);
    const caption = async () => (await me.query(api.publishing.myQueue, {}))[0].tiktokCaption;
    // Nothing said yet: no "Link in bio" pointing at a link that may not exist.
    expect((await me.query(api.linkPage.mine, {}))!.tiktokBio).toBeNull();
    expect(await caption()).toBe("Nobody told me #buildinpublic #solofounder\n\nexample.com");
    // The founder adds one; every video not yet posted follows.
    await me.mutation(api.linkPage.setTiktokBio, { url: "https://manfriday.app/p/demo/" });
    expect((await me.query(api.linkPage.mine, {}))!.tiktokBio).toBe("manfriday.app/p/demo");
    expect(await caption()).toBe("Nobody told me #buildinpublic #solofounder\n\nLink in bio.");
    // A Spanish video says it in Spanish.
    await t.run((ctx) => ctx.db.patch("concepts", s.conceptId, { language: "es" }));
    expect(await caption()).toBe("Nobody told me #buildinpublic #solofounder\n\nLink en la bio.");
    // A TikTok publish carries the same caption as the hand-off.
    await t.run(async (ctx) => {
      const accountId = await ctx.db.insert("socialAccounts", {
        userId: s.userId, platform: "tiktok", handle: "@demo", accessToken: "act.secret", refreshToken: "rft.secret",
        expiresAt: Date.now() + 3600_000, status: "connected",
      });
      await ctx.db.insert("publications", {
        postId: pubs[0].postId, accountId, platform: "tiktok", status: "queued", publishAt: pubs[0].publishAt, attempts: 0, idempotencyKey: "tt-1",
      });
    });
    const tiktokPub = (await t.run((ctx) => ctx.db.query("publications").collect())).find((p) => p.platform === "tiktok")!;
    const job = await t.mutation(internal.publishing.markPublishing, { publicationId: tiktokPub._id });
    expect(job?.caption).toBe("Nobody told me #buildinpublic #solofounder\n\nLink en la bio.");
    // Junk is refused; an empty field clears it.
    await expect(me.mutation(api.linkPage.setTiktokBio, { url: "my website" })).rejects.toThrow(/spaces/);
    await me.mutation(api.linkPage.setTiktokBio, { url: "  " });
    expect((await me.query(api.linkPage.mine, {}))!.tiktokBio).toBeNull();
    // Only the founder can set it, and only for a product they've added.
    await t.run(async (ctx) => {
      await ctx.db.insert("users", { clerkId: OTHER_CLERK_ID, email: "o@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
    });
    await expect(t.withIdentity({ subject: OTHER_CLERK_ID }).mutation(api.linkPage.setTiktokBio, { url: "x.com" })).rejects.toThrow(/Add your product/);
    expect((await me.query(api.linkPage.mine, {}))!.tiktokBio).toBeNull();
  });
});

describe("YouTube visibility", () => {
  test("new posts copy the user's setting; each post can change until it goes out", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.users.setYoutubeVisibility, { visibility: "unlisted" });
    expect((await me.query(api.users.current, {}))!.youtubeVisibility).toBe("unlisted");
    const { post, pubs } = await scheduled(t, s);
    expect(post.youtubeVisibility).toBe("unlisted");
    await me.mutation(api.publishing.setPostVisibility, { postId: post._id, visibility: "public" });
    const queue = await me.query(api.publishing.myQueue, {});
    expect(queue[0].youtubeVisibility).toBe("public");
    // The upload goes up with the post's choice.
    const job = await t.mutation(internal.publishing.markPublishing, { publicationId: pubs[0]._id });
    expect(job?.privacy).toBe("public");
    // Once it's on YouTube, Friday can't change it any more.
    await expect(me.mutation(api.publishing.setPostVisibility, { postId: post._id, visibility: "private" })).rejects.toThrow(/YouTube Studio/);
    // And nobody else can touch it.
    await t.run(async (ctx) => {
      await ctx.db.insert("users", { clerkId: OTHER_CLERK_ID, email: "o@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
    });
    await expect(
      t.withIdentity({ subject: OTHER_CLERK_ID }).mutation(api.publishing.setPostVisibility, { postId: post._id, visibility: "private" }),
    ).rejects.toThrow(/not your post/);
  });

  test("posts made before the setting existed keep going up private", async () => {
    const t = harness();
    const s = await seed(t);
    const { post, pubs } = await scheduled(t, s);
    await t.run((ctx) => ctx.db.patch("posts", post._id as Id<"posts">, { youtubeVisibility: undefined }));
    const job = await t.mutation(internal.publishing.markPublishing, { publicationId: pubs[0]._id });
    expect(job?.privacy).toBe("private");
    expect((await t.withIdentity({ subject: CLERK_ID }).query(api.publishing.myQueue, {}))[0].youtubeVisibility).toBe("private");
  });
});
