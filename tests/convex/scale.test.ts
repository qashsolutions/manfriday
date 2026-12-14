import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { PURGE_BATCH } from "../../convex/account";
import { CLERK_ID, harness, seed } from "./setup";
import type { Id } from "../../convex/_generated/dataModel";
import { REFRESH_MAX_VIDEOS } from "../../convex/stats";
import { SIGNUP_LIST_CAP } from "../../lib/link-page";
import { addLocalDays, localDayKey } from "../../lib/schedule";

/** What an account looks like after heavy use (21 Nov 2026 audit): several reads
 *  used to look only at a user's OLDEST 200 posts, so newer posts went missing. */

const DAY = 86_400_000;

/** n old, published-and-done posts, each with its own rendered concept. */
async function oldPosts(t: ReturnType<typeof harness>, s: Awaited<ReturnType<typeof seed>>, n: number) {
  await t.run(async (ctx) => {
    const src = (await ctx.db.get("concepts", s.conceptId))!;
    const { _id, _creationTime, ...rest } = src;
    for (let i = 0; i < n; i++) {
      const conceptId = await ctx.db.insert("concepts", { ...rest, batchId: `old-${i}`, videoId: undefined });
      await ctx.db.insert("posts", {
        userId: s.userId, conceptId, publishAt: Date.now() - (n - i + 2) * DAY, captionByPlatform: {}, approvedAt: 1,
      });
    }
  });
}

describe("past 200 posts", () => {
  test("a post waiting for approval stays on the Calendar, however many were booked after it", async () => {
    const t = harness();
    const s = await seed(t);
    const waiting = await t.run((ctx) =>
      ctx.db.insert("posts", { userId: s.userId, conceptId: s.conceptId, publishAt: Date.now() + 20 * DAY, captionByPlatform: {} }),
    );
    await oldPosts(t, s, 250); // all booked after it
    const queue = await t.withIdentity({ subject: CLERK_ID }).query(api.publishing.myQueue, {});
    const row = queue.find((p) => p.id === waiting);
    expect(row?.approved).toBe(false);
  });

  test("a scheduled video never shows as ready again, and can't be deleted", async () => {
    const t = harness();
    const s = await seed(t);
    await oldPosts(t, s, 250);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + DAY });
    const ready = await me.query(api.feed.myRendered, {});
    expect(ready.map((r) => r.id)).not.toContain(s.conceptId);
    await expect(me.mutation(api.feed.discard, { conceptId: s.conceptId })).rejects.toThrow(/already scheduled/);
    await expect(me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + 2 * DAY })).rejects.toThrow(/already scheduled/);
  });

  test("auto-schedule still keeps to one a day", async () => {
    const t = harness();
    const s = await seed(t);
    await oldPosts(t, s, 250);
    const me = t.withIdentity({ subject: CLERK_ID });
    // A post already booked tomorrow-ish: the auto slot must land on another day.
    const first = await t.mutation(internal.publishing.autoSchedule, { conceptId: s.conceptId });
    expect(first).not.toBeNull();
    const second = await t.run(async (ctx) => {
      const src = (await ctx.db.get("concepts", s.conceptId))!;
      const { _id, _creationTime, ...rest } = src;
      return await ctx.db.insert("concepts", { ...rest, batchId: "new-2" });
    });
    await t.mutation(internal.publishing.autoSchedule, { conceptId: second });
    const queue = await me.query(api.publishing.myQueue, {});
    const days = queue.filter((q) => q.publishAt > Date.now()).map((q) => new Date(q.publishAt).toISOString().slice(0, 10));
    expect(new Set(days).size).toBe(days.length);
  });
});

describe("clicks", () => {
  test("Analytics counts every click, past the old cap of 1,000", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() - 60_000 });
    const link = await t.run(async (ctx) => (await ctx.db.query("trackedLinks").first())!);
    // 1,200 clicks logged before the counter existed…
    await t.run(async (ctx) => {
      for (let i = 0; i < 1200; i++) await ctx.db.insert("linkClicks", { linkId: link._id, clickedAt: Date.now() - i });
    });
    let rows = (await me.query(api.stats.myAnalytics, {}))!.rows;
    expect(rows[0].clicks).toBe(1200);
    // …then one more: the counter picks up the history and keeps going.
    process.env.LINK_SECRET = "ls_test";
    await t.mutation(api.links.click, { slug: link.slug, referrerPlatform: "tiktok", count: true, secret: "ls_test" });
    delete process.env.LINK_SECRET;
    rows = (await me.query(api.stats.myAnalytics, {}))!.rows;
    expect(rows[0].clicks).toBe(1201);
    expect((await t.run((ctx) => ctx.db.get("trackedLinks", link._id)))?.clickCount).toBe(1201);
  });
});

describe("deleting a big account", () => {
  test("runs in batches and leaves nothing behind", async () => {
    const t = harness();
    const s = await seed(t);
    await oldPosts(t, s, 120);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + DAY });
    const link = await t.run(async (ctx) => (await ctx.db.query("trackedLinks").first())!);
    await t.run(async (ctx) => {
      for (let i = 0; i < 3 * PURGE_BATCH; i++) await ctx.db.insert("linkClicks", { linkId: link._id as Id<"trackedLinks">, clickedAt: i });
      for (let i = 0; i < 50; i++) await ctx.db.insert("renderJobs", { conceptId: s.conceptId, kind: "preview", status: "done", priority: 1, attempts: 1 });
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await me.mutation(api.account.purgeMine, { confirm: "DELETE" });
    await t.finishAllScheduledFunctions(() => {});
    vi.unstubAllGlobals();
    const left = await t.run(async (ctx) => ({
      users: (await ctx.db.query("users").collect()).length,
      posts: (await ctx.db.query("posts").collect()).length,
      concepts: (await ctx.db.query("concepts").collect()).length,
      clicks: (await ctx.db.query("linkClicks").collect()).length,
      jobs: (await ctx.db.query("renderJobs").collect()).length,
    }));
    expect(left).toEqual({ users: 0, posts: 0, concepts: 0, clicks: 0, jobs: 0 });
  });
});

describe("new picks", () => {
  test("progress for the newest batch is found however many picks came before", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run(async (ctx) => {
      const src = (await ctx.db.get("concepts", s.conceptId))!;
      const { _id, _creationTime, ...rest } = src;
      for (let i = 0; i < 320; i++) await ctx.db.insert("concepts", { ...rest, status: "skipped", batchId: `old-${i % 32}` });
      for (let i = 0; i < 10; i++) await ctx.db.insert("concepts", { ...rest, status: i < 4 ? "preview_ready" : "draft", batchId: "newest" });
      await ctx.db.insert("pipelineRequests", { userId: s.userId, url: "https://example.com/app", status: "drafting", brandId: s.brandId, batchId: "newest" });
    });
    const req = await t.withIdentity({ subject: CLERK_ID }).query(api.onboarding.myLatestRequest, {});
    expect(req?.previews).toEqual({ ready: 4, total: 10 });
  });
});

describe("after a long time (13 Dec 2026 review)", () => {
  test("the daily view refresh covers new videos past the 500th upload, newest first", async () => {
    const t = harness();
    const s = await seed(t);
    const ids = await t.run(async (ctx) => {
      const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId: s.conceptId, publishAt: 1, captionByPlatform: {}, approvedAt: 1 });
      const out: string[] = [];
      for (let i = 0; i < 620; i++) {
        // Every tenth one failed or never went out: not refreshed.
        const live = i % 10 !== 0;
        await ctx.db.insert("publications", {
          postId, accountId: s.youtube, platform: "youtube", status: live ? "live" : "failed",
          platformPostId: live ? `vid${i}` : undefined, publishAt: i, attempts: 1, idempotencyKey: `k${i}`,
        });
        if (live) out.push(`vid${i}`);
      }
      return out;
    });
    const got = await t.query(internal.stats.livePublicationsForAccount, { accountId: s.youtube });
    // The old read took the channel's first 500 rows, oldest first: vid619 was missing.
    expect(got).toHaveLength(ids.length);
    expect(got[0].videoId).toBe("vid619");
    expect(new Set(got.map((g) => g.videoId))).toEqual(new Set(ids));
  });

  test(`past ${REFRESH_MAX_VIDEOS} live videos, the newest ${REFRESH_MAX_VIDEOS} are refreshed`, async () => {
    const t = harness();
    const s = await seed(t);
    await t.run(async (ctx) => {
      const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId: s.conceptId, publishAt: 1, captionByPlatform: {}, approvedAt: 1 });
      for (let i = 0; i < REFRESH_MAX_VIDEOS + 5; i++) {
        await ctx.db.insert("publications", {
          postId, accountId: s.youtube, platform: "youtube", status: "live", platformPostId: `vid${i}`, publishAt: i, attempts: 1, idempotencyKey: `k${i}`,
        });
      }
    });
    const got = await t.query(internal.stats.livePublicationsForAccount, { accountId: s.youtube });
    expect(got).toHaveLength(REFRESH_MAX_VIDEOS);
    expect(got.some((g) => g.videoId === `vid${REFRESH_MAX_VIDEOS + 4}`)).toBe(true);
    expect(got.some((g) => g.videoId === "vid0")).toBe(false);
  });

  test("yesterday's sign-ups are counted by date, even with 2,000+ on the list", async () => {
    const t = harness();
    const tz = "UTC";
    const yesterdayNoon = Date.parse(`${addLocalDays(tz, localDayKey(tz, Date.now()), -1)}T12:00:00Z`);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(yesterdayNoon);
    const s = await seed(t);
    // Yesterday: 7, with emails that sort LAST.
    await t.run(async (ctx) => {
      for (let i = 0; i < 7; i++) await ctx.db.insert("linkSignups", { brandId: s.brandId, email: `zz-${i}@example.com` });
    });
    vi.useRealTimers();
    // Today: 2,100 that sort first. The old count read 2,000 rows in email order and found 0.
    await t.run(async (ctx) => {
      for (let i = 0; i < 2100; i++) await ctx.db.insert("linkSignups", { brandId: s.brandId, email: `a-${String(i).padStart(4, "0")}@example.com` });
    });
    const today = await t.withIdentity({ subject: CLERK_ID }).query(api.today.myToday, {});
    expect(today && "yesterday" in today ? today.yesterday?.signups : null).toBe(7);
  });

  test("an idea's sign-ups per pitch are right past 2,000, and say so past the cap", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) =>
      ctx.db.patch("brands", s.brandId, {
        url: "https://manfriday.app/p/talkbill", linkHandle: "talkbill", linkEmails: true, goalsAt: 1, facts: [],
        idea: {
          mode: "idea", answers: { idea: "Invoices by voice" }, chosenAt: 1,
          pitches: [
            { id: "p1", name: "Invoice in 10 seconds", promise: "Say it, it's sent.", audience: "Freelancers", on: true },
            { id: "p2", name: "Stop chasing payments", promise: "Sent the day the work is done.", audience: "Photographers", on: true },
            { id: "p3", name: "Admin for people who hate admin", promise: "One sentence.", audience: "Creatives", on: false },
          ],
        },
      }),
    );
    const add = (n: number, pitchId: string | undefined, tag: string) =>
      t.run(async (ctx) => {
        for (let i = 0; i < n; i++) await ctx.db.insert("linkSignups", { brandId: s.brandId, email: `${tag}-${i}@example.com`, pitchId });
      });
    await add(2100, "p1", "a"); // sorts before p2's emails: the old read never reached them
    await add(5, "p2", "b");
    await add(3, undefined, "c");
    const panel = async () => {
      const today = await t.withIdentity({ subject: CLERK_ID }).query(api.today.myToday, {});
      return today && "idea" in today ? today.idea : null;
    };
    let idea = await panel();
    const by = Object.fromEntries(idea!.pitches.map((p) => [p.id, p.signups]));
    expect(by).toEqual({ p1: 2100, p2: 5 });
    expect(idea).toMatchObject({ fromPage: 3, signups: 2108, signupsCapped: false });
    await add(SIGNUP_LIST_CAP - 2100 + 1, "p1", "d");
    idea = await panel();
    expect(idea?.pitches.find((p) => p.id === "p1")?.signups).toBe(SIGNUP_LIST_CAP);
    expect(idea?.signupsCapped).toBe(true);
  });
});
