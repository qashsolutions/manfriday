import { LANGUAGES } from "@/lib/site";
import { PhoneMock } from "./PhoneMock";
import { UrlCta } from "./UrlCta";
import styles from "./Hero.module.css";

function Tick() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--mint)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/* Home v3 (design/HomeV3.dc.html, signed off 11 Dec 2026): what it is and the
   URL box on the left, the product working on the right. Loopnote and its
   numbers are illustrative, as on the rest of the page. */
export function Hero() {
  return (
    <section className={styles.hero}>
      <div className={styles.glow} aria-hidden="true" />
      <div className={`wrap ${styles.inner}`}>
        <div className={styles.copy}>
          <p className="eyebrow">Short videos for solo builders</p>
          <h1 className={`display ${styles.title}`}>
            You build.
            <br />
            Friday posts.
          </h1>
          <p className={styles.sub}>
            Paste your product&apos;s URL. Friday turns it into short videos modeled on what&apos;s
            already working in your niche, posts them to TikTok and YouTube Shorts, and shows you which
            ones sent people to your product.
          </p>
          <UrlCta align="start" />
          <ul className={styles.facts}>
            <li>
              <Tick />
              You approve every post
            </li>
            <li>
              <Tick />
              TikTok + YouTube Shorts
            </li>
            <li>
              <Tick />
              {LANGUAGES.length} languages
            </li>
          </ul>
        </div>

        <div className={styles.stage}>
          <p className={`mono ${styles.live}`}>
            <span className={styles.liveDot} aria-hidden="true" />
            LIVE PICKS · MADE FOR LOOPNOTE
          </p>

          <div className={styles.trend}>
            <p className={`mono ${styles.label}`}>MODELED ON · 2.9M VIEWS</p>
            <PhoneMock
              kind="trend"
              handle="@somebody · slideshow"
              slides={5}
              caption="my side project made $0 for a year. then one change"
              meta="5 SLIDES · 2.9M VIEWS"
              label="A trending slideshow with 2.9 million views: “my side project made $0 for a year. then one change”"
            />
            <p className={`mono ${styles.same}`}>
              <span>
                SAME FORMAT,
                <br />
                YOUR PRODUCT
              </span>
              <svg width="26" height="14" viewBox="0 0 28 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 7h22" />
                <path d="m19 2 5 5-5 5" />
              </svg>
            </p>
          </div>

          <div className={styles.pick}>
            <p className={`mono ${styles.label} ${styles.labelAccent}`}>FRIDAY&apos;S PICK · READY TO POST</p>
            <PhoneMock
              handle="@loopnote · slide 1 of 6"
              slides={6}
              caption="Loopnote made $0 for 6 months. Then I changed one thing."
              meta="SLIDESHOW · YOUR SITE'S OWN SCREENS · VOICED"
              label="Friday's pick for Loopnote: the app's own screen with the caption “Loopnote made $0 for 6 months. Then I changed one thing.”"
            />
            <div className={styles.swipe} aria-hidden="true">
              <span className={styles.skip}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </span>
              <span className="mono">3 OF 10</span>
              <span className={styles.keep}>
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 21s-7.5-4.6-9.5-9.3C1.1 8.3 3.3 5 6.6 5c2 0 3.6 1.1 5.4 3 1.8-1.9 3.4-3 5.4-3 3.3 0 5.5 3.3 4.1 6.7C19.5 16.4 12 21 12 21z" />
                </svg>
              </span>
            </div>
          </div>

          <div className={styles.clicks}>
            <p className="mono">CLICKED TO LOOPNOTE</p>
            <p className="display">41</p>
            <p>from yesterday&apos;s post</p>
          </div>
        </div>
      </div>
    </section>
  );
}
