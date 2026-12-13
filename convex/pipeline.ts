import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { env } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { adoptPage, freeHandle, ideaPageUrl } from "./linkPage";
import { ideaAnswers, ideaMode } from "./schema";
import { knownTimezone } from "./users";
import { launchRole } from "./schema";
import { MAX_PITCHES, PITCH_LIMITS, cleanText, pitchNumber } from "../lib/idea";
import { toHandle } from "../lib/link-page";
import {
  IDEA_GOAL,
  ideaPromptLines,
  pitchNote,
  LAUNCH_ROLE_PATTERNS,
  goalPromptLines,
  landingFor,
  landingProblem,
  launchRoleNote,
  launchRun,
  patternWeights,
  saysFree,
  type GoalKey,
} from "../lib/goals";
import { LANGUAGE_CODES } from "../lib/languages";
import { publicUrlProblem } from "../lib/public-url";
import { localDayKey } from "../lib/schedule";

// Generation-pipeline API for the worker/CLI (token-guarded like worker.ts).
// M1 runs the pipeline headless from the worker; M2 moves brief creation into
// user-facing actions with Clerk auth.

const siteLinksArg = v.object({ signup: v.optional(v.string()), pricing: v.optional(v.string()) });

function requireWorker(token: string) {
  const expected = env.WORKER_TOKEN;
  if (!expected || token !== expected) throw new Error("pipeline: invalid token");
}

/** Dev/M1: ensure a pipeline user exists (Clerk users arrive in M2). */
export const ensureDevUser = mutation({
  args: { token: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", "m1_pipeline_user"))
      .unique();
    if (existing) return existing._id;
    return await ctx.db.insert("users", {
      clerkId: "m1_pipeline_user",
      email: "pipeline@manfriday.app",
      plan: "free",
      credits: 0,
      videosUsedThisPeriod: 0,
      timezone: "America/Los_Angeles",
    });
  },
});

/** Still an account to write into: not deleted, and not mid-deletion. */
async function accountLive(ctx: MutationCtx, userId: Id<"users">): Promise<boolean> {
  const user = await ctx.db.get("users", userId);
  return !!user && !user.deletingAt;
}

export const upsertBrand = mutation({
  args: {
    token: v.string(),
    userId: v.id("users"),
    url: v.string(),
    name: v.string(),
    oneLiner: v.string(),
    audience: v.array(v.string()),
    tone: v.array(v.string()),
    niche: v.string(),
    language: v.string(),
    screenshotIds: v.array(v.id("_storage")),
    pageShotIds: v.optional(v.array(v.id("_storage"))),
    facts: v.optional(v.array(v.string())),
    trendNiche: v.optional(v.string()),
    siteLinks: v.optional(siteLinksArg),
  },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    // The account was deleted (or is being deleted) while the brief ran: keep
    // nothing. The screenshots were already uploaded, so delete them too.
    if (!(await accountLive(ctx, args.userId))) {
      for (const sid of [...args.screenshotIds, ...(args.pageShotIds ?? [])]) await ctx.storage.delete(sid);
      throw new Error("account gone");
    }
    const existing = await ctx.db
      .query("brands")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .filter((q) => q.eq(q.field("url"), args.url))
      .first();
    const fields = {
      name: args.name,
      oneLiner: args.oneLiner,
      audience: args.audience,
      tone: args.tone,
      niche: args.niche,
      language: args.language,
      screenshotIds: args.screenshotIds,
      pageShotIds: args.pageShotIds ?? [],
      facts: clipFacts(args.facts ?? []),
      trendNiche: args.trendNiche,
      siteLinks: cleanSiteLinks(args.siteLinks, args.url),
      status: "ready" as const,
    };
    if (existing) {
      // Re-scraped: the old screenshots are replaced, so delete their files.
      const keep = new Set([...args.screenshotIds, ...(args.pageShotIds ?? [])]);
      for (const sid of [...existing.screenshotIds, ...(existing.pageShotIds ?? [])]) if (!keep.has(sid)) await ctx.storage.delete(sid);
      await ctx.db.patch("brands", existing._id, {
        ...fields,
        briefVersion: existing.briefVersion + 1,
      });
      return { brandId: existing._id, briefVersion: existing.briefVersion + 1 };
    }
    const brandId = await ctx.db.insert("brands", {
      userId: args.userId,
      url: args.url,
      ...fields,
      briefVersion: 1,
    });
    // A new product URL is now the founder's product: the link page follows it.
    await adoptPage(ctx, (await ctx.db.get("brands", brandId))!);
    return { brandId, briefVersion: 1 };
  },
});

/** Idea start: the brief and 2–3 pitches Friday wrote from the founder's
 *  answers (one Claude call, worker/pipeline/idea.py). Always a new brand: a
 *  new idea is the founder's product now. Its address is its own idea page,
 *  manfriday.app/p/<handle>, with Join the list on; no goal cards (an idea
 *  brand tests pitches instead) and no facts (nothing exists to state yet). */
export const upsertIdeaBrand = mutation({
  args: {
    token: v.string(),
    userId: v.id("users"),
    name: v.string(),
    oneLiner: v.string(),
    audience: v.array(v.string()),
    tone: v.array(v.string()),
    niche: v.string(),
    language: v.string(),
    trendNiche: v.optional(v.string()),
    mode: ideaMode,
    answers: ideaAnswers,
    pitches: v.array(v.object({ name: v.string(), promise: v.string(), audience: v.string() })),
  },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    if (!(await accountLive(ctx, args.userId))) throw new Error("account gone");
    if (!LANGUAGE_CODES.includes(args.language)) throw new Error("unsupported language");
    const pitches = args.pitches
      .slice(0, MAX_PITCHES)
      .map((p, i) => ({
        id: `p${i + 1}`,
        name: cleanText(p.name, PITCH_LIMITS.name),
        promise: cleanText(p.promise, PITCH_LIMITS.promise),
        audience: cleanText(p.audience, PITCH_LIMITS.audience),
        on: true,
      }))
      .filter((p) => p.name && p.promise);
    if (pitches.length === 0) throw new Error("no pitches");
    const name = cleanText(args.name, 60) || "My idea";
    const brandId = await ctx.db.insert("brands", {
      userId: args.userId,
      url: SITE_URL,
      name,
      oneLiner: cleanText(args.oneLiner, 200),
      audience: args.audience.map((a) => cleanText(a, 80)).filter(Boolean).slice(0, 4),
      tone: args.tone.map((t) => cleanText(t, 40)).filter(Boolean).slice(0, 3),
      niche: cleanText(args.niche, 60) || "build-in-public",
      language: args.language,
      screenshotIds: [],
      pageShotIds: [],
      facts: [],
      trendNiche: args.trendNiche,
      status: "ready",
      briefVersion: 1,
      linkEmails: true,
      goals: [],
      goalsAt: Date.now(),
      idea: { mode: args.mode, answers: args.answers, pitches },
    });
    // The address: from the idea's name. When the founder's page already
    // carries that name (an earlier take on the same idea) the page simply
    // moves to this brand; otherwise this idea gets its own address and the
    // old one redirects to it (adoptPage, one product per account).
    let brand = (await ctx.db.get("brands", brandId))!;
    const base = toHandle(name) || "idea";
    const holder = (await ctx.db.query("brands").withIndex("by_userId", (q) => q.eq("userId", args.userId)).order("desc").take(50)).find(
      (b) => b._id !== brandId && b.linkHandle,
    );
    const sameName = !!holder?.linkHandle && (holder.linkHandle === base || holder.linkHandle.startsWith(`${base}-`));
    if (!sameName) {
      const handle = await freeHandle(ctx, base, brand);
      await ctx.db.patch("brands", brandId, { linkHandle: handle });
      const back = await ctx.db.query("retiredHandles").withIndex("by_handle", (q) => q.eq("handle", handle)).first();
      if (back) await ctx.db.delete("retiredHandles", back._id);
      brand = (await ctx.db.get("brands", brandId))!;
    }
    await adoptPage(ctx, brand);
    brand = (await ctx.db.get("brands", brandId))!;
    await ctx.db.patch("brands", brandId, { url: ideaPageUrl(brand.linkHandle!), linkEmails: true });
    return { brandId, briefVersion: 1 };
  },
});

const SITE_URL = "https://manfriday.app";

/** The brief already made for this user's URL, if any (determinism-first: one
 *  brief call per URL, then the stored — possibly user-edited — brief is reused).
 *  A brand still "analyzing" (a run that failed mid-way) doesn't count. */
export const cachedBrand = query({
  args: { token: v.string(), userId: v.id("users"), url: v.string() },
  handler: async (ctx: QueryCtx, args) => {
    requireWorker(args.token);
    const brands = await ctx.db
      .query("brands")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(20);
    const brand = brands.find((b) => b.url === args.url && b.status === "ready");
    if (!brand) return null;
    return {
      brandId: brand._id,
      briefVersion: brand.briefVersion,
      brief: {
        name: brand.name,
        one_liner: brand.oneLiner,
        audience: brand.audience,
        tone: brand.tone,
        niche: brand.niche,
        language: brand.language,
        facts: brand.facts ?? [],
        trend_niche: brand.trendNiche ?? null,
      },
      // Brands briefed before phone captures existed get them on their next batch.
      hasPageShots: (brand.pageShotIds ?? []).length > 0,
      // Briefed before sign-up/pricing pages were looked for: find them now.
      hasSiteLinks: brand.siteLinks !== undefined,
      // Made from an idea: there is no site to capture or search.
      idea: !!brand.idea,
    };
  },
});

/** Only public pages on the product's own site (or its store listing) are kept. */
function cleanSiteLinks(links: { signup?: string; pricing?: string } | undefined, productUrl: string) {
  if (!links) return undefined;
  const ok = (u?: string) => (u && u.length <= 2000 && !publicUrlProblem(u) && !landingProblem(u, productUrl) ? u : undefined);
  const out = { signup: ok(links.signup), pricing: ok(links.pricing) };
  return out.signup || out.pricing ? out : undefined;
}

/** Sign-up and pricing pages found on a brand briefed before they were looked for. */
export const setSiteLinks = mutation({
  args: { token: v.string(), brandId: v.id("brands"), siteLinks: siteLinksArg },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const brand = await ctx.db.get("brands", args.brandId);
    if (!brand) return null;
    // An empty result is stored too, so the site isn't searched again every batch.
    await ctx.db.patch("brands", args.brandId, { siteLinks: cleanSiteLinks(args.siteLinks, brand.url) ?? {} });
    return null;
  },
});

/** What the founder's goals ask of this batch (lib/goals.ts is the lookup
 *  table; the worker applies the result and keeps no copy of it). */
export const goalContext = query({
  args: { token: v.string(), brandId: v.id("brands") },
  handler: async (ctx: QueryCtx, args) => {
    requireWorker(args.token);
    const brand = await ctx.db.get("brands", args.brandId);
    if (!brand) return null;
    if (brand.idea) {
      // An idea brand tests its pitches instead of goals: each video is for one
      // ticked pitch, and styles that need a working product are left out.
      const mode = brand.idea.mode;
      const all = brand.idea.pitches;
      return {
        answered: true,
        goals: [],
        patternWeights: IDEA_GOAL.patternWeights,
        excludePatterns: IDEA_GOAL.excludePatterns,
        preferAvatar: false,
        launchRoles: [],
        launchRolePatterns: {},
        markets: [],
        promptLines: ideaPromptLines({ pageUrl: brand.url }),
        landingUrl: brand.url,
        idea: {
          mode,
          pitches: all.filter((p) => p.on).map((p) => ({ id: p.id, note: pitchNote(mode, pitchNumber(all, p.id) ?? 1, p) })),
        },
      };
    }
    const user = await ctx.db.get("users", brand.userId);
    const timezone = knownTimezone(user?.timezone);
    const today = localDayKey(timezone, Date.now());
    const goals = (brand.goals ?? []) as GoalKey[];
    const landingUrl = landingFor(brand);
    const free = saysFree(brand.facts);

    // Launch run: roles still ahead that nothing has been kept for yet.
    const launchRoles: { role: string; day: string; note: string; count: number }[] = [];
    if (goals.includes("launch") && brand.launch?.day) {
      const recent = await ctx.db
        .query("concepts")
        .withIndex("by_brandId", (q) => q.eq("brandId", brand._id))
        .order("desc")
        .take(300);
      const keptRoles = new Set(
        recent
          .filter((c) => c.launchRole && c._creationTime >= brand.launch!.setAt && ["kept", "render_queued", "rendered"].includes(c.status))
          .map((c) => c.launchRole),
      );
      const perRole = goals[0] === "launch" ? 2 : 1;
      for (const r of launchRun(brand.launch.day, today)) {
        if (keptRoles.has(r.role)) continue;
        launchRoles.push({ role: r.role, day: r.day, note: launchRoleNote(r.role, dayLabel(r.day)), count: perRole });
      }
    }
    // Other markets: one pick each in up to two of them, drafted in that language.
    const markets = goals.includes("markets")
      ? (brand.markets ?? [])
          .filter((m) => m !== brand.language)
          .slice(0, 2)
          .map((language) => ({ language, languageStyle: INDIC.has(language) ? "code-mixed" : null }))
      : [];
    return {
      // Has the founder answered the goal cards (picked, or skipped)? The worker
      // waits for this on a brand's first batch: the cards show while it drafts.
      answered: brand.goalsAt !== undefined,
      goals,
      patternWeights: patternWeights(goals),
      preferAvatar: goals.includes("buildInPublic") && !!brand.presenterImageId,
      launchRoles,
      launchRolePatterns: LAUNCH_ROLE_PATTERNS,
      markets,
      promptLines: goalPromptLines(goals, { product: brand.name, free, landingUrl }),
      landingUrl,
    };
  },
});

const INDIC = new Set(["hi", "bn", "ta", "te", "mr", "kn", "ml", "gu", "pa", "or"]);

/** "Wednesday 23 December" for a "YYYY-MM-DD" day (the prompt's date words). */
function dayLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Facts are short, plain lines; cap count and length wherever they enter. */
export function clipFacts(facts: string[]): string[] {
  return facts.map((f) => f.trim().slice(0, 160)).filter(Boolean).slice(0, 12);
}

/** Attach phone-width captures to a brand that was briefed without them. */
export const setPageShots = mutation({
  args: { token: v.string(), brandId: v.id("brands"), pageShotIds: v.array(v.id("_storage")) },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const brand = await ctx.db.get("brands", args.brandId);
    if (!brand) {
      for (const sid of args.pageShotIds) await ctx.storage.delete(sid);
      return null;
    }
    const keep = new Set(args.pageShotIds);
    for (const sid of brand.pageShotIds ?? []) if (!keep.has(sid)) await ctx.storage.delete(sid);
    await ctx.db.patch("brands", args.brandId, { pageShotIds: args.pageShotIds });
    return null;
  },
});

/** How often each template has already been used for this brand (its newest
 *  1,000 picks), so a new batch reaches for trends the user hasn't seen. */
export const templateUseCounts = query({
  args: { token: v.string(), brandId: v.id("brands") },
  handler: async (ctx: QueryCtx, args) => {
    requireWorker(args.token);
    const rows = await ctx.db
      .query("concepts")
      .withIndex("by_brandId", (q) => q.eq("brandId", args.brandId))
      .order("desc")
      .take(1000);
    const counts: Record<string, number> = {};
    for (const c of rows) {
      if (c.variantOf) continue; // "also in" copies reuse their source's template
      counts[c.templateId] = (counts[c.templateId] ?? 0) + 1;
    }
    return counts;
  },
});

export const upsertTemplate = mutation({
  args: {
    token: v.string(),
    slug: v.string(),
    format: v.union(v.literal("slideshow"), v.literal("hook_video"), v.literal("avatar")),
    niches: v.array(v.string()),
    hookPattern: v.string(),
    refUrl: v.string(),
    refStats: v.object({ platform: v.string(), views: v.number(), capturedAt: v.number() }),
    structure: v.any(),
    specVersion: v.number(),
    engagementScore: v.number(),
  },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const { token: _token, ...fields } = args;
    const existing = await ctx.db
      .query("trendTemplates")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();
    if (existing) {
      await ctx.db.patch("trendTemplates", existing._id, { ...fields, active: true });
      return existing._id;
    }
    return await ctx.db.insert("trendTemplates", { ...fields, active: true });
  },
});

export const listActiveTemplates = query({
  args: { token: v.string() },
  handler: async (ctx: QueryCtx, args) => {
    requireWorker(args.token);
    const rows = await ctx.db
      .query("trendTemplates")
      .withIndex("by_active_and_engagementScore", (q) => q.eq("active", true))
      .order("desc")
      .take(500); // the whole curated library (target 300–500), not just the top 100
    return rows.map((t) => ({
      id: t._id,
      slug: t.slug,
      format: t.format,
      niches: t.niches,
      hookPattern: t.hookPattern,
      refStats: t.refStats,
      structure: t.structure,
      specVersion: t.specVersion,
      engagementScore: t.engagementScore,
    }));
  },
});

export const createConcepts = mutation({
  args: {
    token: v.string(),
    userId: v.id("users"),
    brandId: v.id("brands"),
    briefVersion: v.number(),
    language: v.string(),
    languageStyle: v.optional(v.union(v.literal("code-mixed"), v.literal("native"), v.literal("roman"))),
    batchId: v.string(),
    concepts: v.array(
      v.object({
        templateId: v.id("trendTemplates"),
        specVersion: v.number(),
        slots: v.any(),
        kind: v.union(v.literal("preview"), v.literal("final")),
        priority: v.number(),
        llmCostCents: v.optional(v.number()),
        variantOf: v.optional(v.id("concepts")),
        // A pick drafted in one of the brand's other markets (the "Reach other
        // markets" goal): its own language, instead of the batch's.
        language: v.optional(v.string()),
        languageStyle: v.optional(v.union(v.literal("code-mixed"), v.literal("native"), v.literal("roman"))),
        launchRole: v.optional(launchRole),
        pitchId: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    if (!(await accountLive(ctx, args.userId))) throw new Error("account gone");
    const pitchIds = new Set(((await ctx.db.get("brands", args.brandId))?.idea?.pitches ?? []).map((p) => p.id));
    for (const c of args.concepts) {
      if (c.language !== undefined && !LANGUAGE_CODES.includes(c.language)) throw new Error("unsupported language");
    }
    const created: Array<{ conceptId: Id<"concepts">; jobId: Id<"renderJobs"> }> = [];
    for (const c of args.concepts) {
      const conceptId = await ctx.db.insert("concepts", {
        userId: args.userId,
        brandId: args.brandId,
        templateId: c.templateId,
        briefVersion: args.briefVersion,
        specVersion: c.specVersion,
        language: c.language ?? args.language,
        languageStyle: c.language !== undefined ? c.languageStyle : args.languageStyle,
        variantOf: c.variantOf,
        launchRole: c.launchRole,
        ...(c.pitchId && pitchIds.has(c.pitchId) ? { pitchId: c.pitchId } : {}),
        // a variant of a kept concept goes straight to its final render
        status: c.variantOf ? "render_queued" : "draft",
        slots: c.slots,
        batchId: args.batchId,
        costCents: c.llmCostCents ?? 0,
        swipedAt: c.variantOf ? Date.now() : undefined,
      });
      const jobId = await ctx.db.insert("renderJobs", {
        conceptId,
        kind: c.kind,
        status: "pending",
        priority: c.priority,
        attempts: 0,
      });
      created.push({ conceptId, jobId });
    }
    return created;
  },
});

/** Queue full-quality renders for already-generated concepts (the
 *  right-swipe moment in the app; the CLI's `finals` command in M1). */
export const queueFinals = mutation({
  args: { token: v.string(), conceptIds: v.array(v.id("concepts")) },
  handler: async (ctx: MutationCtx, args) => {
    requireWorker(args.token);
    const jobs: Id<"renderJobs">[] = [];
    for (const conceptId of args.conceptIds) {
      const concept = await ctx.db.get("concepts", conceptId);
      if (!concept) continue;
      await ctx.db.patch("concepts", conceptId, { status: "render_queued" });
      jobs.push(
        await ctx.db.insert("renderJobs", {
          conceptId,
          kind: "final",
          status: "pending",
          priority: 20,
          attempts: 0,
        }),
      );
    }
    return jobs;
  },
});

/** Signed URL for a stored file (worker downloads brand screenshots etc.). */
export const storageUrl = query({
  args: { token: v.string(), storageId: v.id("_storage") },
  handler: async (ctx: QueryCtx, args) => {
    requireWorker(args.token);
    return await ctx.storage.getUrl(args.storageId);
  },
});

/** Batch status for the CLI to poll. */
export const batchStatus = query({
  args: { token: v.string(), userId: v.id("users"), batchId: v.string() },
  handler: async (ctx: QueryCtx, args) => {
    requireWorker(args.token);
    const rows = await ctx.db
      .query("concepts")
      .withIndex("by_batchId", (q) => q.eq("batchId", args.batchId))
      .take(50);
    const batch = rows.filter((c) => c.userId === args.userId);
    return batch.map((c) => ({
      conceptId: c._id,
      status: c.status,
      videoId: c.videoId ?? null,
      previewThumbId: c.previewThumbId ?? null,
      costCents: c.costCents,
    }));
  },
});

/** Everything the worker needs to re-slot-fill one kept concept in another
 *  language (docs/language-ux.md §2): the brief, the template, the original slots. */
export const variantContext = query({
  args: { token: v.string(), conceptId: v.id("concepts") },
  handler: async (ctx: QueryCtx, args) => {
    requireWorker(args.token);
    const concept = await ctx.db.get("concepts", args.conceptId);
    if (!concept) return null;
    const brand = await ctx.db.get("brands", concept.brandId);
    const template = await ctx.db.get("trendTemplates", concept.templateId);
    if (!brand || !template) return null;
    return {
      userId: concept.userId,
      brandId: brand._id,
      briefVersion: brand.briefVersion,
      brief: {
        name: brand.name,
        one_liner: brand.oneLiner,
        audience: brand.audience,
        tone: brand.tone,
        niche: brand.niche,
        language: brand.language,
        facts: brand.facts ?? [],
      },
      template: {
        id: template._id,
        slug: template.slug,
        format: template.format,
        hookPattern: template.hookPattern,
        structure: template.structure,
        specVersion: template.specVersion,
      },
      sourceSlots: concept.slots,
      sourceLanguage: concept.language,
      // An idea brand's video: its pitch, and the rules for an unbuilt product.
      idea: brand.idea
        ? {
            pitchId: concept.pitchId ?? null,
            note: (() => {
              const p = brand.idea.pitches.find((x) => x.id === concept.pitchId);
              return p ? pitchNote(brand.idea.mode, pitchNumber(brand.idea.pitches, p.id) ?? 1, p) : null;
            })(),
            promptLines: ideaPromptLines({ pageUrl: brand.url }),
          }
        : null,
    };
  },
});

/** Worker: does this brand have a presenter photo? Avatar templates are only
 *  planned when it does (D2 amended 14 Sep 2026). */
export const brandHasPresenter = query({
  args: { token: v.string(), brandId: v.id("brands") },
  handler: async (ctx: QueryCtx, args) => {
    requireWorker(args.token);
    const brand = await ctx.db.get("brands", args.brandId);
    return !!brand?.presenterImageId;
  },
});
