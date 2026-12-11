/** Leaving a prepaid plan early, and moving up to Founding (user, 10 Dec 2026).
 *
 *  The rule, the same for 3-month, yearly and Founding plans: leave any time;
 *  every month you had is charged at the MONTHLY price of the plan you had when
 *  that month began (a started month counts, like a monthly plan); whatever is
 *  left of what you paid comes back. So nobody can buy a long plan cheaply,
 *  leave early, and end up paying less than monthly would have cost.
 *
 *  Moving up to Founding credits the unused part of the current period at the
 *  price paid for it. If that Founding member later leaves, the months on the
 *  plan they moved from count too, so the credit can't be turned into a cheap
 *  exit.
 *
 *  Pure functions only (tested in tests/lib/leave.test.ts).
 */
import { addMonths } from "./allowance";
import { TIERS } from "../lib/site";

export type TierId = "solo" | "studio";
export type Step = { at: number; tier: TierId };

export function monthlyCents(tier: TierId): number {
  return Math.round((TIERS.find((t) => t.id === tier)?.monthly ?? 0) * 100);
}

/** Months begun between start and now: the first day is month 1. */
export function monthsBegun(start: number, now: number): number {
  if (now < start) return 0;
  let n = 0;
  while (n < 1200 && addMonths(start, n) <= now) n++;
  return n;
}

/** The tier in force at time t: the last step at or before t, else the first step. */
export function tierAt(steps: Step[], t: number): TierId {
  const sorted = [...steps].sort((a, b) => a.at - b.at);
  let tier = sorted[0]?.tier ?? "studio";
  for (const s of sorted) if (s.at <= t) tier = s.tier;
  return tier;
}

/** Time inside [start, now] that the plan spent paused (the latest pause). */
export function pausedWithin(start: number, now: number, pauseStart?: number, pauseEnd?: number): number {
  if (pauseStart === undefined || pauseEnd === undefined) return 0;
  const from = Math.max(start, pauseStart);
  const to = Math.min(now, pauseEnd);
  return Math.max(0, to - from);
}

export type LeaveLine = { tier: TierId; months: number; monthlyCents: number };
export type LeaveQuote = { months: number; owedCents: number; paidCents: number; backCents: number; lines: LeaveLine[] };

/** What leaving today costs and gives back. */
export function leaveQuote(args: { paidCents: number; start: number; now: number; steps: Step[]; pausedMs?: number }): LeaveQuote {
  const effectiveNow = Math.max(args.start, args.now - (args.pausedMs ?? 0));
  const months = monthsBegun(args.start, effectiveNow);
  const lines: LeaveLine[] = [];
  let owed = 0;
  for (let j = 0; j < months; j++) {
    const tier = tierAt(args.steps, addMonths(args.start, j));
    const price = monthlyCents(tier);
    owed += price;
    const last = lines[lines.length - 1];
    if (last && last.tier === tier) last.months++;
    else lines.push({ tier, months: 1, monthlyCents: price });
  }
  const paid = Math.max(0, Math.round(args.paidCents));
  return { months, owedCents: owed, paidCents: paid, backCents: Math.max(0, paid - owed), lines };
}

/** The unused part of a paid period, at the price paid for it. */
export function unusedCents(args: { paidCents: number; start: number; end: number; now: number }): number {
  if (args.end <= args.start || args.paidCents <= 0) return 0;
  const frac = Math.min(1, Math.max(0, (args.end - args.now) / (args.end - args.start)));
  return Math.floor(args.paidCents * frac);
}

/** Split a refund across payments, newest first, never more than each one holds. */
export function allocateRefund(backCents: number, payments: { id: string; cents: number; at: number }[]): { id: string; cents: number }[] {
  let left = Math.max(0, Math.round(backCents));
  const out: { id: string; cents: number }[] = [];
  for (const p of [...payments].sort((a, b) => b.at - a.at)) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(0, p.cents));
    if (take > 0) out.push({ id: p.id, cents: take });
    left -= take;
  }
  return out;
}
