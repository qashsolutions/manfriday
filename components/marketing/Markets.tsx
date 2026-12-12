import { LANGUAGES } from "@/lib/site";
import { PhoneMock } from "./PhoneMock";
import styles from "./Markets.module.css";

/* What you get: the three formats (D2, D1 for where each posts) and the same
   pick in three markets. Copy grounded in docs/language-ux.md §6. */
const FORMATS = [
  { name: "SLIDESHOW", line: "Slides from your site, with a voice", where: "TikTok" },
  { name: "HOOK VIDEO", line: "A strong first line, then your product", where: "TikTok + Shorts" },
  { name: "WITH YOUR PHOTO", line: "Starts with your photo, then your product", where: "TikTok + Shorts" },
] as const;

const CARDS = [
  { chip: "हिन्दी", style: "HINGLISH", lang: "hi-Latn", hook: "6 months tak Loopnote ne $0 kamaya. Phir ek cheez badli" },
  { chip: "Español", style: "MX", lang: "es", hook: "Loopnote ganó $0 durante 6 meses. Luego cambié una cosa" },
  { chip: "Bahasa", style: "ID", lang: "id", hook: "Loopnote dapat $0 selama 6 bulan. Lalu saya ubah satu hal" },
] as const;

export function Markets() {
  return (
    <section className={styles.section}>
      <div className={`wrap ${styles.inner}`}>
        <div className={styles.head}>
          <p className="eyebrow">{LANGUAGES.length} languages · every plan</p>
          <h2 className={`display ${styles.title}`}>Talk to buyers in their own language.</h2>
          <p className={styles.sub}>
            Friday writes in your site&apos;s language. Keep a video, and one tap makes it in another language
            too.
          </p>
          <ul className={styles.formats}>
            {FORMATS.map((f) => (
              <li key={f.name}>
                <span className={`mono ${styles.formatName}`}>{f.name}</span>
                <span className={styles.formatLine}>
                  {f.line} <span className={styles.where}>· {f.where}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.show} aria-label="Example: one video idea in three languages">
          <p className={`mono ${styles.example}`}>EXAMPLE · ONE IDEA, THREE LANGUAGES</p>
          <div className={styles.cards}>
            {CARDS.map((c, i) => (
              <div key={c.chip} className={styles.col}>
                <span className={styles.chip}>
                  <span lang={c.lang === "hi-Latn" ? "hi" : c.lang}>{c.chip}</span>
                  <span className={`mono ${styles.chipStyle}`}>{c.style}</span>
                </span>
                <div className={`${styles.phone} ${i === 0 ? "" : styles.plain}`}>
                  <PhoneMock caption={c.hook} lang={c.lang} />
                </div>
              </div>
            ))}
          </div>
          <p className={styles.names}>
            {LANGUAGES.map((l, i) => (
              <span key={l.code}>
                <span lang={l.code}>{l.native}</span>
                {i < LANGUAGES.length - 1 ? (
                  <span className={styles.sep} aria-hidden="true">
                    {" "}
                    ·{" "}
                  </span>
                ) : null}
              </span>
            ))}
          </p>
        </div>
      </div>
    </section>
  );
}
