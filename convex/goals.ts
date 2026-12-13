import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { SIGNED_OUT, currentUserId, knownTimezone } from "./users";
import { launchWhen } from "./schema";
import { ensurePageLink } from "./links";
import {
  DEFAULT_POST_MINUTES,
  cleanGoals,
  landingFor,
  landingProblem,
  landingSource,
  launchDayFor,
  launchDayProblem,
  saysFree,
  type GoalKey,
} from "../lib/goals";
import { LANGUAGE_CODES, marketsFromAudience } from "../lib/languages";
import { publicUrlProblem } from "../lib/public-url";
import { localDayKey } from "../lib/schedule";

/** Settings › What you want and the goal cards (plan Phase 7 step 1b). */

const READING = new Set(["pending", "claimed", "analyzing", "drafting"]);

/** The product the goals are about. Normally the newest brand; but while
 *  Friday reads a NEW address (the goal cards show then), the cards are about
 *  that product, which has no brand row until the brief is done: no brand yet,
 *  so the cards hold their answer instead of saving it onto the old product. */
async function myBrandDoc(ctx: QueryCtx | MutationCtx): Promise<Doc<"brands"> | null> {
  const userId = await currentUserId(ctx);
  if (!userId) return null;
  const req = await ctx.db.query("pipelineRequests").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").first();
  if (req && req.kind !== "variant" && READING.has(req.status)) {
    if (req.brandId) return await ctx.db.get("brands", req.brandId);
    const same = await ctx.db
      .query("brands")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .filter((q) => q.eq(q.field("url"), req.url))
      .first();
    return same; // the same address again ("Draft ten more"): that brand; a new one: none yet
  }
  return await ctx.db.query("brands").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").first();
}

async function needBrand(ctx: MutationCtx): Promise<Doc<"brands">> {
  if (!(await currentUserId(ctx))) throw new ConvexError(SIGNED_OUT);
  const brand = await myBrandDoc(ctx);
  if (!brand) throw new ConvexError("Add your product first.");
  // An idea brand tests pitches; goals come back when it has a website.
  if (brand.idea) throw new ConvexError("You're testing an idea, so Friday writes for your pitches. Goals come back when you add your website.");
  return brand;
}

/** The link page's "Not sure?" button follows the landing page too. */
async function retargetPageLink(ctx: MutationCtx, brandId: Doc<"brands">["_id"]) {
  const brand = await ctx.db.get("brands", brandId);
  if (brand?.linkHandle) await ensurePageLink(ctx, brand);
}

export const mine = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const brand = await myBrandDoc(ctx);
    if (!brand) return null;
    const user = await ctx.db.get("users", brand.userId);
    const timezone = knownTimezone(user?.timezone);
    const goals = (brand.goals ?? []) as GoalKey[];
    return {
      brandId: brand._id,
      product: brand.name,
      productUrl: brand.url,
      goals,
      answered: brand.goalsAt !== undefined,
      launch: brand.launch ? { when: brand.launch.when, day: brand.launch.day ?? null } : null,
      landingUrl: landingFor(brand),
      landingSource: landingSource(brand),
      siteLinks: brand.siteLinks ?? null,
      language: brand.language,
      markets: (brand.markets ?? []).filter((m) => m !== brand.language),
      marketsProposed: marketsFromAudience(brand.audience, brand.language),
      free: saysFree(brand.facts),
      // The proof "Turn visitors into customers" videos can quote (the brief's facts).
      facts: (brand.facts ?? []).slice(0, 12),
      hasPresenter: !!brand.presenterImageId,
      postMinutes: user?.postMinutes ?? DEFAULT_POST_MINUTES,
      linkEmails: brand.linkEmails === true,
      timezone,
      todayKey: localDayKey(timezone, Date.now()),
      // Testing an idea: it has pitches instead of goals (Settings says so).
      idea: !!brand.idea,
    };
  },
});

/** Rank (up to three) or skip: an empty list records that the cards were answered. */
export const setGoals = mutation({
  args: { goals: v.array(v.string()) },
  handler: async (ctx: MutationCtx, args) => {
    const brand = await needBrand(ctx);
    if (args.goals.length > 12) throw new ConvexError("Pick up to three.");
    const goals = cleanGoals(args.goals);
    const before = new Set(brand.goals ?? []);
    const added = (g: GoalKey) => goals.includes(g) && !before.has(g);
    const patch: Partial<Doc<"brands">> = { goals, goalsAt: Date.now() };
    // First users: the link page collects emails, unless the founder already
    // chose either way (linkEmails is unset until they touch it).
    if (added("firstUsers") && brand.linkEmails === undefined) patch.linkEmails = true;
    // Other markets: propose the markets the brief's audience names.
    if (added("markets") && !(brand.markets ?? []).length) {
      const proposed = marketsFromAudience(brand.audience, brand.language);
      if (proposed.length) patch.markets = proposed;
    }
    await ctx.db.patch("brands", brand._id, patch);
    // Every day: Friday books each keep (the founder still approves each post).
    if (added("everyDay")) await ctx.db.patch("users", brand.userId, { autoSchedule: true });
    await retargetPageLink(ctx, brand._id);
    return { goals };
  },
});

/** "Launch something new" asks one thing: when, as a chip (no date picker, D6). */
export const setLaunch = mutation({
  // `day` only with when "date": the founder's own launch day (YYYY-MM-DD).
  args: { when: launchWhen, day: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args) => {
    const brand = await needBrand(ctx);
    const user = await ctx.db.get("users", brand.userId);
    const today = localDayKey(knownTimezone(user?.timezone), Date.now());
    let day = launchDayFor(args.when, today);
    if (args.when === "date") {
      const problem = args.day ? launchDayProblem(args.day, today) : "Type your launch day.";
      if (problem) throw new ConvexError(problem);
      day = args.day;
    }
    // The same day again keeps setAt, so the launch drafts already made still count.
    const setAt = brand.launch && brand.launch.day === day && day ? brand.launch.setAt : Date.now();
    await ctx.db.patch("brands", brand._id, { launch: { when: args.when, ...(day ? { day } : {}), setAt } });
    return { day: day ?? null };
  },
});

/** Where viewers land for the top goal. Empty puts back Friday's proposal. */
export const setLanding = mutation({
  args: { url: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    const brand = await needBrand(ctx);
    const top = (brand.goals ?? [])[0] as GoalKey | undefined;
    if (!top) throw new ConvexError("Pick a goal first: your top goal decides where viewers land.");
    const raw = args.url.trim().slice(0, 2000);
    const landing = { ...(brand.landing ?? {}) };
    if (!raw) {
      delete landing[top];
    } else {
      const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
      const problem = publicUrlProblem(candidate) ?? landingProblem(candidate, brand.url);
      if (problem) throw new ConvexError(problem);
      landing[top] = new URL(candidate).toString();
    }
    await ctx.db.patch("brands", brand._id, { landing });
    await retargetPageLink(ctx, brand._id);
    return { url: landingFor({ ...brand, landing }) };
  },
});

/** The languages the founder sells in, besides the brand's own. */
export const setMarkets = mutation({
  args: { markets: v.array(v.string()) },
  handler: async (ctx: MutationCtx, args) => {
    const brand = await needBrand(ctx);
    const markets: string[] = [];
    for (const m of args.markets.slice(0, 20)) {
      if (!LANGUAGE_CODES.includes(m)) throw new ConvexError("unsupported language");
      if (m !== brand.language && !markets.includes(m)) markets.push(m);
    }
    if (markets.length > 4) throw new ConvexError("Up to four other languages.");
    await ctx.db.patch("brands", brand._id, { markets });
    return null;
  },
});

/** When Friday books a kept video, local time. Posts already booked keep theirs. */
export const setPostTime = mutation({
  args: { minutes: v.number() },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    if (!Number.isInteger(args.minutes) || args.minutes < 0 || args.minutes >= 24 * 60 || args.minutes % 5 !== 0) {
      throw new ConvexError("Pick a time on the hour or in five-minute steps.");
    }
    await ctx.db.patch("users", userId, { postMinutes: args.minutes });
    return null;
  },
});
