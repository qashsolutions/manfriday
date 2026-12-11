/** Leaving a prepaid plan early, and moving up to Founding with credit
 *  (user, 10 Dec 2026). Stripe is a fake: these check what we ask it to do. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { signForTest } from "../../convex/stripeApi";
import { CLERK_ID, harness, seed } from "./setup";
import type { Id } from "../../convex/_generated/dataModel";

const SECRET = "whsec_test_secret";
const DAY = 86_400_000;
const sec = (ms: number) => Math.floor(ms / 1000);

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
});
afterEach(() => vi.unstubAllGlobals());

type Call = { method: string; path: string; query: URLSearchParams; body: string; key?: string };

/** A fake Stripe holding one subscription's paid invoices. */
function fakeStripe(o: { subId?: string; periodEnd: number; invoices: { id: string; cents: number; at: number; pi: string }[]; failRefunds?: boolean }) {
  const calls: Call[] = [];
  const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const method = init?.method ?? "GET";
      const path = u.pathname.replace(/^\/v1/, "");
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ method, path, query: u.searchParams, body: init?.body ? decodeURIComponent(String(init.body)) : "", key: headers["Idempotency-Key"] });
      if (path.startsWith("/subscriptions/") && method === "GET")
        return json({ id: o.subId ?? "sub_y", status: "active", schedule: null, items: { data: [{ current_period_end: sec(o.periodEnd) }] } });
      if (path.startsWith("/subscriptions/") && method === "DELETE") return json({ id: o.subId ?? "sub_y", status: "canceled" });
      if (path === "/invoices") return json({ data: o.invoices.map((i) => ({ id: i.id, amount_paid: i.cents, created: sec(i.at) })) });
      if (path === "/invoice_payments") {
        const inv = o.invoices.find((i) => i.id === u.searchParams.get("invoice"));
        return json({ data: inv ? [{ amount_paid: inv.cents, payment: { type: "payment_intent", payment_intent: inv.pi } }] : [] });
      }
      if (path === "/refunds") return o.failRefunds ? json({ error: { message: "card closed" } }, 400) : json({ id: "re_1" });
      if (path === "/coupons") return json({ id: "co_move" });
      if (path === "/prices") return json({ data: [{ id: "price_founding" }] });
      if (path === "/checkout/sessions") return json({ url: "https://checkout.stripe.com/c/pay/cs_test_move" });
      return json({});
    }),
  );
  return calls;
}

/** A Studio yearly subscriber, 70 days in (month 3 has begun), who paid $250. */
async function yearlyStudio(t: ReturnType<typeof harness>) {
  const s = await seed(t);
  const termStartsAt = Date.now() - 70 * DAY;
  await t.run((ctx) =>
    ctx.db.patch("users", s.userId, {
      plan: "active", tier: "studio", term: "annual", stripeSubscriptionId: "sub_y", stripeCustomerId: "cus_y",
      termStartsAt, planLog: [{ at: termStartsAt, tier: "studio" }], periodAnchorAt: termStartsAt, periodStartsAt: termStartsAt,
    }),
  );
  return { ...s, termStartsAt, periodEnd: termStartsAt + 365 * DAY, invoices: [{ id: "in_1", cents: 25_000, at: termStartsAt, pi: "pi_year" }] };
}

const user = (t: ReturnType<typeof harness>, id: Id<"users">) => t.run((ctx) => ctx.db.get("users", id));

async function webhook(t: ReturnType<typeof harness>, event: object) {
  const body = JSON.stringify(event);
  const sig = await signForTest(body, SECRET, Math.floor(Date.now() / 1000));
  return await t.fetch("/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": sig } });
}

describe("leaving a yearly plan early", () => {
  test("3 months had at $40 = $120 of $250: $130 goes back, the plan ends, and only once", async () => {
    const t = harness();
    const y = await yearlyStudio(t);
    const calls = fakeStripe({ periodEnd: y.periodEnd, invoices: y.invoices });
    const me = t.withIdentity({ subject: CLERK_ID });

    const opts = await me.action(api.billing.planOptions, {});
    expect(opts.leave).toMatchObject({ kind: "plan", months: 3, owedCents: 12_000, paidCents: 25_000, backCents: 13_000 });
    expect(opts.leave?.lines).toEqual([{ tier: "studio", months: 3, monthlyCents: 4_000 }]);

    // The amount the person saw must still be the amount.
    await expect(me.action(api.billing.leavePlan, { expectBackCents: 12_999 })).rejects.toThrow(/leave_changed/);
    expect(calls.some((c) => c.method === "DELETE" || c.path === "/refunds")).toBe(false);

    expect(await me.action(api.billing.leavePlan, { expectBackCents: 13_000 })).toEqual({ backCents: 13_000 });
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual(["/subscriptions/sub_y"]);
    const refunds = calls.filter((c) => c.path === "/refunds");
    expect(refunds).toHaveLength(1);
    expect(refunds[0].body).toContain("payment_intent=pi_year");
    expect(refunds[0].body).toContain("amount=13000");
    expect(refunds[0].key).toMatch(/^leave-/); // a retried refund is answered, not repeated

    const u = await user(t, y.userId);
    expect(u).toMatchObject({ plan: "canceled", leftRefundCents: 13_000 });
    expect(u?.leavingAt).toBeUndefined();
    expect(u?.stripeSubscriptionId).toBeUndefined();
    await expect(me.action(api.billing.leavePlan, { expectBackCents: 13_000 })).rejects.toThrow(/leave_none/);
  });

  test("in month 11 the months had cost more than was paid: nothing back, and no Leave button to press", async () => {
    const t = harness();
    const y = await yearlyStudio(t);
    const start = Date.now() - 305 * DAY;
    await t.run((ctx) => ctx.db.patch("users", y.userId, { termStartsAt: start, planLog: [{ at: start, tier: "studio" }] }));
    fakeStripe({ periodEnd: start + 365 * DAY, invoices: [{ id: "in_1", cents: 25_000, at: start, pi: "pi_year" }] });
    const opts = await t.withIdentity({ subject: CLERK_ID }).action(api.billing.planOptions, {});
    expect(opts.leave).toMatchObject({ months: 11, owedCents: 44_000, backCents: 0 });
  });

  test("a monthly plan isn't left this way: it stops at the end of the month", async () => {
    const t = harness();
    const y = await yearlyStudio(t);
    await t.run((ctx) => ctx.db.patch("users", y.userId, { term: "monthly", termStartsAt: Date.now() - 5 * DAY }));
    const calls = fakeStripe({ periodEnd: Date.now() + 25 * DAY, invoices: [{ id: "in_m", cents: 4_000, at: Date.now() - 5 * DAY, pi: "pi_m" }] });
    const me = t.withIdentity({ subject: CLERK_ID });
    expect((await me.action(api.billing.planOptions, {})).leave).toBeNull();
    await expect(me.action(api.billing.leavePlan, { expectBackCents: 0 })).rejects.toThrow(/leave_monthly/);
    expect(calls.some((c) => c.method === "DELETE" || c.path === "/refunds")).toBe(false);
  });

  test("a refund that fails part-way locks the plan and tells the operator; a second tap can't refund twice", async () => {
    const t = harness();
    const y = await yearlyStudio(t);
    fakeStripe({ periodEnd: y.periodEnd, invoices: y.invoices, failRefunds: true });
    const me = t.withIdentity({ subject: CLERK_ID });
    await expect(me.action(api.billing.leavePlan, { expectBackCents: 13_000 })).rejects.toThrow(/leave_failed/);
    expect((await user(t, y.userId))?.leavingAt).toBeTypeOf("number");
    await expect(me.action(api.billing.leavePlan, { expectBackCents: 13_000 })).rejects.toThrow(/leave_busy/);
    const alerts = await t.run((ctx) => ctx.db.query("alerts").collect());
    expect(alerts.filter((a) => a.kind === "leave_failed")).toHaveLength(1);
    expect(alerts.find((a) => a.kind === "leave_failed")?.message).toContain("$130.00");
  });
});

describe("moving up to Founding with credit", () => {
  test("the unused part of the yearly plan comes off the $500, through a one-use coupon", async () => {
    const t = harness();
    const y = await yearlyStudio(t);
    const calls = fakeStripe({ periodEnd: y.periodEnd, invoices: y.invoices });
    const me = t.withIdentity({ subject: CLERK_ID });

    const opts = await me.action(api.billing.planOptions, {});
    const credit = Math.floor(25_000 * (295 / 365));
    expect(opts.move).toHaveLength(1);
    expect(opts.move[0].lookupKey).toBe("studio_founding_3y");
    expect(Math.abs(opts.move[0].creditCents - credit)).toBeLessThanOrEqual(1);
    expect(opts.move[0].payCents + opts.move[0].creditCents).toBe(50_000);

    const out = await me.action(api.billing.startCheckout, { lookupKey: "studio_founding_3y" });
    expect(out.url).toContain("checkout.stripe.com");
    const coupon = calls.find((c) => c.path === "/coupons")!;
    expect(Math.abs(Number(/amount_off=(\d+)/.exec(coupon.body)![1]) - credit)).toBeLessThanOrEqual(1);
    expect(coupon.body).toContain("duration=once");
    expect(coupon.body).toContain("max_redemptions=1");
    const session = calls.find((c) => c.path === "/checkout/sessions")!;
    expect(session.body).toContain("mode=payment");
    expect(session.body).toContain("discounts[0][coupon]=co_move");
    expect(session.body).toContain("metadata[moveFrom]=sub_y");
    expect(session.body).toContain(`metadata[moveTermStartsAt]=${y.termStartsAt}`);
    expect(session.body).toContain("metadata[moveTermCents]=25000");
  });

  test("once paid: Founding starts, the yearly plan is cancelled, its events aren't a double charge, and leaving later counts both", async () => {
    const t = harness();
    const y = await yearlyStudio(t);
    const credit = 20_205;
    const paid = 50_000 - credit;
    const event = {
      id: "evt_move", type: "checkout.session.completed",
      data: { object: {
        mode: "payment", payment_status: "paid", customer: "cus_y", client_reference_id: y.userId,
        payment_intent: "pi_founding", amount_total: paid, created: sec(Date.now()),
        metadata: { userId: y.userId, lookupKey: "studio_founding_3y", moveFrom: "sub_y", moveCreditCents: String(credit), moveTermStartsAt: String(y.termStartsAt), moveTermCents: "25000" },
      } },
    };
    expect((await webhook(t, event)).status).toBe(200);
    let u = await user(t, y.userId);
    expect(u).toMatchObject({ plan: "active", term: "threeYear", tier: "studio", foundingNumber: 1 });
    expect(u?.stripeSubscriptionId).toBeUndefined();
    expect(u?.founding).toMatchObject({
      cents: paid, paymentIntentId: "pi_founding", creditCents: credit, tier: "studio",
      from: { subscriptionId: "sub_y", termStartsAt: y.termStartsAt, termCents: 25_000, steps: [{ at: y.termStartsAt, tier: "studio" }] },
    });
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled.find((f) => f.name.includes("cancelSubscriptionNow"))?.args[0]).toEqual({ subscriptionId: "sub_y" });

    // The old plan's last event arrives before the cancel lands: not an alert.
    await t.mutation(internal.billing.applySubscription, {
      eventId: "evt_old", type: "customer.subscription.updated", userId: y.userId, customerId: "cus_y",
      subscriptionId: "sub_y", status: "active", lookupKey: "studio_annual", eventCreated: Date.now(),
    });
    expect((await t.run((ctx) => ctx.db.query("alerts").collect())).filter((a) => a.kind === "founding_double_charge")).toHaveLength(0);

    // Leaving Founding now: months count from the yearly plan's start (3 × $40),
    // and both payments are what was paid. Refunds come from Founding first.
    const calls = fakeStripe({ periodEnd: y.periodEnd, invoices: y.invoices });
    const me = t.withIdentity({ subject: CLERK_ID });
    const opts = await me.action(api.billing.planOptions, {});
    expect(opts.move).toEqual([]);
    expect(opts.leave).toMatchObject({ kind: "founding", months: 3, owedCents: 12_000, paidCents: paid + 25_000, backCents: paid + 25_000 - 12_000 });
    await me.action(api.billing.leavePlan, { expectBackCents: paid + 13_000 });
    const refunds = calls.filter((c) => c.path === "/refunds").map((c) => [/payment_intent=(\w+)/.exec(c.body)![1], Number(/amount=(\d+)/.exec(c.body)![1])]);
    expect(refunds).toEqual([["pi_founding", paid], ["pi_year", 13_000]]);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    u = await user(t, y.userId);
    expect(u?.foundingNumber).toBeUndefined(); // the spot goes back
    expect(await t.query(api.billing.foundingSpotsLeft, {})).toEqual({ cap: 100, left: 100 });
  });

  test("a credit for a plan that already ended is flagged, and its months aren't chained", async () => {
    const t = harness();
    const y = await yearlyStudio(t);
    await t.run((ctx) => ctx.db.patch("users", y.userId, { plan: "canceled", stripeSubscriptionId: undefined, leftAt: Date.now() }));
    await webhook(t, {
      id: "evt_late", type: "checkout.session.completed",
      data: { object: {
        mode: "payment", payment_status: "paid", customer: "cus_y", client_reference_id: y.userId, payment_intent: "pi_f", amount_total: 29_795, created: sec(Date.now()),
        metadata: { userId: y.userId, lookupKey: "studio_founding_3y", moveFrom: "sub_y", moveCreditCents: "20205", moveTermStartsAt: String(y.termStartsAt), moveTermCents: "25000" },
      } },
    });
    const u = await user(t, y.userId);
    expect(u?.term).toBe("threeYear");
    expect(u?.founding?.from).toBeUndefined();
    const alerts = await t.run((ctx) => ctx.db.query("alerts").collect());
    expect(alerts.filter((a) => a.kind === "move_credit_check")).toHaveLength(1);
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled.some((f) => f.name.includes("cancelSubscriptionNow"))).toBe(false);
  });

  test("a Solo subscriber can move to either Founding plan; a Studio subscriber only to Studio's", async () => {
    const t = harness();
    const y = await yearlyStudio(t);
    fakeStripe({ periodEnd: y.periodEnd, invoices: y.invoices });
    const me = t.withIdentity({ subject: CLERK_ID });
    expect((await me.action(api.billing.planOptions, {})).move.map((m) => m.lookupKey)).toEqual(["studio_founding_3y"]);
    // Studio → Solo Founding would be a move down now; it waits for the period end.
    await expect(me.action(api.billing.startCheckout, { lookupKey: "solo_founding_3y" })).rejects.toThrow(/move_unavailable/);

    await t.run((ctx) => ctx.db.patch("users", y.userId, { tier: "solo", planLog: [{ at: y.termStartsAt, tier: "solo" }] }));
    fakeStripe({ periodEnd: y.periodEnd, invoices: [{ id: "in_s", cents: 15_000, at: y.termStartsAt, pi: "pi_solo" }] });
    const move = (await me.action(api.billing.planOptions, {})).move;
    expect(move.map((m) => [m.lookupKey, m.priceCents])).toEqual([["solo_founding_3y", 30_000], ["studio_founding_3y", 50_000]]);
    // The same credit comes off either: the unused part of $150.
    const credit = Math.floor(15_000 * (295 / 365));
    for (const m of move) expect(Math.abs(m.creditCents - credit)).toBeLessThanOrEqual(1);
  });

  test("a Founding member can't buy Founding again", async () => {
    const t = harness();
    const s = await seed(t);
    await t.run((ctx) => ctx.db.patch("users", s.userId, { plan: "active", tier: "studio", term: "threeYear", accessEndsAt: Date.now() + 900 * DAY, foundingNumber: 1 }));
    vi.stubGlobal("fetch", vi.fn());
    await expect(t.withIdentity({ subject: CLERK_ID }).action(api.billing.startCheckout, { lookupKey: "studio_founding_3y" })).rejects.toThrow(/covered/);
  });
});

describe("the paid term and the tier log", () => {
  test("a new plan starts a term; a pause's trial doesn't move it; a renewal does; a tier change is logged", async () => {
    const t = harness();
    const s = await seed(t);
    const t0 = Date.now() - 10 * DAY;
    const ev = (id: string, status: string, lookupKey: string, periodStart: number) => ({
      eventId: id, type: "customer.subscription.updated", userId: s.userId, customerId: "cus_t",
      subscriptionId: "sub_t", status, lookupKey, eventCreated: Date.now(), periodStart,
    });
    await t.mutation(internal.billing.applySubscription, ev("e1", "active", "solo_annual", t0));
    let u = await user(t, s.userId);
    expect(u?.termStartsAt).toBe(t0);
    expect(u?.planLog?.map((p) => p.tier)).toEqual(["solo"]);

    await t.mutation(internal.billing.applySubscription, ev("e2", "trialing", "solo_annual", Date.now()));
    expect((await user(t, s.userId))?.termStartsAt).toBe(t0);

    await t.mutation(internal.billing.applySubscription, ev("e3", "active", "studio_annual", t0));
    u = await user(t, s.userId);
    expect(u?.termStartsAt).toBe(t0);
    expect(u?.planLog?.map((p) => p.tier)).toEqual(["solo", "studio"]);

    const renewal = t0 + 365 * DAY;
    await t.mutation(internal.billing.applySubscription, ev("e4", "active", "studio_annual", renewal));
    expect((await user(t, s.userId))?.termStartsAt).toBe(renewal);
  });

  test("the webhook reads the period start from the subscription item", async () => {
    const t = harness();
    const s = await seed(t);
    const start = sec(Date.now() - 3 * DAY);
    await webhook(t, {
      id: "evt_ps", type: "customer.subscription.created",
      data: { object: { id: "sub_ps", customer: "cus_ps", status: "active", metadata: { userId: s.userId }, items: { data: [{ current_period_start: start, price: { lookup_key: "solo_quarterly" } }] } } },
    });
    expect((await user(t, s.userId))?.termStartsAt).toBe(start * 1000);
  });
});
