import { v } from "convex/values";
import { chargeVideo, refundVideo } from "./allowance";
import { internal } from "./_generated/api";
import { mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { env } from "./_generated/server";

// The render worker's API (Friday Internals contract 1: the queue lives in the
// DB; the Python worker long-polls it). These are public functions because the
// worker is an external client — every call is guarded by WORKER_TOKEN.

function requireWorker(token: string) {
  const expected = env.WORKER_TOKEN;
  if (!expected || token !== expected) {
    throw new Error("worker: invalid token");
  }
}

const MAX_ATTEMPTS = 3;

/** A call from a worker that doesn't hold this job or request: it was reaped
 *  (back in the queue, or handed to another worker, e.g. across a Railway
 *  redeploy) or it never claimed it. Every worker call carries its id
 *  (required since 10 Dec 2026); see docs/railway-worker.md. */
function notHolder(claimedBy: string | undefined, workerId: string): boolean {
  return claimedBy !== workerId;
}

/** Claim the highest-priority pending job. Atomic: read + mark in one mutation. */
export const claimJob = mutation({
  args: { token: v.string(), workerId: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const job = await ctx.db
      .query("renderJobs")
      .withIndex("by_status_and_priority", (q) => q.eq("status", "pending"))
      .order("desc") // highest priority first
      .first();
    if (!job) return null;

    await ctx.db.patch("renderJobs", job._id, {
      status: "claimed",
      claimedBy: args.workerId,
      claimedAt: Date.now(),
      attempts: job.attempts + 1,
    });

    const concept = await ctx.db.get("concepts", job.conceptId);
    if (!concept) {
      await ctx.db.patch("renderJobs", job._id, { status: "failed", error: "concept missing" });
      return null;
    }
    const template = await ctx.db.get("trendTemplates", concept.templateId);
    const brand = await ctx.db.get("brands", concept.brandId);

    return {
      jobId: job._id,
      kind: job.kind,
      concept: {
        id: concept._id,
        language: concept.language,
        slots: concept.slots,
        specVersion: concept.specVersion,
      },
      template: template ? { slug: template.slug, format: template.format, structure: template.structure } : null,
      brand: brand
        ? {
            name: brand.name,
            url: brand.url,
            niche: brand.niche,
            language: brand.language,
            screenshotIds: brand.screenshotIds,
            pageShotIds: brand.pageShotIds ?? [],
            presenterImageId: brand.presenterImageId ?? null,
            voice: brand.voice ?? "female",
          }
        : null,
    };
  },
});

/** Keep-alive; the stale-claim reaper (cron, M1.5) uses claimedAt. */
export const heartbeat = mutation({
  args: { token: v.string(), jobId: v.id("renderJobs"), workerId: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const job = await ctx.db.get("renderJobs", args.jobId);
    // From a worker that no longer holds it, or after the job finished (or was
    // reaped): never flip it back to running, or the reaper would hand it out again.
    if (!job || notHolder(job.claimedBy, args.workerId)) return null;
    if (job.status !== "claimed" && job.status !== "running") return null;
    await ctx.db.patch("renderJobs", args.jobId, { status: "running", claimedAt: Date.now() });
    return null;
  },
});

/** Mint a storage upload URL for the rendered artifact. */
export const uploadUrl = mutation({
  args: { token: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    return await ctx.storage.generateUploadUrl();
  },
});

export const completeJob = mutation({
  args: {
    token: v.string(),
    workerId: v.string(),
    jobId: v.id("renderJobs"),
    videoId: v.optional(v.id("_storage")),
    previewThumbId: v.optional(v.id("_storage")),
    costCents: v.number(),
  },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const job = await ctx.db.get("renderJobs", args.jobId);
    if (!job) throw new Error("job missing");
    // Given up on already (failJob or the stale-claim reaper refunded it), or
    // handed to another worker since: a late success from this one doesn't
    // count. Its uploads would be orphans, so they go.
    // A repeat of a call that already succeeded (its response was lost): the
    // files it names ARE the delivered video, so nothing is touched.
    if (job.status === "done") return null;
    if (job.status === "failed" || notHolder(job.claimedBy, args.workerId)) {
      const concept = await ctx.db.get("concepts", job.conceptId);
      for (const sid of [args.videoId, args.previewThumbId]) {
        if (sid && sid !== concept?.videoId && sid !== concept?.previewThumbId) await ctx.storage.delete(sid);
      }
      return null;
    }

    await ctx.db.patch("renderJobs", args.jobId, { status: "done", error: undefined });

    const concept = await ctx.db.get("concepts", job.conceptId);
    if (concept) {
      // First previews of a batch are the moment the product becomes real: tell them.
      if (job.kind === "preview") {
        const batch = await ctx.db
          .query("concepts")
          .withIndex("by_userId_and_status", (q) => q.eq("userId", concept.userId))
          .take(500);
        const mine = batch.filter((c) => c.batchId === concept.batchId);
        const ready = mine.filter((c) => c.status === "preview_ready").length + 1;
        if (ready >= 3) {
          const reqs = await ctx.db
            .query("pipelineRequests")
            .withIndex("by_userId", (q) => q.eq("userId", concept.userId))
            .take(50);
          const req = reqs.find((r) => r.batchId === concept.batchId && !r.previewsEmailedAt);
          if (req) await ctx.scheduler.runAfter(0, internal.email.previewsReady, { requestId: req._id, ready });
        }
      }
      // A preview re-rendered after an edit can finish after the user already
      // kept the pick: it refreshes the thumbnail but never moves the status back.
      const previewOnly = job.kind === "preview" && !["draft", "preview_ready"].includes(concept.status);
      await ctx.db.patch("concepts", job.conceptId, {
        ...(previewOnly ? {} : { status: job.kind === "final" ? ("rendered" as const) : ("preview_ready" as const) }),
        ...(args.videoId ? { videoId: args.videoId } : {}),
        ...(args.previewThumbId ? { previewThumbId: args.previewThumbId } : {}),
        costCents: concept.costCents + args.costCents,
      });
      // "Keep it and it's on your calendar": the kept video books its own slot.
      if (job.kind === "final") {
        await ctx.scheduler.runAfter(0, internal.publishing.autoSchedule, { conceptId: job.conceptId });
      }
    }
    return null;
  },
});

/** A render that won't be retried any more (failJob after the last attempt, or
 *  the stale-claim reaper). A final gives the video back to the allowance and
 *  tells the founder; a preview redraw only ever fails a pick not yet kept: a
 *  kept or rendered video, and its billing, are left alone. */
export async function giveUpJob(ctx: MutationCtx, job: Doc<"renderJobs">, error: string) {
  await ctx.db.patch("renderJobs", job._id, { status: "failed", error });
  const concept = await ctx.db.get("concepts", job.conceptId);
  if (!concept) return;
  if (job.kind === "final") {
    await ctx.db.patch("concepts", job.conceptId, { status: "failed", billedFrom: undefined, billedPeriodStartsAt: undefined });
    // A video that never rendered doesn't count against the allowance.
    await refundVideo(ctx, concept.userId, concept.billedFrom, concept.billedPeriodStartsAt);
    const slots = (concept.slots ?? {}) as Record<string, string>;
    await ctx.scheduler.runAfter(0, internal.email.renderFailed, {
      userId: concept.userId,
      hook: (slots.hook ?? slots.hook_text ?? slots.hook_overlay ?? "").slice(0, 80),
    });
  } else if (concept.status === "draft" || concept.status === "preview_ready") {
    await ctx.db.patch("concepts", job.conceptId, { status: "failed" });
  }
  await ctx.scheduler.runAfter(0, internal.alerts.raise, {
    kind: "render_failed",
    message: `${job.kind} render gave up after ${job.attempts} attempts: ${error}`.slice(0, 900),
    userId: concept.userId,
    refId: job.conceptId,
  });
}

export const failJob = mutation({
  args: { token: v.string(), jobId: v.id("renderJobs"), error: v.string(), workerId: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const job = await ctx.db.get("renderJobs", args.jobId);
    if (!job) throw new Error("job missing");

    // A retry of a call whose response was lost: the job already finished
    // (done: the video was delivered) or was already given up on. Never refund
    // or fail it twice.
    if (job.status === "done" || job.status === "failed" || notHolder(job.claimedBy, args.workerId)) return null;

    if (job.attempts >= MAX_ATTEMPTS) {
      await giveUpJob(ctx, job, args.error);
    } else {
      // back to the queue for another worker/attempt
      await ctx.db.patch("renderJobs", args.jobId, {
        status: "pending",
        error: args.error,
        claimedBy: undefined,
        claimedAt: undefined,
      });
    }
    return null;
  },
});

// ── pipeline requests (M2 onboarding → worker) ─────────────────────────────

export const claimPipelineRequest = mutation({
  args: { token: v.string(), workerId: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const req = await ctx.db
      .query("pipelineRequests")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .first();
    if (!req) return null;
    await ctx.db.patch("pipelineRequests", req._id, {
      status: "claimed",
      claimedBy: args.workerId,
      claimedAt: Date.now(),
    });
    return {
      requestId: req._id,
      userId: req.userId,
      url: req.url,
      kind: req.kind ?? "generate",
      conceptId: req.conceptId ?? null,
      language: req.language ?? null,
      languageStyle: req.languageStyle ?? null,
      idea: req.idea ?? null,
    };
  },
});

export const updatePipelineRequest = mutation({
  args: {
    token: v.string(),
    requestId: v.id("pipelineRequests"),
    status: v.union(v.literal("analyzing"), v.literal("drafting")),
    brandId: v.optional(v.id("brands")),
    workerId: v.string(),
  },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const req = await ctx.db.get("pipelineRequests", args.requestId);
    // Never revive a request that was finished or given up on (the reaper
    // failed it and refunded it), nor one another worker now holds.
    if (!req || req.status === "done" || req.status === "failed" || notHolder(req.claimedBy, args.workerId)) return null;
    await ctx.db.patch("pipelineRequests", args.requestId, {
      status: args.status,
      // Each stage is a sign of life: the stale-request reaper counts from here.
      claimedAt: Date.now(),
      ...(args.brandId ? { brandId: args.brandId } : {}),
    });
    return null;
  },
});

export const completePipelineRequest = mutation({
  args: {
    token: v.string(),
    requestId: v.id("pipelineRequests"),
    brandId: v.id("brands"),
    // Absent for an idea request: it writes pitches, not videos.
    batchId: v.optional(v.string()),
    workerId: v.string(),
  },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const req = await ctx.db.get("pipelineRequests", args.requestId);
    if (!req || req.status === "done" || notHolder(req.claimedBy, args.workerId)) return null;
    if (req.status === "failed") {
      // The reaper gave up on it (and refunded it) but this worker finished
      // after all: the picks exist, so the request is done. An "also in" video
      // was refunded, so it is charged again; with nothing left, it stays free
      // and the operator hears about it.
      await ctx.db.patch("pipelineRequests", args.requestId, { status: "done", brandId: args.brandId, batchId: args.batchId, error: undefined });
      if (req.kind === "variant") {
        const rows = await ctx.db
          .query("concepts")
          .withIndex("by_userId_and_status", (q) => q.eq("userId", req.userId))
          .take(500);
        const made = rows.find((c) => c.batchId === args.batchId && c.variantOf && !c.billedFrom);
        if (made) {
          try {
            const billed = await chargeVideo(ctx, req.userId);
            await ctx.db.patch("concepts", made._id, { billedFrom: billed.from, billedPeriodStartsAt: billed.periodStart ?? undefined });
          } catch {
            await ctx.scheduler.runAfter(0, internal.alerts.raise, {
              kind: "late_variant_free",
              message: `An "also in" video finished after its request was reaped and refunded; no allowance left to charge, so it rendered free.`,
              userId: req.userId,
              refId: req._id,
            });
          }
        }
      }
      return null;
    }
    await ctx.db.patch("pipelineRequests", args.requestId, {
      status: "done",
      brandId: args.brandId,
      batchId: args.batchId,
    });
    // An "also in" variant was charged at request time; the charge now lives on
    // the concept it produced, so a failed final render can give it back.
    if (req?.kind === "variant" && req.billedFrom) {
      const rows = await ctx.db
        .query("concepts")
        .withIndex("by_userId_and_status", (q) => q.eq("userId", req.userId))
        .take(500);
      const made = rows.find((c) => c.batchId === args.batchId && c.variantOf);
      if (made) {
        await ctx.db.patch("concepts", made._id, { billedFrom: req.billedFrom, billedPeriodStartsAt: req.billedPeriodStartsAt });
        await ctx.db.patch("pipelineRequests", args.requestId, { billedFrom: undefined, billedPeriodStartsAt: undefined });
      }
    }
    return null;
  },
});

/** A request the worker couldn't finish (failPipelineRequest, or the reaper
 *  when the worker died). Once only: a finished or failed request is left
 *  alone. An "also in" video that was already created keeps its charge and
 *  carries on rendering (the request counts as done); otherwise the video is
 *  given back. */
export async function failRequest(ctx: MutationCtx, req: Doc<"pipelineRequests">, error: string) {
  if (req.status === "done" || req.status === "failed") return;
  if (req.kind === "variant" && req.billedFrom && req.conceptId) {
    const rows = await ctx.db
      .query("concepts")
      .withIndex("by_userId_and_status", (q) => q.eq("userId", req.userId))
      .take(500);
    const made = rows.find(
      (c) => c.variantOf === req.conceptId && c.language === req.language && !c.billedFrom && c._creationTime >= req._creationTime && c.status !== "failed",
    );
    if (made) {
      await ctx.db.patch("concepts", made._id, { billedFrom: req.billedFrom, billedPeriodStartsAt: req.billedPeriodStartsAt });
      await ctx.db.patch("pipelineRequests", req._id, {
        status: "done",
        batchId: made.batchId,
        error,
        billedFrom: undefined,
        billedPeriodStartsAt: undefined,
      });
      return;
    }
  }
  await ctx.db.patch("pipelineRequests", req._id, { status: "failed", error, billedFrom: undefined, billedPeriodStartsAt: undefined });
  await refundVideo(ctx, req.userId, req.billedFrom, req.billedPeriodStartsAt);
  await ctx.scheduler.runAfter(0, internal.alerts.raise, {
    kind: "brief_failed",
    message: `${req.kind ?? "generate"} request failed for ${req.url}: ${error}`.slice(0, 900),
    userId: req.userId,
    refId: req._id,
  });
}

export const failPipelineRequest = mutation({
  args: { token: v.string(), requestId: v.id("pipelineRequests"), error: v.string(), workerId: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const req = await ctx.db.get("pipelineRequests", args.requestId);
    if (req && !notHolder(req.claimedBy, args.workerId)) await failRequest(ctx, req, args.error);
    return null;
  },
});
