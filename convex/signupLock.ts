/**
 * Sign-up lists hold other people's emails, so reading them (the CSV in
 * Settings › Link page, and the lists in Download your data) needs a passkey
 * or an authenticator app on the account: the same check as connecting a
 * channel (oauth.secondFactor), asked of Clerk on the server. It fails closed:
 * if Clerk can't be asked, the lists stay shut. (User decision, 14 Dec 2026.)
 *
 * A query can't ask Clerk or read the clock, so the check runs in an action: a
 * yes opens the lists for SIGNUP_LISTS_OPEN_MS (users.signupListsOpenUntil) and
 * a scheduled mutation shuts them again. The two readers only look at the flag.
 * Deleting a list needs no check: it lets nothing out.
 */
import { v } from "convex/values";
import { action, internalMutation, internalQuery } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { secondFactor } from "./oauth";
import { SIGNED_OUT } from "./users";

export const SIGNUP_LISTS_OPEN_MS = 15 * 60 * 1000;

export const NEEDS_SECOND_STEP =
  "Your sign-up lists hold other people’s emails, so they need a passkey or an authenticator app. Add one under Security, then try again.";
export const NOT_CHECKED = "Friday couldn’t check your sign-in just now. Try again in a minute.";
export const LISTS_LOCKED = "Your sign-up lists locked again. Download once more.";

/** The flag only; the scheduled job clears it when the time is up. */
export const listsOpen = (user: Doc<"users"> | null): boolean => user?.signupListsOpenUntil !== undefined;

export const whoAsks = internalQuery({
  args: { clerkId: v.string() },
  handler: async (ctx, args) => {
    const u = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", args.clerkId))
      .unique();
    return u ? { userId: u._id, deleting: !!u.deletingAt } : null;
  },
});

/** Settings asks this before reading a sign-up list. */
export const openSignupLists = action({
  args: {},
  handler: async (ctx): Promise<{ ok: true } | { ok: false; error: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    const who: { userId: Id<"users">; deleting: boolean } | null = identity
      ? await ctx.runQuery(internal.signupLock.whoAsks, { clerkId: identity.subject })
      : null;
    if (!who) return { ok: false, error: SIGNED_OUT };
    if (who.deleting) return { ok: false, error: "This account is being deleted." };
    const gate = await secondFactor(ctx, who.userId);
    if (gate === "missing") return { ok: false, error: NEEDS_SECOND_STEP };
    if (gate !== "ok") return { ok: false, error: NOT_CHECKED };
    await ctx.runMutation(internal.signupLock.markOpen, { userId: who.userId });
    return { ok: true };
  },
});

export const markOpen = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const until = Date.now() + SIGNUP_LISTS_OPEN_MS;
    await ctx.db.patch("users", args.userId, { signupListsOpenUntil: until });
    await ctx.scheduler.runAt(until, internal.signupLock.closeLists, { userId: args.userId });
    return null;
  },
});

export const closeLists = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const u = await ctx.db.get("users", args.userId);
    // A later yes moved the time on; its own job shuts the lists then.
    if (u?.signupListsOpenUntil !== undefined && u.signupListsOpenUntil <= Date.now()) {
      await ctx.db.patch("users", args.userId, { signupListsOpenUntil: undefined });
    }
    return null;
  },
});
