import type { MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { FREE } from "../lib/site";
import { sameInbox } from "../lib/free-reuse";
import { standing } from "./allowance";

/** How long a deleted account's free-video count is remembered. */
export const FREE_REUSE_MS = 365 * 24 * 60 * 60 * 1000;

/** Keyed one-way fingerprint of an email. Null without the secret (nothing is
 *  stored or matched then; Convex env FREE_REUSE_SECRET). */
async function fingerprint(email: string): Promise<string | null> {
  const secret = process.env.FREE_REUSE_SECRET;
  if (!secret || !email.includes("@")) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(sameInbox(email))));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Account deletion: remember how many free videos this email has had. A paid
 *  or lapsed account counts as having had them all. Skipped when Clerk never
 *  vouched for the address, so nobody can use up someone else's free videos. */
export async function rememberFreeUse(ctx: MutationCtx, user: Doc<"users">): Promise<void> {
  if (user.emailUnverified || user.superUser) return;
  const fp = await fingerprint(user.email);
  if (!fp) return;
  const used = standing(user, Date.now()) === "free" ? user.videosUsedThisPeriod : FREE.videosTotal;
  if (used <= 0) return;
  const row = await ctx.db.query("freeUsage").withIndex("by_fp", (q) => q.eq("fp", fp)).unique();
  const expiresAt = Date.now() + FREE_REUSE_MS;
  if (row) await ctx.db.patch("freeUsage", row._id, { used: Math.max(row.used, used), expiresAt });
  else await ctx.db.insert("freeUsage", { fp, used, expiresAt });
}

/** First sign-in: free videos this email already had in a deleted account. */
export async function priorFreeUse(ctx: MutationCtx, email: string): Promise<number> {
  const fp = await fingerprint(email);
  if (!fp) return 0;
  const row = await ctx.db.query("freeUsage").withIndex("by_fp", (q) => q.eq("fp", fp)).unique();
  return row && row.expiresAt > Date.now() ? row.used : 0;
}
