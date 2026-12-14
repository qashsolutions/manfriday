import { query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { currentUserId, knownTimezone } from "./users";
import {
  LAUNCH_OFFSETS,
  LAUNCH_ROLES,
  addDays,
  goalSpec,
  landingFor,
  launchRun,
  patternWeights,
  shortUrl,
  type GoalKey,
  type LaunchRole,
} from "../lib/goals";
import { SIGNUP_LIST_CAP, tiktokCaption } from "../lib/link-page";
import { IDEA_MIN_VIEWS, ideaVerdict } from "../lib/idea";
import { addLocalDays, localDayKey, zonedTimeToUtc } from "../lib/schedule";

/** Home = Today (design/HomeToday.dc.html; plan Phase 7 step 1b): what to do
 *  today, what yesterday brought (led by the founder's top goal), the launch
 *  run, and fresh picks. Every count is a plain lookup; nothing is estimated. */

const DAY = 24 * 60 * 60 * 1000;
const KEPT = ["kept", "render_queued", "rendered"];

type Slots = Record<string, string>;
const hookOf = (s: Slots) => s.hook ?? s.hook_text ?? s.hook_overlay ?? Object.values(s)[0] ?? "";

async function clicksBetween(ctx: QueryCtx, linkId: Id<"trackedLinks">, from: number, to: number): Promise<number> {
  const rows = await ctx.db
    .query("linkClicks")
    .withIndex("by_linkId_and_clickedAt", (q) => q.eq("linkId", linkId).gte("clickedAt", from).lt("clickedAt", to))
    .take(500);
  return rows.length;
}

export const myToday = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get("users", userId);
    if (!user) return null;
    const brand = await ctx.db.query("brands").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").first();
    if (!brand) return { brand: null } as const;

    const tz = knownTimezone(user.timezone);
    const now = Date.now();
    const todayKey = localDayKey(tz, now);
    const startOf = (key: string) => zonedTimeToUtc(tz, key, 0, 0);
    const todayStart = startOf(todayKey);
    const tomorrowStart = startOf(addLocalDays(tz, todayKey, 1));
    const yesterdayStart = startOf(addLocalDays(tz, todayKey, -1));
    const dayBeforeStart = startOf(addLocalDays(tz, todayKey, -2));
    const goals = (brand.goals ?? []) as GoalKey[];

    // Recent posts (newest first) and the ones still ahead (the launch run).
    const recent = await ctx.db.query("posts").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").take(100);
    const ahead = await ctx.db
      .query("posts")
      .withIndex("by_userId_and_publishAt", (q) => q.eq("userId", userId).gte("publishAt", todayStart))
      .take(100);
    const seen = new Set(recent.map((p) => p._id));
    const posts = [...recent, ...ahead.filter((p) => !seen.has(p._id))];

    const concepts = new Map<string, Doc<"concepts"> | null>();
    const conceptOf = async (id: Id<"concepts">) => {
      if (!concepts.has(id)) concepts.set(id, await ctx.db.get("concepts", id));
      return concepts.get(id) ?? null;
    };
    // Yesterday's numbers and the picks count are about the current product.
    // (What needs the founder today stays account-wide: nothing waiting is hidden.)
    const forThisProduct = async (p: Doc<"posts">) => (await conceptOf(p.conceptId))?.brandId === brand._id;
    const pubsOf = new Map<string, Doc<"publications">[]>();
    const linkOf = new Map<string, Doc<"trackedLinks"> | null>();
    for (const p of posts) {
      pubsOf.set(p._id, await ctx.db.query("publications").withIndex("by_postId", (q) => q.eq("postId", p._id)).take(5));
      linkOf.set(p._id, await ctx.db.query("trackedLinks").withIndex("by_postId", (q) => q.eq("postId", p._id)).first());
    }

    // ── today: a TikTok draft waiting to be posted, else today's booked post ──
    const waiting = posts
      .filter((p) => (pubsOf.get(p._id) ?? []).some((x) => x.platform === "tiktok" && x.status === "draft_fallback" && x.postedAt === undefined && x.publishAt > now - 3 * DAY))
      .sort((a, b) => b.publishAt - a.publishAt);
    const bookedToday = posts
      .filter((p) => p.publishAt >= todayStart && p.publishAt < tomorrowStart)
      .sort((a, b) => a.publishAt - b.publishAt);
    const todayPost = waiting[0] ?? bookedToday[0] ?? null;
    let today = null;
    if (todayPost) {
      const concept = await conceptOf(todayPost.conceptId);
      const slots = ((concept?.slots ?? {}) as Slots) ?? {};
      const template = concept ? await ctx.db.get("trendTemplates", concept.templateId) : null;
      const pubs = pubsOf.get(todayPost._id) ?? [];
      const views: (number | null)[] = [];
      for (const p of pubs) {
        const latest = await ctx.db
          .query("metrics")
          .withIndex("by_publicationId_and_capturedAt", (q) => q.eq("publicationId", p._id))
          .order("desc")
          .first();
        views.push(latest?.views ?? null);
      }
      today = {
        postId: todayPost._id,
        publishAt: todayPost.publishAt,
        approved: !!todayPost.approvedAt,
        hook: hookOf(slots),
        ending: slots.cta ?? null,
        format: template?.format ?? null,
        language: concept?.language ?? brand.language,
        videoUrl: concept?.videoId ? await ctx.storage.getUrl(concept.videoId) : null,
        thumbUrl: concept?.previewThumbId ? await ctx.storage.getUrl(concept.previewThumbId) : null,
        tiktokCaption: tiktokCaption(slots.caption ?? "", { language: concept?.language ?? "en", bio: brand.tiktokBio, siteUrl: brand.url }) || null,
        clicks: linkOf.get(todayPost._id)?.clickCount ?? 0,
        youtubeVisibility: todayPost.youtubeVisibility ?? "private",
        publications: pubs.map((p, i) => ({
          id: p._id,
          platform: p.platform,
          status: p.status,
          publishAt: p.publishAt,
          posted: p.postedAt !== undefined,
          views: views[i],
        })),
      };
    }
    // Other posts that need the founder today: drafts to post, approvals due.
    const needsYou =
      waiting.length +
      bookedToday.filter((p) => !p.approvedAt && !waiting.includes(p)).length -
      (todayPost ? 1 : 0);

    // ── yesterday, led by the top goal ──
    const perVideo: { hook: string; language: string; clicks: number }[] = [];
    let visits = 0;
    let visitsBefore = 0;
    // The 40 newest posts: older videos rarely draw clicks, and each link costs two reads.
    for (const p of recent.slice(0, 40)) {
      const link = linkOf.get(p._id);
      if (!link || !(await forThisProduct(p))) continue;
      const y = await clicksBetween(ctx, link._id, yesterdayStart, todayStart);
      visitsBefore += await clicksBetween(ctx, link._id, dayBeforeStart, yesterdayStart);
      visits += y;
      if (y > 0) {
        const c = await conceptOf(p.conceptId);
        perVideo.push({ hook: hookOf((c?.slots ?? {}) as Slots), language: c?.language ?? brand.language, clicks: y });
      }
    }
    const pageLink = await ctx.db.query("trackedLinks").withIndex("by_brandId", (q) => q.eq("brandId", brand._id)).first();
    if (pageLink) {
      visits += await clicksBetween(ctx, pageLink._id, yesterdayStart, todayStart);
      visitsBefore += await clicksBetween(ctx, pageLink._id, dayBeforeStart, yesterdayStart);
    }
    perVideo.sort((a, b) => b.clicks - a.clicks);
    // Yesterday's sign-ups by time (the email index is in email order, so a
    // capped read of it missed recent ones once a list passed its cap).
    const signups = (
      await ctx.db
        .query("linkSignups")
        .withIndex("by_brandId", (q) => q.eq("brandId", brand._id).gte("_creationTime", yesterdayStart).lt("_creationTime", todayStart))
        .take(SIGNUP_LIST_CAP)
    ).length;
    let youtubeViews = 0;
    for (const p of recent.slice(0, 50)) {
      if (!(await forThisProduct(p))) continue;
      for (const pub of pubsOf.get(p._id) ?? []) {
        if (pub.platform !== "youtube") continue;
        const latest = await ctx.db
          .query("metrics")
          .withIndex("by_publicationId_and_capturedAt", (q) => q.eq("publicationId", pub._id))
          .order("desc")
          .first();
        youtubeViews += latest?.views ?? 0;
      }
    }

    // ── testing an idea: per pitch, what went out and what it brought ──
    let idea = null;
    if (brand.idea) {
      const all = brand.idea.pitches;
      const rows = new Map(
        all.map((pitch, i) => [
          pitch.id,
          { id: pitch.id, n: i + 1, name: pitch.name, promise: pitch.promise, audience: pitch.audience, on: pitch.on, posted: 0, views: 0, taps: 0, signups: 0, youtube: false, tiktok: false },
        ]),
      );
      for (const p of posts) {
        const c = await conceptOf(p.conceptId);
        if (!c || c.brandId !== brand._id || !c.pitchId) continue;
        const row = rows.get(c.pitchId);
        if (!row) continue;
        // Out = public somewhere: live, or a TikTok draft the founder said they posted.
        const out = (pubsOf.get(p._id) ?? []).filter(
          (x) => x.status === "live" || (x.platform === "tiktok" && x.status === "draft_fallback" && x.postedAt !== undefined),
        );
        if (out.length === 0) continue;
        row.posted += 1;
        for (const x of out) {
          if (x.platform === "youtube") {
            row.youtube = true;
            const latest = await ctx.db
              .query("metrics")
              .withIndex("by_publicationId_and_capturedAt", (q) => q.eq("publicationId", x._id))
              .order("desc")
              .first();
            row.views += latest?.views ?? 0;
          } else row.tiktok = true;
        }
        row.taps += linkOf.get(p._id)?.clickCount ?? 0;
      }
      // Each pitch counted on its own index; past the cap the panel says "5,000+".
      let signupsCapped = false;
      const countFor = async (pitchId: string | undefined) => {
        const got = await ctx.db
          .query("linkSignups")
          .withIndex("by_brandId_and_pitchId", (q) => q.eq("brandId", brand._id).eq("pitchId", pitchId))
          .take(SIGNUP_LIST_CAP + 1);
        if (got.length > SIGNUP_LIST_CAP) signupsCapped = true;
        return Math.min(got.length, SIGNUP_LIST_CAP);
      };
      for (const row of rows.values()) row.signups = await countFor(row.id);
      const fromPage = await countFor(undefined);
      const list = [...rows.values()].filter((r) => r.on || r.posted > 0);
      idea = {
        mode: brand.idea.mode,
        chosen: brand.idea.chosenAt !== undefined,
        handle: brand.linkHandle ?? null,
        minViews: IDEA_MIN_VIEWS,
        pitches: list,
        verdict: ideaVerdict(list),
        signups: [...rows.values()].reduce((n, r) => n + r.signups, fromPage),
        signupsCapped,
        fromPage,
      };
    }

    // ── the launch run ──
    // A batch being drafted right now: launch roles with nothing yet say so.
    const request = await ctx.db.query("pipelineRequests").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").first();
    const batchInFlight = !!request && request.kind !== "variant" && ["pending", "claimed", "analyzing", "drafting"].includes(request.status);
    let launch = null;
    if (goals.includes("launch") && brand.launch) {
      const setAt = brand.launch.setAt;
      const day = brand.launch.day ?? null;
      const mine = (
        await ctx.db.query("concepts").withIndex("by_brandId", (q) => q.eq("brandId", brand._id)).order("desc").take(300)
      ).filter((c) => c.launchRole && c._creationTime >= setAt);
      const ahead = day ? launchRun(day, todayKey) : [];
      const rows = [];
      if (day) {
        for (const role of LAUNCH_ROLES as readonly LaunchRole[]) {
          const roleDay = ahead.find((r) => r.role === role)?.day ?? addDays(day, LAUNCH_OFFSETS[role]);
          const ofRole = mine.filter((c) => c.launchRole === role);
          const post = posts.find((p) => p._creationTime >= setAt && ofRole.some((c) => c._id === p.conceptId));
          const postConcept = post ? ofRole.find((c) => c._id === post.conceptId) : null;
          const pubs = post ? (pubsOf.get(post._id) ?? []) : [];
          const out =
            pubs.some((x) => x.status === "live" || x.postedAt !== undefined) ? "posted"
            : post && !post.approvedAt ? "approve"
            : post ? "scheduled"
            : ofRole.some((c) => KEPT.includes(c.status)) ? "rendering"
            : ofRole.some((c) => c.status === "preview_ready") ? "choose"
            : ofRole.some((c) => c.status === "draft") || (batchInFlight && roleDay >= todayKey) ? "drafting"
            : roleDay < todayKey ? "missed"
            : "none";
          rows.push({
            role,
            day: post ? localDayKey(tz, post.publishAt) : roleDay,
            state: out,
            postId: post?._id ?? null,
            hook: postConcept ? hookOf(postConcept.slots as Slots) : null,
            drafts: ofRole.filter((c) => c.status === "preview_ready").length,
          });
        }
      }
      launch = { when: brand.launch.when, day, rows };
    }

    // ── fresh picks ──
    const fresh = (
      await ctx.db
        .query("concepts")
        .withIndex("by_userId_and_status", (q) => q.eq("userId", userId).eq("status", "preview_ready"))
        .order("desc")
        .take(100)
    ).filter((c) => c.brandId === brand._id);
    const weights = patternWeights(goals);
    let forGoals = 0;
    const languages = new Set<string>();
    const templates = new Map<string, Doc<"trendTemplates"> | null>();
    for (const c of fresh) {
      if (c.language !== brand.language) languages.add(c.language);
      if (!templates.has(c.templateId)) templates.set(c.templateId, await ctx.db.get("trendTemplates", c.templateId));
      const t = templates.get(c.templateId);
      if ((t && (weights[t.hookPattern] ?? 0) > 0) || (c.launchRole && goals.includes("launch"))) forGoals += 1;
    }
    const drafting = (
      await ctx.db
        .query("concepts")
        .withIndex("by_userId_and_status", (q) => q.eq("userId", userId).eq("status", "draft"))
        .take(100)
    ).filter((c) => c.brandId === brand._id).length;

    // ── getting ready to post ──
    const accounts = await ctx.db.query("socialAccounts").withIndex("by_userId", (q) => q.eq("userId", userId)).take(10);
    const top = goals[0];

    return {
      brand: { name: brand.name, url: brand.url },
      todayKey,
      timezone: tz,
      goals,
      launchDay: brand.launch?.day ?? null,
      today,
      needsYou: Math.max(0, needsYou),
      yesterday: {
        lead: top ? goalSpec(top).leads : ("visits" as const),
        landing: shortUrl(landingFor(brand)),
        visits,
        visitsBefore,
        perVideo: perVideo.slice(0, 3),
        signups,
        emailsOn: brand.linkEmails === true,
        youtubeViews,
      },
      launch,
      idea,
      picks: {
        count: fresh.length,
        forGoals,
        otherLanguages: [...languages],
        drafting,
        busy: !!request && ["pending", "claimed", "analyzing", "drafting"].includes(request.status),
      },
      ready: {
        tiktok: accounts.some((a) => a.platform === "tiktok" && a.status === "connected"),
        youtube: accounts.some((a) => a.platform === "youtube" && a.status === "connected"),
        linkPage: !!brand.linkHandle,
        bio: !!brand.tiktokBio || (pageLink?.clickCount ?? 0) > 0,
      },
    };
  },
});
