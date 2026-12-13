/**
 * Idea start (plan + design signed off 12 Dec 2026): an idea with no website.
 * Answers → one brief call (worker, stubbed here) → 2–3 pitches → videos for
 * the ticked pitches → the idea page counts sign-ups per pitch → Today says
 * how sure Friday is. Positive paths and hostile ones.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { CLERK_ID, OTHER_CLERK_ID, harness, seed, type Id } from "./setup";
import { IDEA_BRIEFS_PER_DAY, IDEA_MIN_VIEWS } from "../../lib/idea";

const WT = "wt-idea";
const SECRET = "ls_idea_secret";
type T = ReturnType<typeof harness>;

beforeEach(() => {
  process.env.WORKER_TOKEN = WT;
  process.env.LINK_SECRET = SECRET;
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.WORKER_TOKEN;
  delete process.env.LINK_SECRET;
});

const me = (t: T) => t.withIdentity({ subject: CLERK_ID });
const other = (t: T) => t.withIdentity({ subject: OTHER_CLERK_ID });

const ANSWERS = { idea: "An app that sends an invoice when you say it", who: "Freelancers", problem: "They forget, Spreadsheets", different: "Faster" };
const PITCHES = [
  { name: "Invoice in 10 seconds", promise: "Say it out loud, send the invoice.", audience: "For freelance designers" },
  { name: "Stop chasing late payments", promise: "Invoices go out the day the work is done.", audience: "For photographers" },
  { name: "Admin for people who hate admin", promise: "One sentence, one invoice.", audience: "For solo creatives" },
];

/** What the worker does after the brief call: make the idea brand. */
async function ideaBrand(t: T, userId: Id<"users">, name = "TalkBill") {
  const res = await t.mutation(api.pipeline.upsertIdeaBrand, {
    token: WT, userId, name, oneLiner: "Invoices by voice", audience: ["freelancers"], tone: ["plain"], niche: "solo-saas",
    language: "en", trendNiche: "solo-saas", mode: "idea", answers: ANSWERS, pitches: PITCHES,
  });
  return res.brandId;
}

async function otherUser(t: T) {
  return await t.run((ctx) =>
    ctx.db.insert("users", { clerkId: OTHER_CLERK_ID, email: "other@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" }),
  );
}

/** A rendered video of `pitchId`, scheduled (and so given its tracked link). */
async function postedVideo(t: T, s: { userId: Id<"users">; templateId: Id<"trendTemplates"> }, brandId: Id<"brands">, pitchId: string) {
  const conceptId = await t.run(async (ctx) => {
    const videoId = await ctx.storage.store(new Blob(["mp4"], { type: "video/mp4" }));
    return await ctx.db.insert("concepts", {
      userId: s.userId, brandId, templateId: s.templateId, briefVersion: 1, specVersion: 1, language: "en", status: "rendered",
      slots: { hook: `Hook for ${pitchId}`, caption: "Words" }, videoId, batchId: "bi", costCents: 1, pitchId,
    });
  });
  await me(t).mutation(api.publishing.schedulePost, { conceptId, publishAt: Date.now() });
  return await t.run(async (ctx) => {
    const post = (await ctx.db.query("posts").withIndex("by_userId_and_conceptId", (q) => q.eq("userId", s.userId).eq("conceptId", conceptId)).first())!;
    const link = (await ctx.db.query("trackedLinks").withIndex("by_postId", (q) => q.eq("postId", post._id)).first())!;
    const pub = (await ctx.db.query("publications").withIndex("by_postId", (q) => q.eq("postId", post._id)).first())!;
    return { post, link, pub };
  });
}

/** The upload went out on YouTube and the daily count says `views`. */
async function liveWithViews(t: T, pubId: Id<"publications">, views: number) {
  await t.run(async (ctx) => {
    await ctx.db.patch("publications", pubId, { status: "live", platformPostId: "yt1" });
    await ctx.db.insert("metrics", { publicationId: pubId, capturedAt: Date.now(), views, likes: 0, comments: 0, shares: 0 });
  });
}

describe("sending the answers", () => {
  test("signed out, empty answers and a missing question are refused", async () => {
    const t = harness();
    await seed(t);
    await expect(t.mutation(api.onboarding.submitIdea, { mode: "idea", answers: ANSWERS })).rejects.toThrow();
    await expect(me(t).mutation(api.onboarding.submitIdea, { mode: "idea", answers: { ...ANSWERS, who: "   " } })).rejects.toThrow(/Who is it for/);
    await expect(me(t).mutation(api.onboarding.submitIdea, { mode: "problem", answers: { problem: "Late pay", who: "Photographers" } })).rejects.toThrow(/What do they do/);
  });

  test("stored cleaned and capped, only the start's own fields; one request at a time", async () => {
    const t = harness();
    await seed(t);
    const hostile = { ...ANSWERS, idea: `<script>alert(1)</script> ${"x".repeat(5000)}`, now: "not asked in this start" };
    const id = await me(t).mutation(api.onboarding.submitIdea, { mode: "idea", answers: hostile });
    const again = await me(t).mutation(api.onboarding.submitIdea, { mode: "idea", answers: ANSWERS });
    expect(again).toBe(id); // still running: the same request comes back, no second call
    const req = await t.run((ctx) => ctx.db.get("pipelineRequests", id));
    expect(req?.kind).toBe("idea");
    expect(req?.url).toBe("");
    expect(req?.idea?.answers.idea?.length).toBe(200);
    expect(req?.idea?.answers.now).toBeUndefined();
    // The worker is told the answers when it claims the request.
    const claimed = await t.mutation(api.worker.claimPipelineRequest, { token: WT, workerId: "w1" });
    expect(claimed?.idea?.mode).toBe("idea");
  });

  test(`${IDEA_BRIEFS_PER_DAY} ideas a day; the same answers again cost nothing`, async () => {
    const t = harness();
    const s = await seed(t);
    for (let i = 0; i < IDEA_BRIEFS_PER_DAY; i++) {
      const id = await me(t).mutation(api.onboarding.submitIdea, { mode: "idea", answers: { ...ANSWERS, idea: `Idea number ${i}` } });
      await t.run((ctx) => ctx.db.patch("pipelineRequests", id, { status: "done" }));
    }
    await expect(me(t).mutation(api.onboarding.submitIdea, { mode: "idea", answers: { ...ANSWERS, idea: "One more" } })).rejects.toThrow(/tomorrow/);
    // The newest idea's own answers: its pitches come back without a new call.
    const t2 = harness();
    const s2 = await seed(t2);
    const reqId = await me(t2).mutation(api.onboarding.submitIdea, { mode: "idea", answers: ANSWERS });
    const brandId = await ideaBrand(t2, s2.userId);
    await t2.run((ctx) => ctx.db.patch("pipelineRequests", reqId, { status: "done", brandId }));
    const before = (await t2.run((ctx) => ctx.db.get("users", s2.userId)))?.ideaBriefs?.count;
    expect(await me(t2).mutation(api.onboarding.submitIdea, { mode: "idea", answers: ANSWERS })).toBe(reqId);
    expect((await t2.run((ctx) => ctx.db.get("users", s2.userId)))?.ideaBriefs?.count).toBe(before);
    void s;
  });
});

describe("the idea brand", () => {
  test("its own page address is its url; emails on; no goal cards; no facts", async () => {
    const t = harness();
    const s = await seed(t);
    const brandId = await ideaBrand(t, s.userId);
    const b = await t.run((ctx) => ctx.db.get("brands", brandId));
    expect(b?.linkHandle).toBe("talkbill");
    expect(b?.url).toBe("https://manfriday.app/p/talkbill");
    expect(b?.linkEmails).toBe(true);
    expect(b?.goalsAt).toBeTypeOf("number");
    expect(b?.facts).toEqual([]);
    expect(b?.idea?.pitches.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(b?.idea?.pitches.every((p) => p.on)).toBe(true);
    // The worker never scrapes it: the cached brief says it came from an idea.
    const cached = await t.query(api.pipeline.cachedBrand, { token: WT, userId: s.userId, url: b!.url });
    expect(cached?.idea).toBe(true);
  });

  test("a new idea gets its own address and the old one redirects; the same name keeps it", async () => {
    const t = harness();
    const s = await seed(t);
    const first = await ideaBrand(t, s.userId, "TalkBill");
    const again = await ideaBrand(t, s.userId, "TalkBill");
    expect((await t.run((ctx) => ctx.db.get("brands", again)))?.linkHandle).toBe("talkbill");
    expect((await t.run((ctx) => ctx.db.get("brands", first)))?.linkHandle).toBeUndefined();
    const next = await ideaBrand(t, s.userId, "FitPal");
    expect((await t.run((ctx) => ctx.db.get("brands", next)))?.url).toBe("https://manfriday.app/p/fitpal");
    expect(await t.query(api.linkPage.movedTo, { handle: "talkbill" })).toBe("fitpal");
  });

  test("goal settings are refused on an idea (it has pitches instead)", async () => {
    const t = harness();
    const s = await seed(t);
    await ideaBrand(t, s.userId);
    await expect(me(t).mutation(api.goals.setGoals, { goals: ["firstUsers"] })).rejects.toThrow(/testing an idea/);
    expect((await me(t).query(api.goals.mine, {}))?.idea).toBe(true);
  });
});

describe("choosing pitches", () => {
  test("owner only, current idea only, one to three ticked, words capped; queues ten videos", async () => {
    const t = harness();
    const s = await seed(t);
    await otherUser(t);
    const brandId = await ideaBrand(t, s.userId);
    const b = (await t.run((ctx) => ctx.db.get("brands", brandId)))!;
    const ticks = b.idea!.pitches.map((p, i) => ({ ...p, on: i !== 2 }));
    await expect(other(t).mutation(api.onboarding.choosePitches, { brandId, pitches: ticks })).rejects.toThrow(/isn't yours/);
    await expect(me(t).mutation(api.onboarding.choosePitches, { brandId, pitches: ticks.map((p) => ({ ...p, on: false })) })).rejects.toThrow(/at least one/);
    await expect(me(t).mutation(api.onboarding.choosePitches, { brandId, pitches: [...ticks, { ...ticks[0], id: "p4" }] })).rejects.toThrow(/three/);
    const long = ticks.map((p, i) => (i === 0 ? { ...p, name: "N".repeat(500), id: "p1" } : p));
    const reqId = await me(t).mutation(api.onboarding.choosePitches, { brandId, pitches: long });
    const after = (await t.run((ctx) => ctx.db.get("brands", brandId)))!;
    expect(after.idea!.pitches[0].name.length).toBe(60);
    expect(after.idea!.pitches.map((p) => p.on)).toEqual([true, true, false]);
    expect(after.idea!.chosenAt).toBeTypeOf("number");
    const req = await t.run((ctx) => ctx.db.get("pipelineRequests", reqId));
    expect(req).toMatchObject({ kind: "generate", url: after.url, brandId });
    // An older idea can't be chosen once a newer one exists.
    await ideaBrand(t, s.userId, "FitPal");
    await t.run((ctx) => ctx.db.patch("pipelineRequests", reqId, { status: "done" }));
    await expect(me(t).mutation(api.onboarding.choosePitches, { brandId, pitches: ticks })).rejects.toThrow(/newer/);
  });

  test("while another batch is running, choosing is refused and nothing is saved", async () => {
    const t = harness();
    const s = await seed(t);
    const brandId = await ideaBrand(t, s.userId);
    await t.run((ctx) => ctx.db.insert("pipelineRequests", { userId: s.userId, url: "https://example.com/app", status: "drafting" }));
    const b = (await t.run((ctx) => ctx.db.get("brands", brandId)))!;
    await expect(me(t).mutation(api.onboarding.choosePitches, { brandId, pitches: b.idea!.pitches })).rejects.toThrow(/still busy/);
    expect((await t.run((ctx) => ctx.db.get("brands", brandId)))?.idea?.chosenAt).toBeUndefined();
  });

  test("after a failed batch, choosing again queues a new one (the retry on the failed screen)", async () => {
    const t = harness();
    const s = await seed(t);
    const brandId = await ideaBrand(t, s.userId);
    const b = (await t.run((ctx) => ctx.db.get("brands", brandId)))!;
    const first = await me(t).mutation(api.onboarding.choosePitches, { brandId, pitches: b.idea!.pitches });
    await t.run((ctx) => ctx.db.patch("pipelineRequests", first, { status: "failed", error: "no usable templates in the library" }));
    const again = await me(t).mutation(api.onboarding.choosePitches, { brandId, pitches: b.idea!.pitches });
    expect(again).not.toBe(first);
    const req = await t.run((ctx) => ctx.db.get("pipelineRequests", again));
    expect(req).toMatchObject({ kind: "generate", brandId, status: "pending" });
    const latest = await me(t).query(api.onboarding.myLatestRequest, {});
    expect(latest).toMatchObject({ status: "pending", idea: { chosen: true } });
  });

  test("the worker is told the ticked pitches and the styles to leave out", async () => {
    const t = harness();
    const s = await seed(t);
    const brandId = await ideaBrand(t, s.userId);
    const b = (await t.run((ctx) => ctx.db.get("brands", brandId)))!;
    await me(t).mutation(api.onboarding.choosePitches, { brandId, pitches: b.idea!.pitches.map((p) => ({ ...p, on: p.id !== "p1" })) });
    const ctx = await t.query(api.pipeline.goalContext, { token: WT, brandId });
    expect(ctx?.excludePatterns).toEqual(["tool-demo", "before-after", "bold-claim-receipts"]);
    expect(ctx?.idea?.pitches.map((p) => p.id)).toEqual(["p2", "p3"]);
    expect(ctx?.idea?.pitches[0].note).toContain("PITCH 2");
    expect(ctx?.promptLines.join(" ")).toMatch(/NOT built yet/);
    expect(ctx?.landingUrl).toBe("https://manfriday.app/p/talkbill");
  });

  test("a video is stored with its pitch only when the pitch is this idea's", async () => {
    const t = harness();
    const s = await seed(t);
    const brandId = await ideaBrand(t, s.userId);
    const made = await t.mutation(api.pipeline.createConcepts, {
      token: WT, userId: s.userId, brandId, briefVersion: 1, language: "en", batchId: "bx",
      concepts: [
        { templateId: s.templateId, specVersion: 1, slots: { hook: "a" }, kind: "preview", priority: 5, pitchId: "p2" },
        { templateId: s.templateId, specVersion: 1, slots: { hook: "b" }, kind: "preview", priority: 5, pitchId: "p9" },
      ],
    });
    const rows = await t.run(async (ctx) => Promise.all(made.map((m) => ctx.db.get("concepts", m.conceptId))));
    expect(rows.map((c) => c?.pitchId)).toEqual(["p2", undefined]);
  });
});

describe("the idea page", () => {
  test("a video's link tells the page which video; the page shows its pitch and says it isn't built", async () => {
    const t = harness();
    const s = await seed(t);
    const brandId = await ideaBrand(t, s.userId);
    const { link, pub } = await videoFor(t, s, brandId, "p2");
    expect(link.targetUrl).toMatch(/^https:\/\/manfriday\.app\/p\/talkbill\?/);
    expect(new URL(link.targetUrl).searchParams.get("from")).toBe(link.slug);
    await liveWithViews(t, pub._id, 10);
    const page = await t.query(api.linkPage.publicPage, { handle: "talkbill", from: link.slug });
    expect(page?.idea?.pitch?.name).toBe("Stop chasing late payments");
    expect(page?.pageSlug).toBeNull(); // no "Go to website" on an idea page
    expect(page?.emails).toBe(true);
    // From the bio (no from), or a made-up one: the idea's own line, no pitch.
    expect((await t.query(api.linkPage.publicPage, { handle: "talkbill" }))?.idea?.pitch).toBeNull();
    expect((await t.query(api.linkPage.publicPage, { handle: "talkbill", from: "zzzzzzz" }))?.idea?.pitch).toBeNull();
  });

  test("a sign-up counts for the video's pitch; a forged or foreign `from` counts for none", async () => {
    const t = harness();
    const s = await seed(t);
    const brandId = await ideaBrand(t, s.userId);
    const { link } = await videoFor(t, s, brandId, "p2");
    // Someone else's video link, passed off as this page's.
    const otherId = await otherUser(t);
    const foreign = await t.run(async (ctx) => {
      const ob = await ctx.db.insert("brands", {
        userId: otherId, url: "https://other.example", name: "O", oneLiner: "x", audience: [], tone: [], niche: "x", language: "en",
        screenshotIds: [], status: "ready", briefVersion: 1,
      });
      const oc = await ctx.db.insert("concepts", {
        userId: otherId, brandId: ob, templateId: s.templateId, briefVersion: 1, specVersion: 1, language: "en", status: "rendered",
        slots: {}, batchId: "o", costCents: 1, pitchId: "p2",
      });
      const op = await ctx.db.insert("posts", { userId: otherId, conceptId: oc, publishAt: Date.now(), captionByPlatform: {} });
      await ctx.db.insert("trackedLinks", { postId: op, slug: "foreign1", targetUrl: "https://other.example" });
      return "foreign1";
    });
    await t.mutation(api.linkPage.signup, { handle: "talkbill", email: "a@example.com", secret: SECRET, from: link.slug });
    await t.mutation(api.linkPage.signup, { handle: "talkbill", email: "b@example.com", secret: SECRET, from: foreign });
    await t.mutation(api.linkPage.signup, { handle: "talkbill", email: "c@example.com", secret: SECRET, from: "'; DROP TABLE" });
    await t.mutation(api.linkPage.signup, { handle: "talkbill", email: "d@example.com", secret: SECRET });
    // Joining twice never moves or doubles a sign-up.
    await t.mutation(api.linkPage.signup, { handle: "talkbill", email: "a@example.com", secret: SECRET, from: "zzzz" });
    const rows = await t.run((ctx) => ctx.db.query("linkSignups").collect());
    const byEmail = Object.fromEntries(rows.map((r) => [r.email, r.pitchId ?? null]));
    expect(byEmail).toEqual({ "a@example.com": "p2", "b@example.com": null, "c@example.com": null, "d@example.com": null });
    expect(rows.find((r) => r.email === "a@example.com")?.linkSlug).toBe(link.slug);
  });
});

async function videoFor(t: T, s: { userId: Id<"users">; templateId: Id<"trendTemplates"> }, brandId: Id<"brands">, pitchId: string) {
  return await postedVideo(t, s, brandId, pitchId);
}

describe("Today: is your idea working?", () => {
  test("per pitch: posted, views, taps, sign-ups; too early below the minimum, then how sure", async () => {
    const t = harness();
    const s = await seed(t);
    const brandId = await ideaBrand(t, s.userId);
    const v1 = await videoFor(t, s, brandId, "p1");
    const v2 = await videoFor(t, s, brandId, "p2");
    await liveWithViews(t, v1.pub._id, 1240);
    await liveWithViews(t, v2.pub._id, IDEA_MIN_VIEWS - 1);
    for (let i = 0; i < 9; i++) await t.mutation(api.linkPage.signup, { handle: "talkbill", email: `p1-${i}@example.com`, secret: SECRET, from: v1.link.slug, visitor: `a${i}` });
    for (let i = 0; i < 14; i++) await t.mutation(api.linkPage.signup, { handle: "talkbill", email: `p2-${i}@example.com`, secret: SECRET, from: v2.link.slug, visitor: `b${i}` });
    await t.mutation(api.linkPage.signup, { handle: "talkbill", email: "bio@example.com", secret: SECRET, visitor: "c" });
    await t.mutation(api.links.click, { slug: v2.link.slug, count: true, secret: SECRET, visitor: "tap1" });

    let today = await me(t).query(api.today.myToday, {});
    const idea = today && "idea" in today ? today.idea : null;
    expect(idea?.verdict).toEqual({ kind: "early" });
    const rows = Object.fromEntries(idea!.pitches.map((p) => [p.id, p]));
    expect(rows.p1).toMatchObject({ n: 1, posted: 1, views: 1240, signups: 9, youtube: true });
    expect(rows.p2).toMatchObject({ posted: 1, views: IDEA_MIN_VIEWS - 1, signups: 14, taps: 1 });
    expect(rows.p3).toMatchObject({ posted: 0, signups: 0 });
    expect(idea?.fromPage).toBe(1);
    expect(idea?.signups).toBe(24);

    // Pitch 2 passes the minimum: 14 from 1,810 against 9 from 1,240 is a coin flip.
    await t.run((ctx) => ctx.db.insert("metrics", { publicationId: v2.pub._id, capturedAt: Date.now() + 1, views: 1810, likes: 0, comments: 0, shares: 0 }));
    today = await me(t).query(api.today.myToday, {});
    expect(today && "idea" in today ? today.idea?.verdict : null).toEqual({ kind: "close", leaderId: "p2", inTen: 5 });
  });

  test("a website brand has no idea panel", async () => {
    const t = harness();
    await seed(t);
    const today = await me(t).query(api.today.myToday, {});
    expect(today && "idea" in today ? today.idea : "absent").toBeNull();
  });
});

describe("deleting the account", () => {
  test("the answers, pitches and sign-ups go with it", async () => {
    const t = harness();
    const s = await seed(t);
    const reqId = await me(t).mutation(api.onboarding.submitIdea, { mode: "idea", answers: ANSWERS });
    const brandId = await ideaBrand(t, s.userId);
    await t.run((ctx) => ctx.db.patch("pipelineRequests", reqId, { status: "done", brandId }));
    await t.mutation(api.linkPage.signup, { handle: "talkbill", email: "fan@example.com", secret: SECRET });
    await me(t).mutation(api.account.purgeMine, { confirm: "DELETE" });
    await t.finishAllScheduledFunctions(() => {});
    const left = await t.run(async (ctx) => ({
      brands: (await ctx.db.query("brands").collect()).length,
      requests: (await ctx.db.query("pipelineRequests").collect()).length,
      signups: (await ctx.db.query("linkSignups").collect()).length,
    }));
    expect(left).toEqual({ brands: 0, requests: 0, signups: 0 });
  });
});
