/**
 * Phase 7 step 1b (signed off 10 Dec 2026): goal cards, the goal → behaviour
 * lookup, where viewers land, the launch run, Home = Today.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { CLERK_ID, OTHER_CLERK_ID, harness, seed, type Id } from "./setup";
import { localDayKey, addLocalDays } from "../../lib/schedule";
import { addDays } from "../../lib/goals";

const WT = "wt-goals";
const DAY = 86_400_000;
type T = ReturnType<typeof harness>;

beforeEach(() => {
  process.env.WORKER_TOKEN = WT;
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.WORKER_TOKEN;
});

const me = (t: T) => t.withIdentity({ subject: CLERK_ID });

async function template(t: T, hookPattern: string, format: "slideshow" | "hook_video" | "avatar" = "hook_video") {
  return await t.run((ctx) =>
    ctx.db.insert("trendTemplates", {
      slug: `t-${hookPattern}-${format}`, format, niches: ["solo-saas"], hookPattern, refUrl: "https://example.com/ref",
      refStats: { platform: "tiktok", views: 1000, capturedAt: 0 }, structure: { slots: [{ id: "hook", type: "text", maxChars: 80 }] },
      specVersion: 1, engagementScore: 50, active: true,
    }),
  );
}

async function concept(t: T, s: { userId: Id<"users">; brandId: Id<"brands"> }, templateId: Id<"trendTemplates">, extra: Record<string, unknown> = {}) {
  return await t.run(async (ctx) => {
    const videoId = await ctx.storage.store(new Blob(["mp4"], { type: "video/mp4" }));
    return await ctx.db.insert("concepts", {
      userId: s.userId, brandId: s.brandId, templateId, briefVersion: 1, specVersion: 1, language: "en", status: "rendered",
      slots: { hook: "A hook", caption: "Words #x", cta: "Try Demo" }, videoId, batchId: "b2", costCents: 1, ...extra,
    });
  });
}

describe("setting goals", () => {
  test("cleaned, ranked, at most three; answering is recorded even when skipped", async () => {
    const t = harness();
    const s = await seed(t);
    const res = await me(t).mutation(api.goals.setGoals, { goals: ["launch", "bogus", "launch", "firstUsers", "markets", "customers"] });
    expect(res.goals).toEqual(["launch", "firstUsers", "markets"]);
    await me(t).mutation(api.goals.setGoals, { goals: [] });
    const brand = await t.run((ctx) => ctx.db.get("brands", s.brandId));
    expect(brand?.goals).toEqual([]);
    expect(brand?.goalsAt).toBeTypeOf("number");
    expect((await me(t).query(api.goals.mine, {}))?.answered).toBe(true);
  });

  test("first users turns on link-page emails, unless the founder already chose", async () => {
    const t = harness();
    const s = await seed(t);
    await me(t).mutation(api.goals.setGoals, { goals: ["firstUsers"] });
    expect((await t.run((ctx) => ctx.db.get("brands", s.brandId)))?.linkEmails).toBe(true);

    const t2 = harness();
    const s2 = await seed(t2);
    await t2.run((ctx) => ctx.db.patch("brands", s2.brandId, { linkEmails: false }));
    await me(t2).mutation(api.goals.setGoals, { goals: ["firstUsers"] });
    expect((await t2.run((ctx) => ctx.db.get("brands", s2.brandId)))?.linkEmails).toBe(false);
  });

  test("other markets proposes the markets the audience names; every day turns auto-schedule on", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.patch("brands", s.brandId, { audience: ["indie founders in Mexico and Brazil"] });
      await ctx.db.patch("users", s.userId, { autoSchedule: false });
    });
    await me(t).mutation(api.goals.setGoals, { goals: ["markets", "everyDay"] });
    expect((await t.run((ctx) => ctx.db.get("brands", s.brandId)))?.markets).toEqual(["es", "pt-BR"]);
    expect((await t.run((ctx) => ctx.db.get("users", s.userId)))?.autoSchedule).toBe(true);
  });

  test("signed out or without a product, nothing is written", async () => {
    const t = harness();
    await expect(t.mutation(api.goals.setGoals, { goals: ["launch"] })).rejects.toThrow();
    await t.run((ctx) =>
      ctx.db.insert("users", { clerkId: CLERK_ID, email: "a@b.co", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" }),
    );
    await expect(me(t).mutation(api.goals.setGoals, { goals: ["launch"] })).rejects.toThrow(/product first/);
  });

  test("adding a second product: the goal cards are about the new one, not the product before it", async () => {
    const t = harness();
    const s = await seed(t); // brand at https://example.com/app
    await me(t).mutation(api.goals.setGoals, { goals: ["customers"] });
    // Friday starts reading a new address: there is no brand for it yet.
    const reqId = await t.run((ctx) => ctx.db.insert("pipelineRequests", { userId: s.userId, url: "https://newthing.example.org/", status: "analyzing" }));
    expect(await me(t).query(api.goals.mine, {})).toBeNull(); // the cards show and hold their answer
    await expect(me(t).mutation(api.goals.setGoals, { goals: ["launch"] })).rejects.toThrow(/product first/);
    expect((await t.run((ctx) => ctx.db.get("brands", s.brandId)))?.goals).toEqual(["customers"]); // old product untouched
    // The brief is done: the new brand exists, and the answer lands on it.
    const newBrand = await t.run((ctx) =>
      ctx.db.insert("brands", { userId: s.userId, url: "https://newthing.example.org/", name: "New", oneLiner: "x", audience: [], tone: [], niche: "x", language: "en", screenshotIds: [], status: "ready", briefVersion: 1 }),
    );
    await t.run((ctx) => ctx.db.patch("pipelineRequests", reqId, { status: "drafting", brandId: newBrand }));
    expect((await me(t).query(api.goals.mine, {}))?.answered).toBe(false);
    await me(t).mutation(api.goals.setGoals, { goals: ["launch"] });
    expect((await t.run((ctx) => ctx.db.get("brands", newBrand)))?.goals).toEqual(["launch"]);
    expect((await t.run((ctx) => ctx.db.get("brands", s.brandId)))?.goals).toEqual(["customers"]);
    // Settings lists both briefs, newest first.
    expect((await me(t).query(api.brands.myBriefs, {})).map((b) => b.name)).toEqual(["New", "Demo"]);
  });

  test("drafting ten more of the same product: its goals stay reachable while Friday reads it again", async () => {
    const t = harness();
    const s = await seed(t);
    const brand = await t.run((ctx) => ctx.db.get("brands", s.brandId));
    await t.run((ctx) => ctx.db.insert("pipelineRequests", { userId: s.userId, url: brand!.url, status: "pending" }));
    expect((await me(t).query(api.goals.mine, {}))?.brandId).toBe(s.brandId);
    await me(t).mutation(api.goals.setGoals, { goals: ["everyDay"] });
    expect((await t.run((ctx) => ctx.db.get("brands", s.brandId)))?.goals).toEqual(["everyDay"]);
  });

  test("a launch chip becomes a day in the founder's own time zone", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { timezone: "Pacific/Kiritimati" }));
    const res = await me(t).mutation(api.goals.setLaunch, { when: "week" });
    const today = localDayKey("Pacific/Kiritimati", Date.now());
    expect(res.day).toBe(addDays(today, 7));
    expect((await me(t).mutation(api.goals.setLaunch, { when: "unsure" })).day).toBeNull();
  });

  test("markets: launch languages only, never the brand's own, four at most", async () => {
    const t = harness();
    await seed(t);
    await me(t).mutation(api.goals.setMarkets, { markets: ["en", "es", "es", "hi"] });
    expect((await me(t).query(api.goals.mine, {}))?.markets).toEqual(["es", "hi"]);
    await expect(me(t).mutation(api.goals.setMarkets, { markets: ["xx"] })).rejects.toThrow();
    await expect(me(t).mutation(api.goals.setMarkets, { markets: ["es", "hi", "ta", "te", "pt-BR"] })).rejects.toThrow(/four/);
  });

  test("posting time: five-minute steps within the day", async () => {
    const t = harness();
    const s = await seed(t);
    await me(t).mutation(api.goals.setPostTime, { minutes: 8 * 60 });
    expect((await t.run((ctx) => ctx.db.get("users", s.userId)))?.postMinutes).toBe(480);
    for (const bad of [-5, 1440, 481, 1.5]) await expect(me(t).mutation(api.goals.setPostTime, { minutes: bad })).rejects.toThrow();
  });
});

describe("where viewers land", () => {
  test("needs a top goal; the founder's own site or a store listing only; empty puts back Friday's pick", async () => {
    const t = harness();
    const s = await seed(t); // brand url https://example.com/app
    await expect(me(t).mutation(api.goals.setLanding, { url: "https://example.com/signup" })).rejects.toThrow(/goal first/);
    await t.run((ctx) => ctx.db.patch("brands", s.brandId, { siteLinks: { signup: "https://example.com/join" } }));
    await me(t).mutation(api.goals.setGoals, { goals: ["firstUsers"] });
    expect((await me(t).query(api.goals.mine, {}))?.landingUrl).toBe("https://example.com/join");

    await expect(me(t).mutation(api.goals.setLanding, { url: "https://evil.example.net/x" })).rejects.toThrow(/example\.com/);
    await expect(me(t).mutation(api.goals.setLanding, { url: "http://127.0.0.1/admin" })).rejects.toThrow();
    await me(t).mutation(api.goals.setLanding, { url: "app.example.com/start" });
    expect((await me(t).query(api.goals.mine, {}))?.landingUrl).toBe("https://app.example.com/start");
    await me(t).mutation(api.goals.setLanding, { url: "https://apps.apple.com/app/id123" });
    expect((await me(t).query(api.goals.mine, {}))?.landingSource).toBe("chosen");
    await me(t).mutation(api.goals.setLanding, { url: "" });
    expect((await me(t).query(api.goals.mine, {}))?.landingUrl).toBe("https://example.com/join");
  });

  test("a new post's tracked link, and the link page's own link, lead there", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("brands", s.brandId, { siteLinks: { pricing: "https://example.com/pricing" }, linkHandle: "demo" }));
    await me(t).mutation(api.linkPage.claim, {});
    await me(t).mutation(api.goals.setGoals, { goals: ["customers"] });
    await me(t).mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + DAY });
    const links = await t.run((ctx) => ctx.db.query("trackedLinks").collect());
    expect(links).toHaveLength(2);
    for (const l of links) expect(l.targetUrl).toMatch(/^https:\/\/example\.com\/pricing\?utm_source=manfriday/);
  });

  test("the worker's site links: other sites are dropped", async () => {
    const t = harness();
    const s = await seed(t);
    await t.mutation(api.pipeline.setSiteLinks, {
      token: WT, brandId: s.brandId, siteLinks: { signup: "https://evil.example.net/signup", pricing: "https://example.com/pricing" },
    });
    expect((await t.run((ctx) => ctx.db.get("brands", s.brandId)))?.siteLinks).toEqual({ pricing: "https://example.com/pricing" });
    await expect(t.mutation(api.pipeline.setSiteLinks, { token: "wrong", brandId: s.brandId, siteLinks: {} })).rejects.toThrow();
  });
});

describe("booking", () => {
  test("a kept video books at the founder's posting time", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { postMinutes: 8 * 60 }));
    const made = await t.mutation(internal.publishing.autoSchedule, { conceptId: s.conceptId });
    const post = await t.run((ctx) => ctx.db.get("posts", made!.postId));
    expect(new Date(post!.publishAt).toISOString().slice(11, 16)).toBe("08:00");
    expect(post?.approvedAt).toBeUndefined(); // still waits for the founder's Approve (rule 2)
  });

  test("a launch-run pick books on its role's day; a second one for the same role takes the next free slot", async () => {
    const t = harness();
    const s = await seed(t);
    const today = localDayKey("UTC", Date.now());
    const launchDay = addDays(today, 10);
    await t.run((ctx) =>
      ctx.db.patch("brands", s.brandId, { goals: ["launch"], launch: { when: "twoWeeks", day: launchDay, setAt: Date.now() - 1000 } }),
    );
    const tpl = await template(t, "curiosity-gap-reveal");
    const teaser = await concept(t, s, tpl, { launchRole: "teaser" });
    const again = await concept(t, s, tpl, { launchRole: "teaser" });
    const first = await t.mutation(internal.publishing.autoSchedule, { conceptId: teaser });
    const second = await t.mutation(internal.publishing.autoSchedule, { conceptId: again });
    const [p1, p2] = await t.run(async (ctx) => [await ctx.db.get("posts", first!.postId), await ctx.db.get("posts", second!.postId)]);
    expect(localDayKey("UTC", p1!.publishAt)).toBe(addDays(launchDay, -5));
    expect(localDayKey("UTC", p2!.publishAt)).not.toBe(addDays(launchDay, -5));
    expect(p1?.approvedAt).toBeUndefined();
  });

  test("without the launch goal, a launch-role pick books like any other", async () => {
    const t = harness();
    const s = await seed(t);
    const launchDay = addDays(localDayKey("UTC", Date.now()), 10);
    await t.run((ctx) => ctx.db.patch("brands", s.brandId, { goals: ["firstUsers"], launch: { when: "twoWeeks", day: launchDay, setAt: 0 } }));
    const c = await concept(t, s, await template(t, "pov"), { launchRole: "reveal" });
    const made = await t.mutation(internal.publishing.autoSchedule, { conceptId: c });
    const post = await t.run((ctx) => ctx.db.get("posts", made!.postId));
    expect(localDayKey("UTC", post!.publishAt)).not.toBe(launchDay);
  });
});

describe("Picks", () => {
  test("within a batch, the top goal's picks come first; the launch run is labelled with its day", async () => {
    const t = harness();
    const s = await seed(t);
    const launchDay = addDays(localDayKey("UTC", Date.now()), 14);
    await t.run((ctx) =>
      ctx.db.patch("brands", s.brandId, { goals: ["firstUsers", "launch"], launch: { when: "twoWeeks", day: launchDay, setAt: 0 } }),
    );
    const listicle = await template(t, "listicle");
    const demo = await template(t, "tool-demo");
    const reveal = await template(t, "curiosity-gap-reveal", "avatar");
    const a = await concept(t, s, listicle, { status: "preview_ready", batchId: "b9" });
    const b = await concept(t, s, reveal, { status: "preview_ready", batchId: "b9", launchRole: "reveal" });
    const c = await concept(t, s, demo, { status: "preview_ready", batchId: "b9" });
    const feed = await me(t).query(api.feed.myFeed, {});
    expect(feed.concepts.map((x) => x.id)).toEqual([c, b, a]);
    expect(feed.concepts[1].launch).toEqual({ role: "reveal", day: launchDay });
    expect(feed.concepts[0].launch).toBeNull();
    // "Why this pick" says which goal each one serves.
    expect(feed.concepts.map((x) => x.forGoal)).toEqual(["firstUsers", "launch", null]);
  });

  test("a swipe records whether the pick served the goals (the success check)", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("brands", s.brandId, { goals: ["firstUsers"] }));
    const hit = await concept(t, s, await template(t, "before-after"), { status: "preview_ready" });
    const miss = await concept(t, s, await template(t, "listicle"), { status: "preview_ready" });
    await me(t).mutation(api.feed.swipe, { conceptId: hit, keep: false });
    await me(t).mutation(api.feed.swipe, { conceptId: miss, keep: false });
    const [h, m] = await t.run(async (ctx) => [await ctx.db.get("concepts", hit), await ctx.db.get("concepts", miss)]);
    expect(h?.goalMatched).toBe(true);
    expect(m?.goalMatched).toBe(false);
  });
});

describe("what the worker is told", () => {
  test("goal context: weights, open launch roles (kept ones excluded), market picks", async () => {
    const t = harness();
    const s = await seed(t);
    const launchDay = addDays(localDayKey("UTC", Date.now()), 14);
    await t.run((ctx) =>
      ctx.db.patch("brands", s.brandId, {
        goals: ["launch", "markets", "firstUsers"], markets: ["es", "hi", "pt-BR"],
        launch: { when: "twoWeeks", day: launchDay, setAt: Date.now() - 1000 },
      }),
    );
    await concept(t, s, await template(t, "curiosity-gap-reveal"), { launchRole: "teaser", status: "render_queued" });
    const g = await t.query(api.pipeline.goalContext, { token: WT, brandId: s.brandId });
    expect(g?.patternWeights["curiosity-gap-reveal"]).toBe(3);
    expect(g?.patternWeights["tool-demo"]).toBe(3);
    expect(g?.patternWeights["before-after"]).toBe(1);
    expect(g?.launchRoles.map((r) => [r.role, r.count])).toEqual([["reveal", 2], ["demo", 2]]);
    expect(g?.launchRoles[0].note).toMatch(/REVEAL/);
    expect(g?.markets).toEqual([{ language: "es", languageStyle: null }, { language: "hi", languageStyle: "code-mixed" }]);
    expect(g?.promptLines[0]).toMatch(/1\. Launch something new; 2\. Reach other markets; 3\. Get my first users/);
    await expect(t.query(api.pipeline.goalContext, { token: "nope", brandId: s.brandId })).rejects.toThrow();
  });

  test("no goals: an empty context, the batch is as before", async () => {
    const t = harness();
    const s = await seed(t);
    const g = await t.query(api.pipeline.goalContext, { token: WT, brandId: s.brandId });
    expect(g).toMatchObject({ answered: false, goals: [], patternWeights: {}, launchRoles: [], markets: [], promptLines: [] });
    // Skipping the cards is an answer: the worker stops waiting for one.
    await me(t).mutation(api.goals.setGoals, { goals: [] });
    expect((await t.query(api.pipeline.goalContext, { token: WT, brandId: s.brandId }))?.answered).toBe(true);
  });

  test("a pick drafted in another market keeps its own language and launch role", async () => {
    const t = harness();
    const s = await seed(t);
    const tpl = await template(t, "pov");
    await t.mutation(api.pipeline.createConcepts, {
      token: WT, userId: s.userId, brandId: s.brandId, briefVersion: 1, language: "en", batchId: "bm",
      concepts: [
        { templateId: tpl, specVersion: 1, slots: { hook: "x" }, kind: "preview", priority: 5 },
        { templateId: tpl, specVersion: 1, slots: { hook: "y" }, kind: "preview", priority: 5, language: "hi", languageStyle: "code-mixed" },
        { templateId: tpl, specVersion: 1, slots: { hook: "z" }, kind: "preview", priority: 5, launchRole: "demo" },
      ],
    });
    const rows = await t.run((ctx) => ctx.db.query("concepts").withIndex("by_batchId", (q) => q.eq("batchId", "bm")).collect());
    expect(rows.map((r) => [r.language, r.languageStyle ?? null, r.launchRole ?? null])).toEqual([
      ["en", null, null], ["hi", "code-mixed", null], ["en", null, "demo"],
    ]);
    await expect(
      t.mutation(api.pipeline.createConcepts, {
        token: WT, userId: s.userId, brandId: s.brandId, briefVersion: 1, language: "en", batchId: "bx",
        concepts: [{ templateId: tpl, specVersion: 1, slots: {}, kind: "preview", priority: 5, language: "xx" }],
      }),
    ).rejects.toThrow(/unsupported/);
  });
});

describe("signed out", () => {
  test("settings say the session ended, not 'add your product'; a signed-in founder without a product still hears that", async () => {
    const t = harness();
    await seed(t);
    const signedOut = /signed out\. Sign in again/;
    await expect(t.mutation(api.goals.setGoals, { goals: ["launch"] })).rejects.toThrow(signedOut);
    await expect(t.mutation(api.goals.setLanding, { url: "https://example.com/x" })).rejects.toThrow(signedOut);
    await expect(t.mutation(api.goals.setLaunch, { when: "week" })).rejects.toThrow(signedOut);
    await expect(t.mutation(api.goals.setMarkets, { markets: ["es"] })).rejects.toThrow(signedOut);
    await expect(t.mutation(api.goals.setPostTime, { minutes: 1050 })).rejects.toThrow(signedOut);
    await expect(t.mutation(api.linkPage.claim, {})).rejects.toThrow(signedOut);
    await expect(t.mutation(api.linkPage.setEmails, { on: true })).rejects.toThrow(signedOut);
    await expect(t.mutation(api.linkPage.setTiktokBio, { url: "" })).rejects.toThrow(signedOut);
    // Signed in with no product yet: the product message stays.
    const fresh = harness();
    await fresh.run((ctx) => ctx.db.insert("users", { clerkId: CLERK_ID, email: "owner@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" }));
    await expect(me(fresh).mutation(api.goals.setGoals, { goals: ["launch"] })).rejects.toThrow(/Add your product first/);
    await expect(me(fresh).mutation(api.linkPage.setEmails, { on: true })).rejects.toThrow(/Add your product first/);
  });
});

describe("Picks: picks for an earlier product are labelled", () => {
  test("a pick whose product isn't the newest carries that product's name; the current one's don't", async () => {
    const t = harness();
    const s = await seed(t); // "Demo", the earlier product
    const pick = (brandId: Id<"brands">) =>
      t.run((ctx) =>
        ctx.db.insert("concepts", {
          userId: s.userId, brandId, templateId: s.templateId, briefVersion: 1, specVersion: 1, language: "en",
          status: "preview_ready", slots: { hook: "p" }, batchId: `b-${brandId}`, costCents: 0,
        }),
      );
    const old = await pick(s.brandId);
    const feedBefore = await me(t).query(api.feed.myFeed, {});
    expect(feedBefore.concepts.find((c) => c.id === old)?.earlierProduct).toBeNull(); // still the only product
    const current = await t.run((ctx) =>
      ctx.db.insert("brands", {
        userId: s.userId, url: "https://new.example.com", name: "New", oneLiner: "x", audience: [], tone: [], niche: "solo-saas",
        language: "en", screenshotIds: [], status: "ready", briefVersion: 1,
      }),
    );
    const fresh = await pick(current);
    const feed = await me(t).query(api.feed.myFeed, {});
    expect(feed.concepts.find((c) => c.id === old)?.earlierProduct).toBe("Demo");
    expect(feed.concepts.find((c) => c.id === fresh)?.earlierProduct).toBeNull();
  });
});

describe("Turn visitors into customers: the proof line", () => {
  test("mine carries the brief's facts, for the proof line in the card", async () => {
    const t = harness();
    const s = await seed(t);
    expect((await me(t).query(api.goals.mine, {}))?.facts).toEqual([]);
    await t.run((ctx) => ctx.db.patch("brands", s.brandId, { facts: ["Solo $20/month for 20 videos", "Used by 40 schools"] }));
    expect((await me(t).query(api.goals.mine, {}))?.facts).toEqual(["Solo $20/month for 20 videos", "Used by 40 schools"]);
  });
});

describe("Pick a date (setLaunch with the founder's own day)", () => {
  test("a typed day is kept and drives the launch run; past, far-off or missing days are refused", async () => {
    const t = harness();
    await seed(t);
    await me(t).mutation(api.goals.setGoals, { goals: ["launch"] });
    const today = localDayKey("UTC", Date.now());
    const day = addDays(today, 20);
    expect(await me(t).mutation(api.goals.setLaunch, { when: "date", day })).toEqual({ day });
    expect((await me(t).query(api.goals.mine, {}))?.launch).toEqual({ when: "date", day });
    await expect(me(t).mutation(api.goals.setLaunch, { when: "date", day: addDays(today, -1) })).rejects.toThrow(/passed/);
    await expect(me(t).mutation(api.goals.setLaunch, { when: "date", day: addDays(today, 400) })).rejects.toThrow(/year/);
    await expect(me(t).mutation(api.goals.setLaunch, { when: "date" })).rejects.toThrow(/launch day/);
    await expect(me(t).mutation(api.goals.setLaunch, { when: "date", day: "2026-02-31" })).rejects.toThrow(/read/);
    // Setting the same day again keeps the run's drafts (setAt unchanged).
    await t.run(async (ctx) => {
      const b = (await ctx.db.query("brands").first())!;
      await ctx.db.patch("brands", b._id, { launch: { ...b.launch!, setAt: 1 } });
    });
    await me(t).mutation(api.goals.setLaunch, { when: "date", day });
    expect(await t.run(async (ctx) => (await ctx.db.query("brands").first())!.launch!.setAt)).toBe(1);
    await me(t).mutation(api.goals.setLaunch, { when: "date", day: addDays(today, 21) });
    expect(await t.run(async (ctx) => (await ctx.db.query("brands").first())!.launch!.setAt)).toBeGreaterThan(1);
    await me(t).mutation(api.goals.setLaunch, { when: "date", day });
    // A chip after a typed day replaces it; a day sent with a chip is ignored.
    const week = await me(t).mutation(api.goals.setLaunch, { when: "week", day: addDays(today, 90) });
    expect(week.day).toBe(addDays(today, 7));
  });
});

describe("Today", () => {
  test("yesterday's numbers and the picks count are about the current product, not earlier ones", async () => {
    const t = harness();
    const s = await seed(t); // "Demo": the earlier product
    const now = Date.now();
    const yesterdayNoon = now - 24 * 60 * 60 * 1000;
    // A product's posted video: a YouTube upload with views, and one click yesterday.
    const posted = async (brandId: Id<"brands">, views: number) =>
      t.run(async (ctx) => {
        const conceptId = await ctx.db.insert("concepts", {
          userId: s.userId, brandId, templateId: s.templateId, briefVersion: 1, specVersion: 1, language: "en",
          status: "rendered", slots: { hook: `${views}` }, batchId: `b-${views}`, costCents: 6,
        });
        const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId, publishAt: now - 3 * 24 * 60 * 60 * 1000, captionByPlatform: {}, approvedAt: now - 4 * 24 * 60 * 60 * 1000 });
        const pub = await ctx.db.insert("publications", { postId, accountId: s.youtube, platform: "youtube", status: "live", publishAt: now - 3 * 24 * 60 * 60 * 1000, attempts: 1, idempotencyKey: `k-${views}` });
        await ctx.db.insert("metrics", { publicationId: pub, capturedAt: now - 1000, views, likes: 0, comments: 0, shares: 0 });
        const linkId = await ctx.db.insert("trackedLinks", { postId, slug: `s${views}`, targetUrl: "https://example.com" });
        await ctx.db.insert("linkClicks", { linkId, clickedAt: yesterdayNoon });
      });
    const pick = (brandId: Id<"brands">, n: number) =>
      t.run(async (ctx) => {
        for (let i = 0; i < n; i++)
          await ctx.db.insert("concepts", {
            userId: s.userId, brandId, templateId: s.templateId, briefVersion: 1, specVersion: 1, language: "en",
            status: "preview_ready", slots: { hook: "p" }, batchId: `p-${brandId}`, costCents: 0,
          });
      });
    await posted(s.brandId, 500);
    await pick(s.brandId, 4);
    const current = await t.run((ctx) =>
      ctx.db.insert("brands", {
        userId: s.userId, url: "https://new.example.com", name: "New", oneLiner: "x", audience: [], tone: [], niche: "solo-saas",
        language: "en", screenshotIds: [], status: "ready", briefVersion: 1,
      }),
    );
    await posted(current, 7);
    await pick(current, 2);

    const today = await me(t).query(api.today.myToday, {});
    if (!today || !today.brand) throw new Error("no Today");
    expect(today.brand.name).toBe("New");
    expect(today.picks.count).toBe(2);
    expect(today.yesterday.youtubeViews).toBe(7);
    expect(today.yesterday.visits).toBe(1);
  });

  test("no product yet: says so (the page sends the founder to their first day)", async () => {
    const t = harness();
    await t.run((ctx) =>
      ctx.db.insert("users", { clerkId: CLERK_ID, email: "a@b.co", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" }),
    );
    expect(await me(t).query(api.today.myToday, {})).toEqual({ brand: null });
    expect(await t.query(api.today.myToday, {})).toBeNull();
  });

  test("while a batch is being drafted, launch days with nothing yet say so (no second Draft it)", async () => {
    const t = harness();
    const s = await seed(t);
    const launchDay = addDays(localDayKey("UTC", Date.now()), 14);
    await t.run((ctx) => ctx.db.patch("brands", s.brandId, { goals: ["launch"], launch: { when: "twoWeeks", day: launchDay, setAt: Date.now() } }));
    const before = await me(t).query(api.today.myToday, {});
    if (!before || before.brand === null) throw new Error("no today");
    expect(before.launch?.rows.map((r) => r.state)).toEqual(["none", "none", "none"]);
    await t.run((ctx) => ctx.db.insert("pipelineRequests", { userId: s.userId, url: "https://example.com/app", status: "drafting" }));
    const during = await me(t).query(api.today.myToday, {});
    if (!during || during.brand === null) throw new Error("no today");
    expect(during.launch?.rows.map((r) => r.state)).toEqual(["drafting", "drafting", "drafting"]);
    expect(during.picks.busy).toBe(true);
  });

  test("today's post, yesterday's visits and sign-ups, the launch run: the founder's own only", async () => {
    const t = harness();
    const tz = "UTC";
    const today = localDayKey(tz, Date.now());
    const yesterdayNoon = Date.parse(`${addLocalDays(tz, today, -1)}T12:00:00Z`);
    // Rows carry their creation time and convex-test never goes back in time:
    // seed yesterday (with one sign-up), then come back to now.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(yesterdayNoon);
    const s = await seed(t);
    await t.run((ctx) => ctx.db.insert("linkSignups", { brandId: s.brandId, email: "fan@example.com" }));
    vi.useRealTimers();
    const launchDay = addDays(today, 7);
    await t.run((ctx) =>
      ctx.db.patch("brands", s.brandId, {
        goals: ["firstUsers", "launch"], linkEmails: true, launch: { when: "week", day: launchDay, setAt: Date.now() - 1000 },
      }),
    );
    // Today's post (booked by Friday, waiting for the founder's OK).
    const made = await t.mutation(internal.publishing.autoSchedule, { conceptId: s.conceptId });
    const post = await t.run((ctx) => ctx.db.get("posts", made!.postId));
    // Yesterday's clicks on that post's link, and one sign-up.
    await t.run(async (ctx) => {
      const link = await ctx.db.query("trackedLinks").withIndex("by_postId", (q) => q.eq("postId", made!.postId)).first();
      for (let i = 0; i < 3; i++) await ctx.db.insert("linkClicks", { linkId: link!._id, clickedAt: yesterdayNoon + i });
    });
    // A sign-up today doesn't count for yesterday.
    await t.run((ctx) => ctx.db.insert("linkSignups", { brandId: s.brandId, email: "today@example.com" }));
    // A reveal draft waiting in Picks.
    await concept(t, s, await template(t, "tool-demo"), { status: "preview_ready", launchRole: "reveal" });

    // Someone else's data never shows.
    await t.run(async (ctx) => {
      const other = await ctx.db.insert("users", { clerkId: OTHER_CLERK_ID, email: "o@x.co", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
      await ctx.db.insert("brands", { userId: other, url: "https://other.example.com", name: "Other", oneLiner: "x", audience: [], tone: [], niche: "x", language: "en", screenshotIds: [], status: "ready", briefVersion: 1 });
    });

    const d = await me(t).query(api.today.myToday, {});
    if (!d || d.brand === null) throw new Error("no today");
    expect(d.brand.name).toBe("Demo");
    expect(d.goals).toEqual(["firstUsers", "launch"]);
    if (localDayKey(tz, post!.publishAt) === today) {
      expect(d.today?.postId).toBe(made!.postId);
      expect(d.today?.approved).toBe(false);
    }
    expect(d.yesterday).toMatchObject({ lead: "signups", visits: 3, signups: 1, emailsOn: true });
    expect(d.yesterday.perVideo[0]).toMatchObject({ clicks: 3 });
    const reveal = d.launch?.rows.find((r) => r.role === "reveal");
    expect(reveal).toMatchObject({ state: "choose", drafts: 1, day: launchDay });
    expect(d.picks.count).toBe(1);
    expect(d.picks.forGoals).toBe(1);
    expect(d.ready).toMatchObject({ youtube: true, tiktok: false });

    const theirs = await t.withIdentity({ subject: OTHER_CLERK_ID }).query(api.today.myToday, {});
    if (!theirs || theirs.brand === null) throw new Error("no today");
    expect(theirs.brand.name).toBe("Other");
    expect(theirs.yesterday.visits).toBe(0);
    expect(theirs.today).toBeNull();
  });
});
