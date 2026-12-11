import { FREE, LANGUAGES, TIERS } from "@/lib/site";
import styles from "./Faq.module.css";

/* The questions people ask before they paste a URL. Answers must stay true to
   the product (approval gate, TikTok inbox, D2 presenter photo, D1 slideshows,
   D4 free tier, D6 languages, D5 leaving early). Plain <details>: no script. */
const [solo, studio] = TIERS;
const QUESTIONS = [
  {
    q: "Does Friday post without me?",
    a: "No. Friday schedules each video at a good time, and it goes out only after you tap Approve on that post. On TikTok you post it yourself, from your inbox.",
  },
  {
    q: "Do I have to show my face?",
    a: "No. Videos are built from your product's own screens, with a voice over. If you'd like, add your photo in Settings and Friday opens some videos with it. No AI faces.",
  },
  {
    q: "Where does it post?",
    a: "TikTok and YouTube Shorts. Slideshows go to TikTok only; every other format can go to both, and posting one video to both counts once.",
  },
  {
    q: `What happens after ${FREE.videosTotal} free videos?`,
    a: `Previews stay free, so you can keep swiping. To keep more videos, choose ${solo.name} (${solo.videos} a month) or ${studio.name} (${studio.videos} a month). Your card is asked for only then.`,
  },
  {
    q: "Which languages?",
    a: `${LANGUAGES.length}, on every plan: English, Spanish, Portuguese, Indonesian and ten Indian languages, Hinglish included. Friday writes in your site's language; each extra language of a video you keep uses one more video.`,
  },
  {
    q: "Can I leave?",
    a: "Any time. A monthly plan stops at the end of the month you paid for. On 3-month, yearly and Founding plans, each month you've had is charged at the monthly price and the rest comes back. You can delete your account from Settings.",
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
            Before you paste your URL.
          </h2>
          <p className={styles.sub}>
            Anything else: <a href="mailto:admin@manfriday.app">admin@manfriday.app</a>
          </p>
        </div>
        <div className={styles.cols}>
          {[QUESTIONS.slice(0, HALF), QUESTIONS.slice(HALF)].map((col, c) => (
            <div key={c} className={styles.col}>
              {col.map((x, i) => (
                <details key={x.q} className={styles.item} open={(c === 0 && i === 0) || undefined}>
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
