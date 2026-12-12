import { VIDEO_RULES } from "@/lib/site";
import styles from "./HowItWorks.module.css";

/* The problem, then the fix in three steps. Each step shows the product
   (Man Friday's real brief, real pick frames) instead of describing it. On a
   phone the steps become a row you swipe, the next one peeking in. */
export function HowItWorks() {
  return (
    <section className={styles.section} id="how-it-works" aria-labelledby="how-title">
      <div className="wrap">
        <div className={styles.head}>
          <div className={styles.headText}>
            <p className="eyebrow eyebrow--dim">How it works</p>
            <h2 id="how-title" className={`display ${styles.title}`}>
              You ship. Nobody hears about it.
            </h2>
          </div>
          <p className={styles.headSub}>Making videos is a second job. Friday does it for you in three steps.</p>
        </div>

        <ol className={styles.grid} tabIndex={0} aria-label="Three steps">
          <li className={`panel ${styles.card}`}>
            <div className={styles.visual} aria-hidden="true">
              <p className={`mono ${styles.briefLabel}`}>FRIDAY&apos;S NOTES ON MAN FRIDAY</p>
              <div className={`${styles.briefRow} ${styles.briefWrap}`}>
                <span className="mono">WHAT</span>
                <span>Give it your product&apos;s URL and it drafts short videos you can keep and post</span>
              </div>
              <div className={styles.briefRow}>
                <span className="mono">FOR</span>
                <span>Solo SaaS founders</span>
              </div>
              <div className={styles.briefRow}>
                <span className="mono">FACT</span>
                <span>Free plan: 3 videos, no card required</span>
              </div>
              <div className={styles.briefRow}>
                <span className="mono">LANGUAGE</span>
                <span className={styles.langChip}>
                  English <span className={`mono ${styles.langPick}`}>FRIDAY&apos;S PICK</span>
                </span>
              </div>
            </div>
            <p className={`mono ${styles.step}`}>STEP 1</p>
            <h3 className={styles.cardTitle}>Paste your link</h3>
            <p className={styles.cardBody}>
              Friday reads your site and writes down what you sell. You can fix anything it gets wrong.
            </p>
          </li>

          <li className={`panel ${styles.card}`}>
            <div className={`${styles.visual} ${styles.visualSwipe}`} aria-hidden="true">
              <div className={styles.miniBack}>
                <img src="/home/pick-es.jpg" alt="" width={240} height={427} loading="lazy" decoding="async" />
              </div>
              <div className={styles.miniFront}>
                <img src="/home/pick-mini.jpg" alt="" width={240} height={427} loading="lazy" decoding="async" />
              </div>
              <div className={`mono ${styles.swipeHints}`}>
                <span className={styles.keep}>→ KEEP</span>
                <span>← SKIP</span>
              </div>
            </div>
            <p className={`mono ${styles.step}`}>STEP 2</p>
            <h3 className={styles.cardTitle}>Keep the ones you like</h3>
            <p className={styles.cardBody}>
              You get {VIDEO_RULES.picksPerBatch} ideas at a time. Swipe right to keep one. Only the ones you keep
              count.
            </p>
          </li>

          <li className={`panel ${styles.card}`}>
            <div className={`${styles.visual} ${styles.visualQueue}`} aria-hidden="true">
              <div className={styles.queueRow}>
                <span>Tue · 17:30</span>
                <span className={`mono ${styles.chip} ${styles.chipLive}`}>TIKTOK · POSTED</span>
              </div>
              <div className={styles.queueRow}>
                <span>Wed · 17:30</span>
                <span className={`mono ${styles.chip} ${styles.chipQueued}`}>SHORTS · APPROVED</span>
              </div>
              <div className={styles.queueRow}>
                <span>Thu · 17:30</span>
                <span className={`mono ${styles.chip}`}>TIKTOK · TAP APPROVE</span>
              </div>
            </div>
            <p className={`mono ${styles.step}`}>STEP 3</p>
            <h3 className={styles.cardTitle}>Tap Approve. Friday posts.</h3>
            <p className={styles.cardBody}>
              Friday writes the caption and picks a good time. Nothing goes out until you say yes.
            </p>
          </li>
        </ol>
      </div>
    </section>
  );
}
