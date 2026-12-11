import type { Metadata } from "next";
import Link from "next/link";
import {
  TIERS,
  FREE,
  TOPUP,
  POLICY,
  FOUNDING,
  FOUNDING_TIERS,
  SHARED_FEATURES,
  LANGUAGES,
  VIDEO_RULES,
  foundingLine,
} from "@/lib/site";
import { foundingView, money } from "@/lib/pricing";
import { PlanCards } from "@/components/marketing/PlanCards";
import { PricingIcon } from "@/components/marketing/PricingIcons";
import { FoundingSpots } from "@/components/marketing/FoundingSpots";
import styles from "./pricing.module.css";

export const metadata: Metadata = {
  title: "Pricing",
  description: `Start free — no card. ${TIERS[0].name} $${TIERS[0].monthly}/mo for ${TIERS[0].videos} videos, ${TIERS[1].name} $${TIERS[1].monthly}/mo for ${TIERS[1].videos}. ${FOUNDING.label}: ${foundingLine()}.`,
};

/** The short facts that used to be one long paragraph. Each must stay true:
 *  convex/allowance.ts (refill, top-ups), convex/billing.ts (pause). */
const GOOD_TO_KNOW = [
  { icon: "card", lead: "No card to start.", rest: "A card only appears when you subscribe." },
  { icon: "up", lead: "Move up any time.", rest: "A bigger plan, a longer period or Founding: the unused part of what you paid comes off." },
  { icon: "down", lead: "Move down at renewal.", rest: "A smaller plan or shorter period starts when your paid period ends." },
  { icon: "leave", lead: "Leave early, fairly.", rest: "On 3-month, yearly and Founding plans, each month you've had is charged at the monthly price. The rest of what you paid comes back." },
  { icon: "refill", lead: "Videos refill every month", rest: "on the day you subscribed, however you pay. Unused ones don't roll over." },
  { icon: "topup", lead: `Top-ups: +${TOPUP.videos} videos for $${TOPUP.price}.`, rest: "Used after your monthly videos, kept while your plan is active." },
  { icon: "pause", lead: `Pause up to ${POLICY.pauseMaxDays} days,`, rest: "once every 30 days. Friday holds your posts and adds the days to your term." },
  { icon: "product", lead: "One product per account.", rest: "Add a new one any time; Friday works on the newest." },
  { icon: "slideshow", lead: "Slideshows post to TikTok only.", rest: "Every other format goes to both." },
  { icon: "trash", lead: "Deleting a kept video doesn't give it back.", rest: "Skip in Picks instead." },
] as const;

export default function PricingPage() {
  const multiFounding = FOUNDING_TIERS.length > 1;
  // "Pay for 2" only while it's literally true: every founding plan costs two yearly plans.
  const twoForThree = FOUNDING_TIERS.length > 0 && FOUNDING_TIERS.every((t) => foundingView(t).yearsPaid === 2);
  const one = FOUNDING_TIERS[0];
  return (
    <div className="wrap">
      <header className={styles.head}>
        <p className="eyebrow">Pricing</p>
        <h1 className={`display ${styles.title}`}>Videos per month. That&apos;s the whole unit.</h1>
        <p className={styles.sub}>
          Every plan has every feature. You only choose how many videos Friday makes for you.
        </p>
      </header>

      <PlanCards />

      {FOUNDING_TIERS.length > 0 && (
        <section className={styles.founding} id="founding" aria-labelledby="founding-title">
          <div className={styles.foundingStory}>
            <div className={styles.foundingTop}>
              <span className={`mono ${styles.foundingPill}`}>
                <PricingIcon name="spark" size={13} />
                {FOUNDING.label.toUpperCase()}
              </span>
              <FoundingSpots className={`mono ${styles.spots}`} />
            </div>
            <h2 id="founding-title" className={`display ${styles.foundingTitle}`}>
              {multiFounding ? "3 years." : `3 years of ${one.name}.`} {twoForThree ? "Pay for 2." : "Pay once."}
            </h2>
            <p className={styles.foundingLead}>
              {twoForThree
                ? multiFounding
                  ? `Each founding plan costs the same as two yearly plans, and the third year is free. Every feature, ${FOUNDING.months} months, no renewals.`
                  : `${money(one.threeYear)} is two yearly plans. The third year is free: ${one.videos} videos every month for ${FOUNDING.months} months.`
                : `Lock in founding pricing for ${FOUNDING.months} months. No renewals, no price rises.`}
            </p>
            <p className={`mono ${styles.foundingFine}`}>
              Paid today · leave early and the unused part comes back · first {FOUNDING.cap} customers
            </p>
          </div>

          <div className={styles.foundingDeals}>
            {FOUNDING_TIERS.map((t) => {
              const f = foundingView(t);
              return (
                <div key={t.id} className={styles.deal} data-hi={(multiFounding && t.highlight) || undefined}>
                  {multiFounding && (
                    <p className={`mono ${styles.dealName}`}>
                      {t.name.toUpperCase()} · {t.videos} VIDEOS A MONTH
                      {f.yearsPaid === 2 && <span> · 2 × {money(t.annual)} YEARLY</span>}
                    </p>
                  )}
                  <p className={styles.dealPrice}>
                    <span className="display">{money(f.price)}</span>
                    <span className={styles.unit}>once</span>
                  </p>
                  <div className={styles.dealStats}>
                    <span>
                      <strong>{money(f.perMonth)}</strong>a month
                    </span>
                    <span>
                      <strong>{f.perVideo}</strong>a video
                    </span>
                    <span>
                      <strong>{f.yearsPaid === 2 ? "Year 3" : money(f.saveVsYearly)}</strong>
                      {f.yearsPaid === 2 ? "free" : "less than yearly"}
                    </span>
                  </div>
                </div>
              );
            })}
            <Link href="/signup" className={`btn btn--accent ${styles.cta}`}>
              Claim a founding spot →
            </Link>
            <p className={styles.dealVs}>
              {multiFounding
                ? `One plan per customer. Already subscribed? The unused part of your plan comes off.`
                : `Same as two yearly ${one.name} plans (${money(one.annual)} each), a year sooner.`}
            </p>
          </div>
        </section>
      )}

      <section className={styles.section} aria-labelledby="what-counts">
        <div className={styles.sectionHead}>
          <h2 id="what-counts" className={`display ${styles.sectionTitle}`}>
            You only pay for the videos you keep.
          </h2>
          <p className={styles.sectionSub}>
            Each time, Friday drafts {VIDEO_RULES.picksPerBatch} picks for you to preview. Free.
          </p>
        </div>
        <div className={styles.rules}>
          <div className={styles.ruleCol} data-kind="uses">
            <p className={`mono ${styles.ruleHead}`}>
              <span className={styles.ruleCoin}>1</span>USES ONE VIDEO
            </p>
            {VIDEO_RULES.counts.map((r) => (
              <div key={r.key} className={styles.rule}>
                <span className={styles.ruleIcon}>
                  <PricingIcon name={r.key} />
                </span>
                <span>
                  <strong>{r.title}</strong>
                  <span className={styles.ruleLine}>{r.line}</span>
                </span>
              </div>
            ))}
          </div>
          <div className={styles.ruleCol} data-kind="free">
            <p className={`mono ${styles.ruleHead}`}>
              <span className={styles.ruleCoin}>0</span>FREE
            </p>
            {VIDEO_RULES.free.map((r) => (
              <div key={r.key} className={styles.rule}>
                <span className={styles.ruleIcon}>
                  <PricingIcon name={r.key} />
                </span>
                <span>
                  <strong>{r.title}</strong>
                  <span className={styles.ruleLine}>{r.line}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="included">
        <div className={styles.sectionHead}>
          <h2 id="included" className={`display ${styles.sectionTitle}`}>
            Every plan gets everything.
          </h2>
          <p className={styles.sectionSub}>Free included. No feature sits behind a bigger plan.</p>
        </div>
        <div className={styles.tiles}>
          {SHARED_FEATURES.map((f) => (
            <div key={f.key} className={styles.tile} data-wide={f.key === "languages" || undefined}>
              <span className={styles.tileIcon}>
                <PricingIcon name={f.key} />
              </span>
              <p className={styles.tileTitle}>{f.title}</p>
              <p className={styles.tileLine}>{f.line}</p>
              {f.key === "languages" && (
                <div className={styles.langs} aria-label={`${LANGUAGES.length} languages`}>
                  {LANGUAGES.map((l) => (
                    <span key={l.code} className={styles.lang} lang={l.code} title={l.name}>
                      {l.native}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="good-to-know">
        <div className={styles.sectionHead}>
          <h2 id="good-to-know" className={`display ${styles.sectionTitle}`}>
            Good to know
          </h2>
        </div>
        <ul className={styles.facts}>
          {GOOD_TO_KNOW.map((g) => (
            <li key={g.icon} className={styles.fact}>
              <span className={styles.factIcon}>
                <PricingIcon name={g.icon} size={19} />
              </span>
              <span>
                <strong>{g.lead}</strong> {g.rest}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.closer}>
        <p className={`display ${styles.closerTitle}`}>Try Friday on your product.</p>
        <p className={styles.sectionSub}>
          {FREE.videosTotal} videos free. No card.
        </p>
        <Link href="/signup" className="btn btn--accent">
          Start free →
        </Link>
      </section>
    </div>
  );
}
