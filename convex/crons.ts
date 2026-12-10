import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { failRequest, giveUpJob } from "./worker";

const STALE_MS = 5 * 60 * 1000;
/** A brief + slot-fill takes a couple of minutes and each stage refreshes
 *  claimedAt; a request silent this long lost its worker (a Railway redeploy). */
const STALE_REQUEST_MS = 15 * 60 * 1000;

/** Stale-claim reaper: a worker that died mid-render leaves claimed/running
 *  jobs behind; put them back in the queue (failJob's attempt cap still applies,
 *  and giving up refunds the video exactly as failJob does). A pipeline request
 *  whose worker died is failed (and refunded), so onboarding shows the form
 *  again instead of "busy" forever. */
export const reapStaleClaims = internalMutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const cutoff = Date.now() - STALE_MS;
    for (const status of ["claimed", "running"] as const) {
      const rows = await ctx.db
        .query("renderJobs")
        .withIndex("by_status_and_priority", (q) => q.eq("status", status))
        .take(50);
      for (const job of rows) {
        if ((job.claimedAt ?? 0) < cutoff) {
          if (job.attempts >= 3) {
            await giveUpJob(ctx, job, "stale claim; attempts exhausted");
          } else {
            await ctx.db.patch("renderJobs", job._id, {
              status: "pending",
              claimedBy: undefined,
              claimedAt: undefined,
              error: "reaped stale claim",
            });
          }
        }
      }
    }
    const requestCutoff = Date.now() - STALE_REQUEST_MS;
    for (const status of ["claimed", "analyzing", "drafting"] as const) {
      const rows = await ctx.db
        .query("pipelineRequests")
        .withIndex("by_status", (q) => q.eq("status", status))
        .take(50);
      for (const req of rows) {
        if ((req.claimedAt ?? req._creationTime) < requestCutoff) {
          await failRequest(ctx, req, "Friday stopped partway through. Please try again.");
        }
      }
    }
    return null;
  },
});

/** A connect state is single-use and good for 15 minutes; nothing reads it
 *  after a day. Delete old ones in batches (used or not). */
export const sweepOAuthStates = internalMutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const old = await ctx.db
      .query("oauthStates")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - 24 * 60 * 60 * 1000))
      .take(500);
    for (const row of old) await ctx.db.delete("oauthStates", row._id);
    if (old.length === 500) await ctx.scheduler.runAfter(0, internal.crons.sweepOAuthStates, {});
    return null;
  },
});

/** Addresses held after an account was deleted are free again after 90 days. */
export const releaseHeldHandles = internalMutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const due = await ctx.db
      .query("retiredHandles")
      .withIndex("by_releaseAt", (q) => q.gt("releaseAt", 0).lt("releaseAt", Date.now()))
      .take(500);
    for (const row of due) await ctx.db.delete("retiredHandles", row._id);
    if (due.length === 500) await ctx.scheduler.runAfter(0, internal.crons.releaseHeldHandles, {});
    return null;
  },
});

/** Free-video fingerprints of deleted accounts go after 12 months. */
export const forgetFreeUse = internalMutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const due = await ctx.db
      .query("freeUsage")
      .withIndex("by_expiresAt", (q) => q.lt("expiresAt", Date.now()))
      .take(500);
    for (const row of due) await ctx.db.delete("freeUsage", row._id);
    if (due.length === 500) await ctx.scheduler.runAfter(0, internal.crons.forgetFreeUse, {});
    return null;
  },
});

const crons = cronJobs();
crons.interval("reap stale render claims", { minutes: 2 }, internal.crons.reapStaleClaims, {});
crons.interval("delete expired guest accounts", { minutes: 15 }, internal.guests.expireDue, {});
crons.interval("publish due publications", { minutes: 1 }, internal.publishing.publishDue, {});
// Declared to Google: view counts refreshed at most once per day. 06:15 UTC is a
// quiet hour for both India and the Americas and well clear of the PT quota reset.
crons.cron("refresh youtube stats", "15 6 * * *", internal.stats.refreshAll, {});
crons.cron("delete old connect states", "40 4 * * *", internal.crons.sweepOAuthStates, {});
crons.cron("release held link-page addresses", "45 4 * * *", internal.crons.releaseHeldHandles, {});
crons.cron("forget old free-video fingerprints", "50 4 * * *", internal.crons.forgetFreeUse, {});
// Monday 08:10 UTC: last week's clicks and views, for anyone who posted.
crons.cron("weekly digest", "10 8 * * 1", internal.email.weeklyDigest, {});

export default crons;
