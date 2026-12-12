import { PhoneMock } from "./PhoneMock";
import styles from "./Attribution.module.css";

/* An EXAMPLE, marked as one: Loopnote is a made-up product and its numbers are
   illustrative (docs/landing-v2.md). Only claims the product keeps: a tracked
   link per post, clicks counted, views from YouTube. No watch time (we store
   view counts only, CLAUDE.md YouTube rule 4) and no "Friday makes more of
   what worked" (picks follow the founder's goals, not clicks). */
const WEEK = [
  { clicks: 41, hook: "“$0 for 6 months”" },
  { clicks: 31, hook: "“replaced my $2k editor”" },
  { clicks: 23, hook: "“3 weeks of this”" },
  { clicks: 12, hook: "“stop posting”" },
] as const;
const TOP = WEEK[0].clicks;
const TOTAL = WEEK.reduce((n, w) => n + w.clicks, 0);

export function Attribution() {
  return (
    <section className={styles.section}>
      <div className={`wrap ${styles.inner}`}>
        <div className={styles.head}>
          <p className={`eyebrow ${styles.eyebrow}`}>Clicks, not just views</p>
          <h2 className={`display ${styles.title}`}>See which video sent people to you.</h2>
          <p className={styles.sub}>
            Every video gets its own link. Friday counts each tap on it, so you can see which videos bring
            people to your product.
          </p>
          <p className={`mono ${styles.fine}`}>Plus a free page with all your videos: manfriday.app/p/yourname</p>
        </div>

        <div className={styles.cards}>
          <article className={`panel ${styles.post}`} aria-label="Example post">
            <span className={`mono ${styles.example}`}>EXAMPLE</span>
            <div className={styles.postTop}>
              <div className={styles.thumb}>
                <PhoneMock caption="Loopnote made $0 for 6 months…" />
              </div>
              <div className={styles.postBody}>
                <div className={styles.postMeta}>
                  <span className={`mono ${styles.liveChip}`}>
                    <span className={styles.liveDot} aria-hidden="true" />
                    LIVE · TIKTOK
                  </span>
                  <span className={`mono ${styles.when}`}>TUE 17:30</span>
                </div>
                <p className={styles.caption}>
                  “Loopnote made $0 for 6 months. Then I changed one thing.”{" "}
                  <span className={styles.link}>manfriday.app/l/lp-4k2</span>
                </p>
              </div>
            </div>
            <dl className={styles.metrics}>
              <div className={styles.metric}>
                <dt className="mono">VIEWS</dt>
                <dd className="display">12.4K</dd>
              </div>
              <div className={`${styles.metric} ${styles.metricClicks}`}>
                <dt className="mono">TAPPED THE LINK</dt>
                <dd className="display">41</dd>
              </div>
            </dl>
          </article>

          <article className={`panel ${styles.week}`} aria-label="Example week">
            <div className={styles.weekHead}>
              <span className={`mono ${styles.weekLabel}`}>THIS WEEK · TAPS PER VIDEO</span>
              <span className={`mono ${styles.weekTotal}`}>{TOTAL} TOTAL</span>
            </div>
            <ol className={styles.bars}>
              {WEEK.map((w, i) => (
                <li key={w.hook} className={styles.bar}>
                  <span className={styles.track}>
                    <span
                      className={styles.fill}
                      style={{
                        width: `${(w.clicks / TOP) * 100}%`,
                        opacity: 1 - i * 0.15,
                      }}
                      aria-hidden="true"
                    />
                    <span className={`${styles.barLabel} ${i === 0 ? styles.barLabelTop : ""}`}>
                      {w.hook}
                    </span>
                  </span>
                  <span className={`mono ${styles.count}`}>{w.clicks}</span>
                </li>
              ))}
            </ol>
            <p className={styles.note}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" />
              </svg>
              Your “$0 for 6 months” video sent the most people this week.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}
