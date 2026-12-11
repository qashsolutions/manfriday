import { VIDEO_RULES } from "@/lib/site";
import styles from "./Problem.module.css";

/* "Is it for me?" — the job a solo builder doesn't have time for, next to what
   changes. Each "with Friday" line must stay true: picks come in batches of
   VIDEO_RULES.picksPerBatch when asked (no daily batch), each modeled on a
   curated reference post, and every caption carries a tracked link. */
const ROWS = [
  {
    alone: "An hour a video: idea, script, record, edit, caption.",
    friday: `${VIDEO_RULES.picksPerBatch} picks at a time, drafted from your own site.`,
  },
  {
    alone: "Guessing what works in your niche.",
    friday: "Each one modeled on a post that's already working.",
  },
  {
    alone: "Views go up, but you can't tell if anyone signed up.",
    friday: "A tracked link on every post, so you see who clicked through.",
  },
] as const;

export function Problem() {
  return (
    <section className={styles.section}>
      <div className={`wrap ${styles.inner}`}>
        <div className={styles.head}>
          <p className={`eyebrow ${styles.eyebrow}`}>For solo builders</p>
          <h2 className={`display ${styles.title}`}>You ship. Nobody hears about it.</h2>
          <p className={styles.sub}>
            Marketing a product on your own is a second job: ideas, scripts, editing, posting, every
            day. Friday does that job, so building stays yours.
          </p>
        </div>

        <div className={styles.table} role="table" aria-label="On your own, and with Friday">
          <div className={styles.row} role="row">
            <span className={`mono ${styles.colHead}`} role="columnheader">
              ON YOUR OWN
            </span>
            <span className={`mono ${styles.colHead} ${styles.colHeadFriday}`} role="columnheader">
              WITH FRIDAY
            </span>
          </div>
          {ROWS.map((r) => (
            <div key={r.alone} className={styles.row} role="row">
              <span className={styles.alone} role="cell">
                <span className={styles.mark} aria-hidden="true">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </span>
                {r.alone}
              </span>
              <span className={styles.friday} role="cell">
                <span className={`${styles.mark} ${styles.markYes}`} aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                {r.friday}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
