/** What the app says about videos left and what to do at zero.
 *  Pure so every sentence is tested — this is the copy a user reads right
 *  before deciding whether to pay. */
import { FREE, TIERS, TOPUP } from "./site";

export type BillingView = {
  standing: "free" | "paid" | "lapsed";
  unlimited: boolean;
  limit: number;
  used: number;
  topup: number;
  remaining: number;
  resetsAt: number | null;
  tier: "solo" | "studio" | null;
  term: "monthly" | "quarterly" | "annual" | "threeYear" | null;
  foundingNumber: number | null;
  accessEndsAt: number | null;
  cancelAt: number | null;
  paymentFailed: boolean;
  pausedUntil: number | null;
  canPause: boolean;
  pauseAvailableAt: number | null;
  canManage: boolean;
  /** Guest accounts: when the account and its data are deleted. */
  guestEndsAt?: number | null;
  /** Leaving early (convex/leave.ts): in progress, and the last one done. */
  leaving?: boolean;
  leftAt?: number | null;
  leftRefundCents?: number | null;
};

export type BillingError = { kind: "ALLOWANCE" | "PLAN" | "QUOTA_FULL"; reason: string; message: string };

/** Pull our KIND|reason|message out of whatever the Convex client threw. */
export function parseBillingError(err: unknown): BillingError | null {
  const data = (err as { data?: unknown })?.data;
  const text = typeof data === "string" ? data : err instanceof Error ? err.message : String(err ?? "");
  const m = /(ALLOWANCE|PLAN|QUOTA_FULL)\|([a-z_0-9]*)\|([^\n]*)/.exec(text);
  if (!m) return null;
  return { kind: m[1] as BillingError["kind"], reason: m[2], message: m[3].trim() };
}

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The nav chip. Short, and honest about zero. */
export function meterChip(b: BillingView): { text: string; tone: "ok" | "low" | "out" | "warn"; title: string } {
  if (b.paymentFailed) return { text: "PAYMENT FAILED", tone: "warn", title: "Your last payment didn't go through. Update your card in Settings." };
  if (b.unlimited) return { text: "UNLIMITED", tone: "ok", title: "Team test account: unlimited videos. Billing still works here, so checkout can be tested." };
  if (b.pausedUntil) return { text: `PAUSED · ${day(b.pausedUntil).toUpperCase()}`, tone: "warn", title: `Paused until ${day(b.pausedUntil)}. Videos you keep post after that.` };
  if (b.standing === "lapsed") return { text: "PLAN ENDED", tone: "out", title: "Pick a plan to keep making videos." };
  const tone = b.remaining === 0 ? "out" : b.remaining <= 2 ? "low" : "ok";
  if (b.standing === "free") {
    // b.limit, not FREE.videosTotal: a tester's grant replaces the standard 3.
    const ends = b.guestEndsAt ? ` Guest account: it and its data are deleted on ${day(b.guestEndsAt)}.` : "";
    return {
      text: `${b.remaining} OF ${b.limit} FREE`,
      tone,
      title: `${b.remaining} free ${b.remaining === 1 ? "video" : "videos"} left. Previews are always free.${ends}`,
    };
  }
  const refill = b.resetsAt ? ` Refills ${day(b.resetsAt)}.` : "";
  const extra = b.topup > 0 ? ` Includes ${b.topup} top-up.` : "";
  return { text: `${b.remaining} LEFT`, tone, title: `${b.remaining} ${b.remaining === 1 ? "video" : "videos"} left this month.${extra}${refill}` };
}

export type ZeroAction =
  | { label: string; lookupKey: string; primary?: boolean }
  | { label: string; portal: true; primary?: boolean };

/** The sheet shown instead of a keep when nothing is left. Skipping always still works. */
export function atZero(reason: string, b: BillingView | null): { title: string; body: string; actions: ZeroAction[] } {
  const [solo, studio] = TIERS;
  const plans: ZeroAction[] = [
    { label: `${solo.name} · ${solo.videos} videos a month · $${solo.monthly}`, lookupKey: `${solo.id}_monthly`, primary: true },
    { label: `${studio.name} · ${studio.videos} videos a month · $${studio.monthly}`, lookupKey: `${studio.id}_monthly` },
  ];
  if (reason === "month_used" && b) {
    const actions: ZeroAction[] = [{ label: `Add ${TOPUP.videos} videos · $${TOPUP.price}`, lookupKey: `topup_${TOPUP.videos}`, primary: true }];
    if (b.tier === "solo" && b.term !== "threeYear") actions.push({ label: `Switch to ${studio.name} · ${studio.videos} a month`, portal: true });
    return {
      title: `You've used this month's ${b.limit} videos.`,
      body: `${b.resetsAt ? `They refill on ${day(b.resetsAt)}. ` : ""}Previews stay free, so keep browsing and skipping.`,
      actions,
    };
  }
  if (reason === "no_plan") {
    return { title: "Your plan has ended.", body: "Pick a plan to keep making videos. Your brand, drafts and schedule are all still here.", actions: plans };
  }
  return {
    title: `You've used your ${b?.limit ?? FREE.videosTotal} free videos.`,
    body: "Pick a plan to keep the ones you like. Previews stay free, and a card is only asked for at checkout.",
    actions: plans,
  };
}
