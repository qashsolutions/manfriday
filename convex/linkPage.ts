import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { SIGNED_OUT, currentUserId } from "./users";
import { listsOpen } from "./signupLock";
import { SITE, ensurePageLink, fromOurServer, withUtm } from "./links";
import { landingFor } from "../lib/goals";
import {
  LEGACY_YOUTUBE_VISIBILITY,
  LINK_PAGE_TILES,
  SIGNUP_LIST_CAP,
  SIGNUPS_PER_VISITOR_PER_DAY,
  bioUrlProblem,
  cleanBioUrl,
  handleProblem,
  tileDay,
  isEmail,
  cleanEmail,
  siteHost,
  toHandle,
} from "../lib/link-page";

/** The link page: manfriday.app/p/<handle>, the one link a viewer can tap (in
 *  the TikTok bio or the YouTube channel links). Each tile is one published
 *  video carrying that video's own tracked link, so a single bio link still
 *  tells the founder which video sent the visitor. */

const DELETE_BATCH = 400;

async function myBrandDoc(ctx: QueryCtx | MutationCtx): Promise<Doc<"brands"> | null> {
  const userId = await currentUserId(ctx);
  if (!userId) return null;
  return await ctx.db.query("brands").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").first();
}

/** For a change: the founder's product (the newest brand), holding the page. */
/** The founder's brand for a link-page setting: signed out and no product
 *  each get their own message. */
async function needPageBrand(ctx: MutationCtx): Promise<Doc<"brands">> {
  if (!(await currentUserId(ctx))) throw new ConvexError(SIGNED_OUT);
  const brand = await myPageBrand(ctx);
  if (!brand) throw new ConvexError("Add your product first.");
  return brand;
}

async function myPageBrand(ctx: MutationCtx): Promise<Doc<"brands"> | null> {
  const brand = await myBrandDoc(ctx);
  if (!brand) return null;
  await adoptPage(ctx, brand);
  return await ctx.db.get("brands", brand._id);
}

/** One product per account: when a founder submits a new product URL (a new
 *  brand), the link page goes with them. Its address, sign-up list, settings
 *  and "Not sure?" link move from the older brand to `to`, so the address
 *  printed in their bio keeps working and the list isn't stranded. */
export async function adoptPage(ctx: MutationCtx, to: Doc<"brands">): Promise<void> {
  const others = (
    await ctx.db
      .query("brands")
      .withIndex("by_userId", (q) => q.eq("userId", to.userId))
      .take(20)
  ).filter((b) => b._id !== to._id && (b.linkHandle || b.linkEmails !== undefined || b.tiktokBio));
  let current = to;
  for (const from of others) {
    const rows = await ctx.db
      .query("linkSignups")
      .withIndex("by_brandId_and_email", (q) => q.eq("brandId", from._id))
      .take(SIGNUP_LIST_CAP);
    for (const r of rows) {
      const dup = await ctx.db
        .query("linkSignups")
        .withIndex("by_brandId_and_email", (q) => q.eq("brandId", current._id).eq("email", r.email))
        .first();
      if (dup) await ctx.db.delete("linkSignups", r._id);
      else await ctx.db.patch("linkSignups", r._id, { brandId: current._id });
    }
    const theirLink = await ctx.db.query("trackedLinks").withIndex("by_brandId", (q) => q.eq("brandId", from._id)).first();
    const myLink = await ctx.db.query("trackedLinks").withIndex("by_brandId", (q) => q.eq("brandId", current._id)).first();
    if (theirLink && !myLink) await ctx.db.patch("trackedLinks", theirLink._id, { brandId: current._id, targetUrl: withUtm(landingFor(current), "linkpage") });
    await ctx.db.patch("brands", from._id, { linkHandle: undefined, linkEmails: undefined, tiktokBio: undefined });
    if (from.linkHandle && current.linkHandle && from.linkHandle !== current.linkHandle) {
      await retireHandle(ctx, to.userId, from.linkHandle);
    }
    await ctx.db.patch("brands", current._id, {
      linkHandle: current.linkHandle ?? from.linkHandle,
      linkEmails: current.linkEmails ?? from.linkEmails,
      tiktokBio: current.tiktokBio ?? from.tiktokBio,
    });
    current = (await ctx.db.get("brands", current._id))!;
  }
}

/** Old addresses kept per account (each redirects to the current one). */
export const RETIRED_HANDLES_KEPT = 5;
/** How long a deleted account's addresses stay reserved. */
export const HANDLE_HOLD_MS = 90 * 24 * 60 * 60 * 1000;

/** The founder moved off `handle`: it keeps pointing at them. Past the cap the
 *  oldest is let go. */
async function retireHandle(ctx: MutationCtx, userId: Id<"users">, handle: string) {
  const existing = await ctx.db.query("retiredHandles").withIndex("by_handle", (q) => q.eq("handle", handle)).first();
  if (existing) {
    if (existing.userId !== userId) return; // can't happen: it was theirs to move off
  } else {
    await ctx.db.insert("retiredHandles", { handle, userId });
  }
  const mine = await ctx.db.query("retiredHandles").withIndex("by_userId", (q) => q.eq("userId", userId)).take(50);
  const extra = mine.sort((a, b) => b._creationTime - a._creationTime).slice(RETIRED_HANDLES_KEPT);
  for (const r of extra) await ctx.db.delete("retiredHandles", r._id);
}

/** Account deletion: the founder's addresses, old and current, are held for
 *  90 days so nobody can pick one up and catch visitors from their old posts. */
export async function holdHandles(ctx: MutationCtx, userId: Id<"users">, current: string[]) {
  const releaseAt = Date.now() + HANDLE_HOLD_MS;
  for (const handle of current) {
    const row = await ctx.db.query("retiredHandles").withIndex("by_handle", (q) => q.eq("handle", handle)).first();
    if (!row) await ctx.db.insert("retiredHandles", { handle, releaseAt });
  }
  const old = await ctx.db.query("retiredHandles").withIndex("by_userId", (q) => q.eq("userId", userId)).take(50);
  for (const r of old) await ctx.db.patch("retiredHandles", r._id, { userId: undefined, releaseAt });
}

/** Is this post public somewhere, so a viewer could have seen it? A TikTok
 *  draft counts once the founder said they posted it; a YouTube upload only
 *  when public (an unlisted one is meant for people with the link). */
function wentOut(post: Doc<"posts">, pubs: Doc<"publications">[]): boolean {
  return pubs.some(
    (p) =>
      (p.platform === "tiktok" && (p.status === "live" || (p.status === "draft_fallback" && p.postedAt !== undefined))) ||
      (p.platform === "youtube" && p.status === "live" && (post.youtubeVisibility ?? LEGACY_YOUTUBE_VISIBILITY) === "public"),
  );
}

/** Idea pages: the pitch of the video a visitor came from. `from` is the
 *  tracked-link slug the redirect added; it counts only when that link is one
 *  of this founder's posts, for a video of this idea that tests a pitch.
 *  Anything else (made up, someone else's, an old idea) is ignored. */
async function pitchFrom(
  ctx: QueryCtx | MutationCtx,
  brand: Doc<"brands">,
  from: string | undefined,
): Promise<{ slug: string; pitch: NonNullable<Doc<"brands">["idea"]>["pitches"][number] } | null> {
  if (!brand.idea || !from) return null;
  const slug = from.slice(0, 20);
  const link = await ctx.db.query("trackedLinks").withIndex("by_slug", (q) => q.eq("slug", slug)).first();
  if (!link?.postId) return null;
  const post = await ctx.db.get("posts", link.postId);
  if (!post || post.userId !== brand.userId) return null;
  const concept = await ctx.db.get("concepts", post.conceptId);
  if (!concept || concept.brandId !== brand._id || !concept.pitchId) return null;
  const pitch = brand.idea.pitches.find((p) => p.id === concept.pitchId);
  return pitch ? { slug, pitch } : null;
}

/** What the public page shows. Unauthenticated by design; returns only what the
 *  founder already published (product name, one-liner, the videos' hooks). */
export const publicPage = query({
  args: { handle: v.string(), from: v.optional(v.string()) },
  handler: async (ctx: QueryCtx, args) => {
    const handle = args.handle.toLowerCase().slice(0, 40);
    const brand = await ctx.db.query("brands").withIndex("by_linkHandle", (q) => q.eq("linkHandle", handle)).first();
    if (!brand) return null;
    const posts = await ctx.db
      .query("posts")
      // Only posts whose time has come: a full calendar ahead mustn't crowd
      // out the ones that went out.
      .withIndex("by_userId_and_publishAt", (q) => q.eq("userId", brand.userId).lte("publishAt", Date.now()))
      .order("desc")
      .take(60);
    const timeZone = (await ctx.db.get("users", brand.userId))?.timezone;
    const tiles = [];
    for (const post of posts) {
      if (tiles.length >= LINK_PAGE_TILES) break;
      const concept = await ctx.db.get("concepts", post.conceptId);
      if (!concept || concept.brandId !== brand._id) continue;
      const pubs = await ctx.db.query("publications").withIndex("by_postId", (q) => q.eq("postId", post._id)).take(5);
      if (!wentOut(post, pubs)) continue;
      const link = await ctx.db.query("trackedLinks").withIndex("by_postId", (q) => q.eq("postId", post._id)).first();
      if (!link) continue;
      const slots = (concept.slots as Record<string, string>) ?? {};
      tiles.push({
        slug: link.slug,
        hook: slots.hook ?? slots.hook_text ?? slots.hook_overlay ?? "",
        day: tileDay(post.publishAt, timeZone),
        thumbUrl: concept.previewThumbId ? await ctx.storage.getUrl(concept.previewThumbId) : null,
      });
    }
    const pageLink = await ctx.db.query("trackedLinks").withIndex("by_brandId", (q) => q.eq("brandId", brand._id)).first();
    const came = await pitchFrom(ctx, brand, args.from);
    return {
      name: brand.name,
      oneLiner: brand.oneLiner,
      siteHost: siteHost(brand.url),
      // An idea page has no website to send anyone to: no "Go to" button.
      pageSlug: brand.idea ? null : (pageLink?.slug ?? null),
      emails: brand.linkEmails === true,
      tiles,
      // Not built yet: the page says so, and leads with the visitor's pitch.
      idea: brand.idea
        ? { mode: brand.idea.mode, pitch: came ? { name: came.pitch.name, promise: came.pitch.promise } : null, from: came?.slug ?? null }
        : null,
    };
  },
});

/** An address the founder moved off: their current one, so the page can
 *  redirect. Null when it was never an address or its owner is gone. */
export const movedTo = query({
  args: { handle: v.string() },
  handler: async (ctx: QueryCtx, args) => {
    const handle = args.handle.toLowerCase().slice(0, 40);
    const row = await ctx.db.query("retiredHandles").withIndex("by_handle", (q) => q.eq("handle", handle)).first();
    if (!row?.userId) return null;
    const userId = row.userId;
    const brands = await ctx.db
      .query("brands")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .take(20);
    return brands.find((b) => b.linkHandle && b.linkHandle !== handle)?.linkHandle ?? null;
  },
});

/** Settings › Link page. */
export const mine = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const brand = await myBrandDoc(ctx);
    if (!brand) return null;
    const signups = await ctx.db
      .query("linkSignups")
      .withIndex("by_brandId_and_email", (q) => q.eq("brandId", brand._id))
      .take(SIGNUP_LIST_CAP + 1);
    const pageLink = await ctx.db.query("trackedLinks").withIndex("by_brandId", (q) => q.eq("brandId", brand._id)).first();
    return {
      handle: brand.linkHandle ?? null,
      suggested: toHandle(brand.name) || toHandle(siteHost(brand.url).split(".")[0] ?? ""),
      emails: brand.linkEmails === true,
      signups: Math.min(signups.length, SIGNUP_LIST_CAP),
      signupsCapped: signups.length > SIGNUP_LIST_CAP,
      pageClicks: pageLink?.clickCount ?? 0,
      tiktokBio: brand.tiktokBio ?? null,
      siteHost: siteHost(brand.url),
    };
  },
});

async function handleTaken(ctx: MutationCtx, handle: string, mine: Doc<"brands">): Promise<boolean> {
  const other = await ctx.db.query("brands").withIndex("by_linkHandle", (q) => q.eq("linkHandle", handle)).first();
  if (other && other._id !== mine._id) return true;
  // An address someone moved off (or a deleted account's) stays theirs.
  const retired = await ctx.db.query("retiredHandles").withIndex("by_handle", (q) => q.eq("handle", handle)).first();
  return !!retired && retired.userId !== mine.userId;
}

/** A free address made from `base` ("talkbill", then "talkbill-2", …). */
export async function freeHandle(ctx: MutationCtx, raw: string, brand: Doc<"brands">): Promise<string> {
  let base = raw;
  if (handleProblem(base)) base = `${base || "page"}-page`.replace(/^-/, "");
  let handle = base;
  for (let n = 2; (handleProblem(handle) || (await handleTaken(ctx, handle, brand))) && n < 12; n++) {
    handle = `${base.slice(0, 27)}-${n}`;
  }
  if (handleProblem(handle) || (await handleTaken(ctx, handle, brand))) {
    handle = `${base.slice(0, 24)}-${Math.random().toString(36).slice(2, 7)}`;
  }
  return handle;
}

/** An idea brand's own page: its product address until it has a website. */
export function ideaPageUrl(handle: string): string {
  return `${SITE}/p/${handle}`;
}

/** Create the page (address from the product name) or move it to a new address. */
export const claim = mutation({
  args: { handle: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args) => {
    const brand = await needPageBrand(ctx);
    let handle: string;
    if (args.handle !== undefined) {
      handle = args.handle.trim().toLowerCase();
      const problem = handleProblem(handle);
      if (problem) throw new ConvexError(problem);
      if (await handleTaken(ctx, handle, brand)) throw new ConvexError("That address is taken. Try another.");
    } else if (brand.linkHandle) {
      handle = brand.linkHandle;
    } else {
      handle = await freeHandle(ctx, toHandle(brand.name) || toHandle(siteHost(brand.url).split(".")[0] ?? ""), brand);
    }
    if (handle !== brand.linkHandle) {
      // An idea brand's address IS its page: the product url moves with it.
      await ctx.db.patch("brands", brand._id, { linkHandle: handle, ...(brand.idea ? { url: ideaPageUrl(handle) } : {}) });
      // Taking back one of their own old addresses: it's current again.
      const back = await ctx.db.query("retiredHandles").withIndex("by_handle", (q) => q.eq("handle", handle)).first();
      if (back) await ctx.db.delete("retiredHandles", back._id);
      if (brand.linkHandle) await retireHandle(ctx, brand.userId, brand.linkHandle);
    }
    await ensurePageLink(ctx, brand);
    return { handle };
  },
});

export const setEmails = mutation({
  args: { on: v.boolean() },
  handler: async (ctx: MutationCtx, args) => {
    const brand = await needPageBrand(ctx);
    await ctx.db.patch("brands", brand._id, { linkEmails: args.on });
    return null;
  },
});

/** Settings › Link page: the website in the founder's TikTok bio, if any.
 *  Optional (TikTok shows the field only to some accounts); empty clears it.
 *  Set: TikTok captions end with "Link in bio". Unset: with the product's
 *  address, so no caption points at a link that isn't there. */
export const setTiktokBio = mutation({
  args: { url: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    const brand = await needPageBrand(ctx);
    const clean = cleanBioUrl(args.url.slice(0, 1000));
    const problem = bioUrlProblem(clean);
    if (problem) throw new ConvexError(problem);
    await ctx.db.patch("brands", brand._id, { tiktokBio: clean || undefined });
    return null;
  },
});

/** A visitor joins the founder's list. Only the website's own form route can
 *  call it (server secret). Never says whether an address was already there. */
export const signup = mutation({
  args: {
    handle: v.string(),
    email: v.string(),
    secret: v.string(),
    visitor: v.optional(v.string()),
    referrerPlatform: v.optional(v.string()),
    // Idea pages: the video the visitor came from (?from=<slug>). Checked here,
    // never trusted: only this founder's own videos of this idea count.
    from: v.optional(v.string()),
  },
  handler: async (ctx: MutationCtx, args): Promise<{ ok: boolean; reason?: "off" | "invalid" | "limit" | "missing" }> => {
    if (!fromOurServer(args.secret)) return { ok: false, reason: "missing" };
    const brand = await ctx.db
      .query("brands")
      .withIndex("by_linkHandle", (q) => q.eq("linkHandle", args.handle.toLowerCase().slice(0, 40)))
      .first();
    if (!brand) return { ok: false, reason: "missing" };
    if (brand.linkEmails !== true) return { ok: false, reason: "off" };
    const email = cleanEmail(args.email.slice(0, 400));
    if (!isEmail(email)) return { ok: false, reason: "invalid" };
    const already = await ctx.db
      .query("linkSignups")
      .withIndex("by_brandId_and_email", (q) => q.eq("brandId", brand._id).eq("email", email))
      .first();
    if (already) return { ok: true };
    const visitor = args.visitor?.slice(0, 128);
    if (visitor) {
      const today = await ctx.db
        .query("linkSignups")
        .withIndex("by_brandId_and_visitor", (q) => q.eq("brandId", brand._id).eq("visitor", visitor))
        .take(SIGNUPS_PER_VISITOR_PER_DAY);
      if (today.length >= SIGNUPS_PER_VISITOR_PER_DAY) return { ok: false, reason: "limit" };
    }
    const came = await pitchFrom(ctx, brand, args.from);
    await ctx.db.insert("linkSignups", {
      brandId: brand._id,
      email,
      referrerPlatform: args.referrerPlatform?.slice(0, 20),
      ...(visitor ? { visitor } : {}),
      ...(came ? { linkSlug: came.slug, pitchId: came.pitch.id } : {}),
    });
    return { ok: true };
  },
});

/** The founder's list, for the CSV download. null while the lists are locked:
 *  a passkey or authenticator app opens them for a while (signupLock.ts). */
export const mySignups = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const brand = await myBrandDoc(ctx);
    if (!brand) return [];
    if (!listsOpen(await ctx.db.get("users", brand.userId))) return null;
    const rows = await ctx.db
      .query("linkSignups")
      .withIndex("by_brandId_and_email", (q) => q.eq("brandId", brand._id))
      .take(SIGNUP_LIST_CAP);
    return rows.map((r) => ({ email: r.email, joinedAt: r._creationTime, from: r.referrerPlatform ?? "" }));
  },
});

/** Delete up to one batch of a brand's sign-ups; returns how many were removed. */
export async function deleteSignups(ctx: MutationCtx, brandId: Id<"brands">, limit: number): Promise<number> {
  const rows = await ctx.db
    .query("linkSignups")
    .withIndex("by_brandId_and_email", (q) => q.eq("brandId", brandId))
    .take(limit);
  for (const r of rows) await ctx.db.delete("linkSignups", r._id);
  return rows.length;
}

export const deleteSignupsBatch = internalMutation({
  args: { brandId: v.id("brands") },
  handler: async (ctx: MutationCtx, args) => {
    const n = await deleteSignups(ctx, args.brandId, DELETE_BATCH);
    if (n === DELETE_BATCH) await ctx.scheduler.runAfter(0, internal.linkPage.deleteSignupsBatch, args);
    return null;
  },
});

/** Settings › Delete list. The rest follows within seconds if the list is long. */
export const deleteMySignups = mutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const brand = await myPageBrand(ctx);
    if (!brand) return null;
    const n = await deleteSignups(ctx, brand._id, DELETE_BATCH);
    if (n === DELETE_BATCH) await ctx.scheduler.runAfter(0, internal.linkPage.deleteSignupsBatch, { brandId: brand._id });
    return null;
  },
});
