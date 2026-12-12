import { VIDEO_RULES } from "@/lib/site";
import { UrlCta } from "./UrlCta";
import styles from "./FinalCta.module.css";

/* The same URL box as the hero, for whoever read to the bottom. */
export function FinalCta() {
  return (
    <section className={styles.section} data-flush-footer>
      <div className={styles.glow} aria-hidden="true" />
      <div className={`wrap ${styles.inner}`}>
        <h2 className={`display ${styles.title}`}>See your first videos today.</h2>
        <p className={styles.sub}>
          Paste your link. Friday makes {VIDEO_RULES.picksPerBatch} video ideas for you to swipe.
        </p>
        <UrlCta />
      </div>
    </section>
  );
}
