import { v } from "convex/values";
import { env, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { landingFor } from "../lib/goals";

/** Tracked links — the north-star metric (CLAUDE.md): every post carries
 *  manfriday.app/l/<slug>, an edge redirect to the user's product that logs the
 *  click. One link per post, plus one per link page for its "Not sure?" button;
 *  the platform is inferred from the Referer at click time. Deterministic, no
 *  model, no third-party analytics. */

export const SITE = "https://manfriday.app";
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o/1/l/i look-alikes

function randomSlug(len = 7): string {
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

async function freeSlug(ctx: MutationCtx): Promise<string> {
  let slug = randomSlug();
  for (let tries = 0; tries < 5; tries++) {
    const clash = await ctx.db.query("trackedLinks").withIndex("by_slug", (q) => q.eq("slug", slug)).first();
    if (!clash) break;
    slug = randomSlug();
  }
  return slug;
}

/** Create the tracked link for a post; returns the short URL. Called inside
 *  schedulePost (same mutation, so the caption and the link commit together).
 *  `tagFrom`: the target is the founder's own idea page, which is told which
 *  video sent the visitor (?from=<slug>), so a sign-up counts for its pitch. */
export async function createTrackedLink(ctx: MutationCtx, postId: Id<"posts">, targetUrl: string, tagFrom = false): Promise<string> {
  const slug = await freeSlug(ctx);
  await ctx.db.insert("trackedLinks", { postId, slug, targetUrl: tagFrom ? withParam(targetUrl, "from", slug) : targetUrl });
  return `${SITE}/l/${slug}`;
}

function withParam(url: string, key: string, value: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set(key, value);
    return u.toString();
  } catch {
    return url;
  }
}

/** The link page's own link (its "Not sure?" button), made once per brand and
 *  pointed at where viewers land now (the top goal's page, else the site).
 *  Returns the slug. */
export async function ensurePageLink(ctx: MutationCtx, brand: Doc<"brands">): Promise<string> {
  const target = withUtm(landingFor(brand), "linkpage");
  const existing = await ctx.db.query("trackedLinks").withIndex("by_brandId", (q) => q.eq("brandId", brand._id)).first();
  if (existing) {
    if (existing.targetUrl !== target) await ctx.db.patch("trackedLinks", existing._id, { targetUrl: target });
    return existing.slug;
  }
  const slug = await freeSlug(ctx);
  await ctx.db.insert("trackedLinks", { brandId: brand._id, slug, targetUrl: target });
  return slug;
}

/** Append UTM tags so the user's own analytics attribute the visit too. */
export function withUtm(url: string, platformHint = "social"): string {
  try {
    const u = new URL(url);
    u.searchParams.set("utm_source", "manfriday");
    u.searchParams.set("utm_medium", platformHint);
    return u.toString();
  } catch {
    return url;
  }
}

/** True only when the website's server sent the shared secret. Compared in
 *  constant time; an unset secret never matches. */
export function fromOurServer(secret: string | undefined): boolean {
  const want = env.LINK_SECRET ?? "";
  const got = secret ?? "";
  if (!want || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/** The Clerk id of the person a link belongs to (their own clicks don't count). */
async function ownerClerkId(ctx: QueryCtx | MutationCtx, link: Doc<"trackedLinks">): Promise<string | null> {
  let userId: Id<"users"> | null = null;
  if (link.postId) userId = (await ctx.db.get("posts", link.postId))?.userId ?? null;
  else if (link.brandId) userId = (await ctx.db.get("brands", link.brandId))?.userId ?? null;
  return userId ? ((await ctx.db.get("users", userId))?.clerkId ?? null) : null;
}

/** Clicks logged before clickCount existed (21 Nov 2026), excluding the one
 *  just inserted. Those links are days old, so this is a small, one-off read. */
async function legacyClickCount(ctx: MutationCtx, linkId: Id<"trackedLinks">): Promise<number> {
  const rows = await ctx.db
    .query("linkClicks")
    .withIndex("by_linkId_and_clickedAt", (q) => q.eq("linkId", linkId))
    .take(5000);
  return Math.max(0, rows.length - 1);
}

/** Called by the /l/<slug> route: returns where to send the visitor and, when
 *  the call carries the server secret, counts the click. Anyone can resolve a
 *  slug (the target is the founder's public site); only our own route can
 *  count, once per visitor per link per day, and never the owner's own taps. */
export const click = mutation({
  args: {
    slug: v.string(),
    referrerPlatform: v.optional(v.string()),
    count: v.boolean(), // false for known crawlers/preview bots: redirect, don't log
    secret: v.optional(v.string()),
    visitor: v.optional(v.string()),
    viewerClerkId: v.optional(v.string()),
  },
  handler: async (ctx: MutationCtx, args): Promise<{ targetUrl: string; counted: boolean } | null> => {
    const link: Doc<"trackedLinks"> | null = await ctx.db
      .query("trackedLinks")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();
    if (!link) return null;
    const out = { targetUrl: link.targetUrl, counted: false };
    if (!args.count || !fromOurServer(args.secret)) return out;
    if (args.viewerClerkId && args.viewerClerkId === (await ownerClerkId(ctx, link))) return out;
    const visitor = args.visitor?.slice(0, 128);
    if (visitor) {
      const seen = await ctx.db
        .query("linkClicks")
        .withIndex("by_linkId_and_visitor", (q) => q.eq("linkId", link._id).eq("visitor", visitor))
        .first();
      if (seen) return out;
    }
    await ctx.db.insert("linkClicks", {
      linkId: link._id,
      clickedAt: Date.now(),
      referrerPlatform: args.referrerPlatform?.slice(0, 20),
      ...(visitor ? { visitor } : {}),
    });
    // The running total Analytics reads, so a post that takes off is counted
    // in full. Links older than the counter start from their logged rows once.
    const base = link.clickCount ?? (await legacyClickCount(ctx, link._id));
    await ctx.db.patch("trackedLinks", link._id, { clickCount: base + 1 });
    return { ...out, counted: true };
  },
});
