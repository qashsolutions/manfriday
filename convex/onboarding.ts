import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { SIGNED_OUT, currentUserId } from "./users";
import { publicUrlProblem } from "../lib/public-url";

/** A request is in flight from "pending" until "done" or "failed". */
const ACTIVE = ["pending", "claimed", "analyzing", "drafting"];

/** "Friday's first day" — submit a product URL; the worker does the rest. */
export const submitUrl = mutation({
  args: { url: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    const me = await ctx.db.get("users", userId);
    if (!me || me.deletingAt) throw new Error("this account is being deleted");
    const raw = args.url.trim().slice(0, 2000);
    const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    const problem = publicUrlProblem(candidate);
    if (problem) throw new Error(problem);
    const url = new URL(candidate).toString();
    // One at a time: each request is an Opus brief, a slot-fill and ten
    // previews on a shared queue. While one is running, hand that one back.
    const latest = await ctx.db
      .query("pipelineRequests")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .order("desc")
      .take(5);
    const running = latest.find((r) => (r.kind ?? "generate") === "generate" && ACTIVE.includes(r.status));
    if (running) return running._id;
    return await ctx.db.insert("pipelineRequests", {
      userId,
      url,
      status: "pending",
    });
  },
});

/** Live status of the user's latest request (drives the onboarding screen). */
export const myLatestRequest = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) return null;
    const reqs = await ctx.db
      .query("pipelineRequests")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .order("desc")
      .take(1);
    const req = reqs[0];
    if (!req) return null;
    const brand = req.brandId ? await ctx.db.get("brands", req.brandId) : null;
    // Preview progress for this batch: the onboarding screen shows "3 of 10 ready"
    // and lights up "Open Picks" as soon as the first preview lands.
    let total = 0;
    let ready = 0;
    if (req.batchId) {
      const batchId = req.batchId;
      const rows = await ctx.db
        .query("concepts")
        .withIndex("by_batchId", (q) => q.eq("batchId", batchId))
        .take(50);
      for (const c of rows) {
        if (c.userId !== userId) continue;
        total += 1;
        if (c.status !== "draft" && c.status !== "failed") ready += 1;
      }
    }
    return {
      id: req._id,
      url: req.url,
      status: req.status,
      error: req.error ?? null,
      previews: { ready, total },
      brand: brand
        ? { name: brand.name, oneLiner: brand.oneLiner, niche: brand.niche, language: brand.language, tone: brand.tone }
        : null,
    };
  },
});
