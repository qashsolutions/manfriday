/**
 * Settings › Your data › Download: a copy of what Friday keeps about you.
 *
 * The browser asks for it in parts (exportStart, then exportRows page by page)
 * and builds one JSON file; nothing is written or stored on our side.
 *
 * Every field is on an allow-list below, never "the row minus secrets": a new
 * column (a token, a key, an internal id) stays out of the file until someone
 * adds it here on purpose. Never in it: posting tokens, the email-unsubscribe
 * token, sign-in ids, Stripe ids, internal costs, and the daily visitor codes
 * on taps and sign-ups (those are about other people, not you).
 */
import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { currentUserId } from "./users";
import { LISTS_LOCKED, listsOpen } from "./signupLock";

const SIGNED_OUT = "Sign in to download your data.";

async function me(ctx: QueryCtx): Promise<Doc<"users">> {
  const userId = await currentUserId(ctx);
  const user = userId ? await ctx.db.get("users", userId) : null;
  if (!user) throw new ConvexError(SIGNED_OUT);
  if (user.deletingAt) throw new ConvexError("This account is being deleted.");
  return user;
}

const linkUrl = (slug: string) => `https://manfriday.app/l/${slug}`;

/** The small parts, in one go: account, products, channels, reports, held addresses. */
export const exportStart = query({
  args: {},
  handler: async (ctx) => {
    const u = await me(ctx);
    const brands = await ctx.db.query("brands").withIndex("by_userId", (q) => q.eq("userId", u._id)).take(50);
    const products = [];
    for (const b of brands) {
      const pageLink = await ctx.db.query("trackedLinks").withIndex("by_brandId", (q) => q.eq("brandId", b._id)).first();
      products.push({
        id: b._id,
        made: b._creationTime,
        name: b.name,
        url: b.url,
        oneLiner: b.oneLiner,
        audience: b.audience,
        tone: b.tone,
        niche: b.niche,
        trendSpace: b.trendNiche ?? null,
        language: b.language,
        languageStyle: b.languageStyle ?? null,
        markets: b.markets ?? [],
        facts: b.facts ?? [],
        voice: b.voice ?? null,
        presenterPhoto: !!b.presenterImageId,
        presenterConsentAt: b.presenterConsentAt ?? null,
        screenshots: b.screenshotIds.length,
        goals: b.goals ?? [],
        goalsAt: b.goalsAt ?? null,
        launch: b.launch ?? null,
        landing: b.landing ?? null,
        siteLinks: b.siteLinks ?? null,
        idea: b.idea ?? null,
        linkPage: b.linkHandle
          ? {
              address: `https://manfriday.app/p/${b.linkHandle}`,
              emailSignups: b.linkEmails === true,
              tiktokBio: b.tiktokBio ?? null,
              notSureLink: pageLink ? { id: pageLink._id, url: linkUrl(pageLink.slug), taps: pageLink.clickCount ?? 0 } : null,
            }
          : null,
      });
    }
    const social = await ctx.db.query("socialAccounts").withIndex("by_userId", (q) => q.eq("userId", u._id)).take(10);
    const reports = await ctx.db.query("feedback").withIndex("by_userId", (q) => q.eq("userId", u._id)).order("desc").take(500);
    const held = await ctx.db.query("retiredHandles").withIndex("by_userId", (q) => q.eq("userId", u._id)).take(50);
    return {
      account: {
        email: u.email,
        joined: u._creationTime,
        timezone: u.timezone,
        plan: u.plan,
        tier: u.tier ?? null,
        term: u.term ?? null,
        foundingNumber: u.foundingNumber ?? null,
        planHistory: u.planLog ?? [],
        termStartsAt: u.termStartsAt ?? null,
        accessEndsAt: u.accessEndsAt ?? null,
        cancelAt: u.cancelAt ?? null,
        cardAddedAt: u.cardAddedAt ?? null,
        pausedUntil: u.pausedUntil ?? null,
        lastPauseStartedAt: u.lastPauseStartedAt ?? null,
        leftAt: u.leftAt ?? null,
        leftRefundCents: u.leftRefundCents ?? null,
        guestUntil: u.guestExpiresAt ?? null,
        videosUsedThisPeriod: u.videosUsedThisPeriod,
        periodStartsAt: u.periodStartsAt ?? null,
        topUpVideosLeft: u.topupVideos ?? 0,
        scheduleWhatIKeep: u.autoSchedule ?? null,
        postingMinutes: u.postMinutes ?? null,
        youtubeVisibility: u.youtubeVisibility ?? null,
        emailOptOut: u.emailOptOut === true,
      },
      products,
      connectedAccounts: social.map((a) => ({
        platform: a.platform,
        name: a.handle,
        channelId: a.platformUserId ?? null,
        status: a.status,
        connected: a._creationTime,
      })),
      reports: reports.map((f) => ({ at: f._creationTime, screen: f.page, message: f.message })),
      heldAddresses: held.map((h) => ({ address: `https://manfriday.app/p/${h.handle}`, since: h._creationTime })),
    };
  },
});

const part = v.union(
  v.literal("picks"),
  v.literal("posts"),
  v.literal("usage"),
  v.literal("requests"),
  v.literal("signups"),
  v.literal("taps"),
);

/** The long parts, a page at a time. `of` is a product id (signups) or a link id (taps). */
export const exportRows = query({
  args: { part, of: v.optional(v.string()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const u = await me(ctx);
    const done = { page: [] as unknown[], isDone: true, continueCursor: "" };

    if (args.part === "picks") {
      const r = await ctx.db
        .query("concepts")
        .withIndex("by_userId_and_status", (q) => q.eq("userId", u._id))
        .paginate(args.paginationOpts);
      return {
        ...r,
        page: r.page.map((c) => ({
          id: c._id,
          product: c.brandId,
          made: c._creationTime,
          status: c.status,
          language: c.language,
          languageStyle: c.languageStyle ?? null,
          words: c.slots ?? {},
          keptOrSkippedAt: c.swipedAt ?? null,
          pitch: c.pitchId ?? null,
          launchRole: c.launchRole ?? null,
          alsoInFrom: c.variantOf ?? null,
          paidFrom: c.billedFrom ?? null,
        })),
      };
    }

    if (args.part === "posts") {
      const r = await ctx.db.query("posts").withIndex("by_userId", (q) => q.eq("userId", u._id)).paginate(args.paginationOpts);
      const page = [];
      for (const p of r.page) {
        const pubs = await ctx.db.query("publications").withIndex("by_postId", (q) => q.eq("postId", p._id)).take(5);
        const platforms = [];
        for (const x of pubs) {
          const latest = await ctx.db
            .query("metrics")
            .withIndex("by_publicationId_and_capturedAt", (q) => q.eq("publicationId", x._id))
            .order("desc")
            .first();
          platforms.push({
            platform: x.platform,
            status: x.status,
            publishAt: x.publishAt,
            postedAt: x.postedAt ?? null,
            url: x.platform === "youtube" && x.platformPostId ? `https://www.youtube.com/shorts/${x.platformPostId}` : null,
            views: latest?.views ?? null,
            viewsAt: latest?.capturedAt ?? null,
          });
        }
        const link = await ctx.db.query("trackedLinks").withIndex("by_postId", (q) => q.eq("postId", p._id)).first();
        page.push({
          id: p._id,
          pick: p.conceptId,
          publishAt: p.publishAt,
          approved: p.approvedAt ?? null,
          youtubeVisibility: p.youtubeVisibility ?? null,
          captions: p.captionByPlatform ?? {},
          platforms,
          link: link ? { id: link._id, url: linkUrl(link.slug), goesTo: link.targetUrl, taps: link.clickCount ?? 0 } : null,
        });
      }
      return { ...r, page };
    }

    if (args.part === "usage") {
      const r = await ctx.db.query("creditLedger").withIndex("by_userId", (q) => q.eq("userId", u._id)).paginate(args.paginationOpts);
      return { ...r, page: r.page.map((l) => ({ at: l._creationTime, change: l.delta, reason: l.reason })) };
    }

    if (args.part === "requests") {
      const r = await ctx.db.query("pipelineRequests").withIndex("by_userId", (q) => q.eq("userId", u._id)).paginate(args.paginationOpts);
      return {
        ...r,
        page: r.page.map((q) => ({
          at: q._creationTime,
          kind: q.kind ?? "generate",
          url: q.url || null,
          ideaAnswers: q.idea ?? null,
          language: q.language ?? null,
          status: q.status,
        })),
      };
    }

    if (args.part === "signups") {
      const brandId = args.of ? ctx.db.normalizeId("brands", args.of) : null;
      const brand = brandId ? await ctx.db.get("brands", brandId) : null;
      if (!brand || brand.userId !== u._id) return done;
      // Other people's emails: only after a passkey/2FA check (signupLock.ts).
      if (!listsOpen(u)) throw new ConvexError(LISTS_LOCKED);
      const r = await ctx.db
        .query("linkSignups")
        .withIndex("by_brandId", (q) => q.eq("brandId", brand._id))
        .paginate(args.paginationOpts);
      return {
        ...r,
        page: r.page.map((s) => ({
          email: s.email,
          joined: s._creationTime,
          cameFrom: s.referrerPlatform ?? null,
          pitch: s.pitchId ?? null,
          video: s.linkSlug ? linkUrl(s.linkSlug) : null,
        })),
      };
    }

    // taps on one of your links
    const linkId = args.of ? ctx.db.normalizeId("trackedLinks", args.of) : null;
    if (!linkId || !(await ownsLink(ctx, linkId, u._id))) return done;
    const r = await ctx.db
      .query("linkClicks")
      .withIndex("by_linkId_and_clickedAt", (q) => q.eq("linkId", linkId))
      .paginate(args.paginationOpts);
    return { ...r, page: r.page.map((c) => ({ at: c.clickedAt, cameFrom: c.referrerPlatform ?? null })) };
  },
});

async function ownsLink(ctx: QueryCtx, linkId: Id<"trackedLinks">, userId: Id<"users">): Promise<boolean> {
  const link = await ctx.db.get("trackedLinks", linkId);
  if (!link) return false;
  if (link.postId) {
    const post = await ctx.db.get("posts", link.postId);
    return post?.userId === userId;
  }
  if (link.brandId) {
    const brand = await ctx.db.get("brands", link.brandId);
    return brand?.userId === userId;
  }
  return false;
}
