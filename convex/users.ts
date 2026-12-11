import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { GUEST } from "../lib/site";
import { DEFAULT_YOUTUBE_VISIBILITY } from "../lib/link-page";
import { priorFreeUse } from "./freeReuse";
import { DEFAULT_POST_MINUTES } from "../lib/goals";

const DAY = 24 * 60 * 60 * 1000;

/** Resolve the signed-in Clerk user to our users row (null when absent). */
/** What a signed-out caller is told, everywhere: the session ended (auto-logout
 *  after 60 minutes). A ConvexError, so the words reach the user in production
 *  too (a plain Error's message is hidden there). */
export const SIGNED_OUT = "You’re signed out. Sign in again to continue.";

export async function currentUserId(ctx: QueryCtx | MutationCtx): Promise<Id<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const row = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
  return row?._id ?? null;
}

/** A grant or guest invite set before this person signed up
 *  (admin:setVideoGrant, guests:reserve) applies once their email is verified. */
async function applyParkedGrant(ctx: MutationCtx, userId: Id<"users">, email: string) {
  if (!email) return;
  const parked = await ctx.db.query("pendingGrants").withIndex("by_email", (q) => q.eq("email", email)).unique();
  if (!parked) return;
  await ctx.db.patch("users", userId, {
    videoGrant: parked.videos,
    // A guest invite (guests.ts) starts the 21-day clock at first sign-in.
    ...(parked.guest && (parked.expiresAt ?? 0) > Date.now() ? { guestExpiresAt: Date.now() + GUEST.days * DAY } : {}),
  });
  await ctx.db.delete("pendingGrants", parked._id);
}

/** Create-or-fetch the users row for the signed-in identity. Called once on app load. */
export const ensureCurrent = mutation({
  args: { timezone: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError(SIGNED_OUT);
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
    // Clerk's "convex" token template carries email_verified (Convex reads it
    // as emailVerified). Anything granted to an email address needs it true.
    const verified = identity.emailVerified === true;
    if (existing) {
      // Signed up before Clerk vouched for the address; now it has.
      if (existing.emailUnverified && verified) {
        await ctx.db.patch("users", existing._id, { emailUnverified: undefined });
        await applyParkedGrant(ctx, existing._id, existing.email);
      }
      return existing._id;
    }
    const email = (identity.email ?? "").toLowerCase();
    const userId = await ctx.db.insert("users", {
      clerkId: identity.subject,
      email,
      plan: "free",
      credits: 0,
      // An email that already had free videos in a deleted account starts
      // with them used (freeReuse.ts).
      videosUsedThisPeriod: email ? await priorFreeUse(ctx, email) : 0,
      timezone: knownTimezone(args.timezone),
      ...(verified ? {} : { emailUnverified: true }),
    });
    if (verified) await applyParkedGrant(ctx, userId, email);
    else if (email) {
      const parked = await ctx.db.query("pendingGrants").withIndex("by_email", (q) => q.eq("email", email)).unique();
      if (parked) {
        await ctx.scheduler.runAfter(0, internal.alerts.raise, {
          kind: "grant_unverified_email",
          message: `Someone signed up as an invited address that Clerk hasn't verified, so the invite wasn't applied. If every invitee hits this, check the email_verified claim in Clerk's "convex" JWT template.`,
          userId,
        });
      }
    }
    // First sign-in: say hello and tell them what to do next.
    await ctx.scheduler.runAfter(0, internal.email.welcome, { userId });
    return userId;
  },
});

/** "Keep it and it's on your calendar" — on by default; this turns it off. */
export const setAutoSchedule = mutation({
  args: { on: v.boolean() },
  handler: async (ctx: MutationCtx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError(SIGNED_OUT);
    const row = await ctx.db.query("users").withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject)).unique();
    if (!row) throw new ConvexError(SIGNED_OUT);
    await ctx.db.patch("users", row._id, { autoSchedule: args.on });
    return null;
  },
});

/** Settings › Posting: how YouTube uploads go up from now on. Posts already
 *  scheduled keep their own setting (changeable on the Calendar). */
export const setYoutubeVisibility = mutation({
  args: { visibility: v.union(v.literal("public"), v.literal("unlisted"), v.literal("private")) },
  handler: async (ctx: MutationCtx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError(SIGNED_OUT);
    const row = await ctx.db.query("users").withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject)).unique();
    if (!row) throw new ConvexError(SIGNED_OUT);
    await ctx.db.patch("users", row._id, { youtubeVisibility: args.visibility });
    return null;
  },
});

export const current = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const row = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!row) return null;
    return {
      email: row.email,
      autoSchedule: row.autoSchedule !== false,
      youtubeVisibility: row.youtubeVisibility ?? DEFAULT_YOUTUBE_VISIBILITY,
      plan: row.plan,
      tier: row.tier ?? null,
      term: row.term ?? null,
      videosUsedThisPeriod: row.videosUsedThisPeriod,
      // When Friday books a kept video (minutes after local midnight).
      postMinutes: row.postMinutes ?? DEFAULT_POST_MINUTES,
    };
  },
});

/** Every account with this email (normally one). By index; rows written before
 *  emails were stored lower-case are found by the fallback scan. */
export async function usersWithEmail(ctx: QueryCtx | MutationCtx, raw: string): Promise<Doc<"users">[]> {
  const email = raw.trim().toLowerCase();
  if (!email) return [];
  const exact = await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email)).take(20);
  if (exact.length > 0) return exact;
  return (await ctx.db.query("users").take(1000)).filter((u) => u.email.toLowerCase() === email);
}

/** An IANA zone this runtime knows, or UTC. A junk zone would make every
 *  local-time slot calculation throw ("keep it and it's on your calendar"). */
export function knownTimezone(raw: string | undefined): string {
  if (!raw || raw.length > 64) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: raw });
    return raw;
  } catch {
    return "UTC";
  }
}
