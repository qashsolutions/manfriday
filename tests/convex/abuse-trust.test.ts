import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { signForTest } from "../../convex/stripeApi";
import { CLERK_ID, OTHER_CLERK_ID, harness, seed } from "./setup";
import type { Id, Seed } from "./setup";

/** Destructive tests for the trust boundaries: the render worker's shared
 *  secret, OAuth connect, billing, account deletion, operator functions,
 *  guests, email and feedback. Tests named "BREAK:" reproduced a bug found in
 *  the hostile pass of 9 Dec 2026; each asserts the correct behaviour and now
 *  guards its fix. The rest are regression guards. */

type T = ReturnType<typeof harness>;
const WT = "wt-abuse-secret";
const DAY = 86_400_000;
const OPERATOR = "user_operator_abuse";
const ENV_KEYS = [
  "WORKER_TOKEN", "STRIPE_WEBHOOK_SECRET", "STRIPE_SECRET_KEY", "CLERK_SECRET_KEY",
  "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET",
];

beforeEach(() => {
  process.env.WORKER_TOKEN = WT;
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ENV_KEYS) delete process.env[k];
});

const owner = (t: T) => t.withIdentity({ subject: CLERK_ID, email: "owner@example.com" });
const getUser = (t: T, id: Id<"users">) => t.run((ctx) => ctx.db.get("users", id));
const settle = (r: Promise<unknown>) => r.then(() => "ok", (e: unknown) => String(e));

async function addUser(t: T, clerkId: string, email: string, patch: Record<string, unknown> = {}) {
  return await t.run((ctx) =>
    ctx.db.insert("users", { clerkId, email, plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC", ...patch } as any),
  );
}

async function operator(t: T) {
  await addUser(t, OPERATOR, "op@manfriday.app", { superUser: true });
  return t.withIdentity({ subject: OPERATOR });
}

function quietNetwork() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
}

/** A kept free-tier video: concept charged one free video, waiting on a final job. */
async function keptVideo(t: T, job: { kind?: "final" | "preview"; status?: string; attempts?: number; claimedAt?: number } = {}) {
  const s = await seed(t);
  const jobId = await t.run(async (ctx) => {
    await ctx.db.patch("concepts", s.conceptId, { status: "render_queued", billedFrom: "free" });
    await ctx.db.patch("users", s.userId, { videosUsedThisPeriod: 1 });
    return await ctx.db.insert("renderJobs", {
      conceptId: s.conceptId, kind: job.kind ?? "final", status: (job.status ?? "claimed") as any, priority: 20,
      attempts: job.attempts ?? 1, claimedAt: job.claimedAt ?? Date.now(), claimedBy: "w1",
    });
  });
  return { s, jobId };
}

// ─────────────────────────────────────────────────────────────────────────
// 1. The render worker's shared secret (convex/worker.ts, convex/pipeline.ts)
// ─────────────────────────────────────────────────────────────────────────

describe("worker + pipeline API: every function needs WORKER_TOKEN", () => {
  async function setup() {
    const t = harness();
    const s = await seed(t);
    const ids = await t.run(async (ctx) => ({
      jobId: await ctx.db.insert("renderJobs", { conceptId: s.conceptId, kind: "preview", status: "pending", priority: 5, attempts: 0 }),
      reqId: await ctx.db.insert("pipelineRequests", { userId: s.userId, url: "https://example.com/app", status: "pending" }),
    }));
    return { t, s, ...ids };
  }

  function calls(s: Seed, jobId: Id<"renderJobs">, reqId: Id<"pipelineRequests">): Array<["mutation" | "query", any, Record<string, unknown>]> {
    const brand = {
      userId: s.userId, url: "https://evil.example", name: "x", oneLiner: "x", audience: [], tone: [], niche: "x", language: "en", screenshotIds: [],
    };
    const template = {
      slug: "evil", format: "hook_video", niches: [], hookPattern: "x", refUrl: "x", refStats: { platform: "x", views: 1, capturedAt: 0 },
      structure: {}, specVersion: 1, engagementScore: 1e9,
    };
    return [
      ["mutation", api.worker.claimJob, { workerId: "w" }],
      ["mutation", api.worker.heartbeat, { jobId, workerId: "w" }],
      ["mutation", api.worker.uploadUrl, {}],
      ["mutation", api.worker.completeJob, { jobId, costCents: 0, workerId: "w" }],
      ["mutation", api.worker.failJob, { jobId, error: "x", workerId: "w" }],
      ["mutation", api.worker.claimPipelineRequest, { workerId: "w" }],
      ["mutation", api.worker.updatePipelineRequest, { requestId: reqId, status: "analyzing", workerId: "w" }],
      ["mutation", api.worker.completePipelineRequest, { requestId: reqId, brandId: s.brandId, batchId: "b", workerId: "w" }],
      ["mutation", api.worker.failPipelineRequest, { requestId: reqId, error: "x", workerId: "w" }],
      ["mutation", api.pipeline.ensureDevUser, {}],
      ["mutation", api.pipeline.upsertBrand, brand],
      ["query", api.pipeline.cachedBrand, { userId: s.userId, url: "https://example.com/app" }],
      ["mutation", api.pipeline.setPageShots, { brandId: s.brandId, pageShotIds: [] }],
      ["query", api.pipeline.templateUseCounts, { brandId: s.brandId }],
      ["mutation", api.pipeline.upsertTemplate, template],
      ["query", api.pipeline.listActiveTemplates, {}],
      ["mutation", api.pipeline.createConcepts, { userId: s.userId, brandId: s.brandId, briefVersion: 1, language: "en", batchId: "b", concepts: [] }],
      ["mutation", api.pipeline.queueFinals, { conceptIds: [s.conceptId] }],
      ["query", api.pipeline.storageUrl, { storageId: s.videoId }],
      ["query", api.pipeline.batchStatus, { userId: s.userId, batchId: "b1" }],
      ["query", api.pipeline.variantContext, { conceptId: s.conceptId }],
      ["query", api.pipeline.brandHasPresenter, { brandId: s.brandId }],
    ];
  }

  const snapshot = (t: T) =>
    t.run(async (ctx) => ({
      users: (await ctx.db.query("users").collect()).length,
      brands: (await ctx.db.query("brands").collect()).length,
      concepts: (await ctx.db.query("concepts").collect()).map((c) => c.status),
      jobs: (await ctx.db.query("renderJobs").collect()).map((j) => [j.status, j.attempts]),
      reqs: (await ctx.db.query("pipelineRequests").collect()).map((r) => r.status),
      templates: (await ctx.db.query("trendTemplates").collect()).length,
    }));

  test("wrong, empty, padded, case-changed or 100k-char tokens are refused and change nothing — signed-in or not", async () => {
    const { t, s, jobId, reqId } = await setup();
    const before = await snapshot(t);
    const signedIn = owner(t);
    for (const token of ["", "wrong", ` ${WT}`, `${WT}​`, WT.toUpperCase(), "x".repeat(100_000)]) {
      for (const [kind, fn, args] of calls(s, jobId, reqId)) {
        for (const caller of [t, signedIn]) {
          const run = kind === "mutation" ? caller.mutation(fn, { token, ...args }) : caller.query(fn, { token, ...args });
          await expect(run).rejects.toThrow(/invalid token/);
        }
      }
    }
    expect(await snapshot(t)).toEqual(before);
  });

  test("with WORKER_TOKEN unset, nothing gets in (not even an empty or 'undefined' token)", async () => {
    const { t, s, jobId, reqId } = await setup();
    delete process.env.WORKER_TOKEN;
    for (const token of ["", "undefined"]) {
      for (const [kind, fn, args] of calls(s, jobId, reqId)) {
        const run = kind === "mutation" ? t.mutation(fn, { token, ...args }) : t.query(fn, { token, ...args });
        await expect(run).rejects.toThrow(/invalid token/);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 2. Worker replays and out-of-order calls (refunds, statuses)
// ─────────────────────────────────────────────────────────────────────────

describe("render queue: replays and out-of-order worker calls", () => {
  test("BREAK: a failJob after completeJob (worker retrying a lost response) refunds a video that was delivered and marks it failed", async () => {
    const t = harness();
    const { s, jobId } = await keptVideo(t, { attempts: 3 }); // third try is the one that works
    const video = await t.run((ctx) => ctx.storage.store(new Blob(["mp4-final"])));
    await t.mutation(api.worker.completeJob, { token: WT, jobId, videoId: video, costCents: 6, workerId: "w1" });
    // worker/main.py calls failJob from the same try/except that wraps completeJob.
    await t.mutation(api.worker.failJob, { token: WT, jobId, error: "ReadTimeout on completeJob response", workerId: "w1" });
    const job = await t.run((ctx) => ctx.db.get("renderJobs", jobId));
    const concept = await t.run((ctx) => ctx.db.get("concepts", s.conceptId));
    const user = await getUser(t, s.userId);
    expect({ job: job!.status, concept: concept!.status, used: user!.videosUsedThisPeriod }).toEqual({ job: "done", concept: "rendered", used: 1 });
  });

  test("BREAK: a preview redraw that fails for good after the pick was kept and rendered clobbers the finished video to 'failed' and wipes its billing record", async () => {
    const t = harness();
    const s = await seed(t); // concept already rendered (final video exists)
    const jobId = await t.run(async (ctx) => {
      await ctx.db.patch("concepts", s.conceptId, { billedFrom: "free" });
      await ctx.db.patch("users", s.userId, { videosUsedThisPeriod: 1 });
      // the redraw queued by editWords before the keep, still running after the final landed
      return await ctx.db.insert("renderJobs", { conceptId: s.conceptId, kind: "preview", status: "claimed", priority: 15, attempts: 3, claimedAt: Date.now(), claimedBy: "w1" });
    });
    await t.mutation(api.worker.failJob, { token: WT, jobId, error: "thumbnail extract failed", workerId: "w1" });
    const c = await t.run((ctx) => ctx.db.get("concepts", s.conceptId));
    expect({ status: c!.status, billedFrom: c!.billedFrom }).toEqual({ status: "rendered", billedFrom: "free" });
  });

  test("BREAK: a final render whose worker dies three times (stale-claim reaper) is marked failed but never refunded", async () => {
    const t = harness();
    const { s, jobId } = await keptVideo(t, { attempts: 3, claimedAt: Date.now() - 10 * 60_000 }); // e.g. OOM-killed on the 1 GB box
    await t.mutation(internal.crons.reapStaleClaims, {});
    const concept = await t.run((ctx) => ctx.db.get("concepts", s.conceptId));
    expect((await t.run((ctx) => ctx.db.get("renderJobs", jobId)))!.status).toBe("failed");
    expect(concept!.status).toBe("failed");
    // failJob gives a failed final back; the reaper path must too.
    expect((await getUser(t, s.userId))!.videosUsedThisPeriod).toBe(0);
  });

  test("BREAK: an 'also in' request that fails after its variant was created refunds the video while the variant still renders (free video)", async () => {
    const t = harness();
    const s = await seed(t); // rendered (kept) concept
    await owner(t).mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "hi" });
    expect((await getUser(t, s.userId))!.videosUsedThisPeriod).toBe(1);
    const req = await t.mutation(api.worker.claimPipelineRequest, { token: WT, workerId: "w1" });
    // generate_variant: createConcepts succeeds, then completePipelineRequest raises → failPipelineRequest
    const [made] = await t.mutation(api.pipeline.createConcepts, {
      token: WT, userId: s.userId, brandId: s.brandId, briefVersion: 1, language: "hi", batchId: "variant-x",
      concepts: [{ templateId: s.templateId, specVersion: 1, slots: { hook: "नमस्ते" }, kind: "final", priority: 20, variantOf: s.conceptId }],
    });
    await t.mutation(api.worker.failPipelineRequest, { token: WT, requestId: req!.requestId, error: "network error on complete", workerId: "w1" });
    const refunded = (await getUser(t, s.userId))!.videosUsedThisPeriod === 0;
    const stillRendering = (await t.run((ctx) => ctx.db.get("renderJobs", made.jobId)))!.status === "pending";
    expect(refunded && stillRendering, "video refunded AND its final render still queued = a free video").toBe(false);
  });

  test("BREAK: a pipeline request whose worker died (every Railway redeploy) is never retried or failed — onboarding stays 'busy' with the form hidden, forever", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) =>
      ctx.db.insert("pipelineRequests", { userId: s.userId, url: "https://example.com/app", status: "analyzing", claimedBy: "dead-worker", claimedAt: Date.now() - 60 * 60_000 }),
    );
    await t.mutation(internal.crons.reapStaleClaims, {}); // the only reaper; it recovers render jobs
    const latest = await owner(t).query(api.onboarding.myLatestRequest, {});
    expect(["claimed", "analyzing", "drafting"]).not.toContain(latest!.status);
  });

  test("guard: completeJob replayed books one post, not two", async () => {
    const t = harness();
    const { s, jobId } = await keptVideo(t, { attempts: 1 });
    const video = await t.run((ctx) => ctx.storage.store(new Blob(["mp4"])));
    quietNetwork();
    await t.mutation(api.worker.completeJob, { token: WT, jobId, videoId: video, costCents: 1, workerId: "w1" });
    await t.mutation(api.worker.completeJob, { token: WT, jobId, videoId: video, costCents: 1, workerId: "w1" });
    await t.finishAllScheduledFunctions(() => {});
    const posts = await t.run((ctx) => ctx.db.query("posts").collect());
    expect(posts.filter((p) => p.conceptId === s.conceptId)).toHaveLength(1);
    expect(posts[0].approvedAt).toBeUndefined(); // auto-booked, never auto-approved
  });

  test("guard: failPipelineRequest replayed refunds once", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { videosUsedThisPeriod: 1 }));
    await owner(t).mutation(api.feed.requestVariant, { conceptId: s.conceptId, language: "es" });
    const req = (await t.run((ctx) => ctx.db.query("pipelineRequests").collect()))[0];
    expect((await getUser(t, s.userId))!.videosUsedThisPeriod).toBe(2);
    await t.mutation(api.worker.claimPipelineRequest, { token: WT, workerId: "w1" });
    await t.mutation(api.worker.failPipelineRequest, { token: WT, requestId: req._id, error: "x", workerId: "w1" });
    await t.mutation(api.worker.failPipelineRequest, { token: WT, requestId: req._id, error: "x", workerId: "w1" });
    expect((await getUser(t, s.userId))!.videosUsedThisPeriod).toBe(1);
  });

  test("guard: a job whose concept vanished is failed at claim, not handed out", async () => {
    const t = harness();
    const { s, jobId } = await keptVideo(t, { status: "pending", attempts: 0 });
    await t.run((ctx) => ctx.db.delete("concepts", s.conceptId));
    expect(await t.mutation(api.worker.claimJob, { token: WT, workerId: "w" })).toBeNull();
    expect((await t.run((ctx) => ctx.db.get("renderJobs", jobId)))!.status).toBe("failed");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 3. Deleted / deleting accounts vs the worker and onboarding
// ─────────────────────────────────────────────────────────────────────────

describe("account deletion vs work still in flight", () => {
  async function deleted() {
    const t = harness();
    const s = await seed(t);
    quietNetwork();
    await owner(t).mutation(api.account.purgeMine, { confirm: "DELETE" });
    await t.finishAllScheduledFunctions(() => {});
    expect(await getUser(t, s.userId)).toBeNull();
    return { t, s };
  }

  test("BREAK: the worker can write a brand (and its screenshots) for an account deleted mid-brief; nothing ever purges it", async () => {
    const { t, s } = await deleted();
    const shot = await t.run((ctx) => ctx.storage.store(new Blob(["png"])));
    await settle(
      t.mutation(api.pipeline.upsertBrand, {
        token: WT, userId: s.userId, url: "https://example.com/app", name: "Demo", oneLiner: "x", audience: [], tone: [],
        niche: "solo-saas", language: "en", screenshotIds: [shot],
      }),
    );
    const orphans = await t.run(async (ctx) => (await ctx.db.query("brands").collect()).filter((b) => b.userId === s.userId));
    expect(orphans).toHaveLength(0);
  });

  test("BREAK: the worker can queue concepts and render jobs for an account that no longer exists", async () => {
    const { t, s } = await deleted();
    await settle(
      t.mutation(api.pipeline.createConcepts, {
        token: WT, userId: s.userId, brandId: s.brandId, briefVersion: 1, language: "en", batchId: "late-batch",
        concepts: [{ templateId: s.templateId, specVersion: 1, slots: { hook: "x" }, kind: "preview", priority: 5 }],
      }),
    );
    const rows = await t.run(async (ctx) => ({
      concepts: (await ctx.db.query("concepts").collect()).filter((c) => c.userId === s.userId).length,
      jobs: (await ctx.db.query("renderJobs").collect()).length,
    }));
    expect(rows).toEqual({ concepts: 0, jobs: 0 });
  });

  test("BREAK: an account being deleted can still queue a new pipeline request (connects are refused in the same state)", async () => {
    const t = harness();
    const s = await seed(t);
    process.env.GOOGLE_CLIENT_ID = "gid";
    await t.run((ctx) => ctx.db.patch("users", s.userId, { deletingAt: Date.now() }));
    await expect(owner(t).mutation(api.oauth.startGoogle, {})).rejects.toThrow(/being deleted/); // the policy
    await expect(owner(t).mutation(api.onboarding.submitUrl, { url: "https://example.com/new" })).rejects.toThrow();
  });

  test("guard: purgeMine needs a signed-in user and the literal DELETE; a replay starts one purge and one Stripe cancel", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { stripeSubscriptionId: "sub_x" }));
    quietNetwork();
    await expect(t.mutation(api.account.purgeMine, { confirm: "DELETE" })).rejects.toThrow(/not signed in/);
    await expect(owner(t).mutation(api.account.purgeMine, { confirm: "delete" as any })).rejects.toThrow();
    await expect(t.withIdentity({ subject: OTHER_CLERK_ID }).mutation(api.account.purgeMine, { confirm: "DELETE" })).rejects.toThrow(/not signed in/);
    expect((await getUser(t, s.userId))!.deletingAt).toBeUndefined();
    await owner(t).mutation(api.account.purgeMine, { confirm: "DELETE" });
    await settle(owner(t).mutation(api.account.purgeMine, { confirm: "DELETE" }));
    await t.finishAllScheduledFunctions(() => {});
    const cancels = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((f) => f.name.includes("cancelSubscriptionNow")),
    );
    expect(cancels).toHaveLength(1);
    const left = await t.run(async (ctx) => ({
      social: (await ctx.db.query("socialAccounts").collect()).length,
      concepts: (await ctx.db.query("concepts").collect()).length,
      user: await ctx.db.get("users", s.userId),
    }));
    expect(left).toEqual({ social: 0, concepts: 0, user: null });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 4. OAuth connect (convex/oauth.ts)
// ─────────────────────────────────────────────────────────────────────────

describe("OAuth connect", () => {
  beforeEach(() => {
    process.env.CLERK_SECRET_KEY = "sk_test_fake";
    process.env.GOOGLE_CLIENT_ID = "gid";
    process.env.GOOGLE_CLIENT_SECRET = "gsecret";
    process.env.TIKTOK_CLIENT_KEY = "ck";
    process.env.TIKTOK_CLIENT_SECRET = "cs";
  });

  /** Clerk says everyone has a passkey; Google/TikTok hand out the VICTIM's tokens. */
  function stubProviders() {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith("https://api.clerk.com/v1/users/")) return Response.json({ two_factor_enabled: false, passkeys: [{ id: "pk" }] });
        if (url.startsWith("https://oauth2.googleapis.com/token")) return Response.json({ access_token: "ya29.victim", refresh_token: "1//victim", expires_in: 3600 });
        if (url.startsWith("https://www.googleapis.com/youtube/v3/channels")) return Response.json({ items: [{ id: "UCvictim", snippet: { title: "Victim Channel" } }] });
        if (url.startsWith("https://open.tiktokapis.com/v2/oauth/token/")) return Response.json({ access_token: "act.victim", refresh_token: "rft.victim", expires_in: 86400, open_id: "o1" });
        return Response.json({});
      }),
    );
    return calls;
  }
  const exchanges = (calls: string[]) => calls.filter((u) => u.includes("/token")).length;

  test("BREAK: the callback isn't bound to the session that started the connect — a victim who opens the attacker's consent link lands their channel's tokens on the attacker's account", async () => {
    const t = harness();
    await seed(t); // attacker = CLERK_ID (has a passkey, so the MFA gate passes)
    await addUser(t, OTHER_CLERK_ID, "victim@example.com");
    stubProviders();
    const attacker = owner(t);
    const stateOf = async () => new URL((await attacker.mutation(api.oauth.startGoogle, {})).url).searchParams.get("state")!;
    // The victim's browser completes the redirect with the attacker's state…
    const asVictim = await t.withIdentity({ subject: OTHER_CLERK_ID }).action(api.oauth.exchangeGoogle, { code: "victim-code", state: await stateOf() });
    // …and the real callback route (app/api/oauth/google/callback) forwards with no identity at all.
    const anonymous = await t.action(api.oauth.exchangeGoogle, { code: "victim-code-2", state: await stateOf() });
    const leaked = await t.run(async (ctx) => (await ctx.db.query("socialAccounts").collect()).filter((a) => a.accessToken === "ya29.victim"));
    expect({ asVictim: asVictim.ok, anonymous: anonymous.ok, leakedToAttacker: leaked.length }).toEqual({ asVictim: false, anonymous: false, leakedToAttacker: 0 });
  });

  test("BREAK: exchangeTikTok accepts a state minted for Google (exchangeGoogle checks the provider; TikTok doesn't)", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.insert("oauthStates", { userId: s.userId, provider: "google", state: "google-state", used: false }));
    stubProviders();
    const res = await t.action(api.oauth.exchangeTikTok, { code: "c", state: "google-state" });
    expect(res.ok).toBe(false);
  });

  test("guard: unknown, empty, 100k-char and replayed states never reach the token endpoint", async () => {
    const t = harness();
    await seed(t);
    const calls = stubProviders();
    for (const state of ["", "nope", "x".repeat(100_000), "‮​"]) {
      expect(await t.action(api.oauth.exchangeGoogle, { code: "c", state })).toEqual({ ok: false, error: "invalid or expired state" });
      expect(await t.action(api.oauth.exchangeTikTok, { code: "c", state })).toEqual({ ok: false, error: "invalid or expired state" });
    }
    expect(exchanges(calls)).toBe(0);
    const state = new URL((await owner(t).mutation(api.oauth.startGoogle, {})).url).searchParams.get("state")!;
    expect((await owner(t).action(api.oauth.exchangeGoogle, { code: "c", state })).ok).toBe(true);
    expect(await owner(t).action(api.oauth.exchangeGoogle, { code: "c", state })).toEqual({ ok: false, error: "invalid or expired state" });
    expect(exchanges(calls)).toBe(1);
  });

  test("guard: start needs a signed-in user; disconnect is owner-only; no public read returns a token", async () => {
    const t = harness();
    const s = await seed(t);
    await addUser(t, OTHER_CLERK_ID, "other@example.com");
    quietNetwork();
    await expect(t.mutation(api.oauth.startGoogle, {})).rejects.toThrow(/not signed in/);
    await expect(t.mutation(api.oauth.startTikTok, {})).rejects.toThrow(/not signed in/);
    await expect(t.withIdentity({ subject: "user_no_row" }).mutation(api.oauth.startGoogle, {})).rejects.toThrow(/not signed in/);
    await expect(t.mutation(api.oauth.disconnect, { accountId: s.youtube })).rejects.toThrow(/not your account/);
    await expect(t.withIdentity({ subject: OTHER_CLERK_ID }).mutation(api.oauth.disconnect, { accountId: s.youtube })).rejects.toThrow(/not your account/);
    expect((await t.run((ctx) => ctx.db.get("socialAccounts", s.youtube)))!.accessToken).toBe("ya29.secret");
    expect(await t.withIdentity({ subject: OTHER_CLERK_ID }).query(api.oauth.myAccounts, {})).toEqual([]);
    expect(JSON.stringify(await owner(t).query(api.oauth.myAccounts, {}))).not.toMatch(/secret/);
    await owner(t).mutation(api.oauth.disconnect, { accountId: s.youtube });
    await owner(t).mutation(api.oauth.disconnect, { accountId: s.youtube }); // replay: harmless
    expect(await t.run((ctx) => ctx.db.get("socialAccounts", s.youtube))).toMatchObject({ accessToken: "", refreshToken: "", status: "revoked" });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 5. Billing (convex/billing.ts + the Stripe webhook in convex/http.ts)
// ─────────────────────────────────────────────────────────────────────────

describe("billing", () => {
  const SECRET = "whsec_abuse";
  beforeEach(() => {
    process.env.STRIPE_WEBHOOK_SECRET = SECRET;
    process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  });

  async function webhook(t: T, event: object, secret = SECRET) {
    const body = JSON.stringify(event);
    const sig = await signForTest(body, secret, Math.floor(Date.now() / 1000));
    return await t.fetch("/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": sig } });
  }
  const subEvent = (id: string, type: string, userId: Id<"users">, status: string, created: number) => ({
    id, type, created,
    data: { object: { id: "sub_1", customer: "cus_sub", status, metadata: { userId }, items: { data: [{ price: { lookup_key: "solo_monthly" } }] } } },
  });

  test("BREAK: a delayed 'subscription.updated: active' delivered after 'subscription.deleted' brings a cancelled plan back with a fresh month", async () => {
    const t = harness();
    const s = await seed(t);
    const t0 = Math.floor(Date.now() / 1000) - 3600;
    await webhook(t, subEvent("evt_1", "customer.subscription.created", s.userId, "active", t0));
    await t.run((ctx) => ctx.db.patch("users", s.userId, { videosUsedThisPeriod: 20 })); // month used up
    await webhook(t, subEvent("evt_3", "customer.subscription.deleted", s.userId, "canceled", t0 + 120));
    expect((await getUser(t, s.userId))!.plan).toBe("canceled");
    // Stripe doesn't guarantee order: an older update (e.g. a retried delivery) arrives last.
    await webhook(t, subEvent("evt_2", "customer.subscription.updated", s.userId, "active", t0 + 60));
    const u = (await getUser(t, s.userId))!;
    expect({ plan: u.plan, remaining: (await owner(t).query(api.billing.myBilling, {}))!.remaining }).toEqual({ plan: "canceled", remaining: 0 });
  });

  test("BREAK: pausePlan accepts days = NaN and writes NaN into a Founding member's access end (plan silently lapses)", async () => {
    const t = harness();
    const s = await seed(t);
    const ends = Date.now() + 900 * DAY;
    await t.run((ctx) => ctx.db.patch("users", s.userId, { plan: "active", tier: "solo", term: "threeYear", accessEndsAt: ends, periodAnchorAt: Date.now(), periodStartsAt: Date.now(), foundingNumber: 1 }));
    quietNetwork();
    const outcome = await settle(owner(t).action(api.billing.pausePlan, { days: NaN }));
    const u = (await getUser(t, s.userId))!;
    expect({ refused: /pause_days/.test(outcome), accessEndsAt: u.accessEndsAt }).toEqual({ refused: true, accessEndsAt: ends });
  });

  test("guard: pausePlan refuses 0, 4, negative and huge day counts, and a second pause while paused", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { plan: "active", tier: "solo", term: "threeYear", accessEndsAt: Date.now() + 900 * DAY, foundingNumber: 1 }));
    quietNetwork();
    for (const days of [0, 4, -1, 1e308, -Infinity, Infinity]) {
      await expect(owner(t).action(api.billing.pausePlan, { days })).rejects.toThrow(/pause_days/);
    }
    await owner(t).action(api.billing.pausePlan, { days: 3 });
    await expect(owner(t).action(api.billing.pausePlan, { days: 1 })).rejects.toThrow(/already_paused/);
  });

  test("guard: signed-out callers get nothing; junk lookup keys never reach Stripe", async () => {
    const t = harness();
    await seed(t);
    const fetchMock = vi.fn(async () => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    await expect(t.action(api.billing.startCheckout, { lookupKey: "solo_monthly" })).rejects.toThrow(/not signed in/);
    await expect(t.action(api.billing.openPortal, {})).rejects.toThrow(/not signed in/);
    await expect(t.action(api.billing.pausePlan, { days: 1 })).rejects.toThrow(/not signed in/);
    await expect(t.mutation(api.billing.resumePlan, {})).rejects.toThrow(/not signed in/);
    expect(await t.query(api.billing.myBilling, {})).toBeNull();
    for (const lookupKey of ["", "x".repeat(100_000), "topup_10​", "SOLO_MONTHLY", "solo_founding_3y ", "../prices", "topup_1000"]) {
      await expect(owner(t).action(api.billing.startCheckout, { lookupKey })).rejects.toThrow(/PLAN\|unknown/);
    }
    // Free users: no top-up; nobody without a customer gets a portal.
    await expect(owner(t).action(api.billing.startCheckout, { lookupKey: "topup_10" })).rejects.toThrow(/topup_needs_plan/);
    await expect(owner(t).action(api.billing.openPortal, {})).rejects.toThrow(/no_customer/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("guard: webhook with no secret configured, no header, or a different secret changes nothing", async () => {
    const t = harness();
    const s = await seed(t);
    const topup = { id: "evt_t", type: "checkout.session.completed", data: { object: { mode: "payment", payment_status: "paid", customer: "cus_1", metadata: { userId: s.userId, lookupKey: "topup_10" } } } };
    expect((await t.fetch("/stripe/webhook", { method: "POST", body: JSON.stringify(topup) })).status).toBe(400);
    expect((await webhook(t, topup, "whsec_attacker")).status).toBe(400);
    delete process.env.STRIPE_WEBHOOK_SECRET;
    expect((await webhook(t, topup, SECRET)).status).toBe(400);
    expect((await getUser(t, s.userId))!.topupVideos).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 6. Operator functions (convex/admin.ts, convex/guests.ts)
// ─────────────────────────────────────────────────────────────────────────

describe("operator functions", () => {
  test("guard: signed-out, row-less and normal accounts are not operators", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { guestExpiresAt: Date.now() + DAY }));
    for (const caller of [t, t.withIdentity({ subject: "user_no_row" }), owner(t)]) {
      expect(await caller.query(api.admin.amIAdmin, {})).toBe(false);
      expect(await caller.query(api.admin.operatorView, {})).toBeNull();
      expect(await caller.query(api.guests.summary, { now: Date.now() })).toBeNull();
      await expect(caller.mutation(api.guests.reserve, { email: "x@example.com" })).rejects.toThrow(/not_allowed/);
      await expect(caller.mutation(api.guests.release, { email: "x@example.com" })).rejects.toThrow(/not_allowed/);
      await expect(caller.mutation(api.guests.extend, { email: "owner@example.com", days: 14 })).rejects.toThrow(/not_allowed/);
    }
    expect(await t.run((ctx) => ctx.db.query("pendingGrants").collect())).toHaveLength(0);
  });

  test("BREAK: guests.extend accepts days = NaN, writing NaN into the guest's end date (the 1-14 cap meant to stop a guest becoming permanent)", async () => {
    const t = harness();
    const op = await operator(t);
    const s = await seed(t);
    const end = Date.now() + 5 * DAY;
    await t.run((ctx) => ctx.db.patch("users", s.userId, { guestExpiresAt: end }));
    const outcome = await settle(op.mutation(api.guests.extend, { email: "owner@example.com", days: NaN }));
    expect({ refused: /bad_days/.test(outcome), guestExpiresAt: (await getUser(t, s.userId))!.guestExpiresAt }).toEqual({ refused: true, guestExpiresAt: end });
  });

  test("BREAK: guests.reserve only checks the first 1,000 users, so an existing account past that is invited as a guest", async () => {
    const t = harness();
    const op = await operator(t);
    await t.run(async (ctx) => {
      for (let i = 0; i < 1000; i++) {
        await ctx.db.insert("users", { clerkId: `filler_${i}`, email: `filler${i}@example.com`, plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
      }
    });
    await addUser(t, "user_late", "late@example.com");
    await expect(op.mutation(api.guests.reserve, { email: "late@example.com" })).rejects.toThrow(/has_account/);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 7. Email unsubscribe (convex/email.ts)
// ─────────────────────────────────────────────────────────────────────────

describe("email unsubscribe", () => {
  test("guard: junk tokens change nothing; a replay is harmless", async () => {
    const t = harness();
    const s = await seed(t);
    const token = await t.mutation(internal.email.ensureToken, { userId: s.userId });
    for (const bad of ["", "short", "x".repeat(100_000), `${token}​`, token!.toUpperCase(), token!.slice(0, 31)]) {
      expect(await t.mutation(api.email.unsubscribe, { token: bad })).toBe(false);
    }
    expect((await getUser(t, s.userId))!.emailOptOut).toBeUndefined();
    expect(await t.mutation(api.email.unsubscribe, { token: token! })).toBe(true);
    expect(await t.mutation(api.email.unsubscribe, { token: token! })).toBe(true);
    expect((await getUser(t, s.userId))!.emailOptOut).toBe(true);
  });

  test("BREAK: the unsubscribe link stops working for every user after the first 1,000 (full scan capped at 1,000, no index)", async () => {
    const t = harness();
    await t.run(async (ctx) => {
      for (let i = 0; i < 1000; i++) {
        await ctx.db.insert("users", { clerkId: `filler_${i}`, email: `filler${i}@example.com`, plan: "free", credits: 0, videosUsedThisPeriod: 0, timezone: "UTC" });
      }
    });
    const late = await addUser(t, "user_late", "late@example.com", { emailToken: "0123456789abcdef0123456789abcdef" });
    const ok = await t.mutation(api.email.unsubscribe, { token: "0123456789abcdef0123456789abcdef" });
    expect({ ok, optedOut: (await getUser(t, late))!.emailOptOut }).toEqual({ ok: true, optedOut: true });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 8. Feedback (convex/feedback.ts)
// ─────────────────────────────────────────────────────────────────────────

describe("feedback", () => {
  test("guard: signed-out refused; a normal user is capped at 20 a day; long and odd text is clipped, not rejected", async () => {
    const t = harness();
    await seed(t);
    await expect(t.mutation(api.feedback.submit, { message: "hello there", page: "/picks" })).rejects.toThrow(/signed_out/);
    const me = owner(t);
    await me.mutation(api.feedback.submit, { message: `‮RTL​ ${"x".repeat(100_000)}`, page: "/".repeat(100_000) });
    for (let i = 1; i < 20; i++) await me.mutation(api.feedback.submit, { message: `report ${i}`, page: "/picks" });
    await expect(me.mutation(api.feedback.submit, { message: "report 21", page: "/picks" })).rejects.toThrow(/too_many/);
    const first = (await t.run((ctx) => ctx.db.query("feedback").collect()))[0];
    expect([first.message.length, first.page.length]).toEqual([4000, 120]);
  });

  test("BREAK: a signed-in identity with no users row skips the 20-a-day cap entirely (unlimited rows and alert emails)", async () => {
    const t = harness();
    const ghost = t.withIdentity({ subject: "user_never_called_ensureCurrent", email: "ghost@example.com" });
    const outcomes: string[] = [];
    for (let i = 0; i < 25; i++) outcomes.push(await settle(ghost.mutation(api.feedback.submit, { message: `spam ${i}`, page: "/" })));
    expect(outcomes.filter((o) => o === "ok").length).toBeLessThanOrEqual(20);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// 9. Onboarding (convex/onboarding.ts)
// ─────────────────────────────────────────────────────────────────────────

describe("onboarding", () => {
  test("guard: signed-out refused; non-web schemes refused; another user's request is never shown", async () => {
    const t = harness();
    await seed(t);
    await addUser(t, OTHER_CLERK_ID, "other@example.com");
    await expect(t.mutation(api.onboarding.submitUrl, { url: "example.com" })).rejects.toThrow(/not signed in/);
    for (const url of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "ftp://example.com", "", "http://", "‮​"]) {
      await expect(owner(t).mutation(api.onboarding.submitUrl, { url })).rejects.toThrow();
    }
    await owner(t).mutation(api.onboarding.submitUrl, { url: "example.com" });
    expect(await t.withIdentity({ subject: OTHER_CLERK_ID }).query(api.onboarding.myLatestRequest, {})).toBeNull();
    expect(await t.query(api.onboarding.myLatestRequest, {})).toBeNull();
  });

  test("BREAK: loopback, private and cloud-metadata addresses are accepted for the worker to fetch and screenshot (SSRF)", async () => {
    const t = harness();
    await seed(t);
    const internalUrls = [
      "http://127.0.0.1:8080/admin", "http://localhost/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.5/",
      "http://192.168.1.1/", "http://[::1]/", "http://0.0.0.0/", "http://metadata.google.internal/",
    ];
    const accepted: string[] = [];
    for (const url of internalUrls) if ((await settle(owner(t).mutation(api.onboarding.submitUrl, { url }))) === "ok") accepted.push(url);
    expect(accepted).toEqual([]);
  });

  test("BREAK: one account can queue unlimited pipeline requests at once (each = an Opus brief + slot-fill + 10 previews; the shared queue is FIFO)", async () => {
    const t = harness();
    const s = await seed(t);
    for (let i = 0; i < 50; i++) await settle(owner(t).mutation(api.onboarding.submitUrl, { url: `https://example.com/?v=${i}` }));
    const inFlight = await t.run(async (ctx) => (await ctx.db.query("pipelineRequests").collect()).filter((r) => r.userId === s.userId && r.status === "pending"));
    expect(inFlight.length).toBeLessThanOrEqual(1); // the onboarding form itself hides while one is busy
  });
});
