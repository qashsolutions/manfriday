import { describe, expect, test } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import {
  DEFAULT_DAILY_UPLOADS, dailyUploadLimit, nextQuotaDayStart, quotaDay, quotaDayBounds, quotaKey, uploadsKey,
} from "../../convex/youtubeQuota";
import { CLERK_ID, harness, seed } from "./setup";

// Compliance rule 7: never schedule past the granted quota. Uploads have their
// own daily bucket (100 by default), shared by every user, so the gate must hold.

describe("quota arithmetic", () => {
  test("the quota day is Pacific, not UTC", () => {
    // 2026-03-02 04:00 UTC is still 1 Mar in Los Angeles.
    expect(quotaDay(Date.UTC(2026, 2, 2, 4, 0))).toBe("2026-03-01");
    expect(quotaKey(Date.UTC(2026, 2, 2, 4, 0))).toBe("youtube:2026-03-01");
    expect(uploadsKey(Date.UTC(2026, 2, 2, 4, 0))).toBe("youtube-uploads:2026-03-01");
  });

  test("the uploads limit is Google's default unless the env raises it", () => {
    expect(dailyUploadLimit(undefined)).toBe(100);
    expect(dailyUploadLimit("")).toBe(100);
    expect(dailyUploadLimit("abc")).toBe(100);
    expect(dailyUploadLimit("-5")).toBe(100);
    expect(dailyUploadLimit("250")).toBe(250);
  });

  test("day bounds cover exactly one day and survive the DST switch", () => {
    // US daylight saving starts 8 Mar 2026: that Pacific day is 23 hours long.
    const { start, end } = quotaDayBounds(Date.UTC(2026, 2, 8, 20, 0));
    expect(quotaDay(start)).toBe("2026-03-08");
    expect(quotaDay(start - 1)).toBe("2026-03-07");
    expect(quotaDay(end)).toBe("2026-03-09");
    expect(end - start).toBe(23 * 60 * 60 * 1000);
  });

  test("the next quota day starts after the current one ends", () => {
    const now = Date.UTC(2026, 5, 15, 12, 0); // 05:00 Pacific on 15 June
    expect(quotaDay(now)).toBe("2026-06-15");
    expect(nextQuotaDayStart(now)).toBeGreaterThan(quotaDayBounds(now).end);
    expect(quotaDay(nextQuotaDayStart(now))).toBe("2026-06-16");
  });
});

describe("schedulePost quota gate", () => {
  test("refuses a day whose uploads are spent and names the next open slot", async () => {
    const t = harness();
    const s = await seed(t);
    const when = Date.now() + 3 * 60 * 60 * 1000;
    // Burn the day: every upload in the bucket already made.
    await t.run(async (ctx) => {
      await ctx.db.insert("quotaCounters", { key: uploadsKey(when), used: DEFAULT_DAILY_UPLOADS, limit: DEFAULT_DAILY_UPLOADS });
    });
    const me = t.withIdentity({ subject: CLERK_ID });
    await expect(me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: when })).rejects.toThrow(/QUOTA_FULL/);
    const slot = await me.query(api.publishing.youtubeSlot, { publishAt: when });
    expect(slot?.ok).toBe(false);
    expect(slot?.nextOpenAt).toBeGreaterThan(when);
  });

  test("counts uploads already queued that day, not just uploads made", async () => {
    const t = harness();
    const s = await seed(t);
    const when = Date.now() + 3 * 60 * 60 * 1000;
    // A full day of queued YouTube uploads; one more will not fit.
    await t.run(async (ctx) => {
      // Another video's post fills the day (one video can only be scheduled once).
      const src = (await ctx.db.get("concepts", s.conceptId))!;
      const { _id, _creationTime, ...rest } = src;
      const other = await ctx.db.insert("concepts", { ...rest, batchId: "b-other" });
      const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId: other, publishAt: when, captionByPlatform: {} });
      for (let i = 0; i < DEFAULT_DAILY_UPLOADS; i++) {
        await ctx.db.insert("publications", {
          postId, accountId: s.youtube, platform: "youtube", status: "queued",
          publishAt: when, attempts: 0, idempotencyKey: `k${i}`,
        });
      }
    });
    const me = t.withIdentity({ subject: CLERK_ID });
    await expect(me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: when })).rejects.toThrow(/QUOTA_FULL/);
  });

  test("the old 6-a-day ceiling is gone: a seventh upload that day fits", async () => {
    const t = harness();
    const s = await seed(t);
    const when = Date.now() + 3 * 60 * 60 * 1000;
    await t.run(async (ctx) => {
      await ctx.db.insert("quotaCounters", { key: uploadsKey(when), used: 6, limit: DEFAULT_DAILY_UPLOADS });
    });
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: when });
    expect(await t.run(async (ctx) => (await ctx.db.query("publications").collect()).length)).toBe(1);
  });

  test("other API units (stats refresh) never block an upload: they are a separate bucket", async () => {
    const t = harness();
    const s = await seed(t);
    const when = Date.now() + 3 * 60 * 60 * 1000;
    await t.run(async (ctx) => {
      await ctx.db.insert("quotaCounters", { key: quotaKey(when), used: 10_000, limit: 10_000 });
    });
    const me = t.withIdentity({ subject: CLERK_ID });
    expect((await me.query(api.publishing.youtubeSlot, { publishAt: when }))?.ok).toBe(true);
    await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: when });
    expect(await t.run(async (ctx) => (await ctx.db.query("publications").collect()).length)).toBe(1);
  });

  test("YOUTUBE_DAILY_UPLOADS raises the ceiling with no code change", async () => {
    const t = harness();
    const s = await seed(t);
    const when = Date.now() + 3 * 60 * 60 * 1000;
    process.env.YOUTUBE_DAILY_UPLOADS = "101";
    try {
      await t.run(async (ctx) => {
        const src = (await ctx.db.get("concepts", s.conceptId))!;
        const { _id, _creationTime, ...rest } = src;
        const other = await ctx.db.insert("concepts", { ...rest, batchId: "b-other" });
        const postId = await ctx.db.insert("posts", { userId: s.userId, conceptId: other, publishAt: when, captionByPlatform: {} });
        for (let i = 0; i < DEFAULT_DAILY_UPLOADS; i++) {
          await ctx.db.insert("publications", {
            postId, accountId: s.youtube, platform: "youtube", status: "queued", publishAt: when, attempts: 0, idempotencyKey: `k${i}`,
          });
        }
      });
      const me = t.withIdentity({ subject: CLERK_ID });
      await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: when }); // the 101st fits
      await expect(me.query(api.publishing.youtubeSlot, { publishAt: when })).resolves.toMatchObject({ ok: false });
    } finally {
      delete process.env.YOUTUBE_DAILY_UPLOADS;
    }
  });

  test("lets a normal schedule through and leaves room for the daily stats refresh", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + 60_000 });
    const pubs = await t.run(async (ctx) => await ctx.db.query("publications").collect());
    expect(pubs).toHaveLength(1);
  });
});

describe("quota deferral", () => {
  test("a quota-exhausted upload waits for the next quota day instead of failing", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + 60_000 });
    const pubId = (await t.run(async (ctx) => await ctx.db.query("publications").collect()))[0]._id;
    await t.run(async (ctx) => { await ctx.db.patch("publications", pubId, { attempts: 1 }); });
    await t.mutation(internal.publishing.finishPublish, {
      publicationId: pubId,
      outcome: "deferred",
      retryAt: nextQuotaDayStart(Date.now()),
      error: "quotaExceeded",
    });
    const pub = await t.run(async (ctx) => await ctx.db.get("publications", pubId));
    expect(pub?.status).toBe("queued");
    expect(pub?.publishAt).toBeGreaterThan(Date.now());
    expect(pub?.lastError).toMatch(/^QUOTA_DEFERRED/);
    // The queue tells the user it moved, without an error chip.
    const queue = await me.query(api.publishing.myQueue, {});
    expect(queue[0].publications[0].deferred).toBe(true);
    expect(queue[0].publications[0].status).toBe("queued");
  });

  test("stops deferring after five quota days and fails honestly", async () => {
    const t = harness();
    const s = await seed(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.publishing.schedulePost, { conceptId: s.conceptId, publishAt: Date.now() + 60_000 });
    const pubId = (await t.run(async (ctx) => await ctx.db.query("publications").collect()))[0]._id;
    await t.run(async (ctx) => { await ctx.db.patch("publications", pubId, { attempts: 6 }); });
    await t.mutation(internal.publishing.finishPublish, {
      publicationId: pubId, outcome: "deferred", retryAt: nextQuotaDayStart(Date.now()), error: "quotaExceeded",
    });
    const pub = await t.run(async (ctx) => await ctx.db.get("publications", pubId));
    expect(pub?.status).toBe("failed");
  });
});

describe("quota counting", () => {
  test("an upload counts one in the uploads bucket; stats units go to the other ledger", async () => {
    const t = harness();
    await t.mutation(internal.stats.countUpload, {});
    await t.mutation(internal.stats.countUpload, {});
    await t.mutation(internal.stats.countUnits, { units: 3 });
    const rows = await t.run(async (ctx) => await ctx.db.query("quotaCounters").collect());
    const now = Date.now();
    expect(rows.find((r) => r.key === uploadsKey(now))).toMatchObject({ used: 2, limit: DEFAULT_DAILY_UPLOADS });
    expect(rows.find((r) => r.key === quotaKey(now))).toMatchObject({ used: 3, limit: 10_000 });
  });
});
