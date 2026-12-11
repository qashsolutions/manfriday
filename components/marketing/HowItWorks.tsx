import { PhoneMock } from "./PhoneMock";
import styles from "./HowItWorks.module.css";

/* Each step shows the product instead of describing it. On a phone the steps
   become a row you swipe, the next one peeking in. */
export function HowItWorks() {
  return (
    <section className={styles.section} id="how-it-works" aria-labelledby="how-title">
      <div className="wrap">
        <div className={styles.head}>
          <div className={styles.headText}>
            <p className="eyebrow eyebrow--dim">How it works</p>
            <h2 id="how-title" className={`display ${styles.title}`}>
              Thirty seconds a day.
            </h2>
          </div>
          <p className={styles.headSub}>Friday learns your product once. After that, your part is a swipe.</p>
        </div>

        <ol className={styles.grid} tabIndex={0} aria-label="Three steps">
          <li className={`panel ${styles.card}`}>
            <div className={styles.visual} aria-hidden="true">
              <p className={`mono ${styles.briefLabel}`}>FRIDAY&apos;S BRIEF ON LOOPNOTE</p>
              <div className={styles.briefRow}>
                <span className="mono">PRODUCT</span>
                <span>Voice notes that turn into to-dos</span>
              </div>
              <div className={styles.briefRow}>
                <span className="mono">AUDIENCE</span>
                <span>Indie founders drowning in ideas</span>
              </div>
              <div className={styles.briefRow}>
                <span className="mono">FACTS</span>
                <span>Free plan · works offline</span>
              </div>
              <div className={styles.briefRow}>
                <span className="mono">LANGUAGE</span>
                <span className={styles.langChip}>
                  English <span className={`mono ${styles.langPick}`}>FRIDAY&apos;S PICK</span>
                </span>
              </div>
            </div>
            <p className={`mono ${styles.step}`}>STEP 1</p>
            <h3 className={styles.cardTitle}>Paste your URL</h3>
            <p className={styles.cardBody}>
              Friday reads your site and writes a brief you can edit. Every video after is built on it,
              and only says what your site says.
            </p>
          </li>

          <li className={`panel ${styles.card}`}>
            <div className={`${styles.visual} ${styles.visualSwipe}`} aria-hidden="true">
              <div className={styles.miniBack}>
                <PhoneMock kind="trend" caption="side project, $0 for a year…" />
              </div>
              <div className={styles.miniFront}>
                <PhoneMock caption="Loopnote made $0 for 6 months…" />
              </div>
              <div className={`mono ${styles.swipeHints}`}>
                <span className={styles.keep}>→ KEEP</span>
                <span>← SKIP</span>
              </div>
            </div>
            <p className={`mono ${styles.step}`}>STEP 2</p>
            <h3 className={styles.cardTitle}>Swipe your picks</h3>
            <p className={styles.cardBody}>
              Each pick sits next to the post it&apos;s modeled on. Right to keep, left to skip. Previews
              are free; a kept video uses one from your plan.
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
            <h3 className={styles.cardTitle}>Approve, and Friday posts</h3>
            <p className={styles.cardBody}>
              Captions, hashtags and a good time to post, done. Nothing goes out until you tap Approve.
              Friday makes more of what sends people to you.
            </p>
          </li>
        </ol>
      </div>
    </section>
  );
}
