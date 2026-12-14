import { ConvexError, v } from "convex/values";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { env } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { SIGNED_OUT, currentUserId } from "./users";

// TikTok OAuth (Login Kit) — contract 3 rules: tokens exist only inside Convex;
// the Next.js callback route never sees the client secret, it just forwards
// code+state to the exchange action below.

// video.publish joins this list after the Content Posting audit clears —
// TikTok's sandbox refuses the scope outright (invalid_scope), and inbox
// draft delivery (our pre-audit publish path) only needs video.upload.
const TIKTOK_SCOPES = "user.info.basic,video.upload";
const REDIRECT_URI = "https://manfriday.app/api/oauth/tiktok/callback";

const GOOGLE_SCOPES =
  "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
const GOOGLE_REDIRECT_URI = "https://manfriday.app/api/oauth/google/callback";

function randomState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Signed-in user starts a connect: mints CSRF state, returns the authorize URL.
 *  The passkey-or-2FA gate is enforced in the exchange actions (secondFactor). */
/** An account being deleted (account.ts) can't start a new connect. */
async function refuseWhileDeleting(ctx: MutationCtx, userId: Id<"users">) {
  const me = await ctx.db.get("users", userId);
  if (!me || me.deletingAt) throw new Error("this account is being deleted");
}

export const startTikTok = mutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    await refuseWhileDeleting(ctx, userId);
    const clientKey = env.TIKTOK_CLIENT_KEY;
    if (!clientKey) throw new Error("TikTok is not configured yet");
    const state = randomState();
    await ctx.db.insert("oauthStates", { userId, provider: "tiktok", state, used: false });
    const url =
      "https://www.tiktok.com/v2/auth/authorize/" +
      `?client_key=${encodeURIComponent(clientKey)}` +
      `&scope=${encodeURIComponent(TIKTOK_SCOPES)}` +
      "&response_type=code" +
      `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&state=${state}`;
    return { url };
  },
});

export const startGoogle = mutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    await refuseWhileDeleting(ctx, userId);
    const clientId = env.GOOGLE_CLIENT_ID;
    if (!clientId) throw new Error("YouTube is not configured yet");
    const state = randomState();
    await ctx.db.insert("oauthStates", { userId, provider: "google", state, used: false });
    // access_type=offline + prompt=consent forces a refresh_token every time —
    // without it Google only issues one on the very first grant.
    const url =
      "https://accounts.google.com/o/oauth2/v2/auth" +
      `?client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(GOOGLE_REDIRECT_URI)}` +
      "&response_type=code" +
      `&scope=${encodeURIComponent(GOOGLE_SCOPES)}` +
      "&access_type=offline" +
      "&prompt=consent" +
      `&state=${state}`;
    return { url };
  },
});

/** Spend a connect's single-use state. It must be for this provider, and the
 *  person finishing the connect (the Clerk identity the callback route
 *  forwards) must be the one who started it. Without that check, anyone could
 *  send a victim their own consent link: the victim clicks Allow and the
 *  victim's channel lands on the sender's account. A state that fails the
 *  identity check is spent anyway, so the link can't be tried again. */
export const consumeState = internalMutation({
  args: { state: v.string(), provider: v.union(v.literal("google"), v.literal("tiktok")), clerkId: v.union(v.string(), v.null()) },
  handler: async (ctx: MutationCtx, args): Promise<{ ok: true; userId: Id<"users"> } | { ok: false; error: string }> => {
    const row = await ctx.db
      .query("oauthStates")
      .withIndex("by_state", (q) => q.eq("state", args.state))
      .unique();
    if (!row || row.used || row.provider !== args.provider) return { ok: false, error: "invalid or expired state" };
    if (Date.now() - row._creationTime > 15 * 60 * 1000) return { ok: false, error: "invalid or expired state" };
    await ctx.db.patch("oauthStates", row._id, { used: true });
    if (!args.clerkId) return { ok: false, error: "SIGNED_OUT" };
    const owner = await ctx.db.get("users", row.userId);
    if (!owner || owner.clerkId !== args.clerkId) return { ok: false, error: "WRONG_ACCOUNT" };
    return { ok: true, userId: row.userId };
  },
});

export const storeAccount = internalMutation({
  args: {
    userId: v.id("users"),
    platform: v.union(v.literal("tiktok"), v.literal("youtube")),
    handle: v.string(),
    platformUserId: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    accessToken: v.string(),
    refreshToken: v.string(),
    expiresAt: v.number(),
  },
  handler: async (ctx: MutationCtx, args) => {
    // A connect that finishes after deletion started (or after the account is
    // gone) must not leave tokens behind: revoke them at the provider instead.
    const owner = await ctx.db.get("users", args.userId);
    if (!owner || owner.deletingAt) {
      await ctx.scheduler.runAfter(0, internal.oauth.revokeAtProvider, {
        platform: args.platform,
        accessToken: args.accessToken,
        refreshToken: args.refreshToken,
      });
      return null;
    }
    const existing = await ctx.db
      .query("socialAccounts")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .filter((q) => q.eq(q.field("platform"), args.platform))
      .first();
    const fields = {
      handle: args.handle,
      platformUserId: args.platformUserId,
      avatarUrl: args.avatarUrl,
      accessToken: args.accessToken,
      refreshToken: args.refreshToken,
      expiresAt: args.expiresAt,
      status: "connected" as const,
    };
    if (existing) {
      await ctx.db.patch("socialAccounts", existing._id, fields);
      return existing._id;
    }
    return await ctx.db.insert("socialAccounts", { userId: args.userId, platform: args.platform, ...fields });
  },
});

/** Auth policy v2 (D4): passkey OR 2FA before any social account connects.
 *  The Settings button checks this too, but that is only a convenience: here
 *  is where it is enforced. It runs before the authorization code is
 *  exchanged, so a refused connect never obtains tokens at all. Fails closed:
 *  if Clerk can't be asked, the connect is refused. */
export const clerkIdOf = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx: QueryCtx, args) => (await ctx.db.get("users", args.userId))?.clerkId ?? null,
});

type SecondFactor = "ok" | "missing" | "unverified";

/** Also used to open sign-up lists (signupLock.ts). */
export async function secondFactor(ctx: ActionCtx, userId: string): Promise<SecondFactor> {
  const key = env.CLERK_SECRET_KEY;
  const clerkId: string | null = await ctx.runQuery(internal.oauth.clerkIdOf, { userId: userId as Id<"users"> });
  if (!key || !clerkId) return "unverified";
  try {
    const res = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkId)}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return "unverified";
    const u = (await res.json()) as { two_factor_enabled?: boolean; passkeys?: unknown[] };
    return u.two_factor_enabled || (u.passkeys?.length ?? 0) > 0 ? "ok" : "missing";
  } catch {
    return "unverified";
  }
}

const GATE_ERROR: Record<Exclude<SecondFactor, "ok">, string> = {
  missing: "MFA_REQUIRED",
  unverified: "MFA_UNVERIFIED",
};

/** Called by the Next.js callback route with TikTok's code+state and the
 *  signed-in user's Clerk token. Public action, but useless without a valid
 *  single-use state row minted by that same signed-in user. */
export const exchangeTikTok = action({
  args: { code: v.string(), state: v.string() },
  handler: async (ctx: ActionCtx, args): Promise<{ ok: boolean; error?: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    const stateRow: { ok: true; userId: Id<"users"> } | { ok: false; error: string } = await ctx.runMutation(
      internal.oauth.consumeState,
      { state: args.state, provider: "tiktok", clerkId: identity?.subject ?? null },
    );
    if (!stateRow.ok) return { ok: false, error: stateRow.error };
    const gate = await secondFactor(ctx, stateRow.userId);
    if (gate !== "ok") return { ok: false, error: GATE_ERROR[gate] };

    const clientKey = env.TIKTOK_CLIENT_KEY;
    const clientSecret = env.TIKTOK_CLIENT_SECRET;
    if (!clientKey || !clientSecret) return { ok: false, error: "not configured" };

    const body = new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code: args.code,
      grant_type: "authorization_code",
      redirect_uri: REDIRECT_URI,
    });
    const resp = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      open_id?: string;
      error?: string;
      error_description?: string;
    };
    if (!resp.ok || !data.access_token) {
      return { ok: false, error: data.error_description ?? data.error ?? `token exchange failed (${resp.status})` };
    }

    let handle = "TikTok account";
    let avatarUrl: string | undefined;
    try {
      const infoResp = await fetch(
        "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url",
        { headers: { Authorization: `Bearer ${data.access_token}` } },
      );
      const info = (await infoResp.json()) as { data?: { user?: { display_name?: string; avatar_url?: string } } };
      handle = info.data?.user?.display_name ?? handle;
      avatarUrl = info.data?.user?.avatar_url;
    } catch {
      // profile fetch is cosmetic; the connection still stands
    }

    await ctx.runMutation(internal.oauth.storeAccount, {
      userId: stateRow.userId as never,
      platform: "tiktok",
      handle,
      platformUserId: data.open_id,
      avatarUrl,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? "",
      expiresAt: Date.now() + (data.expires_in ?? 86400) * 1000,
    });
    return { ok: true };
  },
});

/** Called by the Next.js callback route with Google's code+state. Same shape
 *  as exchangeTikTok: inert without a valid single-use state minted by the
 *  same signed-in user. */
export const exchangeGoogle = action({
  args: { code: v.string(), state: v.string() },
  handler: async (ctx: ActionCtx, args): Promise<{ ok: boolean; error?: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    const stateRow: { ok: true; userId: Id<"users"> } | { ok: false; error: string } = await ctx.runMutation(
      internal.oauth.consumeState,
      { state: args.state, provider: "google", clerkId: identity?.subject ?? null },
    );
    if (!stateRow.ok) return { ok: false, error: stateRow.error };
    const gate = await secondFactor(ctx, stateRow.userId);
    if (gate !== "ok") return { ok: false, error: GATE_ERROR[gate] };

    const clientId = env.GOOGLE_CLIENT_ID;
    const clientSecret = env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) return { ok: false, error: "not configured" };

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code: args.code,
      grant_type: "authorization_code",
      redirect_uri: GOOGLE_REDIRECT_URI,
    });
    const resp = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!resp.ok || !data.access_token) {
      return { ok: false, error: data.error_description ?? data.error ?? `token exchange failed (${resp.status})` };
    }

    let handle = "YouTube channel";
    let platformUserId: string | undefined;
    let avatarUrl: string | undefined;
    try {
      const chResp = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      const ch = (await chResp.json()) as {
        items?: Array<{
          id?: string;
          snippet?: { title?: string; thumbnails?: { default?: { url?: string } } };
        }>;
      };
      const item = ch.items?.[0];
      if (item) {
        handle = item.snippet?.title ?? handle;
        platformUserId = item.id;
        avatarUrl = item.snippet?.thumbnails?.default?.url;
      }
    } catch {
      // cosmetic; the connection still stands
    }

    await ctx.runMutation(internal.oauth.storeAccount, {
      userId: stateRow.userId as never,
      platform: "youtube",
      handle,
      platformUserId,
      avatarUrl,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? "",
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    });
    return { ok: true };
  },
});

/** Google access tokens die hourly — the publish adapter refreshes through here. */
export const updateTokens = internalMutation({
  args: {
    accountId: v.id("socialAccounts"),
    accessToken: v.string(),
    expiresAt: v.number(),
    refreshToken: v.optional(v.string()), // TikTok rotates it on refresh
  },
  handler: async (ctx: MutationCtx, args) => {
    await ctx.db.patch("socialAccounts", args.accountId, {
      accessToken: args.accessToken,
      expiresAt: args.expiresAt,
      ...(args.refreshToken ? { refreshToken: args.refreshToken } : {}),
    });
    return null;
  },
});

/** Compliance rule (YouTube API Services Developer Policies, data retention):
 *  once a grant stops working — refresh refused, revoked at Google, no refresh
 *  token — we must not keep the credentials. Mark expired AND wipe both tokens.
 *  The user reconnects explicitly through the consent screen. */
export const markAuthExpired = internalMutation({
  args: { accountId: v.id("socialAccounts") },
  handler: async (ctx: MutationCtx, args) => {
    await ctx.db.patch("socialAccounts", args.accountId, {
      status: "expired",
      accessToken: "",
      refreshToken: "",
    });
    // Stored view counts can no longer be refreshed → delete them (30-day rule).
    await ctx.scheduler.runAfter(0, internal.stats.purgeMetricsForAccount, { accountId: args.accountId });
    return null;
  },
});

export const getAccountForPublish = internalQuery({
  args: { accountId: v.id("socialAccounts") },
  handler: async (ctx: QueryCtx, args) => {
    return await ctx.db.get("socialAccounts", args.accountId);
  },
});

export const myAccounts = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) return [];
    const rows = await ctx.db
      .query("socialAccounts")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .take(10);
    return rows.map((a) => ({
      id: a._id,
      platform: a.platform,
      handle: a.handle,
      avatarUrl: a.avatarUrl ?? null,
      status: a.status,
    }));
  },
});

export const disconnect = mutation({
  args: { accountId: v.id("socialAccounts") },
  handler: async (ctx: MutationCtx, args) => {
    const userId = await currentUserId(ctx);
    const account = await ctx.db.get("socialAccounts", args.accountId);
    if (!account || account.userId !== userId) throw new Error("not your account");
    // Revoke at the provider too — "Disconnect" must mean the platform forgets
    // the grant, not just that we dropped the row (contract 3: tokens are the
    // crown jewels). Fire-and-forget; the row is cleared regardless.
    if (account.accessToken) {
      await ctx.scheduler.runAfter(0, internal.oauth.revokeAtProvider, {
        platform: account.platform,
        accessToken: account.accessToken,
        refreshToken: account.refreshToken,
      });
    }
    await ctx.db.patch("socialAccounts", args.accountId, { status: "revoked", accessToken: "", refreshToken: "" });
    await ctx.scheduler.runAfter(0, internal.stats.purgeMetricsForAccount, { accountId: args.accountId });
    return null;
  },
});

/** Best-effort provider-side revocation. TikTok drops the app authorization
 *  (the consent screen returns on the next connect); Google revokes the whole
 *  grant when given the refresh token. Errors are logged, never surfaced. */
export const revokeAtProvider = internalAction({
  args: {
    platform: v.union(v.literal("tiktok"), v.literal("youtube")),
    accessToken: v.string(),
    refreshToken: v.string(),
  },
  handler: async (_ctx: ActionCtx, args): Promise<null> => {
    try {
      if (args.platform === "tiktok") {
        const clientKey = env.TIKTOK_CLIENT_KEY;
        const clientSecret = env.TIKTOK_CLIENT_SECRET;
        if (!clientKey || !clientSecret) return null;
        const resp = await fetch("https://open.tiktokapis.com/v2/oauth/revoke/", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_key: clientKey,
            client_secret: clientSecret,
            token: args.accessToken,
          }).toString(),
        });
        if (!resp.ok) console.warn("tiktok revoke failed", resp.status, await resp.text());
      } else {
        const token = args.refreshToken || args.accessToken;
        const resp = await fetch(
          `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
          { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" } },
        );
        if (!resp.ok) console.warn("google revoke failed", resp.status, await resp.text());
      }
    } catch (err) {
      console.warn("provider revoke error", args.platform, err);
    }
    return null;
  },
});
