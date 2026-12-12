import Link from "next/link";
import { FOUNDING, FOUNDING_TIERS, LEAVE_EARLY, POLICY, TOPUP } from "@/lib/site";
import { foundingView, money } from "@/lib/pricing";
import { FoundingSpots } from "./FoundingSpots";
import { PlanCards } from "./PlanCards";
import styles from "./HomePricing.module.css";

/* What it costs. The plans a stranger compares come first; Founding is a band
   under them for people already convinced (home v3, 11 Dec 2026). Every number
   comes from lib/site.ts. */
export function HomePricing() {
  const twoForThree = FOUNDING_TIERS.length > 0 && FOUNDING_TIERS.every((t) => foundingView(t).yearsPaid === 2);
  return (
    <section className={styles.section} aria-labelledby="home-pricing-title">
      <div className="wrap">
        <div className={styles.head}>
          <p className="eyebrow eyebrow--dim">Pricing</p>
          <h2 id="home-pricing-title" className={`display ${styles.title}`}>
            Start free. Pay when it works.
          </h2>
        </div>

        <PlanCards compact />

        {FOUNDING_TIERS.length > 0 && (
          <div className={styles.founding}>
            <div className={styles.foundingTop}>
              <span className={`mono ${styles.pill}`}>✦ {FOUNDING.label.toUpperCase()}</span>
              <FoundingSpots className={`mono ${styles.spots}`} />
            </div>
            <div className={styles.foundingText}>
              <p className={styles.foundingTitle}>3 years. {twoForThree ? "Pay for 2." : "Pay once."}</p>
              <p className={styles.foundingLine}>
                {FOUNDING_TIERS.map((t, i) => (
                  <span key={t.id}>
                    {i > 0 ? " or " : ""}
                    {t.name} <strong>{money(t.threeYear)}</strong>
                  </span>
                ))}
                , paid once.{twoForThree ? " The third year is free." : ""}{" "}
                <span className={styles.foundingLeave}>
                  {LEAVE_EARLY[0].toUpperCase() + LEAVE_EARLY.slice(1)}.
                </span>
              </p>
            </div>
            <Link href="/pricing#founding" className={`btn btn--ghost ${styles.foundingCta}`}>
              See Founding →
            </Link>
          </div>
        )}

        <p className={`mono ${styles.fine}`}>
          Every plan has every feature · add {TOPUP.videos} videos for ${TOPUP.price} · pause up to{" "}
          {POLICY.pauseMaxDays} days · <Link href="/pricing">compare plans →</Link>
        </p>
      </div>
    </section>
  );
}
