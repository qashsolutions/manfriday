import { ConvexError, v } from "convex/values";
import { env, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { SIGNED_OUT, currentUserId, knownTimezone } from "./users";
import { ensureGoogleAccessToken } from "./google";
import { createTrackedLink, withUtm } from "./links";
import { localDayKey, nextSlot, slotOnDay } from "../lib/schedule";
import { DEFAULT_POST_MINUTES, landingFor, launchRun } from "../lib/goals";
import { DEFAULT_YOUTUBE_VISIBILITY, LEGACY_YOUTUBE_VISIBILITY, tiktokCaption } from "../lib/link-page";
import { dailyUploadLimit, nextQuotaDayStart, quotaDay, quotaDayBounds, shiftDays, uploadsKey } from "./youtubeQuota";

// Contract 3 spine: posts → publications; a minute-cron scans by_due and runs
// the platform adapter. v1 adapter = TikTok draft-to-inbox (FILE_UPLOAD), the
// pre-audit path; direct post + YouTube land as the approvals clear.

const MAX_ATTEMPTS = 3;
const youtubeVisibility = v.union(v.literal("public"), v.literal("unlisted"), v.literal("private"));
const MAX_QUOTA_DEFERRALS = 5;

/** Can one more YouTube upload fit in the quota day containing `ts`?
 *  Uploads have their own daily bucket (convex/youtubeQuota.ts), shared by the
 *  whole project: used = uploads already made that day; reserved = uploads
 *  already queued for that day, across ALL users. */
async function youtubeCapacity(ctx: QueryCtx | MutationCtx, ts: number, exclude?: Id<"publications">) {
  const row = await ctx.db.query("quotaCounters").withIndex("by_key", (q) => q.eq("key", uploadsKey(ts))).first();
  const limit = row?.limit ?? dailyUploadLimit(env.YOUTUBE_DAILY_UPLOADS);
  const { start, end } = quotaDayBounds(ts);
  let reserved = 0;
  for (const status of ["queued", "publishing"] as const) {
    const pubs = await ctx.db
      .query("publications")
      .withIndex("by_status_and_publishAt", (q) => q.eq("status", status).gte("publishAt", start).lt("publishAt", end))
      .take(500);
    reserved += pubs.filter((p) => p.platform === "youtube" && p._id !== exclude).length;
  }
  return { ok: (row?.used ?? 0) + reserved + 1 <= limit, day: quotaDay(ts) };
}

/** The first time at or after `ts` (same wall-clock, later day) with room for a YouTube upload. */
async function nextOpenYoutubeSlot(ctx: QueryCtx | MutationCtx, ts: number): Promise<number | null> {
  for (let d = 1; d <= 14; d++) {
    const candidate = shiftDays(ts, d);
    if ((await youtubeCapacity(ctx, candidate)).ok) return candidate;
  }
  return null;
}

/** Where an already-approved YouTube upload that has to move (a pause ending,
 *  a quota deferral) should land: `ts` if that quota day has room, else the
 *  first later day that does. Never onto a full day; if a fortnight is full,
 *  `ts` stands and the publish-time quota deferral takes over. */
export async function youtubeTimeWithRoom(ctx: MutationCtx, ts: number, exclude: Id<"publications">): Promise<number> {
  if ((await youtubeCapacity(ctx, ts, exclude)).ok) return ts;
  for (let d = 1; d <= 14; d++) {
    const candidate = shiftDays(ts, d);
    if ((await youtubeCapacity(ctx, candidate, exclude)).ok) return candidate;
  }
  return ts;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The queued uploads and their posts, from `from` on, in time order. */
async function queuedFrom(ctx: MutationCtx, userId: Id<"users">, from: number) {
  const posts = await ctx.db
    .query("posts")
    .withIndex("by_userId_and_publishAt", (q) => q.eq("userId", userId).gte("publishAt", from))
    .take(300);
  const out: Array<{ post: Doc<"posts">; pubs: Doc<"publications">[] }> = [];
  for (const post of posts) {
    const pubs = (await ctx.db.query("publications").withIndex("by_postId", (q) => q.eq("postId", post._id)).take(5)).filter(
      (p) => p.status === "queued",
    );
    if (pubs.length > 0) out.push({ post, pubs });
  }
  return out;
}

/** A pause slides the founder's whole upcoming calendar back by its length, so
 *  posts keep their one-a-day spacing instead of all going out the moment it
 *  ends ("the paused days are added to your term"). YouTube uploads still only
 *  land on a quota day with room. */
export async function slideForPause(ctx: MutationCtx, userId: Id<"users">, now: number, lengthMs: number) {
  for (const { post, pubs } of await queuedFrom(ctx, userId, now - DAY_MS)) {
    for (const p of pubs) {
      const base = Math.max(p.publishAt, now); // an overdue one would have gone out now
      const to = base + lengthMs;
      await ctx.db.patch("publications", p._id, {
        publishAt: p.platform === "youtube" ? await youtubeTimeWithRoom(ctx, to, p._id) : to,
        heldFrom: base,
        lastError: "PAUSED_HELD",
      });
    }
    await ctx.db.patch("posts", post._id, { publishAt: Math.max(post.publishAt, now) + lengthMs });
  }
}

/** Resuming early: everything the pause slid back comes forward by the days
 *  not used. A post the safety net held at the pause end (one scheduled into
 *  the pause by hand) goes out now. */
export async function slideBackAfterPause(ctx: MutationCtx, userId: Id<"users">, pauseStart: number, pausedUntil: number, at: number) {
  const unused = Math.max(0, pausedUntil - at);
  for (const { post, pubs } of await queuedFrom(ctx, userId, pauseStart - DAY_MS)) {
    let moved = false;
    for (const p of pubs) {
      if (!(p.lastError ?? "").startsWith("PAUSED_HELD")) continue;
      const to = p.heldFrom !== undefined ? Math.max(p.heldFrom + (at - pauseStart), at) : at;
      await ctx.db.patch("publications", p._id, {
        publishAt: p.platform === "youtube" ? await youtubeTimeWithRoom(ctx, to, p._id) : to,
        heldFrom: undefined,
        lastError: undefined,
      });
      moved = true;
    }
    if (moved) await ctx.db.patch("posts", post._id, { publishAt: Math.max(post.publishAt - unused, at) });
  }
}

/** How far ahead a post can be booked. */
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

/** For the Calendar: is there room on YouTube at `publishAt`? If not, when is the next open slot? */
export const youtubeSlot = query({
  args: { publishAt: v.number() },
  handler: async (ctx: QueryCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) return null;
    const cap = await youtubeCapacity(ctx, args.publishAt);
    if (cap.ok) return { ok: true as const, nextOpenAt: null };
    return { ok: false as const, nextOpenAt: await nextOpenYoutubeSlot(ctx, args.publishAt) };
  },
});

/** Create the post + one publication per eligible account. Shared by the user's
 *  own "Schedule" button and by the automatic scheduling of a kept video. */
async function createPost(ctx: MutationCtx, userId: Id<"users">, conceptId: Id<"concepts">, requestedAt: number, approved: boolean) {
    if (!Number.isFinite(requestedAt)) throw new ConvexError("Pick a date and time to post.");
    if (requestedAt > Date.now() + MAX_AHEAD_MS) throw new ConvexError("Pick a time within the next year.");
    // A time already gone means "as soon as possible": it is due now, so it
    // counts against today's YouTube quota, not some past day's.
    const publishAt = Math.max(requestedAt, Date.now());
    const concept = await ctx.db.get("concepts", conceptId);
    if (!concept || concept.userId !== userId) throw new ConvexError("not your concept");
    if (concept.status !== "rendered" || !concept.videoId) {
      throw new ConvexError("concept isn't fully rendered yet");
    }
    const already = await ctx.db
      .query("posts")
      .withIndex("by_userId_and_conceptId", (q) => q.eq("userId", userId).eq("conceptId", conceptId))
      .first();
    if (already) throw new ConvexError("this video is already scheduled");
    const accounts = await ctx.db
      .query("socialAccounts")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .filter((q) => q.eq(q.field("status"), "connected"))
      .take(10);
    // D1: slideshows are TikTok-only; hook/avatar videos cross-post to Shorts.
    const template = await ctx.db.get("trendTemplates", concept.templateId);
    const targets = accounts.filter(
      (a) => a.platform === "tiktok" || (a.platform === "youtube" && template?.format !== "slideshow"),
    );
    if (targets.length === 0) throw new ConvexError("connect a TikTok or YouTube account first");

    // Compliance rule 7: never schedule past the day's YouTube quota. The limit is
    // shared by every user until the audit clears, so the Calendar offers the
    // next open day instead of letting the upload fail at publish time.
    if (targets.some((a) => a.platform === "youtube")) {
      const cap = await youtubeCapacity(ctx, publishAt);
      if (!cap.ok) {
        const next = await nextOpenYoutubeSlot(ctx, publishAt);
        throw new ConvexError(`QUOTA_FULL|${next ?? ""}|YouTube's upload limit for that day is already spoken for.`);
      }
    }

    const caption: string = (concept.slots as Record<string, string>).caption ?? "";
    const owner = await ctx.db.get("users", userId);
    const postId = await ctx.db.insert("posts", {
      userId,
      conceptId: conceptId,
      publishAt: publishAt,
      captionByPlatform: { tiktok: caption, youtube: caption },
      youtubeVisibility: owner?.youtubeVisibility ?? DEFAULT_YOUTUBE_VISIBILITY,
      ...(approved ? { approvedAt: Date.now() } : {}),
    });
    // North star: every post carries a tracked link to the user's product. No
    // platform lets a viewer tap a link in a TikTok caption or a Shorts
    // description, so the tap happens on the link page (bio / channel links),
    // where this video's tile carries this same link. The YouTube description
    // keeps the URL, readable and copyable. TikTok keeps the words only: its
    // last line ("Link in bio", or the product's address when the founder has
    // no bio website) is added when the caption is handed over (tiktokCaption).
    const brand = await ctx.db.get("brands", concept.brandId);
    if (brand?.url) {
      // Where the tap lands: the top goal's page (sign-up, pricing), else the site.
      const short = await createTrackedLink(ctx, postId, withUtm(landingFor(brand)), !!brand.idea);
      await ctx.db.patch("posts", postId, {
        captionByPlatform: {
          tiktok: caption,
          youtube: `${caption}\n\n${short}`,
        },
      });
    }
    const publicationIds = [];
    for (const account of targets) {
      const publicationId = await ctx.db.insert("publications", {
        postId,
        accountId: account._id,
        platform: account.platform,
        status: "queued",
        publishAt: publishAt,
        attempts: 0,
        idempotencyKey: "",
      });
      await ctx.db.patch("publications", publicationId, { idempotencyKey: publicationId });
      publicationIds.push(publicationId);
    }
    return { postId, publicationIds };
}

/** Schedule a rendered concept at a time the user picked. Slideshows are TikTok-only (D1). */
export const schedulePost = mutation({
  args: { conceptId: v.id("concepts"), publishAt: v.number() },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    // Pressing Schedule is the confirmation; it still records one.
    return await createPost(ctx, userId, args.conceptId, args.publishAt, true);
  },
});

/** The slot for a kept launch-run pick: its role's day at the posting time,
 *  when the brand still has the launch goal, that day is ahead, and no post
 *  for the same role is booked yet. Null otherwise. */
async function launchRoleSlot(
  ctx: MutationCtx,
  concept: Doc<"concepts">,
  upcoming: Doc<"posts">[],
  timezone: string,
  minutes: number,
  from: number,
): Promise<number | null> {
  if (!concept.launchRole) return null;
  const brand = await ctx.db.get("brands", concept.brandId);
  if (!brand?.launch?.day || !(brand.goals ?? []).includes("launch")) return null;
  const run = launchRun(brand.launch.day, localDayKey(timezone, from));
  const day = run.find((r) => r.role === concept.launchRole)?.day;
  if (!day) return null;
  for (const p of upcoming) {
    if (p.conceptId === concept._id) continue;
    const other = await ctx.db.get("concepts", p.conceptId);
    if (other?.launchRole === concept.launchRole && other.brandId === concept.brandId && p._creationTime >= brand.launch.setAt) return null;
  }
  return slotOnDay(timezone, day, from, minutes);
}

/** The automatic half of "keep it and it's on your calendar": called when a
 *  final render lands. Silent by design — a missing account or a full quota
 *  leaves the video in "ready to schedule" rather than failing in the user's face. */
export const autoSchedule = internalMutation({
  args: { conceptId: v.id("concepts") },
  handler: async (ctx: MutationCtx, args) => {
    const concept = await ctx.db.get("concepts", args.conceptId);
    if (!concept || concept.status !== "rendered" || !concept.videoId) return null;
    const user = await ctx.db.get("users", concept.userId);
    if (!user || user.autoSchedule === false) return null;

    // Already scheduled? Never double-book.
    const already = await ctx.db
      .query("posts")
      .withIndex("by_userId_and_conceptId", (q) => q.eq("userId", concept.userId).eq("conceptId", args.conceptId))
      .first();
    if (already) return null;

    // Days that already have a post, from yesterday on (one a day).
    const upcoming = await ctx.db
      .query("posts")
      .withIndex("by_userId_and_publishAt", (q) => q.eq("userId", concept.userId).gt("publishAt", Date.now() - 24 * 60 * 60 * 1000))
      .take(500);
    const timezone = knownTimezone(user.timezone);
    const minutes = user.postMinutes ?? DEFAULT_POST_MINUTES;
    const taken = upcoming.map((p) => localDayKey(timezone, p.publishAt));
    // Paused: book from the day the pause ends, so kept videos post after it.
    const from = Math.max(Date.now(), user.pausedUntil ?? 0);
    // A launch-run pick goes on its role's day (teaser, reveal, demo), the
    // first one kept for that role; the rest, and any day already gone, take
    // the next free slot like every other keep.
    const onRoleDay = await launchRoleSlot(ctx, concept, upcoming, timezone, minutes, from);
    let at = onRoleDay ?? nextSlot(timezone, from, taken, 60, minutes);

    // Respect the shared YouTube ceiling: move to the first day with room. Only
    // when this video goes to YouTube at all: a TikTok-only founder, or a
    // slideshow (D1), isn't held back by everyone else's uploads.
    const template = await ctx.db.get("trendTemplates", concept.templateId);
    const hasYoutube = (
      await ctx.db
        .query("socialAccounts")
        .withIndex("by_userId", (q) => q.eq("userId", concept.userId))
        .take(10)
    ).some((a) => a.platform === "youtube" && a.status === "connected");
    if (hasYoutube && template?.format !== "slideshow" && !(await youtubeCapacity(ctx, at)).ok) {
      const open = await nextOpenYoutubeSlot(ctx, at);
      if (!open) return null; // nothing free for a fortnight; leave it for the user
      at = open;
    }
    try {
      // Scheduled, NOT approved: Friday books the slot, the user confirms before it posts.
      const made = await createPost(ctx, concept.userId, args.conceptId, at, false);
      await ctx.scheduler.runAfter(0, internal.email.approvalNeeded, { postId: made.postId });
      return made;
    } catch {
      return null; // no connected account yet, or a race — the Calendar still shows it
    }
  },
});

/** The user's queue, for the Calendar screen. */
export const myQueue = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) return [];
    const pausedNow = ((await ctx.db.get("users", userId))?.pausedUntil ?? 0) > Date.now();
    const recent = await ctx.db
      .query("posts")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .order("desc")
      .take(50);
    // Every post still waiting for approval must be on screen, however long
    // ago it was booked: its own Approve button is the only way to confirm it
    // (rule 2: no bulk approval).
    const upcoming = await ctx.db
      .query("posts")
      .withIndex("by_userId_and_publishAt", (q) => q.eq("userId", userId).gt("publishAt", Date.now() - 24 * 60 * 60 * 1000))
      .take(200);
    const listed = new Set(recent.map((p) => p._id));
    const posts = [...recent, ...upcoming.filter((p) => !p.approvedAt && !listed.has(p._id))].sort((a, b) => b._creationTime - a._creationTime);
    const out = [];
    const brands = new Map<Id<"brands">, Doc<"brands"> | null>();
    for (const post of posts) {
      const pubs = await ctx.db
        .query("publications")
        .withIndex("by_postId", (q) => q.eq("postId", post._id))
        .take(5);
      const concept = await ctx.db.get("concepts", post.conceptId);
      if (concept && !brands.has(concept.brandId)) brands.set(concept.brandId, await ctx.db.get("brands", concept.brandId));
      const brand = concept ? (brands.get(concept.brandId) ?? null) : null;
      const link = await ctx.db
        .query("trackedLinks")
        .withIndex("by_postId", (q) => q.eq("postId", post._id))
        .first();
      out.push({
        id: post._id,
        publishAt: post.publishAt,
        approved: !!post.approvedAt,
        link: link ? `manfriday.app/l/${link.slug}` : null,
        clicks: link?.clickCount ?? 0,
        // TikTok's draft upload can't carry a caption: the Calendar hands it over,
        // ending as the founder's bio setting says today. The words come from the
        // concept (fixed once kept); older posts stored a tracked URL after them.
        tiktokCaption:
          tiktokCaption(
            ((concept?.slots as Record<string, string>) ?? {}).caption ??
              ((post.captionByPlatform as Record<string, string>) ?? {}).tiktok ??
              "",
            { language: concept?.language ?? "en", bio: brand?.tiktokBio, siteUrl: brand?.url },
          ) || null,
        youtubeVisibility: post.youtubeVisibility ?? LEGACY_YOUTUBE_VISIBILITY,
        hook:
          ((concept?.slots as Record<string, string>) ?? {}).hook ??
          ((concept?.slots as Record<string, string>) ?? {}).hook_text ??
          "",
        publications: await Promise.all(
          pubs.map(async (p) => {
            // Latest daily snapshot (YouTube only for now) — shown on the queue chip.
            const latest = await ctx.db
              .query("metrics")
              .withIndex("by_publicationId_and_capturedAt", (q) => q.eq("publicationId", p._id))
              .order("desc")
              .first();
            return {
              id: p._id,
              platform: p.platform,
              status: p.status,
              publishAt: p.publishAt,
              // Pushed to the next quota day after YouTube said the daily limit was hit.
              deferred: p.status === "queued" && (p.lastError ?? "").startsWith("QUOTA_DEFERRED"),
              // Slid back by a pause that is still on (once it ends, it's just scheduled).
              held: pausedNow && p.status === "queued" && (p.lastError ?? "").startsWith("PAUSED_HELD"),
              posted: p.postedAt !== undefined,
              error: p.lastError ?? null,
              views: latest?.views ?? null,
            };
          }),
        ),
      });
    }
    return out;
  },
});

/** Public, unlisted or private on YouTube — changeable until the upload starts. */
export const setPostVisibility = mutation({
  args: { postId: v.id("posts"), visibility: youtubeVisibility },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.userId !== userId) throw new ConvexError("not your post");
    const pubs = await ctx.db.query("publications").withIndex("by_postId", (q) => q.eq("postId", args.postId)).take(5);
    const youtube = pubs.filter((p) => p.platform === "youtube");
    if (youtube.length === 0) throw new ConvexError("this post doesn't go to YouTube");
    if (youtube.some((p) => p.status !== "queued")) {
      throw new ConvexError("That one is already on YouTube. Change it in YouTube Studio.");
    }
    await ctx.db.patch("posts", args.postId, { youtubeVisibility: args.visibility });
    return null;
  },
});

/** The confirmation. One tap on a video Friday scheduled, or on all of them. */
export const approvePost = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.userId !== userId) throw new ConvexError("not your post");
    if (post.approvedAt) return null;
    await ctx.db.patch("posts", args.postId, { approvedAt: Date.now() });
    return null;
  },
});

/** Calendar › Posted it: the founder posted their TikTok draft (TikTok doesn't
 *  tell us). From then on it shows on their link page. `posted: false` undoes
 *  a mistaken tap. */
export const markTiktokPosted = mutation({
  args: { publicationId: v.id("publications"), posted: v.boolean() },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    const pub = await ctx.db.get("publications", args.publicationId);
    const post = pub ? await ctx.db.get("posts", pub.postId) : null;
    if (!pub || !post || post.userId !== userId) throw new ConvexError("not your post");
    if (pub.platform !== "tiktok" || pub.status !== "draft_fallback") throw new ConvexError("Only a TikTok draft can be marked as posted.");
    await ctx.db.patch("publications", pub._id, { postedAt: args.posted ? (pub.postedAt ?? Date.now()) : undefined });
    return null;
  },
});

/** Undo an approval while it is still waiting. */
export const unapprovePost = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    const post = await ctx.db.get("posts", args.postId);
    if (!post || post.userId !== userId) throw new ConvexError("not your post");
    const pubs = await ctx.db.query("publications").withIndex("by_postId", (q) => q.eq("postId", args.postId)).take(5);
    if (pubs.some((p) => p.status !== "queued")) throw new ConvexError("that one has already gone out");
    await ctx.db.patch("posts", args.postId, { approvedAt: undefined });
    return null;
  },
});

export const duePublications = internalQuery({
  args: { now: v.number() },
  handler: async (ctx: QueryCtx, args) => {
    const due = await ctx.db
      .query("publications")
      .withIndex("by_status_and_publishAt", (q) => q.eq("status", "queued").lte("publishAt", args.now))
      .take(20);
    const ready = [];
    for (const pub of due) {
      // The approval gate: an unconfirmed post waits, however overdue it is.
      const post = await ctx.db.get("posts", pub.postId);
      if (post?.approvedAt) ready.push(pub._id);
      if (ready.length >= 5) break;
    }
    return ready;
  },
});

export const markPublishing = internalMutation({
  args: { publicationId: v.id("publications") },
  handler: async (ctx: MutationCtx, args) => {
    const pub = await ctx.db.get("publications", args.publicationId);
    if (!pub || pub.status !== "queued") return null;
    // Paused plan: Friday holds the queue and posts when the pause ends.
    const heldPost = await ctx.db.get("posts", pub.postId);
    // Defence in depth: never publish an unconfirmed post, even if something
    // else queued it. This is the attestation we signed with Google.
    if (!heldPost?.approvedAt) return null;
    const owner = heldPost ? await ctx.db.get("users", heldPost.userId) : null;
    if (owner?.pausedUntil && owner.pausedUntil > Date.now()) {
      const resumeAt = pub.platform === "youtube" ? await youtubeTimeWithRoom(ctx, owner.pausedUntil, pub._id) : owner.pausedUntil;
      await ctx.db.patch("publications", args.publicationId, { publishAt: resumeAt, lastError: "PAUSED_HELD" });
      return null;
    }
    await ctx.db.patch("publications", args.publicationId, {
      status: "publishing",
      attempts: pub.attempts + 1,
    });
    const post = await ctx.db.get("posts", pub.postId);
    const concept = post ? await ctx.db.get("concepts", post.conceptId) : null;
    const videoUrl = concept?.videoId ? await ctx.storage.getUrl(concept.videoId) : null;
    const slots = (concept?.slots as Record<string, string>) ?? {};
    const brand = concept ? await ctx.db.get("brands", concept.brandId) : null;
    return {
      accountId: pub.accountId,
      platform: pub.platform,
      attempts: pub.attempts + 1,

      caption:
        pub.platform === "tiktok" && concept
          ? tiktokCaption(slots.caption ?? "", { language: concept.language, bio: brand?.tiktokBio, siteUrl: brand?.url })
          : post
            ? ((post.captionByPlatform as Record<string, string>)[pub.platform] ?? "")
            : "",
      title: slots.hook ?? slots.hook_text ?? "",
      privacy: post?.youtubeVisibility ?? LEGACY_YOUTUBE_VISIBILITY,
      videoUrl,
      idempotencyKey: pub.idempotencyKey,
    };
  },
});

export const finishPublish = internalMutation({
  args: {
    publicationId: v.id("publications"),
    outcome: v.union(v.literal("draft_fallback"), v.literal("live"), v.literal("retryable"), v.literal("deferred"), v.literal("fatal")),
    platformPostId: v.optional(v.string()),
    error: v.optional(v.string()),
    retryAt: v.optional(v.number()),
  },
  handler: async (ctx: MutationCtx, args) => {
    const pub = await ctx.db.get("publications", args.publicationId);
    if (!pub) return null;
    if (args.outcome === "live" || args.outcome === "draft_fallback") {
      await ctx.db.patch("publications", args.publicationId, {
        status: args.outcome,
        platformPostId: args.platformPostId,
        lastError: undefined,
      });
      await ctx.scheduler.runAfter(0, internal.email.postLive, {
        postId: pub.postId,
        platform: pub.platform,
        draft: args.outcome === "draft_fallback",
      });
    } else if (args.outcome === "deferred" && args.retryAt !== undefined && pub.attempts <= MAX_QUOTA_DEFERRALS) {
      // YouTube's daily quota is spent; the same approved upload waits for the
      // next quota day that still has room (not one already spoken for).
      await ctx.db.patch("publications", args.publicationId, {
        status: "queued",
        publishAt: await youtubeTimeWithRoom(ctx, args.retryAt, pub._id),
        lastError: `QUOTA_DEFERRED: ${args.error ?? ""}`.slice(0, 400),
      });
    } else if (args.outcome === "retryable" && pub.attempts < MAX_ATTEMPTS) {
      // backoff: 2m, 10m, 60m (contract 3)
      const delays = [2, 10, 60];
      const delayMin = delays[Math.min(pub.attempts - 1, delays.length - 1)];
      await ctx.db.patch("publications", args.publicationId, {
        status: "queued",
        publishAt: Date.now() + delayMin * 60 * 1000,
        lastError: args.error,
      });
    } else {
      await ctx.db.patch("publications", args.publicationId, { status: "failed", lastError: args.error });
      const post = await ctx.db.get("posts", pub.postId);
      if (post) {
        await ctx.scheduler.runAfter(0, internal.alerts.raise, {
          kind: "publish_failed",
          message: `${pub.platform} post failed after ${pub.attempts} attempts: ${args.error ?? "unknown"}`.slice(0, 900),
          userId: post.userId,
          refId: args.publicationId,
        });
      }
    }
    return null;
  },
});

/** TikTok adapter: draft-to-inbox via FILE_UPLOAD (works pre-audit; direct
 *  post switches on when the review clears). */
export const publishOne = internalAction({
  args: { publicationId: v.id("publications") },
  handler: async (ctx: ActionCtx, args): Promise<null> => {
    const job = await ctx.runMutation(internal.publishing.markPublishing, {
      publicationId: args.publicationId,
    });
    if (!job) return null;

    const fail = async (outcome: "retryable" | "fatal", error: string) => {
      await ctx.runMutation(internal.publishing.finishPublish, {
        publicationId: args.publicationId,
        outcome,
        error: error.slice(0, 400),
      });
    };

    try {
      const account: Doc<"socialAccounts"> | null = await ctx.runQuery(
        internal.oauth.getAccountForPublish,
        { accountId: job.accountId as Id<"socialAccounts"> },
      );
      if (!account || account.status !== "connected" || !account.accessToken) {
        return await fail("fatal", "AUTH_EXPIRED: account not connected"), null;
      }
      if (!job.videoUrl) {
        return await fail("fatal", "MEDIA_REJECTED: video missing"), null;
      }

      const videoResp = await fetch(job.videoUrl);
      const video = await videoResp.arrayBuffer();

      if (account.platform === "youtube") {
        // Google access tokens expire hourly — refresh when near-dead (shared helper
        // wipes the stored tokens if Google refuses, per the retention rule).
        const fresh = await ensureGoogleAccessToken(ctx, account);
        if (fresh.token === null) {
          return await fail("fatal", `AUTH_EXPIRED: ${fresh.reason}`), null;
        }
        const accessToken = fresh.token;

        // Resumable upload. ≤3min vertical video lands as a Short automatically.
        // Visibility is the user's choice for this post (Settings default, public
        // unless changed); posts made before the setting existed stay private.
        const title = (job.title || job.caption || "Man Friday post").slice(0, 95);
        const initResp = await fetch(
          "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
              "X-Upload-Content-Type": "video/mp4",
              "X-Upload-Content-Length": String(video.byteLength),
            },
            body: JSON.stringify({
              snippet: { title, description: job.caption, categoryId: "22" },
              status: { privacyStatus: job.privacy, selfDeclaredMadeForKids: false },
            }),
          },
        );
        if (!initResp.ok) {
          const text = (await initResp.text()).slice(0, 300);
          if (initResp.status === 401) {
            await ctx.runMutation(internal.oauth.markAuthExpired, { accountId: account._id });
            return await fail("fatal", `AUTH_EXPIRED: ${text}`), null;
          }
          if (initResp.status === 403 && /quota/i.test(text)) {
            // The day's quota is spent (refills at midnight Pacific): wait for the next quota day.
            await ctx.runMutation(internal.publishing.finishPublish, {
              publicationId: args.publicationId,
              outcome: "deferred",
              retryAt: nextQuotaDayStart(Date.now()),
              error: text.slice(0, 200),
            });
            return null;
          }
          // A refused call still costs quota.
          await ctx.runMutation(internal.stats.countUpload, {});
          return await fail(initResp.status >= 500 ? "retryable" : "fatal", `${initResp.status}: ${text}`), null;
        }
        // The insert is accepted at init: the upload counts whether or not the PUT completes.
        await ctx.runMutation(internal.stats.countUpload, {});
        const uploadUrl = initResp.headers.get("Location");
        if (!uploadUrl) {
          return await fail("retryable", "TRANSIENT: no resumable upload URL"), null;
        }
        const putResp = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": "video/mp4", "Content-Length": String(video.byteLength) },
          body: video,
        });
        if (!putResp.ok) {
          return await fail("retryable", `TRANSIENT: upload ${putResp.status}`), null;
        }
        const uploaded = (await putResp.json()) as { id?: string };
        await ctx.runMutation(internal.publishing.finishPublish, {
          publicationId: args.publicationId,
          outcome: "live",
          platformPostId: uploaded.id,
        });
        return null;
      }

      // TikTok access tokens live 24h; refresh tokens rotate on every refresh.
      let tiktokToken = account.accessToken;
      if (account.expiresAt < Date.now() + 60_000) {
        if (!account.refreshToken) {
          await ctx.runMutation(internal.oauth.markAuthExpired, { accountId: account._id });
          return await fail("fatal", "AUTH_EXPIRED: no refresh token"), null;
        }
        const rBody = new URLSearchParams({
          client_key: env.TIKTOK_CLIENT_KEY ?? "",
          client_secret: env.TIKTOK_CLIENT_SECRET ?? "",
          grant_type: "refresh_token",
          refresh_token: account.refreshToken,
        });
        const rResp = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: rBody.toString(),
        });
        const r = (await rResp.json()) as {
          access_token?: string;
          expires_in?: number;
          refresh_token?: string;
          error?: string;
          error_description?: string;
        };
        if (!rResp.ok || !r.access_token) {
          await ctx.runMutation(internal.oauth.markAuthExpired, { accountId: account._id });
          return await fail("fatal", `AUTH_EXPIRED: tiktok refresh failed (${r.error_description ?? r.error ?? rResp.status})`), null;
        }
        tiktokToken = r.access_token;
        await ctx.runMutation(internal.oauth.updateTokens, {
          accountId: account._id,
          accessToken: tiktokToken,
          expiresAt: Date.now() + (r.expires_in ?? 86400) * 1000,
          refreshToken: r.refresh_token,
        });
      }

      // inbox (draft) upload init
      const initResp = await fetch("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tiktokToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          source_info: {
            source: "FILE_UPLOAD",
            video_size: video.byteLength,
            chunk_size: video.byteLength,
            total_chunk_count: 1,
          },
        }),
      });
      const init = (await initResp.json()) as {
        data?: { publish_id?: string; upload_url?: string };
        error?: { code?: string; message?: string };
      };
      if (!initResp.ok || !init.data?.upload_url) {
        const code = init.error?.code ?? String(initResp.status);
        const msg = `${code}: ${init.error?.message ?? "init failed"}`;
        const retryable = initResp.status >= 500 || code === "rate_limit_exceeded";
        return await fail(retryable ? "retryable" : "fatal", msg), null;
      }

      const putResp = await fetch(init.data.upload_url, {
        method: "PUT",
        headers: {
          "Content-Type": "video/mp4",
          "Content-Range": `bytes 0-${video.byteLength - 1}/${video.byteLength}`,
        },
        body: video,
      });
      if (!putResp.ok) {
        return await fail("retryable", `TRANSIENT: upload ${putResp.status}`), null;
      }

      await ctx.runMutation(internal.publishing.finishPublish, {
        publicationId: args.publicationId,
        outcome: "draft_fallback",
        platformPostId: init.data.publish_id,
      });
      return null;
    } catch (err) {
      await fail("retryable", `TRANSIENT: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  },
});

export const publishDue = internalMutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const due: Id<"publications">[] = await ctx.runQuery(internal.publishing.duePublications, {
      now: Date.now(),
    });
    for (const publicationId of due) {
      await ctx.scheduler.runAfter(0, internal.publishing.publishOne, { publicationId });
    }
    return due.length;
  },
});
