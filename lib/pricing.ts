/** Pricing-page arithmetic: what a plan costs per month and per video on each
 *  billing period, and what it saves against paying monthly. Pure, so the
 *  numbers on the page are tested, not eyeballed. */
import { FOUNDING, TIERS, type Tier } from "./site";

export type Term = "monthly" | "quarterly" | "annual";

export const TERMS: readonly { key: Term; label: string; months: number }[] = [
  { key: "monthly", label: "Monthly", months: 1 },
  { key: "quarterly", label: "Every 3 months", months: 3 },
  { key: "annual", label: "Yearly", months: 12 },
];

/** "$20", "$1,440", "$12.50", "$20.83". */
export function money(n: number): string {
  const cents = Math.round(n * 100);
  if (cents % 100 === 0) return `$${(cents / 100).toLocaleString("en-US")}`;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "$1 a video" from a dollar amount; under a dollar in cents: "40¢". */
export function perVideo(dollars: number, videos: number): string {
  const cents = Math.round((dollars / videos) * 100);
  return cents >= 100 ? money(cents / 100) : `${cents}¢`;
}

export type TermView = { billed: number; months: number; perMonth: number; save: number };

export function termView(t: Tier, term: Term): TermView {
  const months = TERMS.find((x) => x.key === term)!.months;
  const billed = t[term];
  return { billed, months, perMonth: billed / months, save: t.monthly * months - billed };
}

/** The saving a period offers against monthly, for the switch: "" for monthly,
 *  "save 17%" when every tier saves the same, "save up to 48%" when they differ. */
export function savingLabel(term: Term): string {
  const each = TIERS.map((t) => {
    const v = termView(t, term);
    return Math.round((v.save / (t.monthly * v.months)) * 100);
  });
  const best = Math.max(...each);
  if (best <= 0) return "";
  return Math.min(...each) === best ? `save ${best}%` : `save up to ${best}%`;
}

/** "Billed monthly · cancel anytime" / "$150 a year · you save $90". */
export function billedLine(t: Tier, term: Term): string {
  const v = termView(t, term);
  if (term === "monthly") return "Billed monthly · cancel anytime";
  const per = term === "annual" ? "a year" : "every 3 months";
  return `${money(v.billed)} ${per} · you save ${money(v.save)}`;
}

/** The founding plan's numbers for a tier that carries one. */
export function foundingView(t: Tier & { threeYear: number }) {
  return {
    price: t.threeYear,
    perMonth: t.threeYear / FOUNDING.months,
    totalVideos: t.videos * FOUNDING.months,
    perVideo: perVideo(t.threeYear, t.videos * FOUNDING.months),
    save: t.monthly * FOUNDING.months - t.threeYear,
    /** Against paying yearly for the same 3 years. */
    saveVsYearly: t.annual * (FOUNDING.months / 12) - t.threeYear,
    /** "Pay for 2 years, the 3rd is free" holds when the price is whole yearly plans. */
    yearsPaid: t.threeYear / t.annual,
  };
}
