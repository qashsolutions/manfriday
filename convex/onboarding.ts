import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { SIGNED_OUT, currentUserId } from "./users";
import { publicUrlProblem } from "../lib/public-url";
import type { Doc, Id } from "./_generated/dataModel";
import { ideaAnswers, ideaMode, ideaPitch } from "./schema";
import { IDEA_BRIEFS_PER_DAY, MAX_PITCHES, answersProblem, cleanAnswers, cleanPitch, type IdeaAnswers } from "../lib/idea";
import { IDEA_GOAL } from "../lib/goals";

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
    const running = latest.find((r) => r.kind !== "variant" && ACTIVE.includes(r.status));
    if (running) return running._id;
    return await ctx.db.insert("pipelineRequests", {
      userId,
      url,
      status: "pending",
    });
  },
});

/** The one generation lane per account: a website brief, an idea's pitches or
 *  a batch of videos, one at a time. The request already running, if any. */
async function runningRequest(ctx: MutationCtx, userId: Id<"users">): Promise<Doc<"pipelineRequests"> | null> {
  const latest = await ctx.db
    .query("pipelineRequests")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .order("desc")
    .take(5);
  return latest.find((r) => r.kind !== "variant" && ACTIVE.includes(r.status)) ?? null;
}

async function newestBrand(ctx: QueryCtx | MutationCtx, userId: Id<"users">): Promise<Doc<"brands"> | null> {
  return await ctx.db.query("brands").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").first();
}

function sameAnswers(a: IdeaAnswers, b: IdeaAnswers): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof IdeaAnswers>;
  for (const k of keys) if ((a[k] ?? "") !== (b[k] ?? "")) return false;
  return true;
}

/** Idea start, no website yet: the answers to the short questions. Friday
 *  (one Claude call, in the worker) writes 2–3 pitches from them; the screen
 *  follows the request as it follows a website brief. */
export const submitIdea = mutation({
  args: { mode: ideaMode, answers: ideaAnswers },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    const me = await ctx.db.get("users", userId);
    if (!me || me.deletingAt) throw new ConvexError("This account is being deleted.");
    const answers = cleanAnswers(args.mode, args.answers);
    const problem = answersProblem(args.mode, answers);
    if (problem) throw new ConvexError(problem);
    const running = await runningRequest(ctx, userId);
    if (running) return running._id;
    // The same answers as the idea Friday last wrote pitches for: show those
    // again (no new call). Changed answers make a new idea.
    const current = await newestBrand(ctx, userId);
    if (current?.idea && current.idea.mode === args.mode && sameAnswers(current.idea.answers, answers)) {
      const same = (
        await ctx.db
          .query("pipelineRequests")
          .withIndex("by_userId", (q) => q.eq("userId", userId))
          .order("desc")
          .take(50)
      ).find((r) => r.kind === "idea" && r.brandId === current._id && r.status === "done");
      if (same) return same._id;
    }
    // Each idea is one Claude call: a few a day is plenty for trying ideas out.
    const day = new Date().toISOString().slice(0, 10);
    const used = me.ideaBriefs?.day === day ? me.ideaBriefs.count : 0;
    if (used >= IDEA_BRIEFS_PER_DAY) {
      throw new ConvexError(`You've tried ${IDEA_BRIEFS_PER_DAY} ideas today. Come back tomorrow for more.`);
    }
    await ctx.db.patch("users", userId, { ideaBriefs: { day, count: used + 1 } });
    return await ctx.db.insert("pipelineRequests", {
      userId,
      url: "",
      kind: "idea",
      idea: { mode: args.mode, answers },
      status: "pending",
    });
  },
});

/** The pitches to test (ticked, maybe reworded): Friday drafts ten videos
 *  shared across them. Only the founder's current idea; only its own pitches. */
export const choosePitches = mutation({
  args: { brandId: v.id("brands"), pitches: v.array(ideaPitch) },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    const brand = await ctx.db.get("brands", args.brandId);
    if (!brand || brand.userId !== userId || !brand.idea) throw new ConvexError("That idea isn't yours.");
    const current = await newestBrand(ctx, userId);
    if (current?._id !== brand._id) throw new ConvexError("That idea has been replaced by a newer one.");
    if (args.pitches.length > MAX_PITCHES) throw new ConvexError("Up to three pitches.");
    const given = new Map(args.pitches.map((p) => [p.id, p]));
    const pitches = brand.idea.pitches.map((old) => {
      const p = given.get(old.id);
      if (!p) return old;
      const next = cleanPitch({ ...p, id: old.id });
      if (next.name.length < 2 || next.promise.length < 3) throw new ConvexError("Each pitch needs a name and one line about it.");
      return next;
    });
    const on = pitches.filter((p) => p.on).length;
    if (on < 1) throw new ConvexError("Tick at least one pitch to test.");
    // One batch at a time. Refuse before saving, so the ticks never sit there
    // with no videos coming.
    if (await runningRequest(ctx, userId)) {
      throw new ConvexError("Friday is still busy with your last request. Try again when it's done.");
    }
    await ctx.db.patch("brands", brand._id, { idea: { ...brand.idea, pitches, chosenAt: Date.now() } });
    return await ctx.db.insert("pipelineRequests", {
      userId,
      url: brand.url,
      kind: "generate",
      brandId: brand._id,
      status: "pending",
    });
  },
});

/** The founder's current idea (the newest brand, when it came from an idea). */
export const myIdea = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) return null;
    const brand = await newestBrand(ctx, userId);
    if (!brand?.idea) return null;
    return {
      brandId: brand._id,
      name: brand.name,
      oneLiner: brand.oneLiner,
      mode: brand.idea.mode,
      answers: brand.idea.answers,
      pitches: brand.idea.pitches,
      chosen: brand.idea.chosenAt !== undefined,
      handle: brand.linkHandle ?? null,
    };
  },
});

/** "Videos in this style did well", per pitch: real posts from the curated
 *  library (never searched for the idea: YouTube search isn't allowed, and
 *  each vidIQ look-up costs credits). Same space as the idea where the library
 *  has one, styles an idea can use only, most views first, a different few
 *  for each pitch. Curated data with a link to the original; no numbers for
 *  hand-made starter templates. */
export const ideaExamples = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) return null;
    const brand = await newestBrand(ctx, userId);
    if (!brand?.idea) return null;
    const rows = await ctx.db
      .query("trendTemplates")
      .withIndex("by_active_and_engagementScore", (q) => q.eq("active", true))
      .order("desc")
      .take(300);
    const space = brand.trendNiche && brand.trendNiche !== "none" ? brand.trendNiche : null;
    const real = rows.filter(
      (t) => /^https:\/\//.test(t.refUrl) && !t.refUrl.includes("PLACEHOLDER") && !IDEA_GOAL.excludePatterns.includes(t.hookPattern),
    );
    const inSpace = space ? real.filter((t) => t.niches.includes(space)) : [];
    const pool = (inSpace.length >= 6 ? inSpace : real).sort((a, b) => b.refStats.views - a.refStats.views);
    const seen = new Set<string>();
    const unique = pool.filter((t) => (seen.has(t.refUrl) ? false : (seen.add(t.refUrl), true)));
    const pitches = brand.idea.pitches;
    const out: Record<string, { views: number; platform: string; url: string; hook: string | null; handle: string | null }[]> = {};
    pitches.forEach((p, i) => {
      out[p.id] = [0, 1, 2]
        .map((k) => unique[i + k * pitches.length])
        .filter(Boolean)
        .map((t) => {
          const ref = ((t.structure as { reference?: { hook?: string | null; handle?: string | null } } | null)?.reference ?? {});
          return { views: t.refStats.views, platform: t.refStats.platform, url: t.refUrl, hook: ref.hook ?? null, handle: ref.handle ?? null };
        });
    });
    return { fromYourSpace: inSpace.length >= 6, examples: out };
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
      kind: req.kind ?? "generate",
      url: req.url,
      status: req.status,
      error: req.error ?? null,
      previews: { ready, total },
      brand: brand
        ? { name: brand.name, oneLiner: brand.oneLiner, niche: brand.niche, language: brand.language, tone: brand.tone }
        : null,
      // An idea brand: its pitches, and whether the founder has chosen them yet.
      idea: brand?.idea ? { mode: brand.idea.mode, chosen: brand.idea.chosenAt !== undefined } : null,
      // While Friday writes the pitches there is no brand yet: the start's mode.
      ideaMode: req.idea?.mode ?? brand?.idea?.mode ?? null,
    };
  },
});
