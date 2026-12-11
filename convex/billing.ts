/** Billing (M4): Stripe Checkout for plans, the Founding deal and top-ups; the Stripe
 *  billing portal for card/invoices/cancel/plan changes; pause; leaving early
 *  and moving up (convex/leave.ts); and the webhook
 *  handlers that are the ONLY writers of a user's plan.
 *
 *  Prices are fetched by lookup key (lib/billing-catalog.ts), so the same code
 *  runs in test and live mode. Card details never touch Man Friday — Checkout
 *  and the portal are Stripe-hosted pages.
 */
import { ConvexError, v } from "convex/values";
import { action, env, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { SIGNED_OUT, currentUserId } from "./users";
import { addMonths, meter, standing } from "./allowance";
import { stripeCall } from "./stripeApi";
import { slideBackAfterPause, slideForPause } from "./publishing";
import { FOUNDING, FOUNDING_TIERS, POLICY, TIERS, TOPUP } from "../lib/site";
import { CATALOG } from "../lib/billing-catalog";
import { allocateRefund, leaveQuote, pausedWithin, tierAt, unusedCents, type LeaveQuote, type Step, type TierId } from "./leave";

const DAY = 24 * 60 * 60 * 1000;
const PAUSE_COOLDOWN_DAYS = 30;
const APP_URL = () => env.APP_URL ?? "https://manfriday.app";

// ── lookup keys ────────────────────────────────────────────────────────────

export type Purchase =
  | { kind: "subscription"; tier: "solo" | "studio"; term: "monthly" | "quarterly" | "annual" }
  | { kind: "founding"; tier: "solo" | "studio" }
  | { kind: "topup" };

const KNOWN_KEYS = new Set(CATALOG.flatMap((c) => c.prices.map((p) => p.lookupKey)));

export function parseLookupKey(key: string | null | undefined): Purchase | null {
  if (!key || !KNOWN_KEYS.has(key)) return null;
  if (key.startsWith("topup_")) return { kind: "topup" };
  const [tier, ...rest] = key.split("_");
  if (tier !== "solo" && tier !== "studio") return null;
  const term = rest.join("_");
  if (term === "founding_3y") return { kind: "founding", tier };
  if (term === "monthly" || term === "quarterly" || term === "annual") return { kind: "subscription", tier, term };
  return null;
}

// ── reads ──────────────────────────────────────────────────────────────────

async function foundingTaken(ctx: QueryCtx | MutationCtx): Promise<number> {
  const rows = await ctx.db
    .query("users")
    .withIndex("by_foundingNumber", (q) => q.gt("foundingNumber", 0))
    .take(FOUNDING.cap + 50);
  return rows.length;
}

/** Public: the live Founding spots counter for the marketing pages. */
export const foundingSpotsLeft = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const taken = await foundingTaken(ctx);
    return { cap: FOUNDING.cap, left: Math.max(0, FOUNDING.cap - taken) };
  },
});

/** Everything the meter, Picks and Settings need about the signed-in user's plan. */
export const myBilling = query({
  args: {},
  handler: async (ctx: QueryCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get("users", userId);
    if (!user) return null;
    const now = Date.now();
    const m = meter(user, now);
    const pausedUntil = user.pausedUntil && user.pausedUntil > now ? user.pausedUntil : null;
    const cooldownEnds = user.lastPauseStartedAt ? user.lastPauseStartedAt + PAUSE_COOLDOWN_DAYS * DAY : 0;
    return {
      ...m,
      tier: user.tier ?? null,
      term: user.term ?? null,
      foundingNumber: user.foundingNumber ?? null,
      accessEndsAt: user.accessEndsAt ?? null,
      cancelAt: user.cancelAt ?? null,
      paymentFailed: !!user.paymentFailedAt,
      pausedUntil,
      canPause: m.standing === "paid" && !pausedUntil && now >= cooldownEnds,
      pauseAvailableAt: m.standing === "paid" && now < cooldownEnds ? cooldownEnds : null,
      canManage: !!user.stripeCustomerId,
      guestEndsAt: user.guestExpiresAt ?? null,
      leaving: !!user.leavingAt,
      leftAt: user.leftAt ?? null,
      leftRefundCents: user.leftRefundCents ?? null,
    };
  },
});

export const billingUser = internalQuery({
  args: { clerkId: v.string() },
  handler: async (ctx: QueryCtx, args) => {
    return await ctx.db.query("users").withIndex("by_clerkId", (q) => q.eq("clerkId", args.clerkId)).unique();
  },
});

// ── money on the current plan (for leaving early and moving up) ──────────

type Payment = { id: string; cents: number; at: number };
type TermMoney = { subscriptionId: string; end: number; paidCents: number; payments: Payment[]; scheduleId: string | null };

const idOf = (x: unknown): string | undefined =>
  typeof x === "string" ? x : typeof (x as any)?.id === "string" ? (x as any).id : undefined;

/** What a subscription's current term cost, from Stripe: its paid invoices since
 *  the term began, and the card payments behind them (refundable by id). `end`
 *  is the next renewal — after a pause, the end of the paused-over trial. */
async function termMoney(subscriptionId: string, termStartsAt: number): Promise<TermMoney> {
  const key = env.STRIPE_SECRET_KEY;
  const sub = await stripeCall(key, "GET", `/subscriptions/${subscriptionId}`);
  const item = sub.items?.data?.[0];
  const endSec: number = item?.current_period_end ?? sub.current_period_end ?? 0;
  const invoices = await stripeCall(key, "GET", "/invoices", {
    subscription: subscriptionId,
    status: "paid",
    created: { gte: Math.floor(termStartsAt / 1000) - 600 },
    limit: 20,
  });
  const payments: Payment[] = [];
  for (const inv of invoices.data ?? []) {
    if (!inv.amount_paid) continue;
    const paid = await stripeCall(key, "GET", "/invoice_payments", { invoice: inv.id, status: "paid", limit: 10 });
    for (const p of paid.data ?? []) {
      const pi = p.payment?.type === "payment_intent" ? idOf(p.payment.payment_intent) : undefined;
      if (pi && p.amount_paid > 0) payments.push({ id: pi, cents: p.amount_paid, at: (inv.created ?? 0) * 1000 });
    }
  }
  return {
    subscriptionId,
    end: endSec * 1000,
    paidCents: payments.reduce((s, p) => s + p.cents, 0),
    payments,
    scheduleId: idOf(sub.schedule) ?? null,
  };
}

/** The tier steps from `since` on: the tier in force then, and each change after. */
function stepsSince(user: Doc<"users">, since: number): Step[] {
  const log: Step[] = user.planLog ?? [];
  const first: TierId = log.length ? tierAt(log, since) : (user.tier ?? "studio");
  return [{ at: since, tier: first }, ...log.filter((s) => s.at > since)];
}

function pausedMs(user: Doc<"users">, start: number, now: number): number {
  return pausedWithin(start, now, user.lastPauseStartedAt, user.pausedUntil);
}

type LeavePlan = {
  quote: LeaveQuote;
  kind: "plan" | "founding";
  endsAt: number | null;
  /** Card payments a refund may come from, and the key that makes a retried refund safe. */
  payments: () => Promise<Payment[]>;
  termKey: string;
  subscriptionId: string | null;
  scheduleId: string | null;
};

/** Leaving early: what it costs and gives back (convex/leave.ts). Founding is
 *  computed from what Convex holds; a 3-month or yearly plan from Stripe.
 *  Monthly plans aren't left this way: they stop at the end of the month. */
async function leavePlanFor(user: Doc<"users">, now: number, money?: TermMoney): Promise<LeavePlan | null> {
  if (standing(user, now) !== "paid") return null;
  if (user.term === "threeYear") {
    const f = user.founding;
    if (!f) return null; // bought before 10 Dec 2026: settled by hand
    const start = f.from?.termStartsAt ?? f.paidAt;
    const steps: Step[] = [...(f.from?.steps ?? []), { at: f.paidAt, tier: f.tier }];
    const quote = leaveQuote({ paidCents: f.cents + (f.from?.termCents ?? 0), start, now, steps, pausedMs: pausedMs(user, start, now) });
    return {
      quote,
      kind: "founding",
      endsAt: user.accessEndsAt ?? null,
      termKey: `f${f.paidAt}`,
      subscriptionId: null,
      scheduleId: null,
      payments: async () => {
        const own: Payment[] = f.paymentIntentId ? [{ id: f.paymentIntentId, cents: f.cents, at: f.paidAt }] : [];
        const before = f.from ? (await termMoney(f.from.subscriptionId, f.from.termStartsAt)).payments : [];
        return [...own, ...before];
      },
    };
  }
  if (user.term !== "quarterly" && user.term !== "annual") return null;
  if (!user.stripeSubscriptionId || !user.termStartsAt) return null;
  const m = money ?? (await termMoney(user.stripeSubscriptionId, user.termStartsAt));
  const start = user.termStartsAt;
  const quote = leaveQuote({ paidCents: m.paidCents, start, now, steps: stepsSince(user, start), pausedMs: pausedMs(user, start, now) });
  return {
    quote,
    kind: "plan",
    endsAt: m.end || null,
    termKey: `s${start}`,
    subscriptionId: m.subscriptionId,
    scheduleId: m.scheduleId,
    payments: async () => m.payments,
  };
}

type MoveOption = { lookupKey: string; tier: TierId; priceCents: number; creditCents: number; payCents: number; termStartsAt: number; termCents: number; subscriptionId: string };

/** Moving a subscriber up to Founding: the unused part of what they paid for
 *  the current period comes off, at the price they paid (Stripe needs at least
 *  50¢ left to charge). */
async function moveOptions(user: Doc<"users">, now: number, cached?: TermMoney): Promise<MoveOption[]> {
  if (standing(user, now) !== "paid" || user.term === "threeYear") return [];
  if (!user.stripeSubscriptionId || !user.termStartsAt || FOUNDING_TIERS.length === 0) return [];
  const money = cached ?? (await termMoney(user.stripeSubscriptionId, user.termStartsAt));
  const unused = unusedCents({ paidCents: money.paidCents, start: user.termStartsAt, end: money.end, now });
  // Same tier or bigger only: moving to a smaller tier waits for the period end
  // (the portal's rule, and the terms'), so Studio isn't credited into Solo.
  const rank = (id: string) => TIERS.findIndex((t) => t.id === id);
  const eligible = FOUNDING_TIERS.filter((t) => rank(t.id) >= rank(user.tier ?? "solo"));
  return eligible.map((t) => {
    const priceCents = Math.round(t.threeYear * 100);
    const creditCents = Math.min(unused, priceCents - 50);
    return {
      lookupKey: `${t.id}_founding_3y`,
      tier: t.id,
      priceCents,
      creditCents,
      payCents: priceCents - creditCents,
      termStartsAt: user.termStartsAt!,
      termCents: money.paidCents,
      subscriptionId: money.subscriptionId,
    };
  });
}

/** Settings › Plan: what leaving today gives back, and what moving to Founding costs. */
export const planOptions = action({
  args: {},
  handler: async (ctx: ActionCtx): Promise<{
    leave: { kind: "plan" | "founding"; months: number; owedCents: number; paidCents: number; backCents: number; lines: LeaveQuote["lines"]; endsAt: number | null } | null;
    move: { lookupKey: string; tier: TierId; priceCents: number; creditCents: number; payCents: number }[];
    spotsLeft: number;
  }> => {
    const user = await requireUser(ctx);
    const now = Date.now();
    const spots: { left: number } = await ctx.runQuery(internal.billing.foundingLeftInternal, {});
    // One read of the current term's payments serves both answers.
    const onSub = standing(user, now) === "paid" && user.term !== "threeYear" && !!user.stripeSubscriptionId && !!user.termStartsAt;
    const money = onSub ? await termMoney(user.stripeSubscriptionId!, user.termStartsAt!) : undefined;
    const leave = await leavePlanFor(user, now, money);
    const move = spots.left > 0 ? await moveOptions(user, now, money) : [];
    return {
      leave: leave ? { kind: leave.kind, ...leave.quote, endsAt: leave.endsAt } : null,
      move: move.map(({ lookupKey, tier, priceCents, creditCents, payCents }) => ({ lookupKey, tier, priceCents, creditCents, payCents })),
      spotsLeft: spots.left,
    };
  },
});

/** Leave a 3-month, yearly or Founding plan today: the plan ends now and what's
 *  left after charging each month had at the monthly price goes back to the card.
 *  `expectBackCents` is the amount the person saw; if it has changed, nothing happens. */
export const leavePlan = action({
  args: { expectBackCents: v.number() },
  handler: async (ctx: ActionCtx, args): Promise<{ backCents: number }> => {
    const user = await requireUser(ctx);
    const now = Date.now();
    const plan = await leavePlanFor(user, now);
    if (!plan) {
      throw new ConvexError(
        user.term === "monthly"
          ? "PLAN|leave_monthly|Monthly plans stop at the end of the month. Use Manage billing to cancel."
          : "PLAN|leave_none|There's no plan to leave here. Write to us and we'll sort it out.",
      );
    }
    const back = plan.quote.backCents;
    if (back !== Math.round(args.expectBackCents)) {
      throw new ConvexError(`PLAN|leave_changed|The amount is now $${(back / 100).toFixed(2)}. Check it and try again.`);
    }
    await ctx.runMutation(internal.billing.beginLeave, { userId: user._id });
    const key = env.STRIPE_SECRET_KEY;
    try {
      if (plan.subscriptionId) {
        // A scheduled change (a downgrade waiting for the period end) holds the
        // subscription; let it go first so the cancel goes through.
        if (plan.scheduleId) await stripeCall(key, "POST", `/subscription_schedules/${plan.scheduleId}/release`, {});
        await stripeCall(key, "DELETE", `/subscriptions/${plan.subscriptionId}`);
      }
      if (back > 0) {
        const parts = allocateRefund(back, await plan.payments());
        const covered = parts.reduce((s, p) => s + p.cents, 0);
        if (covered < back) throw new Error(`refund sources hold ${covered} of ${back} cents`);
        for (const p of parts) {
          await stripeCall(
            key,
            "POST",
            "/refunds",
            { payment_intent: p.id, amount: p.cents, reason: "requested_by_customer", metadata: { app: "manfriday", userId: user._id, rule: "leave_early" } },
            { idempotencyKey: `leave-${user._id}-${plan.termKey}-${p.id}-${p.cents}` },
          );
        }
      }
      await ctx.runMutation(internal.billing.applyLeave, { userId: user._id, backCents: back, founding: plan.kind === "founding" });
      return { backCents: back };
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      await ctx.runMutation(internal.billing.leaveFailed, { userId: user._id, backCents: back, why });
      throw new ConvexError("PLAN|leave_failed|Something went wrong part-way. We've been told and will finish it by hand. Nothing more will be charged.");
    }
  },
});

export const beginLeave = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx: MutationCtx, args) => {
    const user = await ctx.db.get("users", args.userId);
    if (!user) throw new ConvexError(SIGNED_OUT);
    // One leave per plan: a second tap, or a retry after a failure, waits for a person.
    if (user.leavingAt) throw new ConvexError("PLAN|leave_busy|Your plan is already being closed. This page updates when it's done.");
    await ctx.db.patch("users", args.userId, { leavingAt: Date.now() });
    return null;
  },
});

export const applyLeave = internalMutation({
  args: { userId: v.id("users"), backCents: v.number(), founding: v.boolean() },
  handler: async (ctx: MutationCtx, args) => {
    const now = Date.now();
    await ctx.db.patch("users", args.userId, {
      plan: "canceled",
      stripeSubscriptionId: undefined,
      cancelAt: undefined,
      termStartsAt: undefined,
      pausedUntil: undefined,
      leavingAt: undefined,
      leftAt: now,
      leftRefundCents: args.backCents,
      // A Founding member who leaves gives the spot back.
      ...(args.founding ? { accessEndsAt: now, foundingNumber: undefined } : {}),
    });
    return null;
  },
});

export const leaveFailed = internalMutation({
  args: { userId: v.id("users"), backCents: v.number(), why: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    const user = await ctx.db.get("users", args.userId);
    // leavingAt stays set, so nothing can be refunded twice before a person looks.
    const alertId = await ctx.db.insert("alerts", {
      kind: "leave_failed",
      message: `Leaving early stopped part-way (${args.why.slice(0, 300)}). Owed back: $${(args.backCents / 100).toFixed(2)}. Check the subscription and refunds in Stripe, finish by hand, then clear users.leavingAt.`,
      userEmail: user?.email,
      refId: args.userId,
    });
    await ctx.scheduler.runAfter(0, internal.alerts.send, { alertId });
    return null;
  },
});

async function requireUser(ctx: ActionCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError(SIGNED_OUT);
  const user: Doc<"users"> | null = await ctx.runQuery(internal.billing.billingUser, { clerkId: identity.subject });
  if (!user) throw new ConvexError(SIGNED_OUT);
  return user;
}

// ── checkout + portal ─────────────────────────────────────────────────────

/** Start a Stripe Checkout for a plan, the Founding deal (with credit for a subscriber moving up), or a top-up. Returns the hosted URL. */
export const startCheckout = action({
  args: { lookupKey: v.string() },
  handler: async (ctx: ActionCtx, args): Promise<{ url: string }> => {
    const user = await requireUser(ctx);
    const purchase = parseLookupKey(args.lookupKey);
    if (!purchase) throw new ConvexError("PLAN|unknown|That plan doesn't exist.");
    const now = Date.now();
    const s = standing(user, now);

    if (purchase.kind === "subscription" && s === "paid") {
      throw new ConvexError(
        user.term === "threeYear"
          ? "PLAN|covered|Your Founding plan already covers you."
          : "PLAN|has_plan|You already have a plan. Switch or cancel it from Manage billing.",
      );
    }
    let move: MoveOption | undefined;
    if (purchase.kind === "founding") {
      if (s === "paid" && user.term === "threeYear") throw new ConvexError("PLAN|covered|You're already a Founding member.");
      const spots: { left: number } = await ctx.runQuery(internal.billing.foundingLeftInternal, {});
      if (spots.left <= 0) throw new ConvexError(`PLAN|founding_full|All ${FOUNDING.cap} Founding spots are taken.`);
      // A subscriber moves up: the unused part of their current period comes
      // off, and their subscription ends once Founding is paid.
      if (s === "paid") {
        move = (await moveOptions(user, now)).find((m) => m.lookupKey === args.lookupKey);
        if (!move) throw new ConvexError("PLAN|move_unavailable|Moving to Founding isn't available from this plan yet. Write to us and we'll sort it out.");
      }
    }
    if (purchase.kind === "topup" && s !== "paid") {
      throw new ConvexError(`PLAN|topup_needs_plan|Top-ups add ${TOPUP.videos} videos to a paid plan. Pick a plan first.`);
    }

    const prices = await stripeCall(env.STRIPE_SECRET_KEY, "GET", "/prices", { lookup_keys: [args.lookupKey], active: "true", limit: 1 });
    const price = prices.data?.[0];
    if (!price) throw new ConvexError("PLAN|unavailable|That plan isn't available right now.");

    const mode = purchase.kind === "subscription" ? "subscription" : "payment";
    const metadata: Record<string, string> = { userId: user._id, lookupKey: args.lookupKey };
    let coupon: string | undefined;
    if (move) {
      Object.assign(metadata, {
        moveFrom: move.subscriptionId,
        moveCreditCents: String(move.creditCents),
        moveTermStartsAt: String(move.termStartsAt),
        moveTermCents: String(move.termCents),
      });
      if (move.creditCents > 0) {
        const c = await stripeCall(env.STRIPE_SECRET_KEY, "POST", "/coupons", {
          amount_off: move.creditCents,
          currency: "usd",
          duration: "once",
          max_redemptions: 1,
          redeem_by: Math.floor(now / 1000) + 2 * 86_400, // a Checkout session lasts a day
          name: "Unused time on your current plan",
          metadata: { app: "manfriday", userId: user._id, moveFrom: move.subscriptionId },
        });
        coupon = c.id;
      }
    }
    const session = await stripeCall(env.STRIPE_SECRET_KEY, "POST", "/checkout/sessions", {
      mode,
      line_items: [{ price: price.id, quantity: 1 }],
      client_reference_id: user._id,
      metadata,
      ...(coupon ? { discounts: [{ coupon }] } : {}),
      ...(user.stripeCustomerId
        ? { customer: user.stripeCustomerId }
        : { customer_email: user.email || undefined, ...(mode === "payment" ? { customer_creation: "always" } : {}) }),
      ...(mode === "subscription" ? { subscription_data: { metadata } } : { payment_intent_data: { metadata } }),
      success_url: `${APP_URL()}/settings?checkout=success#s-plan`,
      cancel_url: `${APP_URL()}/settings?checkout=cancel#s-plan`,
    });
    return { url: session.url };
  },
});

export const foundingLeftInternal = internalQuery({
  args: {},
  handler: async (ctx: QueryCtx) => ({ left: Math.max(0, FOUNDING.cap - (await foundingTaken(ctx))) }),
});

/** Stripe's hosted billing portal: card, invoices, switch plan, cancel at period end. */
export const openPortal = action({
  args: {},
  handler: async (ctx: ActionCtx): Promise<{ url: string }> => {
    const user = await requireUser(ctx);
    if (!user.stripeCustomerId) throw new ConvexError("PLAN|no_customer|Nothing to manage yet. Pick a plan first.");
    const configs = await stripeCall(env.STRIPE_SECRET_KEY, "GET", "/billing_portal/configurations", { active: "true", limit: 20 });
    const ours = (configs.data ?? []).find((c: any) => c.metadata?.app === "manfriday");
    const session = await stripeCall(env.STRIPE_SECRET_KEY, "POST", "/billing_portal/sessions", {
      customer: user.stripeCustomerId,
      return_url: `${APP_URL()}/settings#s-plan`,
      ...(ours ? { configuration: ours.id } : {}),
    });
    return { url: session.url };
  },
});

// ── pause ─────────────────────────────────────────────────────────────────

/** Pause a paid plan for 1–3 days: posting is held, and the days are added to the term
 *  (subscriptions: the next charge moves out by that many days; Founding: access end moves). */
export const pausePlan = action({
  args: { days: v.number() },
  handler: async (ctx: ActionCtx, args): Promise<null> => {
    const user = await requireUser(ctx);
    const days = Math.floor(args.days);
    if (!Number.isFinite(days) || days < 1 || days > POLICY.pauseMaxDays) throw new ConvexError(`PLAN|pause_days|Pause for 1 to ${POLICY.pauseMaxDays} days.`);
    const now = Date.now();
    if (standing(user, now) !== "paid") throw new ConvexError("PLAN|pause_needs_plan|Pausing is for paid plans.");
    if (user.pausedUntil && user.pausedUntil > now) throw new ConvexError("PLAN|already_paused|Your plan is already paused.");
    if (user.lastPauseStartedAt && now < user.lastPauseStartedAt + PAUSE_COOLDOWN_DAYS * DAY) {
      throw new ConvexError(`PLAN|pause_cooldown|You can pause once every ${PAUSE_COOLDOWN_DAYS} days.`);
    }
    if (user.term !== "threeYear" && user.stripeSubscriptionId) {
      const sub = await stripeCall(env.STRIPE_SECRET_KEY, "GET", `/subscriptions/${user.stripeSubscriptionId}`);
      const periodEnd: number = sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end;
      const base = Math.max(periodEnd ?? 0, sub.trial_end ?? 0);
      // Moving the next charge out is how Stripe extends a paid term without refunds or credit.
      await stripeCall(env.STRIPE_SECRET_KEY, "POST", `/subscriptions/${user.stripeSubscriptionId}`, {
        trial_end: base + days * 86400,
        proration_behavior: "none",
      });
    }
    await ctx.runMutation(internal.billing.applyPause, { userId: user._id, days });
    return null;
  },
});

export const applyPause = internalMutation({
  args: { userId: v.id("users"), days: v.number() },
  handler: async (ctx: MutationCtx, args) => {
    const user = await ctx.db.get("users", args.userId);
    if (!user) return null;
    const now = Date.now();
    await ctx.db.patch("users", args.userId, {
      pausedUntil: now + args.days * DAY,
      lastPauseStartedAt: now,
      ...(user.term === "threeYear" && user.accessEndsAt ? { accessEndsAt: user.accessEndsAt + args.days * DAY } : {}),
    });
    await slideForPause(ctx, args.userId, now, args.days * DAY);
    return null;
  },
});

/** End a pause early. Held posts go out now; days already added to the term stay added. */
export const resumePlan = mutation({
  args: {},
  handler: async (ctx: MutationCtx) => {
    const userId = await currentUserId(ctx);
    if (!userId) throw new ConvexError(SIGNED_OUT);
    const user = await ctx.db.get("users", userId);
    const now = Date.now();
    if (!user?.pausedUntil || user.pausedUntil <= now) return null;
    await ctx.db.patch("users", userId, { pausedUntil: now });
    await slideBackAfterPause(ctx, userId, user.lastPauseStartedAt ?? now, user.pausedUntil, now);
    return null;
  },
});

/** Operator check: which Stripe account and mode the Convex key belongs to, and
 *  whether the catalog is visible from it. Returns no secrets. */
export const diagnoseStripe = internalAction({
  args: {},
  handler: async (): Promise<Record<string, unknown>> => {
    const key = env.STRIPE_SECRET_KEY ?? "";
    const out: Record<string, unknown> = {
      keyKind: key.startsWith("sk_test_") ? "secret test" : key.startsWith("sk_live_") ? "secret LIVE" : key.startsWith("rk_") ? "restricted" : key ? "unrecognised" : "missing",
      webhookSecretSet: !!env.STRIPE_WEBHOOK_SECRET,
    };
    try {
      const acct = await stripeCall(key, "GET", "/account");
      out.account = acct.id;
      out.name = acct.settings?.dashboard?.display_name ?? acct.business_profile?.name ?? null;
    } catch (err) {
      out.accountError = err instanceof Error ? err.message : String(err);
    }
    try {
      const prices = await stripeCall(key, "GET", "/prices", { lookup_keys: ["solo_monthly"], limit: 1 });
      out.soloMonthlyFound = (prices.data ?? []).length > 0;
      const products = await stripeCall(key, "GET", "/products", { limit: 100 });
      out.products = (products.data ?? []).map((p: any) => `${p.active ? "active" : "archived"}: ${p.name}`);
    } catch (err) {
      out.catalogError = err instanceof Error ? err.message : String(err);
    }
    return out;
  },
});

/** Account deletion, or a move up to Founding: stop billing immediately, no
 *  proration refund, no invoice (a move's unused time was already credited). */
export const cancelSubscriptionNow = internalAction({
  args: { subscriptionId: v.string() },
  handler: async (_ctx: ActionCtx, args): Promise<null> => {
    try {
      const sub = await stripeCall(env.STRIPE_SECRET_KEY, "GET", `/subscriptions/${args.subscriptionId}`);
      if (sub.status === "canceled") return null;
      const schedule = idOf(sub.schedule);
      if (schedule) await stripeCall(env.STRIPE_SECRET_KEY, "POST", `/subscription_schedules/${schedule}/release`, {});
      await stripeCall(env.STRIPE_SECRET_KEY, "DELETE", `/subscriptions/${args.subscriptionId}`);
    } catch (err) {
      // Already canceled is fine; anything else is logged for a manual follow-up.
      console.error("cancel on delete failed", args.subscriptionId, err instanceof Error ? err.message : String(err));
    }
    return null;
  },
});

// ── webhook appliers (called only from convex/http.ts after signature check) ──

async function alreadyApplied(ctx: MutationCtx, eventId: string, type: string): Promise<boolean> {
  const seen = await ctx.db.query("stripeEvents").withIndex("by_eventId", (q) => q.eq("eventId", eventId)).unique();
  if (seen) return true;
  await ctx.db.insert("stripeEvents", { eventId, type });
  return false;
}

async function findUser(ctx: MutationCtx, userId: string | undefined, customerId: string | undefined): Promise<Doc<"users"> | null> {
  if (userId) {
    const id = ctx.db.normalizeId("users", userId);
    const byId = id ? await ctx.db.get("users", id) : null;
    if (byId) return byId;
  }
  if (customerId) {
    return await ctx.db.query("users").withIndex("by_stripeCustomerId", (q) => q.eq("stripeCustomerId", customerId)).first();
  }
  return null;
}

export const recordIgnored = internalMutation({
  args: { eventId: v.string(), type: v.string() },
  handler: async (ctx: MutationCtx, args) => {
    await alreadyApplied(ctx, args.eventId, args.type);
    return null;
  },
});

export const applyOneTimePurchase = internalMutation({
  args: {
    eventId: v.string(),
    userId: v.optional(v.string()),
    customerId: v.optional(v.string()),
    lookupKey: v.string(),
    paidAt: v.number(),
    paymentIntentId: v.optional(v.string()),
    amountCents: v.optional(v.number()),
    // Set when a subscriber moved up to Founding (startCheckout's move path).
    moveFrom: v.optional(v.string()),
    moveCreditCents: v.optional(v.number()),
    moveTermStartsAt: v.optional(v.number()),
    moveTermCents: v.optional(v.number()),
  },
  handler: async (ctx: MutationCtx, args) => {
    if (await alreadyApplied(ctx, args.eventId, "checkout.session.completed")) return null;
    const user = await findUser(ctx, args.userId, args.customerId);
    const purchase = parseLookupKey(args.lookupKey);
    if (!user || !purchase) return null;
    const customer = args.customerId ? { stripeCustomerId: args.customerId } : {};

    if (purchase.kind === "topup") {
      await ctx.db.patch("users", user._id, { topupVideos: (user.topupVideos ?? 0) + TOPUP.videos, ...customer });
      return null;
    }
    if (purchase.kind === "founding") {
      // Paid is paid: if two buyers race for the last spot, both are honoured.
      const number = user.foundingNumber ?? (await foundingTaken(ctx)) + 1;
      const tierPrice = FOUNDING_TIERS.find((t) => t.id === purchase.tier)?.threeYear ?? 0;
      // The credit is for a plan that must still be live when Founding is paid.
      // If it ended meanwhile (left early, with a refund), the credit was given
      // twice: a person checks, and that plan's months aren't chained.
      const moved = !!args.moveFrom && args.moveTermStartsAt !== undefined && user.stripeSubscriptionId === args.moveFrom;
      if (args.moveFrom && !moved) {
        const alertId = await ctx.db.insert("alerts", {
          kind: "move_credit_check",
          message: `A Founding purchase used $${((args.moveCreditCents ?? 0) / 100).toFixed(2)} of credit from ${args.moveFrom}, but that plan had already ended. Check whether it was refunded too; if so, settle the difference by hand.`,
          userEmail: user.email,
          refId: args.moveFrom,
        });
        await ctx.scheduler.runAfter(0, internal.alerts.send, { alertId });
      }
      await ctx.db.patch("users", user._id, {
        plan: "active",
        tier: purchase.tier,
        term: "threeYear",
        foundingNumber: number,
        accessEndsAt: addMonths(args.paidAt, FOUNDING.months),
        periodAnchorAt: args.paidAt,
        periodStartsAt: args.paidAt,
        videosUsedThisPeriod: 0,
        cancelAt: undefined,
        paymentFailedAt: undefined,
        termStartsAt: undefined,
        leftAt: undefined,
        leftRefundCents: undefined,
        planLog: [...(user.planLog ?? []), { at: args.paidAt, tier: purchase.tier }].slice(-24),
        founding: {
          paidAt: args.paidAt,
          cents: args.amountCents ?? Math.round(tierPrice * 100),
          paymentIntentId: args.paymentIntentId,
          creditCents: args.moveCreditCents ?? 0,
          tier: purchase.tier,
          ...(moved
            ? {
                from: {
                  subscriptionId: args.moveFrom!,
                  termStartsAt: args.moveTermStartsAt!,
                  termCents: args.moveTermCents ?? 0,
                  steps: stepsSince(user, args.moveTermStartsAt!),
                },
              }
            : {}),
        },
        // The subscription it replaced ends now (its unused time was the credit).
        ...(moved ? { stripeSubscriptionId: undefined } : {}),
        ...customer,
      });
      if (moved) await ctx.scheduler.runAfter(0, internal.billing.cancelSubscriptionNow, { subscriptionId: args.moveFrom! });
    }
    return null;
  },
});

export const applySubscription = internalMutation({
  args: {
    eventId: v.string(),
    type: v.string(),
    userId: v.optional(v.string()),
    customerId: v.string(),
    subscriptionId: v.string(),
    status: v.string(),
    lookupKey: v.optional(v.string()),
    cancelAt: v.optional(v.number()), // ms
    eventCreated: v.optional(v.number()), // ms; Stripe's event.created
    periodStart: v.optional(v.number()), // ms; the subscription item's current_period_start
  },
  handler: async (ctx: MutationCtx, args) => {
    if (await alreadyApplied(ctx, args.eventId, args.type)) return null;
    const user = await findUser(ctx, args.userId, args.customerId);
    if (!user) return null;
    // Stripe can deliver an older event after a newer one (a retried delivery):
    // a stale "active" must not undo a cancellation that came after it.
    if (args.eventCreated !== undefined && user.stripeEventAt !== undefined && args.eventCreated < user.stripeEventAt) return null;
    const seen = args.eventCreated !== undefined ? { stripeEventAt: Math.max(args.eventCreated, user.stripeEventAt ?? 0) } : {};
    const now = Date.now();
    const ended = args.type === "customer.subscription.deleted" || ["canceled", "unpaid", "incomplete_expired"].includes(args.status);

    if (ended) {
      if (user.stripeSubscriptionId && user.stripeSubscriptionId !== args.subscriptionId) return null; // an old subscription
      const founding = user.term === "threeYear" && (user.accessEndsAt ?? 0) > now;
      await ctx.db.patch("users", user._id, {
        stripeSubscriptionId: undefined,
        cancelAt: undefined,
        paymentFailedAt: undefined,
        ...seen,
        ...(founding ? {} : { plan: "canceled" as const, termStartsAt: undefined }),
      });
      return null;
    }
    if (!["active", "trialing", "past_due"].includes(args.status)) return null; // incomplete: wait for payment
    const purchase = parseLookupKey(args.lookupKey);
    if (!purchase || purchase.kind !== "subscription") return null;

    // A Founding member's plan belongs to the three years they paid for: no
    // subscription event changes it. A live subscription here means they're
    // being charged twice; the operator cancels and refunds it in Stripe.
    if (user.term === "threeYear" && (user.accessEndsAt ?? 0) > now) {
      if (seen.stripeEventAt !== undefined) await ctx.db.patch("users", user._id, seen);
      // The plan they moved up from: its last events can still arrive before it
      // is cancelled. Not a double charge.
      if (user.founding?.from?.subscriptionId === args.subscriptionId) return null;
      // Written here, not scheduled, so a burst of events raises it once.
      const recent = await ctx.db.query("alerts").order("desc").take(50);
      if (!recent.some((a) => a.kind === "founding_double_charge" && a.refId === args.subscriptionId)) {
        const alertId = await ctx.db.insert("alerts", {
          kind: "founding_double_charge",
          message: `A Founding member has a live subscription (${args.subscriptionId}, ${args.status}). Their Founding plan is unchanged. Cancel and refund the subscription in Stripe.`,
          userEmail: user.email,
          refId: args.subscriptionId,
        });
        await ctx.scheduler.runAfter(0, internal.alerts.send, { alertId });
      }
      return null;
    }

    const continuing = user.plan === "active" && user.stripeSubscriptionId === args.subscriptionId;
    // When the money for the current period came in: a new plan or a new
    // billing period (monthly ↔ yearly) starts a term, and so does a renewal.
    // A pause's trial (status "trialing") doesn't: that's the same paid term.
    let termStartsAt = user.termStartsAt;
    if (!continuing || user.term !== purchase.term || termStartsAt === undefined) termStartsAt = args.periodStart ?? now;
    else if (args.status === "active" && args.periodStart !== undefined && args.periodStart > termStartsAt) termStartsAt = args.periodStart;
    const tierChanged = !continuing || user.tier !== purchase.tier;
    await ctx.db.patch("users", user._id, {
      plan: "active",
      tier: purchase.tier,
      term: purchase.term,
      termStartsAt,
      ...(tierChanged ? { planLog: [...(user.planLog ?? []), { at: now, tier: purchase.tier }].slice(-24) } : {}),
      leftAt: undefined,
      leftRefundCents: undefined,
      stripeCustomerId: args.customerId,
      stripeSubscriptionId: args.subscriptionId,
      cancelAt: args.cancelAt,
      paymentFailedAt: args.status === "past_due" ? (user.paymentFailedAt ?? now) : undefined,
      ...seen,
      // A new plan starts a fresh month; a switch (Solo → Studio) keeps this month's count.
      ...(continuing ? {} : { periodAnchorAt: now, periodStartsAt: now, videosUsedThisPeriod: 0 }),
    });
    return null;
  },
});

export const applyInvoice = internalMutation({
  args: { eventId: v.string(), type: v.string(), customerId: v.string(), paid: v.boolean() },
  handler: async (ctx: MutationCtx, args) => {
    if (await alreadyApplied(ctx, args.eventId, args.type)) return null;
    const user = await findUser(ctx, undefined, args.customerId);
    if (!user) return null;
    await ctx.db.patch("users", user._id, { paymentFailedAt: args.paid ? undefined : (user.paymentFailedAt ?? Date.now()) });
    return null;
  },
});
