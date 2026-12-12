import { REAL_PICKS } from "./pickPairs";
import styles from "./RealPicks.module.css";

/* "How does Friday pick?" Shown, not told: real posts that worked, and the
   real picks Friday made from them for Man Friday. Links out only. */
export function RealPicks() {
  return (
    <section className={styles.section} id="how-friday-picks" aria-labelledby="picks-title">
      <div className="wrap">
        <div className={styles.head}>
          <p className="eyebrow">How Friday picks</p>
          <h2 id="picks-title" className={`display ${styles.title}`}>
            It starts with a video that worked.
          </h2>
          <p className={styles.sub}>
            Friday studies short videos that did much better than usual. It keeps the idea and makes it
            about your product.
          </p>
        </div>

        <ol className={styles.rail} tabIndex={0} aria-label="Real posts, and the picks Friday made from them">
          {REAL_PICKS.map(({ ref, pick }) => (
            <li key={ref.url} className={styles.card}>
              <div className={styles.them}>
                <p className={`mono ${styles.tag}`}>
                  IT WORKED · <span className={styles.views}>{ref.views} VIEWS</span>
                </p>
                <p className={styles.hook}>“{ref.hook}”</p>
                <a className={styles.watch} href={ref.url} target="_blank" rel="noopener noreferrer nofollow">
                  {ref.handle} on {ref.platform}
                  <span aria-hidden="true"> ↗</span>
                  <span className="sr-only"> (opens {ref.platform})</span>
                </a>
              </div>
              <span className={styles.arrow} aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14M5 12l7 7 7-7" />
                </svg>
              </span>
              <div className={styles.ours}>
                <p className={`mono ${styles.tag} ${styles.tagOurs}`}>FRIDAY&apos;S PICK · {pick.label.toUpperCase()}</p>
                <p className={styles.hook} lang={pick.lang}>
                  “{pick.hook}”
                </p>
                {pick.english ? <p className={styles.english}>In English: “{pick.english}”</p> : null}
              </div>
            </li>
          ))}
        </ol>

        <p className={styles.note}>
          These are real. Friday made them for Man Friday, our own product. View counts are from the day
          Friday saved each video, in September or December 2026.
        </p>
      </div>
    </section>
  );
}
