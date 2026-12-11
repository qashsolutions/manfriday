import Link from "next/link";
import { TIERS, FOUNDING, FOUNDING_TIERS, SHARED_FEATURES } from "@/lib/site";
import { foundingView, money } from "@/lib/pricing";
import styles from "./FoundingOffer.module.css";
import { FoundingSpots } from "./FoundingSpots";

function Check() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--mint)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** The landing page's founding offer. Follows lib/site.ts: Studio only, $500
 *  for 3 years since 10 Dec 2026; lists each tier if more carry one. */
export function FoundingOffer() {
  if (FOUNDING_TIERS.length === 0) return null;
  const [solo] = TIERS;
  const [first] = FOUNDING_TIERS;
  const f = foundingView(first);
  return (
    <section className={styles.section} id="founding">
      <div className={`wrap ${styles.inner}`}>
        <article className={styles.offer}>
          <div className={styles.offerHead}>
            <span className={`mono ${styles.label}`}>{FOUNDING.label.toUpperCase()}</span>
            <FoundingSpots className={`mono ${styles.spots}`} />
          </div>
          <div className={styles.priceRow}>
            <span className={`display ${styles.price}`}>{money(first.threeYear)}</span>
            <span className={styles.priceNote}>
              once — <strong>3 full years</strong> of {first.name}
              {f.yearsPaid === 2 ? ": pay for 2, the 3rd is free" : ""}
              {FOUNDING_TIERS.slice(1).map((t) => ` · ${t.name} ${money(t.threeYear)}`).join("")}
            </span>
          </div>
          <p className={`mono ${styles.fine}`}>
            {first.videos} videos every month for {FOUNDING.months} months · {money(f.perMonth)} a month ·{" "}
            {f.perVideo} a video
          </p>
          <ul className={styles.features}>
            {SHARED_FEATURES.map((x) => (
              <li key={x.key}>
                <Check />
                <span>
                  <strong>{x.title}.</strong> {x.line}
                </span>
              </li>
            ))}
          </ul>
          <Link href="/signup" className="btn btn--accent" style={{ width: "100%" }}>
            Claim a founding spot →
          </Link>
          <p className={`mono ${styles.fine}`}>
            paid today · leave early and the unused part comes back · first {FOUNDING.cap} customers only — or start
            free with no card, from ${solo.monthly}/mo when you&apos;re ready
          </p>
        </article>
      </div>
    </section>
  );
}
