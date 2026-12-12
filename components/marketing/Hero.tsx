import { LANGUAGES } from "@/lib/site";
import { HeroVideo } from "./HeroVideo";
import { HERO_PICK } from "./pickPairs";
import { UrlCta } from "./UrlCta";
import styles from "./Hero.module.css";

function Tick() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--mint)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/* What the video says, for screen readers (the words are also burned in). */
const TRANSCRIPT =
  "Shipped the product but posted nothing? Do this first. Copy your product URL. Paste it in. It reads your site and writes a brand brief, and you approve that once. Then the concepts come in, each one sitting beside the trending video it copies. Swipe left to skip, right to keep. Thirty seconds. Man Friday posts it to TikTok and YouTube Shorts.";

/* Home v3, rewritten 11 Dec 2026 to the user's standard (simple words, the
   product shown, nothing invented): the right side is a real pick Friday made
   for Man Friday, beside the real post it was modeled on. */
export function Hero() {
  const { ref, pick } = HERO_PICK;
  return (
    <section className={styles.hero}>
      <div className={styles.glow} aria-hidden="true" />
      <div className={`wrap ${styles.inner}`}>
        <div className={styles.copy}>
          <p className="eyebrow">Short videos for your product</p>
          <h1 className={`display ${styles.title}`}>
            You build.
            <br />
            Friday posts.
          </h1>
          <p className={styles.sub}>
            Paste your link. Friday makes short videos about your product. You keep the ones you like, and
            Friday posts them to TikTok and YouTube&nbsp;Shorts.
          </p>
          <UrlCta align="start" />
          <ul className={styles.facts}>
            <li>
              <Tick />
              Nothing posts without your OK
            </li>
            <li>
              <Tick />
              No camera needed
            </li>
            <li>
              <Tick />
              {LANGUAGES.length} languages
            </li>
          </ul>
        </div>

        <div className={styles.stage}>
          <div className={styles.them}>
            <p className={`mono ${styles.themLabel}`}>IT WORKED FOR THEM</p>
            <p className={`display ${styles.views}`}>
              {ref.views} <span>views</span>
            </p>
            <blockquote className={styles.quote}>“{ref.hook}”</blockquote>
            <a className={styles.watch} href={ref.url} target="_blank" rel="noopener noreferrer nofollow">
              {ref.handle} on {ref.platform}
              <span aria-hidden="true"> ↗</span>
              <span className="sr-only"> (opens {ref.platform})</span>
            </a>
          </div>

          <p className={`mono ${styles.same}`} aria-hidden="true">
            <span>
              SAME IDEA,
              <br />
              YOUR PRODUCT
            </span>
            <svg width="26" height="14" viewBox="0 0 28 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 7h22" />
              <path d="m19 2 5 5-5 5" />
            </svg>
          </p>

          <div className={styles.pick}>
            <p className={`mono ${styles.pickLabel}`}>FRIDAY&apos;S PICK FOR MAN FRIDAY</p>
            <HeroVideo
              src="/home/friday-pick.mp4"
              poster="/home/friday-pick.jpg"
              label={`Friday's pick for Man Friday: “${pick.hook}”`}
              transcript={TRANSCRIPT}
            />
            <div className={styles.swipe} aria-hidden="true">
              <span className={styles.skip}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </span>
              <span className="mono">SKIP · KEEP</span>
              <span className={styles.keep}>
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 21s-7.5-4.6-9.5-9.3C1.1 8.3 3.3 5 6.6 5c2 0 3.6 1.1 5.4 3 1.8-1.9 3.4-3 5.4-3 3.3 0 5.5 3.3 4.1 6.7C19.5 16.4 12 21 12 21z" />
                </svg>
              </span>
            </div>
          </div>

          <p className={styles.real}>
            <span className={`mono ${styles.realTag}`}>
              <span className={styles.realDot} aria-hidden="true" />
              REAL, NOT A MOCK-UP
            </span>
            Friday made this video for Man Friday, our own product, from this website.
          </p>
        </div>
      </div>
    </section>
  );
}
