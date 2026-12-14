import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { DEFAULT_DAILY_UPLOADS, nextQuotaDayStart, quotaDayBounds, uploadsKey } from "../../convex/youtubeQuota";
import { CLERK_ID, OTHER_CLERK_ID, harness, seed, type Id, type Seed, openSignupLists } from "./setup";

// Adversarial tests for the founder-facing state machines (feed, brands,
// publishing, linkPage, links, users, stats). Tests named "BREAK:" reproduced a
// bug found in the hostile pass of 9 Dec 2026; each asserts the correct
// behaviour and now guards its fix. The rest are regression guards.

const SECRET = "abuse_app_link_secret";
const DAY = 24 * 60 * 60 * 1000;
const LIMIT = DEFAULT_DAILY_UPLOADS; // uploads a day, YOUTUBE_DAILY_UPLOADS unset

type T = ReturnType<typeof harness>;

beforeEach(() => {
  process.env.LINK_SECRET = SECRET;
  delete process.env.YOUTUBE_DAILY_QUOTA;
  delete process.env.YOUTUBE_DAILY_UPLOADS;
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
});
afterEach(() => {
  delete process.env.LINK_SECRET;
  vi.unstubAllGlobals();
});

/** Another concept for the same user, copied from the seeded one. */
async function cloneConcept(t: T, s: Seed, patch: Record<string, unknown> = {}): Promise<Id<"concepts">> {
  return await t.run(async (ctx) => {
    const src = (await ctx.db.get("concepts", s.conceptId))!;
    const { _id, _creationTime, ...rest } = src;
    const videoId = await ctx.storage.store(new Blob(["mp4"], { type: "video/mp4" }));
    return await ctx.db.insert("concepts", { ...rest, videoId, batchId: `b-${Math.random()}`, ...patch } as typeof rest);
  });
}

/** A second, unrelated founder with their own brand, rendered video and YouTube. */
async function addOther(t: T, s: Seed) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {
      clerkId: OTHER_CLERK_ID, email: "other@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC",
    });
    const brandId = await ctx.db.insert("brands", {
      userId, url: "https://rival.example", name: "Rival", oneLiner: "z", audience: ["devs"], tone: [], niche: "solo-saas",
      language: "en", screenshotIds: [], status: "ready", briefVersion: 1,
    });
    const videoId = await ctx.storage.store(new Blob(["mp4"], { type: "video/mp4" }));
    const conceptId = await ctx.db.insert("concepts", {
      userId, brandId, templateId: s.templateId, briefVersion: 1, specVersion: 1, language: "en", status: "rendered",
      slots: { hook: "Rival hook", caption: "Rival caption" }, videoId, batchId: "rival", costCents: 6,
    });
    const youtube = await ctx.db.insert("socialAccounts", {
      userId, platform: "youtube", handle: "Rival", accessToken: "ya29.rival", refreshToken: "1//rival",
      expiresAt: Date.now() + 3600_000, status: "connected",
    });
    return { userId, brandId, conceptId, youtube, videoId };
  });
}

/** Queue `n` YouTube uploads (approved) at `when`, as some other video would.
 *  The default fills the day's uploads bucket. */
async function fillYoutubeDay(t: T, s: Seed, when: number, n = LIMIT) {
  await t.run(async (ctx) => {
    const src = (await ctx.db.get("concepts", s.conceptId))!;
    const { _id, _creationTime, ...rest } = src;
    const filler = await ctx.db.insert("concepts", { ...rest, batchId: `fill-${when}` });
    const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId: filler, publishAt: when, captionByPlatform: {}, approvedAt: Date.now() });
    for (let i = 0; i < n; i++) {
      await ctx.db.insert("publications", {
        postId, accountId: s.youtube, platform: "youtube", status: "queued", publishAt: when, attempts: 0, idempotencyKey: `fill-${when}-${i}`,
      });
    }
  });
}

/** Uploads made + YouTube uploads queued/publishing on the quota day containing `ts`. */
async function youtubeUploadsOnDay(t: T, ts: number): Promise<number> {
  const { start, end } = quotaDayBounds(ts);
  return await t.run(async (ctx) => {
    const used = (await ctx.db.query("quotaCounters").withIndex("by_key", (q) => q.eq("key", uploadsKey(ts))).first())?.used ?? 0;
    const pubs = await ctx.db.query("publications").collect();
    const reserved = pubs.filter(
      (p) => p.platform === "youtube" && (p.status === "queued" || p.status === "publishing") && p.publishAt >= start && p.publishAt < end,
    ).length;
    return used + reserved;
  });
}

async function schedule(t: T, conceptId: Id<"concepts">, publishAt = Date.now() + 60 * 60 * 1000) {
  const made = await t.withIdentity({ subject: CLERK_ID }).mutation(api.publishing.schedulePost, { conceptId, publishAt });
  return made as { postId: Id<"posts">; publicationIds: Id<"publications">[] };
}

// ─────────────────────────────────────────────────────────────────────────────
describe("identity: signed-out callers and other founders", () => {
  test("every in-scope mutation refuses a signed-out caller; queries return nothing", async () => {
    const t = harness();
    const s = await seed(t);
    const { postId } = await schedule(t, s.conceptId);
    const anon = t;
    const calls: Array<() => Promise<unknown>> = [
      () => anon.mutation(api.feed.editWords, { conceptId: s.conceptId, slots: { hook: "x" } }),
      () => anon.mutation(api.feed.swipe, { conceptId: s.conceptId, keep: true }),
      () => anon.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "es" }),
      () => anon.mutation(api.feed.discard, { conceptId: s.conceptId }),
      () => anon.mutation(api.brands.updateBrief, { brandId: s.brandId, name: "x", oneLiner: "y", audience: ["z"], tone: [], facts: [], trendNiche: null }),
      () => anon.mutation(api.brands.setLanguage, { brandId: s.brandId, language: "es" }),
      () => anon.mutation(api.brands.presenterUploadUrl, {}),
      () => anon.mutation(api.brands.setPresenter, { brandId: s.brandId, storageId: s.videoId, consent: true }),
      () => anon.mutation(api.brands.removePresenter, { brandId: s.brandId }),
      () => anon.mutation(api.brands.setVoice, { brandId: s.brandId, voice: "male" }),
      () => anon.action(api.brands.usePresenterFromProfile, { brandId: s.brandId, imageUrl: "https://img.clerk.com/a", consent: true }),
      () => anon.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + DAY }),
      () => anon.mutation(api.publishing.setPostVisibility, { postId, visibility: "private" }),
      () => anon.mutation(api.publishing.approvePost, { postId }),
      () => anon.mutation(api.publishing.unapprovePost, { postId }),
      () => anon.mutation(api.linkPage.claim, { handle: "stolen" }),
      () => anon.mutation(api.linkPage.setEmails, { on: true }),
      () => anon.mutation(api.linkPage.setTiktokBio, { url: "evil.com" }),
      () => anon.mutation(api.users.ensureCurrent, {}),
      () => anon.mutation(api.users.setAutoSchedule, { on: false }),
      () => anon.mutation(api.users.setYoutubeVisibility, { visibility: "private" }),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow();
    expect(await anon.mutation(api.linkPage.deleteMySignups, {})).toBeNull();

    expect(await anon.query(api.feed.myFeed, {})).toEqual({ concepts: [], kept: 0, pending: 0 });
    expect(await anon.query(api.feed.myRendered, {})).toEqual([]);
    expect(await anon.query(api.brands.myBrand, {})).toBeNull();
    expect(await anon.query(api.brands.myBrief, {})).toBeNull();
    expect(await anon.query(api.publishing.myQueue, {})).toEqual([]);
    expect(await anon.query(api.publishing.youtubeSlot, { publishAt: Date.now() })).toBeNull();
    expect(await anon.query(api.linkPage.mine, {})).toBeNull();
    expect(await anon.query(api.linkPage.mySignups, {})).toEqual([]);
    expect(await anon.query(api.users.current, {})).toBeNull();
    expect(await anon.query(api.stats.myAnalytics, {})).toBeNull();

    // A Clerk identity with no users row (ensureCurrent not yet called) is no one.
    const ghost = t.withIdentity({ subject: "user_never_seen" });
    await expect(ghost.mutation(api.publishing.approvePost, { postId })).rejects.toThrow(/signed out/);
    expect(await ghost.query(api.publishing.myQueue, {})).toEqual([]);
    const post = await t.run((ctx) => ctx.db.get("posts", postId));
    expect(post?.youtubeVisibility).toBe("public");
  });

  test("another founder can't touch the victim's picks, brand or posts, and sees none of it", async () => {
    const t = harness();
    const s = await seed(t);
    const o = await addOther(t, s);
    const fresh = await cloneConcept(t, s, { status: "preview_ready" });
    const unapproved = await cloneConcept(t, s);
    await t.mutation(internal.publishing.autoSchedule, { conceptId: unapproved });
    const victimPost = (await t.run((ctx) => ctx.db.query("posts").first()))!;
    expect(victimPost.approvedAt).toBeUndefined();
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.linkPage.claim, {});

    const other = t.withIdentity({ subject: OTHER_CLERK_ID });
    const attempts: Array<() => Promise<unknown>> = [
      () => other.mutation(api.feed.editWords, { conceptId: fresh, slots: { hook: "pwned" } }),
      () => other.mutation(api.feed.swipe, { conceptId: fresh, keep: true }),
      () => other.mutation(api.feed.swipe, { conceptId: fresh, keep: false }),
      () => other.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "es" }),
      () => other.mutation(api.feed.discard, { conceptId: s.conceptId }),
      () => other.mutation(api.brands.updateBrief, { brandId: s.brandId, name: "pwned", oneLiner: "y", audience: ["z"], tone: [], facts: [], trendNiche: null }),
      () => other.mutation(api.brands.setLanguage, { brandId: s.brandId, language: "es" }),
      () => other.mutation(api.brands.setPresenter, { brandId: s.brandId, storageId: o.videoId, consent: true }),
      () => other.mutation(api.brands.removePresenter, { brandId: s.brandId }),
      () => other.mutation(api.brands.setVoice, { brandId: s.brandId, voice: "male" }),
      () => other.action(api.brands.usePresenterFromProfile, { brandId: s.brandId, imageUrl: "https://img.clerk.com/a", consent: true }),
      () => other.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + DAY }),
      () => other.mutation(api.publishing.setPostVisibility, { postId: victimPost._id, visibility: "private" }),
      () => other.mutation(api.publishing.approvePost, { postId: victimPost._id }),
      () => other.mutation(api.publishing.unapprovePost, { postId: victimPost._id }),
      () => other.mutation(api.linkPage.claim, { handle: "demo" }),
    ];
    for (const a of attempts) await expect(a()).rejects.toThrow();

    const after = await t.run(async (ctx) => ({
      post: await ctx.db.get("posts", victimPost._id),
      concept: await ctx.db.get("concepts", fresh),
      brand: await ctx.db.get("brands", s.brandId),
      posts: await ctx.db.query("posts").collect(),
      victim: await ctx.db.get("users", s.userId),
    }));
    expect(after.post?.approvedAt).toBeUndefined();
    expect(after.post?.youtubeVisibility).toBe("public");
    expect(after.concept?.status).toBe("preview_ready");
    expect(after.brand?.name).toBe("Demo");
    expect(after.brand?.presenterImageId).toBeUndefined();
    expect(after.posts).toHaveLength(1);
    expect(after.victim?.videosUsedThisPeriod).toBe(0);

    // Nothing of the victim's leaks into the other founder's screens.
    const seen = JSON.stringify([
      await other.query(api.feed.myFeed, {}),
      await other.query(api.feed.myRendered, {}),
      await other.query(api.brands.myBrand, {}),
      await other.query(api.brands.myBrief, {}),
      await other.query(api.publishing.myQueue, {}),
      await other.query(api.linkPage.mine, {}),
      await other.query(api.linkPage.mySignups, {}),
      await other.query(api.users.current, {}),
      await other.query(api.stats.myAnalytics, {}),
    ]);
    for (const secret of ["Nobody told me", "owner@example.com", "example.com/app", "Demo", s.brandId, s.conceptId, victimPost._id]) {
      expect(seen).not.toContain(secret);
    }
  });

  test("no public query hands out a posting token, even to the account owner", async () => {
    const t = harness();
    const s = await seed(t);
    await schedule(t, s.conceptId);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.linkPage.claim, {});
    const out = JSON.stringify([
      await me.query(api.feed.myFeed, {}),
      await me.query(api.feed.myRendered, {}),
      await me.query(api.brands.myBrand, {}),
      await me.query(api.brands.myBrief, {}),
      await me.query(api.publishing.myQueue, {}),
      await me.query(api.linkPage.mine, {}),
      await me.query(api.users.current, {}),
      await me.query(api.stats.myAnalytics, {}),
      await t.query(api.linkPage.publicPage, { handle: "demo" }),
    ]);
    expect(out).not.toContain("ya29.secret");
    expect(out).not.toContain("1//secret");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("picks: keep, skip, edit, variants", () => {
  test("keeping the same pick twice charges once; Free stops at three", async () => {
    const t = harness();
    const s = await seed(t);
    const picks: Id<"concepts">[] = [];
    for (let i = 0; i < 4; i++) picks.push(await cloneConcept(t, s, { status: "preview_ready" }));
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.feed.swipe, { conceptId: picks[0], keep: true });
    await me.mutation(api.feed.swipe, { conceptId: picks[0], keep: true }); // double-tap
    await me.mutation(api.feed.swipe, { conceptId: picks[0], keep: false }); // late skip doesn't undo a keep
    await me.mutation(api.feed.swipe, { conceptId: picks[1], keep: true });
    await me.mutation(api.feed.swipe, { conceptId: picks[2], keep: true });
    await expect(me.mutation(api.feed.swipe, { conceptId: picks[3], keep: true })).rejects.toThrow(/ALLOWANCE\|free_used/);
    const state = await t.run(async (ctx) => ({
      used: (await ctx.db.get("users", s.userId))!.videosUsedThisPeriod,
      jobs: (await ctx.db.query("renderJobs").collect()).filter((j) => j.conceptId === picks[0] && j.kind === "final").length,
      first: (await ctx.db.get("concepts", picks[0]))!.status,
      fourth: (await ctx.db.get("concepts", picks[3]))!.status,
    }));
    expect(state).toEqual({ used: 3, jobs: 1, first: "render_queued", fourth: "preview_ready" });
  });

  test("words: only this pick's own slots, within limits, never blank, never after the keep", async () => {
    const t = harness();
    const s = await seed(t);
    const pick = await cloneConcept(t, s, { status: "preview_ready" });
    const me = t.withIdentity({ subject: CLERK_ID });
    const edit = (slots: Record<string, string>) => me.mutation(api.feed.editWords, { conceptId: pick, slots });
    await expect(edit({ caption: "sneaky caption" })).rejects.toThrow(/isn't part of this pick/); // not an editable slot
    await expect(edit({ __proto__x: "x" })).rejects.toThrow(/isn't part/);
    await expect(edit({ hook: "x".repeat(100_000) })).rejects.toThrow(/limit is 80/);
    await expect(edit({ hook: " \t  " })).rejects.toThrow(/can't be empty/);
    await expect(edit({ hook: "\n\n\n" })).rejects.toThrow(/can't be empty/);
    await edit({ hook: "<script>alert(1)</script> 🚀 مرحبا" }); // stored verbatim; every renderer escapes text
    expect((await t.run((ctx) => ctx.db.get("concepts", pick)))!.slots.hook).toBe("<script>alert(1)</script> 🚀 مرحبا");
    await me.mutation(api.feed.swipe, { conceptId: pick, keep: true });
    await expect(edit({ hook: "changed after keep" })).rejects.toThrow(/haven't kept or skipped/);
  });

  test("BREAK: asking for the same 'also in' language twice charges two videos for one translation", async () => {
    const t = harness();
    const s = await seed(t); // a kept, rendered pick in English; Free with 3 videos left
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "es" });
    // Double-tap on "also in Spanish" (or a retry after a slow response).
    await me.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "es" }).catch(() => null);
    const state = await t.run(async (ctx) => ({
      used: (await ctx.db.get("users", s.userId))!.videosUsedThisPeriod,
      spanish: (await ctx.db.query("pipelineRequests").collect()).filter((r) => r.kind === "variant" && r.conceptId === s.conceptId && r.language === "es").length,
    }));
    expect(state).toEqual({ used: 1, spanish: 1 });
  });

  test("a failed translation can be asked for again (and is charged once more, the failure was refunded)", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "es" });
    await t.run(async (ctx) => {
      const r = (await ctx.db.query("pipelineRequests").first())!;
      await ctx.db.patch("pipelineRequests", r._id, { status: "failed" });
    });
    await me.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "es" });
    expect((await t.run((ctx) => ctx.db.query("pipelineRequests").collect())).length).toBe(2);
  });

  test("variants: only from a kept pick, only launch languages, never the same language", async () => {
    const t = harness();
    const s = await seed(t);
    const unkept = await cloneConcept(t, s, { status: "preview_ready" });
    const me = t.withIdentity({ subject: CLERK_ID });
    await expect(me.mutation(api.feed.requestVariant, { conceptId: unkept, language: "es" })).rejects.toThrow(/keep the pick first/);
    await expect(me.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "en" })).rejects.toThrow(/already in that language/);
    await expect(me.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "ms" })).rejects.toThrow(/unsupported/);
    await expect(me.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "ES" })).rejects.toThrow(/unsupported/);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { videosUsedThisPeriod: 3 }));
    await expect(me.mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "hi" })).rejects.toThrow(/ALLOWANCE/);
    expect((await t.run((ctx) => ctx.db.query("pipelineRequests").collect())).length).toBe(0);
  });

  test("discard: only a rendered video that nothing is scheduled from", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    const pick = await cloneConcept(t, s, { status: "preview_ready" });
    await expect(me.mutation(api.feed.discard, { conceptId: pick })).rejects.toThrow(/only rendered/);
    await schedule(t, s.conceptId);
    await expect(me.mutation(api.feed.discard, { conceptId: s.conceptId })).rejects.toThrow(/already scheduled/);
    expect(await t.run(async (ctx) => (await ctx.storage.get(s.videoId)) !== null)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("the brief and the presenter", () => {
  test("brief edits are clipped and validated; language is a launch code", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    const brief = (over: Record<string, unknown>) =>
      me.mutation(api.brands.updateBrief, { brandId: s.brandId, name: "N", oneLiner: "O", audience: ["A"], tone: [], facts: [], trendNiche: null, ...over } as never);
    await expect(brief({ name: "   " })).rejects.toThrow(/can't be empty/);
    await expect(brief({ audience: [" ", "\n\t"] })).rejects.toThrow(/at least one audience/);
    await expect(brief({ trendNiche: "made-up-niche" })).rejects.toThrow(/unknown trend space/);
    await brief({ name: "x".repeat(100_000), oneLiner: "y".repeat(100_000), facts: Array.from({ length: 50 }, (_, i) => `fact ${i} ${"z".repeat(1000)}`), trendNiche: "none" });
    const b = (await t.run((ctx) => ctx.db.get("brands", s.brandId)))!;
    expect([b.name.length, b.oneLiner.length, b.facts!.length, b.facts![0].length, b.trendNiche]).toEqual([60, 200, 12, 160, "none"]);
    await expect(me.mutation(api.brands.setLanguage, { brandId: s.brandId, language: "xx" })).rejects.toThrow(/unsupported/);
  });

  test("BREAK: setPresenter takes any storage id, so a founder can read and delete another founder's video", async () => {
    const t = harness();
    const s = await seed(t); // the victim, with a rendered video in storage
    const o = await addOther(t, s); // the attacker, with their own brand
    const attacker = t.withIdentity({ subject: OTHER_CLERK_ID });
    // The attacker attaches the victim's video file as their "presenter photo"...
    await attacker.mutation(api.brands.setPresenter, { brandId: o.brandId, storageId: s.videoId, consent: true }).catch(() => null);
    // ...which hands them a URL to it...
    const leakedUrl = (await attacker.query(api.brands.myBrand, {}))?.presenterUrl ?? null;
    // ...and "Remove photo" deletes the victim's file.
    await attacker.mutation(api.brands.removePresenter, { brandId: o.brandId }).catch(() => null);
    const victimVideoExists = await t.run(async (ctx) => (await ctx.storage.get(s.videoId)) !== null);
    expect.soft(leakedUrl).toBeNull();
    expect.soft(victimVideoExists).toBe(true);
  });

  // (A non-image type is refused too; convex-test doesn't record a file's
  // type, so that half is checked against a real local backend.)
  test("the founder's own fresh upload is accepted; a file stored before the upload URL is not", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    const stale = await t.run((ctx) => ctx.storage.store(new Blob(["jpg"], { type: "image/jpeg" })));
    await new Promise((r) => setTimeout(r, 5)); // the harness clock is per-millisecond
    await me.mutation(api.brands.presenterUploadUrl, {});
    await expect(me.mutation(api.brands.setPresenter, { brandId: s.brandId, storageId: stale, consent: true })).rejects.toThrow(/Upload the photo again/);
    const photo = await t.run((ctx) => ctx.storage.store(new Blob(["jpg"], { type: "image/jpeg" })));
    await me.mutation(api.brands.setPresenter, { brandId: s.brandId, storageId: photo, consent: true });
    expect((await t.run((ctx) => ctx.db.get("brands", s.brandId)))!.presenterImageId).toBe(photo);
    expect((await me.query(api.brands.myBrand, {}))?.presenterUrl).toBeTruthy();
  });

  test("profile photo import only fetches Clerk-hosted https images", async () => {
    const t = harness();
    const s = await seed(t);
    const fetchMock = vi.fn(async () => new Response(new Blob(["jpg"], { type: "image/jpeg" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const me = t.withIdentity({ subject: CLERK_ID });
    const use = (imageUrl: string) => me.action(api.brands.usePresenterFromProfile, { brandId: s.brandId, imageUrl, consent: true });
    for (const bad of [
      "http://img.clerk.com/a",
      "https://clerk.com.evil.example/a",
      "https://evilclerk.com/a",
      "https://evil.example/#.clerk.com",
      "https://evil.example/?x=img.clerk.com",
      "https://169.254.169.254/latest/meta-data",
      "file:///etc/passwd",
      "not a url",
    ]) {
      await expect(use(bad)).rejects.toThrow();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    await use("https://img.clerk.com/eyJ0eXAi");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await t.run((ctx) => ctx.db.get("brands", s.brandId)))!.presenterImageId).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("scheduling, approval and the YouTube quota", () => {
  test("only a fully rendered video of one's own, once", async () => {
    const t = harness();
    const s = await seed(t);
    for (const status of ["draft", "preview_ready", "skipped", "render_queued", "failed"] as const) {
      const c = await cloneConcept(t, s, { status });
      await expect(schedule(t, c)).rejects.toThrow(/fully rendered/);
    }
    const noVideo = await cloneConcept(t, s, { videoId: undefined });
    await expect(schedule(t, noVideo)).rejects.toThrow(/fully rendered/);
    await schedule(t, s.conceptId);
    await expect(schedule(t, s.conceptId, Date.now() + 2 * DAY)).rejects.toThrow(/already scheduled/);
    expect(await t.run(async (ctx) => (await ctx.db.query("posts").collect()).length)).toBe(1);
  });

  test("BREAK: a publishAt in the past skips the quota gate and uploads today, past today's limit", async () => {
    const t = harness();
    const s = await seed(t);
    const now = Date.now();
    // Today's quota is all but spent: one more upload would exceed it.
    await t.run((ctx) => ctx.db.insert("quotaCounters", { key: uploadsKey(now), used: LIMIT, limit: LIMIT }));
    const today = await cloneConcept(t, s);
    await expect(schedule(t, today, now + 60_000)).rejects.toThrow(/QUOTA_FULL/); // the gate holds for today...
    // ...but not for yesterday or 1970, which are "free" days, and both are due right now.
    await schedule(t, s.conceptId, now - DAY - 60_000).catch(() => null);
    await schedule(t, await cloneConcept(t, s), 0).catch(() => null);
    const due = await t.query(internal.publishing.duePublications, { now: Date.now() });
    const dueYoutube = await t.run(async (ctx) => {
      let n = 0;
      for (const id of due) if ((await ctx.db.get("publications", id))?.platform === "youtube") n++;
      return n;
    });
    // What goes out today must fit today's quota (compliance rule 7).
    expect(LIMIT + dueYoutube).toBeLessThanOrEqual(LIMIT);
  });

  test("BREAK: a non-finite publishAt is accepted for a TikTok-only founder (post that can never go out)", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("socialAccounts", s.youtube, { status: "revoked" });
      await ctx.db.insert("socialAccounts", {
        userId: s.userId, platform: "tiktok", handle: "@demo", accessToken: "act.secret", refreshToken: "rft.secret",
        expiresAt: Date.now() + 3600_000, status: "connected",
      });
    });
    const nan = await cloneConcept(t, s);
    await schedule(t, nan, Number.NaN).catch(() => null);
    await schedule(t, s.conceptId, Number.POSITIVE_INFINITY).catch(() => null);
    const posts = await t.run((ctx) => ctx.db.query("posts").collect());
    expect(posts.filter((p) => !Number.isFinite(p.publishAt))).toHaveLength(0);
  });

  test("D1: a slideshow never gets a YouTube publication, by any scheduling path", async () => {
    const t = harness();
    const s = await seed(t, { format: "slideshow" });
    // YouTube only: nothing to post to.
    await expect(schedule(t, s.conceptId)).rejects.toThrow(/connect a TikTok or YouTube/);
    await t.run((ctx) =>
      ctx.db.insert("socialAccounts", {
        userId: s.userId, platform: "tiktok", handle: "@demo", accessToken: "act.secret", refreshToken: "rft.secret",
        expiresAt: Date.now() + 3600_000, status: "connected",
      }),
    );
    await schedule(t, s.conceptId);
    const auto = await cloneConcept(t, s);
    expect(await t.mutation(internal.publishing.autoSchedule, { conceptId: auto })).not.toBeNull();
    const pubs = await t.run((ctx) => ctx.db.query("publications").collect());
    expect(pubs.length).toBe(2);
    expect(pubs.every((p) => p.platform === "tiktok")).toBe(true);
  });

  test("approval gate: unconfirmed never publishes; approving a post whose video is gone uploads nothing", async () => {
    const t = harness();
    const s = await seed(t);
    const made = (await t.mutation(internal.publishing.autoSchedule, { conceptId: s.conceptId }))!;
    const [pubId] = made.publicationIds;
    await t.run((ctx) => ctx.db.patch("publications", pubId, { publishAt: Date.now() - 1000 })); // overdue
    expect(await t.query(internal.publishing.duePublications, { now: Date.now() })).toEqual([]);
    expect(await t.mutation(internal.publishing.markPublishing, { publicationId: pubId })).toBeNull();
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.approvePost, { postId: made.postId });
    const first = (await t.run((ctx) => ctx.db.get("posts", made.postId)))!.approvedAt;
    await me.mutation(api.publishing.approvePost, { postId: made.postId }); // replay keeps the original time
    expect((await t.run((ctx) => ctx.db.get("posts", made.postId)))!.approvedAt).toBe(first);
    // The video disappears before the slot (purge race, storage loss).
    await t.run(async (ctx) => {
      await ctx.storage.delete(s.videoId);
      await ctx.db.delete("concepts", s.conceptId);
    });
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await t.action(internal.publishing.publishOne, { publicationId: pubId });
    expect(fetchMock.mock.calls.some((call) => String((call as unknown[])[0]).includes("googleapis.com"))).toBe(false);
    expect((await t.run((ctx) => ctx.db.get("publications", pubId)))!.status).toBe("failed");
  });

  test("visibility and un-approval lock once the upload has started", async () => {
    const t = harness();
    const s = await seed(t);
    const { postId, publicationIds } = await schedule(t, s.conceptId);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.setPostVisibility, { postId, visibility: "unlisted" });
    await t.run((ctx) => ctx.db.patch("publications", publicationIds[0], { status: "publishing" }));
    await expect(me.mutation(api.publishing.setPostVisibility, { postId, visibility: "private" })).rejects.toThrow(/already on YouTube/);
    await expect(me.mutation(api.publishing.unapprovePost, { postId })).rejects.toThrow(/already gone out/);
    const post = (await t.run((ctx) => ctx.db.get("posts", postId)))!;
    expect([post.youtubeVisibility, !!post.approvedAt]).toEqual(["unlisted", true]);
  });

  test("re-approving and un-approving never adds YouTube uploads", async () => {
    const t = harness();
    const s = await seed(t);
    const { postId } = await schedule(t, s.conceptId);
    const me = t.withIdentity({ subject: CLERK_ID });
    for (let i = 0; i < 5; i++) {
      await me.mutation(api.publishing.unapprovePost, { postId });
      await me.mutation(api.publishing.approvePost, { postId });
    }
    expect(await t.run(async (ctx) => (await ctx.db.query("publications").collect()).length)).toBe(1);
  });

  test("BREAK: a paused founder's held upload is moved onto a YouTube day that is already full", async () => {
    const t = harness();
    const s = await seed(t);
    const resume = Date.now() + 2 * DAY;
    await fillYoutubeDay(t, s, resume); // every upload that day spoken for
    const { publicationIds } = await schedule(t, await cloneConcept(t, s), Date.now() + 60_000);
    await t.run(async (ctx) => {
      await ctx.db.patch("publications", publicationIds[0], { publishAt: Date.now() - 1000 });
      await ctx.db.patch("users", s.userId, { plan: "paused", pausedUntil: resume });
    });
    expect(await t.mutation(internal.publishing.markPublishing, { publicationId: publicationIds[0] })).toBeNull(); // held
    expect(await youtubeUploadsOnDay(t, resume)).toBeLessThanOrEqual(LIMIT);
  });

  test("BREAK: a quota-deferred upload is moved onto a next day that is already full", async () => {
    const t = harness();
    const s = await seed(t);
    const tomorrow = nextQuotaDayStart(Date.now());
    await fillYoutubeDay(t, s, tomorrow + 60 * 60 * 1000);
    const { publicationIds } = await schedule(t, await cloneConcept(t, s), Date.now() + 60_000);
    await t.run((ctx) => ctx.db.patch("publications", publicationIds[0], { status: "publishing", attempts: 1 }));
    await t.mutation(internal.publishing.finishPublish, { publicationId: publicationIds[0], outcome: "deferred", retryAt: tomorrow, error: "quotaExceeded" });
    expect(await youtubeUploadsOnDay(t, tomorrow)).toBeLessThanOrEqual(LIMIT);
  });

  test("BREAK: Friday's auto-schedule holds back a TikTok-only founder because other people filled YouTube", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.delete("socialAccounts", s.youtube);
      await ctx.db.insert("socialAccounts", {
        userId: s.userId, platform: "tiktok", handle: "@demo", accessToken: "act.secret", refreshToken: "rft.secret",
        expiresAt: Date.now() + 3600_000, status: "connected",
      });
      // Every YouTube day for the next fortnight+ is spent (by everyone else).
      for (let d = 0; d <= 16; d++) await ctx.db.insert("quotaCounters", { key: uploadsKey(Date.now() + d * DAY), used: LIMIT, limit: LIMIT });
    });
    const made = await t.mutation(internal.publishing.autoSchedule, { conceptId: s.conceptId });
    expect(made).not.toBeNull(); // TikTok has no such ceiling
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("the link page", () => {
  /** A post that already went out publicly on YouTube, with its tracked link. */
  async function publishedPost(t: T, s: Seed, conceptId: Id<"concepts">, publishAt: number, slug: string) {
    await t.run(async (ctx) => {
      const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId, publishAt, captionByPlatform: {}, approvedAt: publishAt, youtubeVisibility: "public" });
      await ctx.db.insert("publications", { postId, accountId: s.youtube, platform: "youtube", status: "live", publishAt, attempts: 1, idempotencyKey: slug, platformPostId: slug });
      await ctx.db.insert("trackedLinks", { postId, slug, targetUrl: "https://example.com/app" });
    });
  }

  test("BREAK: a founder with 60+ upcoming posts gets an empty link page", async () => {
    const t = harness();
    const s = await seed(t);
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.linkPage.claim, {});
    await publishedPost(t, s, s.conceptId, Date.now() - DAY, "wentout1");
    // A Studio founder keeps ~3 a day; Friday books one a day, so the calendar fills up ahead.
    await t.run(async (ctx) => {
      const src = (await ctx.db.get("concepts", s.conceptId))!;
      const { _id, _creationTime, ...rest } = src;
      for (let i = 1; i <= 60; i++) {
        const c = await ctx.db.insert("concepts", { ...rest, batchId: `up-${i}` });
        const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId: c, publishAt: Date.now() + i * DAY, captionByPlatform: {} });
        await ctx.db.insert("publications", { postId, accountId: s.youtube, platform: "youtube", status: "queued", publishAt: Date.now() + i * DAY, attempts: 0, idempotencyKey: `up-${i}` });
      }
    });
    const page = (await t.query(api.linkPage.publicPage, { handle: "demo" }))!;
    expect(page.tiles.map((x) => x.slug)).toEqual(["wentout1"]);
  });

  test("never another brand's or another founder's videos; each tile is that post's own link", async () => {
    const t = harness();
    const s = await seed(t);
    const o = await addOther(t, s);
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.linkPage.claim, {});
    // The same founder's second product, and a rival's post.
    const secondBrandConcept = await t.run(async (ctx) => {
      const b2 = await ctx.db.insert("brands", {
        userId: s.userId, url: "https://second.example", name: "Second", oneLiner: "x", audience: [], tone: [], niche: "solo-saas",
        language: "en", screenshotIds: [], status: "ready", briefVersion: 1,
      });
      const src = (await ctx.db.get("concepts", s.conceptId))!;
      const { _id, _creationTime, ...rest } = src;
      return await ctx.db.insert("concepts", { ...rest, brandId: b2, slots: { hook: "SECOND BRAND" }, batchId: "b2" });
    });
    await publishedPost(t, s, s.conceptId, Date.now() - 2 * DAY, "mine0001");
    await publishedPost(t, s, secondBrandConcept, Date.now() - DAY, "second01");
    await t.run(async (ctx) => {
      const postId = await ctx.db.insert("posts", { userId: o.userId, conceptId: o.conceptId, publishAt: Date.now() - DAY, captionByPlatform: {}, youtubeVisibility: "public" });
      await ctx.db.insert("publications", { postId, accountId: o.youtube, platform: "youtube", status: "live", publishAt: Date.now() - DAY, attempts: 1, idempotencyKey: "rv" });
      await ctx.db.insert("trackedLinks", { postId, slug: "rival001", targetUrl: "https://rival.example" });
    });
    const page = (await t.query(api.linkPage.publicPage, { handle: "demo" }))!;
    expect(page.tiles.map((x) => x.slug)).toEqual(["mine0001"]);
    const target = await t.mutation(api.links.click, { slug: page.tiles[0].slug, count: false });
    expect(target?.targetUrl).toBe("https://example.com/app");
  });

  test("BREAK: a founder with a second product can't reclaim their own address or reach their old sign-up list", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.linkPage.claim, {}); // "demo", on the first product
    await me.mutation(api.linkPage.setEmails, { on: true });
    await t.mutation(api.linkPage.signup, { handle: "demo", email: "fan@example.com", secret: SECRET, visitor: "v1" });
    // Submitting a new product URL (onboarding.submitUrl → pipeline.upsertBrand) makes a second brand.
    await t.run((ctx) =>
      ctx.db.insert("brands", {
        userId: s.userId, url: "https://example.com/new", name: "Demo v2", oneLiner: "x", audience: ["y"], tone: [], niche: "solo-saas",
        language: "en", screenshotIds: [], status: "ready", briefVersion: 1,
      }),
    );
    const reclaim = await me.mutation(api.linkPage.claim, { handle: "demo" }).then(() => "ok", (e: Error) => e.message);
    expect.soft(reclaim).toBe("ok");
    await openSignupLists(t);
    expect.soft((await me.query(api.linkPage.mySignups, {}))!.map((r) => r.email)).toEqual(["fan@example.com"]);
  });

  test("addresses: case, whitespace, reserved words, look-alikes and junk are refused", async () => {
    const t = harness();
    const s = await seed(t);
    await addOther(t, s);
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.linkPage.claim, {}); // "demo"
    const other = t.withIdentity({ subject: OTHER_CLERK_ID });
    for (const h of [" DEMO ", "Demo", "ADMIN", "api", "ｄｅｍｏ", "demo​", "demо", "-demo", "demo-", "de--mo", "de", "x".repeat(31), "x".repeat(100_000), "<script>", "../demo", "demo/../x"]) {
      await expect(other.mutation(api.linkPage.claim, { handle: h })).rejects.toThrow();
    }
    expect((await t.query(api.linkPage.publicPage, { handle: " DEMO" }))).toBeNull(); // no trimming on lookup, no fuzzy match
    expect((await t.query(api.linkPage.publicPage, { handle: "DEMO" }))?.name).toBe("Demo");
    expect(await t.query(api.linkPage.publicPage, { handle: "" })).toBeNull(); // brands without an address aren't reachable
    expect(await t.query(api.linkPage.publicPage, { handle: "x".repeat(100_000) })).toBeNull();
  });

  test("sign-ups: secret required; header/HTML junk refused; case and spaces deduplicated", async () => {
    const t = harness();
    await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.linkPage.claim, {});
    await me.mutation(api.linkPage.setEmails, { on: true });
    const join = (email: string, visitor?: string, secret: string | undefined = SECRET) =>
      t.mutation(api.linkPage.signup, { handle: "demo", email, secret: secret as string, visitor });
    expect(await join("a@example.com", "v1", "")).toEqual({ ok: false, reason: "missing" });
    expect(await join("a@example.com", "v1", SECRET + "x")).toEqual({ ok: false, reason: "missing" });
    for (const bad of ["a@b.c\r\nBcc: x@y.zz", "<script>@x.co", "a@x.co,b@y.co", '"a"@x.co', "a@x", "@x.co", "x".repeat(300) + "@x.co"]) {
      expect(await join(bad, "v-bad")).toEqual({ ok: false, reason: "invalid" });
    }
    expect(await join("  Fan@Example.COM\t", "v2")).toEqual({ ok: true });
    expect(await join("fan@example.com", "v3")).toEqual({ ok: true });
    expect(await join("FAN@EXAMPLE.COM", "v4")).toEqual({ ok: true });
    await openSignupLists(t);
    expect((await me.query(api.linkPage.mySignups, {}))!.map((r) => r.email)).toEqual(["fan@example.com"]);
  });

  test("BREAK: invisible and control characters slip past the email check, so one address is listed many times", async () => {
    const t = harness();
    await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.linkPage.claim, {});
    await me.mutation(api.linkPage.setEmails, { on: true });
    const join = (email: string, visitor: string) => t.mutation(api.linkPage.signup, { handle: "demo", email, secret: SECRET, visitor });
    await join("fan@example.com", "v1");
    await join("fan​@example.com", "v2"); // zero-width space
    await join("fan\u0000@example.com", "v3"); // NUL
    await join("f‍an@example.com", "v4"); // zero-width joiner
    await openSignupLists(t);
    const emails = (await me.query(api.linkPage.mySignups, {}))!.map((r) => r.email);
    expect(emails).toEqual(["fan@example.com"]);
  });

  test("TikTok bio website: hostile input refused, and captions follow the setting", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    for (const bad of ["javascript:alert(1)", "data:text/html,<script>", "a b.com", "localhost", "<svg/onload=alert(1)>", "x".repeat(250) + ".com", "user@evil.com", "evil.com:abc"]) {
      await expect(me.mutation(api.linkPage.setTiktokBio, { url: bad })).rejects.toThrow();
    }
    await me.mutation(api.linkPage.setTiktokBio, { url: "  HTTPS://Loopnote.APP/Links/  " });
    expect((await me.query(api.linkPage.mine, {}))!.tiktokBio).toBe("loopnote.app/Links");
    await schedule(t, s.conceptId);
    let q = (await me.query(api.publishing.myQueue, {}))[0];
    expect(q.tiktokCaption).toBe("Nobody told me #buildinpublic #solofounder\n\nLink in bio.");
    await me.mutation(api.linkPage.setTiktokBio, { url: "   " }); // empty clears
    q = (await me.query(api.publishing.myQueue, {}))[0];
    expect(q.tiktokCaption).toBe("Nobody told me #buildinpublic #solofounder\n\nexample.com");
    expect((await me.query(api.linkPage.mine, {}))!.tiktokBio).toBeNull();
    // The YouTube description keeps the tracked URL; the TikTok words never carry it.
    const post = (await t.run((ctx) => ctx.db.query("posts").first()))!;
    expect(post.captionByPlatform.youtube).toMatch(/\n\nhttps:\/\/manfriday\.app\/l\/[a-z2-9]{7}$/);
    expect(post.captionByPlatform.tiktok).not.toContain("manfriday.app");
  });

  test("clicks: unknown slugs, missing secret, the owner (page link too) and repeat visitors never count", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.linkPage.claim, {});
    const page = (await t.query(api.linkPage.publicPage, { handle: "demo" }))!;
    expect(await t.mutation(api.links.click, { slug: "nope", count: true, secret: SECRET, visitor: "v" })).toBeNull();
    expect(await t.mutation(api.links.click, { slug: "", count: true, secret: SECRET })).toBeNull();
    const tap = (args: Record<string, unknown>) => t.mutation(api.links.click, { slug: page.pageSlug!, count: true, secret: SECRET, ...args } as never);
    expect((await tap({ visitor: "v1", viewerClerkId: CLERK_ID }))?.counted).toBe(false); // owner on their own page link
    expect((await tap({ visitor: "v1", count: false }))?.counted).toBe(false); // crawler
    expect((await tap({ visitor: "v1", secret: undefined }))?.counted).toBe(false);
    expect((await tap({ visitor: "v1" }))?.counted).toBe(true);
    expect((await tap({ visitor: "v1" }))?.counted).toBe(false);
    expect((await tap({ visitor: "v".repeat(100_000), referrerPlatform: "r".repeat(100_000) }))?.counted).toBe(true);
    const rows = await t.run((ctx) => ctx.db.query("linkClicks").collect());
    expect(rows.every((r) => (r.visitor ?? "").length <= 128 && (r.referrerPlatform ?? "").length <= 20)).toBe(true);
    expect((await me.query(api.linkPage.mine, {}))!.pageClicks).toBe(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe("users and stats", () => {
  test("ensureCurrent is idempotent", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    expect(await me.mutation(api.users.ensureCurrent, { timezone: "Asia/Kolkata" })).toBe(s.userId);
    expect(await me.mutation(api.users.ensureCurrent, {})).toBe(s.userId);
    expect((await t.run((ctx) => ctx.db.get("users", s.userId)))!.timezone).toBe("UTC");
  });

  test("BREAK: an unknown timezone is stored as-is and breaks 'keep it and it's on your calendar' for good", async () => {
    const t = harness();
    const s = await seed(t);
    const newcomer = t.withIdentity({ subject: "user_tz_junk", email: "tz@example.com" });
    const userId = await newcomer.mutation(api.users.ensureCurrent, { timezone: "Mars/Olympus_Mons" });
    const conceptId = await t.run(async (ctx) => {
      const brandId = await ctx.db.insert("brands", {
        userId, url: "https://tz.example", name: "TZ", oneLiner: "x", audience: ["y"], tone: [], niche: "solo-saas",
        language: "en", screenshotIds: [], status: "ready", briefVersion: 1,
      });
      await ctx.db.insert("socialAccounts", {
        userId, platform: "youtube", handle: "TZ", accessToken: "ya29.tz", refreshToken: "1//tz", expiresAt: Date.now() + 3600_000, status: "connected",
      });
      const videoId = await ctx.storage.store(new Blob(["mp4"]));
      return await ctx.db.insert("concepts", {
        userId, brandId, templateId: s.templateId, briefVersion: 1, specVersion: 1, language: "en", status: "rendered",
        slots: { hook: "h", caption: "c" }, videoId, batchId: "tz", costCents: 0,
      });
    });
    const made = await t.mutation(internal.publishing.autoSchedule, { conceptId }).catch((e: Error) => e);
    expect(made).toHaveProperty("postId");
  });

  test("analytics count only the caller's own posts and clicks", async () => {
    const t = harness();
    const s = await seed(t);
    const o = await addOther(t, s);
    const { postId } = await schedule(t, s.conceptId);
    const link = (await t.run((ctx) => ctx.db.query("trackedLinks").withIndex("by_postId", (q) => q.eq("postId", postId)).first()))!;
    await t.mutation(api.links.click, { slug: link.slug, count: true, secret: SECRET, visitor: "fan" });
    const mine = (await t.withIdentity({ subject: CLERK_ID }).query(api.stats.myAnalytics, {}))!;
    expect([mine.rows.length, mine.totals.clicks]).toEqual([1, 1]);
    const theirs = (await t.withIdentity({ subject: OTHER_CLERK_ID }).query(api.stats.myAnalytics, {}))!;
    expect([theirs.rows.length, theirs.totals.clicks]).toEqual([0, 0]);
    void o;
  });
});
