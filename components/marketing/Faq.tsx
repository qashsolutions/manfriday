import { FREE, LANGUAGES, TIERS } from "@/lib/site";
import styles from "./Faq.module.css";

/* The questions people ask before they paste a URL. Answers must stay true to
   the product (approval gate, TikTok inbox, D2 presenter photo, D1 slideshows,
   D4 free tier, D6 languages, D5 leaving early). Plain <details>: no script. */
const [solo, studio] = TIERS;
const QUESTIONS = [
  {
    q: "Does Friday post without me?",
    a: "No. Each video waits until you tap Approve. On TikTok, Friday puts the video in your inbox and you post it.",
  },
  {
    q: "Do I have to be on camera?",
    a: "No. Videos show your product's real screens, with a voice. You can add your own photo if you want. Friday never makes fake faces.",
  },
  {
    q: "Where do the videos go?",
    a: "TikTok and YouTube Shorts. Slideshows go to TikTok only. One video on both counts as one.",
  },
  {
    q: `What happens after ${FREE.videosTotal} free videos?`,
    a: `You can still see every idea Friday makes. To keep more, pick ${solo.name} (${solo.videos} a month) or ${studio.name} (${studio.videos} a month). We ask for a card only then.`,
  },
  {
    q: "Which languages?",
    a: `${LANGUAGES.length}, on every plan: English, Spanish, Portuguese, Indonesian and ten Indian languages, Hinglish too. A video in one more language counts as one more video.`,
  },
  {
    q: "Can I leave?",
    a: "Yes, any time. A monthly plan stops at the end of its month. On longer plans, you pay the monthly price for the months you used, and the rest comes back. You can delete your account in Settings.",
  },
] as const;

const HALF = Math.ceil(QUESTIONS.length / 2);

export function Faq() {
  return (
    <section className={styles.section} id="questions" aria-labelledby="questions-title">
      <div className={`wrap ${styles.inner}`}>
        <div className={styles.head}>
          <p className="eyebrow eyebrow--dim">Questions</p>
          <h2 id="questions-title" className={`display ${styles.title}`}>
            Before you start.
          </h2>
          <p className={styles.sub}>
            Something else? Write to <a href="mailto:admin@manfriday.app">admin@manfriday.app</a>
          </p>
        </div>
        <div className={styles.cols}>
          {[QUESTIONS.slice(0, HALF), QUESTIONS.slice(HALF)].map((col, c) => (
            <div key={c} className={styles.col}>
              {col.map((x) => (
                <details key={x.q} className={styles.item}>
                  <summary className={styles.q}>
                    {x.q}
                    <span className={styles.sign} aria-hidden="true" />
                  </summary>
                  <p className={styles.a}>{x.a}</p>
                </details>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
