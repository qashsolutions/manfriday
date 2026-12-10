/**
 * The 10 decisions taken after the 9 Dec 2026 hostile pass (docs/scratchpad.md).
 * Each block guards one of them; the bulk-approval removal (#1) is also
 * guarded by `npm run compliance` and scale.test.ts.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { CLERK_ID, OTHER_CLERK_ID, harness, seed, type Id } from "./setup";
import { sameInbox } from "../../lib/free-reuse";

const DAY = 86_400_000;
const WT = "wt-decisions";
type T = ReturnType<typeof harness>;

beforeEach(() => {
  process.env.WORKER_TOKEN = WT;
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.WORKER_TOKEN;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.FREE_REUSE_SECRET;
});

const rows = <N extends "alerts" | "retiredHandles" | "freeUsage" | "pendingGrants" | "renderJobs" | "oauthStates" | "publications">(t: T, table: N) =>
  t.run(async (ctx) => await ctx.db.query(table).collect());

async function otherUser(t: T) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { clerkId: OTHER_CLERK_ID, email: "other@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
    await ctx.db.insert("brands", {
      userId, url: "https://other.example.com", name: "Other", oneLiner: "x", audience: [], tone: [], niche: "solo-saas",
      language: "en", screenshotIds: [], status: "ready", briefVersion: 1,
    });
    return userId;
  });
}

describe("#2 a Founding plan is never changed by a subscription event", () => {
  test("plan, tier and term stay; the operator hears once per subscription", async () => {
    const t = harness();
    const s = await seed(t);
    const ends = Date.now() + 900 * DAY;
    await t.run((ctx) =>
      ctx.db.patch("users", s.userId, { plan: "active", tier: "studio", term: "threeYear", accessEndsAt: ends, stripeCustomerId: "cus_f" }),
    );
    const event = (id: string, status = "active") => ({
      eventId: id, type: "customer.subscription.updated", userId: s.userId, customerId: "cus_f",
      subscriptionId: "sub_dup", status, lookupKey: "solo_monthly", eventCreated: Date.now(),
    });
    await t.mutation(internal.billing.applySubscription, event("evt_1"));
    await t.mutation(internal.billing.applySubscription, event("evt_2", "past_due"));
    const user = await t.run((ctx) => ctx.db.get("users", s.userId));
    expect(user).toMatchObject({ plan: "active", tier: "studio", term: "threeYear", accessEndsAt: ends });
    expect(user?.stripeSubscriptionId).toBeUndefined();
    await t.finishAllScheduledFunctions(() => {});
    const alerts = (await rows(t, "alerts")).filter((a) => a.kind === "founding_double_charge");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].refId).toBe("sub_dup");
  });

  test("once the three years are over, a subscription applies as normal", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) =>
      ctx.db.patch("users", s.userId, { plan: "active", tier: "studio", term: "threeYear", accessEndsAt: Date.now() - DAY, stripeCustomerId: "cus_f" }),
    );
    await t.mutation(internal.billing.applySubscription, {
      eventId: "evt_after", type: "customer.subscription.created", userId: s.userId, customerId: "cus_f",
      subscriptionId: "sub_new", status: "active", lookupKey: "solo_monthly", eventCreated: Date.now(),
    });
    const user = await t.run((ctx) => ctx.db.get("users", s.userId));
    expect(user).toMatchObject({ tier: "solo", term: "monthly", stripeSubscriptionId: "sub_new" });
  });
});

describe("#3 a pause slides the calendar back, one a day as before", () => {
  test("pause → every upcoming post moves by the pause length; resume early → back by the unused days", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) =>
      ctx.db.patch("users", s.userId, { plan: "active", tier: "solo", term: "monthly", stripeSubscriptionId: "sub_1", stripeCustomerId: "cus_1" }),
    );
    const me = t.withIdentity({ subject: CLERK_ID });
    const base = Date.now() + DAY;
    const concepts = [s.conceptId];
    for (let i = 1; i < 3; i++) {
      concepts.push(await t.run(async (ctx) => {
        const c = (await ctx.db.get("concepts", s.conceptId))!;
        const { _id, _creationTime, ...rest } = c;
        void _id; void _creationTime;
        return await ctx.db.insert("concepts", rest);
      }));
    }
    for (const [i, conceptId] of concepts.entries()) {
      await me.mutation(api.publishing.schedulePost, { conceptId, publishAt: base + i * DAY });
    }
    const before = new Map((await rows(t, "publications")).map((p) => [p._id, p.publishAt]));

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "sub_1", items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 10 * 86400 }] } }))));
    await me.action(api.billing.pausePlan, { days: 3 });
    const paused = await rows(t, "publications");
    for (const p of paused) {
      expect(p.publishAt - before.get(p._id)!).toBe(3 * DAY);
      expect(p.lastError).toBe("PAUSED_HELD");
      expect(p.heldFrom).toBe(before.get(p._id));
    }
    // Still one a day.
    const times = paused.map((p) => p.publishAt).sort((a, b) => a - b);
    expect(times[1] - times[0]).toBe(DAY);
    expect(times[2] - times[1]).toBe(DAY);
    const queue = await me.query(api.publishing.myQueue, {});
    expect(queue.flatMap((p) => p.publications).every((p) => p.held)).toBe(true);

    // A video kept during the pause is booked after it.
    const extra = await t.run(async (ctx) => {
      const c = (await ctx.db.get("concepts", s.conceptId))!;
      const { _id, _creationTime, ...rest } = c;
      void _id; void _creationTime;
      return await ctx.db.insert("concepts", rest);
    });
    await t.mutation(internal.publishing.autoSchedule, { conceptId: extra });
    const pausedUntil = (await t.run((ctx) => ctx.db.get("users", s.userId)))!.pausedUntil!;
    const booked = (await t.run((ctx) => ctx.db.query("posts").collect())).find((p) => p.conceptId === extra)!;
    expect(booked.publishAt).toBeGreaterThanOrEqual(pausedUntil);

    // Resume straight away: the three unused days come back.
    await me.mutation(api.billing.resumePlan, {});
    for (const p of await rows(t, "publications")) {
      if (!before.has(p._id)) continue;
      expect(Math.abs(p.publishAt - before.get(p._id)!)).toBeLessThan(5_000);
      expect(p.lastError).toBeUndefined();
      expect(p.heldFrom).toBeUndefined();
    }
    expect((await me.query(api.publishing.myQueue, {})).flatMap((p) => p.publications).some((p) => p.held)).toBe(false);
  });
});

describe("#4 an old link-page address stays with its owner", () => {
  test("renamed: redirects, can't be taken by anyone else, can be taken back; 5 kept", async () => {
    const t = harness();
    await seed(t);
    await otherUser(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    const other = t.withIdentity({ subject: OTHER_CLERK_ID });
    expect((await me.mutation(api.linkPage.claim, {})).handle).toBe("demo");
    await me.mutation(api.linkPage.claim, { handle: "demo-two" });
    expect(await t.query(api.linkPage.publicPage, { handle: "demo" })).toBeNull();
    expect(await t.query(api.linkPage.movedTo, { handle: "demo" })).toBe("demo-two");
    await expect(other.mutation(api.linkPage.claim, { handle: "demo" })).rejects.toThrow(/taken/);

    // Taking it back: it's current again and the other one now redirects.
    await me.mutation(api.linkPage.claim, { handle: "demo" });
    expect(await t.query(api.linkPage.movedTo, { handle: "demo" })).toBeNull();
    expect(await t.query(api.linkPage.movedTo, { handle: "demo-two" })).toBe("demo");

    for (const h of ["demo-a", "demo-b", "demo-c", "demo-d", "demo-e", "demo-f"]) await me.mutation(api.linkPage.claim, { handle: h });
    const kept = await rows(t, "retiredHandles");
    expect(kept).toHaveLength(5);
    expect(kept.map((r) => r.handle)).not.toContain("demo-two"); // the oldest went
    // A released one is free for anyone.
    await other.mutation(api.linkPage.claim, { handle: "demo-two" });
  });

  test("a deleted account's addresses are held 90 days, then released", async () => {
    const t = harness();
    await seed(t);
    await otherUser(t);
    const me = t.withIdentity({ subject: CLERK_ID });
    const other = t.withIdentity({ subject: OTHER_CLERK_ID });
    await me.mutation(api.linkPage.claim, {});
    await me.mutation(api.linkPage.claim, { handle: "demo-two" });
    await me.mutation(api.account.purgeMine, { confirm: "DELETE" });
    await t.finishAllScheduledFunctions(() => {});

    const held = await rows(t, "retiredHandles");
    expect(held.map((r) => r.handle).sort()).toEqual(["demo", "demo-two"]);
    for (const r of held) {
      expect(r.userId).toBeUndefined(); // nothing ties it to the person any more
      expect(r.releaseAt! - Date.now()).toBeGreaterThan(89 * DAY);
    }
    expect(await t.query(api.linkPage.movedTo, { handle: "demo" })).toBeNull();
    await expect(other.mutation(api.linkPage.claim, { handle: "demo-two" })).rejects.toThrow(/taken/);

    await t.run(async (ctx) => {
      for (const r of await ctx.db.query("retiredHandles").collect()) await ctx.db.patch("retiredHandles", r._id, { releaseAt: Date.now() - 1 });
    });
    await t.mutation(internal.crons.releaseHeldHandles, {});
    expect(await rows(t, "retiredHandles")).toHaveLength(0);
    await other.mutation(api.linkPage.claim, { handle: "demo-two" });
  });
});

describe("#5 only the worker holding a job can finish or fail it", () => {
  test("a reaped worker's late calls change nothing, and its upload is removed", async () => {
    const t = harness();
    const s = await seed(t);
    const jobId = await t.run((ctx) =>
      ctx.db.insert("renderJobs", { conceptId: s.conceptId, kind: "final", status: "pending", priority: 10, attempts: 0 }),
    );
    await t.mutation(api.worker.claimJob, { token: WT, workerId: "w-new" });
    const late = await t.run((ctx) => ctx.storage.store(new Blob(["late"], { type: "video/mp4" })));

    await t.mutation(api.worker.heartbeat, { token: WT, jobId, workerId: "w-old" });
    await t.mutation(api.worker.failJob, { token: WT, jobId, error: "boom", workerId: "w-old" });
    await t.mutation(api.worker.completeJob, { token: WT, jobId, videoId: late, costCents: 1, workerId: "w-old" });
    let job = await t.run((ctx) => ctx.db.get("renderJobs", jobId));
    expect(job).toMatchObject({ status: "claimed", claimedBy: "w-new" });
    expect(job?.error).toBeUndefined();
    expect(await t.run((ctx) => ctx.db.system.get("_storage", late))).toBeNull();

    await t.mutation(api.worker.heartbeat, { token: WT, jobId, workerId: "w-new" });
    job = await t.run((ctx) => ctx.db.get("renderJobs", jobId));
    expect(job?.status).toBe("running");
    const mine = await t.run((ctx) => ctx.storage.store(new Blob(["ok"], { type: "video/mp4" })));
    await t.mutation(api.worker.completeJob, { token: WT, jobId, videoId: mine, costCents: 1, workerId: "w-new" });
    expect((await t.run((ctx) => ctx.db.get("renderJobs", jobId)))?.status).toBe("done");
    // The same success repeated (lost response) keeps the delivered file.
    await t.mutation(api.worker.completeJob, { token: WT, jobId, videoId: mine, costCents: 1, workerId: "w-new" });
    expect(await t.run((ctx) => ctx.db.system.get("_storage", mine))).not.toBeNull();
  });

  test("a job the reaper put back in the queue can't be finished or failed by the worker that lost it", async () => {
    const t = harness();
    const s = await seed(t);
    const jobId = await t.run((ctx) =>
      ctx.db.insert("renderJobs", { conceptId: s.conceptId, kind: "final", status: "pending", priority: 10, attempts: 0 }),
    );
    await t.mutation(api.worker.claimJob, { token: WT, workerId: "w-old" });
    // The old worker goes quiet; the reaper hands the job back to the queue.
    await t.run((ctx) => ctx.db.patch("renderJobs", jobId, { claimedAt: Date.now() - 60 * 60_000 }));
    await t.mutation(internal.crons.reapStaleClaims, {});
    expect((await t.run((ctx) => ctx.db.get("renderJobs", jobId)))?.status).toBe("pending");

    const late = await t.run((ctx) => ctx.storage.store(new Blob(["late"], { type: "video/mp4" })));
    await t.mutation(api.worker.completeJob, { token: WT, jobId, videoId: late, costCents: 1, workerId: "w-old" });
    await t.mutation(api.worker.failJob, { token: WT, jobId, error: "boom", workerId: "w-old" });
    const job = await t.run((ctx) => ctx.db.get("renderJobs", jobId));
    expect(job).toMatchObject({ status: "pending", attempts: 1 });
    expect(await t.run((ctx) => ctx.db.system.get("_storage", late))).toBeNull();
  });

  test("a call without a worker id is refused", async () => {
    const t = harness();
    const s = await seed(t);
    const jobId = await t.run((ctx) =>
      ctx.db.insert("renderJobs", { conceptId: s.conceptId, kind: "final", status: "claimed", priority: 10, attempts: 1, claimedBy: "w1", claimedAt: Date.now() }),
    );
    await expect(t.mutation(api.worker.completeJob, { token: WT, jobId, costCents: 1 } as any)).rejects.toThrow(/workerId/);
    expect((await t.run((ctx) => ctx.db.get("renderJobs", jobId)))?.status).toBe("claimed");
  });

  test("a request the reaper gave up on isn't revived by a late progress update", async () => {
    const t = harness();
    const s = await seed(t);
    const requestId = await t.run((ctx) =>
      ctx.db.insert("pipelineRequests", { userId: s.userId, url: "https://example.com", status: "failed", claimedBy: "w-old", error: "reaped" }),
    );
    await t.mutation(api.worker.updatePipelineRequest, { token: WT, requestId, status: "drafting", workerId: "w-old" });
    expect((await t.run((ctx) => ctx.db.get("pipelineRequests", requestId)))?.status).toBe("failed");
  });
});

describe("#7 Edit the words: one queued redraw per pick, 60 edits a day", () => {
  test("edits while a redraw waits share it; the 61st edit today is refused kindly", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("concepts", s.conceptId, { status: "preview_ready", videoId: undefined }));
    const me = t.withIdentity({ subject: CLERK_ID });
    await me.mutation(api.feed.editWords, { conceptId: s.conceptId, slots: { hook: "First try" } });
    await me.mutation(api.feed.editWords, { conceptId: s.conceptId, slots: { hook: "Second try" } });
    await me.mutation(api.feed.editWords, { conceptId: s.conceptId, slots: { hook: "Third try" } });
    const jobs = (await rows(t, "renderJobs")).filter((j) => j.conceptId === s.conceptId && j.status === "pending");
    expect(jobs).toHaveLength(1);
    expect(((await t.run((ctx) => ctx.db.get("concepts", s.conceptId)))?.slots as Record<string, string>).hook).toBe("Third try");

    const day = new Date().toISOString().slice(0, 10);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { wordEdits: { day, count: 60 } }));
    await expect(me.mutation(api.feed.editWords, { conceptId: s.conceptId, slots: { hook: "One more" } })).rejects.toThrow(/60 edits today/);
    // Yesterday's count doesn't carry over.
    await t.run((ctx) => ctx.db.patch("users", s.userId, { wordEdits: { day: "2000-01-01", count: 60 } }));
    await me.mutation(api.feed.editWords, { conceptId: s.conceptId, slots: { hook: "New day" } });
  });
});

describe("#8 free videos aren't refilled by deleting the account", () => {
  test("same inbox, however it's written", () => {
    expect(sameInbox(" J.Doe+promo@GoogleMail.com ")).toBe("jdoe@gmail.com");
    expect(sameInbox("j.doe@example.com")).toBe("j.doe@example.com");
    expect(sameInbox("owner+again@example.com")).toBe("owner@example.com");
  });

  test("a returning email starts with what it used; only a fingerprint is kept", async () => {
    process.env.FREE_REUSE_SECRET = "test-secret";
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { videosUsedThisPeriod: 3 }));
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.account.purgeMine, { confirm: "DELETE" });
    await t.finishAllScheduledFunctions(() => {});
    const kept = await rows(t, "freeUsage");
    expect(kept).toHaveLength(1);
    expect(kept[0].fp).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(kept)).not.toMatch(/owner|example/);
    expect(kept[0].expiresAt - Date.now()).toBeGreaterThan(364 * DAY);

    const back = t.withIdentity({ subject: "user_back", email: "Owner+again@Example.com", emailVerified: true });
    await back.mutation(api.users.ensureCurrent, {});
    expect((await back.query(api.billing.myBilling, {}))?.remaining).toBe(0);
    // Someone else is untouched.
    const fresh = t.withIdentity({ subject: "user_fresh", email: "fresh@example.com", emailVerified: true });
    await fresh.mutation(api.users.ensureCurrent, {});
    expect((await fresh.query(api.billing.myBilling, {}))?.remaining).toBe(3);

    // After 12 months it's forgotten.
    await t.run(async (ctx) => {
      for (const r of await ctx.db.query("freeUsage").collect()) await ctx.db.patch("freeUsage", r._id, { expiresAt: Date.now() - 1 });
    });
    await t.mutation(internal.crons.forgetFreeUse, {});
    expect(await rows(t, "freeUsage")).toHaveLength(0);
  });

  test("nothing is kept without the secret, or for an address Clerk never verified", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { videosUsedThisPeriod: 3 }));
    await t.withIdentity({ subject: CLERK_ID }).mutation(api.account.purgeMine, { confirm: "DELETE" });
    await t.finishAllScheduledFunctions(() => {});
    expect(await rows(t, "freeUsage")).toHaveLength(0);

    process.env.FREE_REUSE_SECRET = "test-secret";
    const u = t.withIdentity({ subject: "user_unverified", email: "victim@example.com" });
    const userId = await u.mutation(api.users.ensureCurrent, {});
    await t.run((ctx) => ctx.db.patch("users", userId, { videosUsedThisPeriod: 3 }));
    await u.mutation(api.account.purgeMine, { confirm: "DELETE" });
    await t.finishAllScheduledFunctions(() => {});
    expect(await rows(t, "freeUsage")).toHaveLength(0);
  });
});

describe("#9 invites and grants need a verified email", () => {
  test("unverified: nothing applied and the operator hears; once verified, it applies", async () => {
    const t = harness();
    await t.mutation(internal.admin.setVideoGrant, { email: "tester@example.com", videos: 25 });
    const unverified = t.withIdentity({ subject: "user_tester", email: "tester@example.com" });
    const userId = await unverified.mutation(api.users.ensureCurrent, {});
    let user = await t.run((ctx) => ctx.db.get("users", userId));
    expect(user?.videoGrant).toBeUndefined();
    expect(user?.emailUnverified).toBe(true);
    expect(await rows(t, "pendingGrants")).toHaveLength(1);
    await t.finishAllScheduledFunctions(() => {});
    expect((await rows(t, "alerts")).some((a) => a.kind === "grant_unverified_email")).toBe(true);

    await t.withIdentity({ subject: "user_tester", email: "tester@example.com", emailVerified: true }).mutation(api.users.ensureCurrent, {});
    user = await t.run((ctx) => ctx.db.get("users", userId));
    expect(user?.videoGrant).toBe(25);
    expect(user?.emailUnverified).toBeUndefined();
    expect(await rows(t, "pendingGrants")).toHaveLength(0);
  });
});

describe("#10 old connect states are deleted daily", () => {
  test("older than a day goes; a fresh one stays", async () => {
    const t = harness();
    // Creation times only move forward here, so the old row is written first.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() - 2 * DAY);
    const userId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("users", { clerkId: CLERK_ID, email: "o@example.com", plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
      await ctx.db.insert("oauthStates", { userId: id, provider: "google", state: "old", used: false });
      return id;
    });
    vi.useRealTimers();
    await t.run((ctx) => ctx.db.insert("oauthStates", { userId, provider: "google", state: "new", used: false }));
    await t.mutation(internal.crons.sweepOAuthStates, {});
    expect((await rows(t, "oauthStates")).map((r) => r.state)).toEqual(["new"]);
  });
});

export type { Id };
