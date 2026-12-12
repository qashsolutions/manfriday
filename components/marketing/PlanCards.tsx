"use client";

import Link from "next/link";
import { useState } from "react";
import { FREE, TIERS, TOPUP, type Tier } from "@/lib/site";
import { TERMS, billedLine, money, perVideo, savingLabel, termView, type Term } from "@/lib/pricing";
import { PricingIcon } from "./PricingIcons";
import styles from "@/app/(marketing)/pricing/pricing.module.css";

/** Every card draws the same 100 slots and fills its own videos, so the
 *  difference between plans is seen before it is read. */
const SLOTS = 100;

function Dots({ filled, tone }: { filled: number; tone: "free" | "paid" }) {
  return (
    <div className={styles.dots} aria-hidden="true">
      {Array.from({ length: SLOTS }, (_, i) => (
        <span key={i} className={styles.dot} data-on={i < filled ? tone : undefined} />
      ))}
    </div>
  );
}

/** What the plan does for the founder, in one line. Kept true: Friday books
 *  one post a day, and each extra language is one more video. */
function valueLine(t: Tier): string {
  const perWeek = Math.round((t.videos * 12) / 52);
  if (t.videos >= 60) return "A video every day, in more than one language";
  return `About ${perWeek} videos a week, ready to post`;
}

/** `compact` (the home page) drops the dots and the top-up line on narrow
 *  screens, where three full cards stacked would be a page of their own; on a
 *  phone the cards become rows and the switch fits one line. */
export function PlanCards({ compact = false }: { compact?: boolean }) {
  const [term, setTerm] = useState<Term>("monthly");
  return (
    <>
      <div className={styles.toggleWrap} data-compact={compact || undefined}>
        <div className={styles.toggle} role="radiogroup" aria-label="How you pay">
          {TERMS.map((x) => {
            const save = savingLabel(x.key);
            return (
              <button
                key={x.key}
                type="button"
                role="radio"
                aria-checked={term === x.key}
                className={styles.toggleBtn}
                onClick={() => setTerm(x.key)}
              >
                {x.label}
                {save && <span className={styles.save}>{save}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.grid} data-compact={compact || undefined}>
        <article className={styles.card}>
          <h2 className={`display ${styles.tierName}`}>{FREE.name}</h2>
          <p className={styles.value}>See Friday work on your own product</p>
          <p className={styles.priceRow}>
            <span className={`display ${styles.price}`}>$0</span>
          </p>
          <p className={styles.billed}>No card · nothing to cancel</p>
          <Dots filled={FREE.videosTotal} tone="free" />
          <p className={styles.meter}>
            <span>
              <strong>{FREE.videosTotal} videos</strong>, once
            </span>
            <span className={styles.meterNote}>they don&apos;t refill</span>
          </p>
          <div className={styles.spacer} />
          <Link href="/signup" className={`btn btn--ghost ${styles.cta}`}>
            Start free →
          </Link>
        </article>

        {TIERS.map((t) => {
          const v = termView(t, term);
          return (
            <article key={t.id} className={`${styles.card} ${t.highlight ? styles.flagship : ""}`}>
              {t.highlight && <span className={`mono ${styles.badge}`}>MOST FRIDAY</span>}
              <h2 className={`display ${styles.tierName}`}>{t.name}</h2>
              <p className={styles.value}>{valueLine(t)}</p>
              <p className={styles.priceRow} aria-live="polite">
                <span className={`display ${styles.price}`}>{money(v.perMonth)}</span>
                <span className={styles.unit}>/month</span>
              </p>
              <p className={styles.billed}>{billedLine(t, term)}</p>
              <Dots filled={t.videos} tone="paid" />
              <p className={styles.meter}>
                <span>
                  <strong>{t.videos} videos</strong> a month
                </span>
                <span className={`mono ${styles.perVideo}`}>{perVideo(v.perMonth, t.videos)} a video</span>
              </p>
              <p className={styles.topup}>
                <PricingIcon name="topup" size={15} />
                Need more? +{TOPUP.videos} for ${TOPUP.price}, anytime
              </p>
              <div className={styles.spacer} />
              <Link href="/signup" className={`btn ${t.highlight ? "btn--accent" : "btn--ghost"} ${styles.cta}`}>
                Start {t.name} →
              </Link>
            </article>
          );
        })}
      </div>
    </>
  );
}
