import { LANGUAGES } from "@/lib/site";
import { PhoneMock } from "./PhoneMock";
import styles from "./Markets.module.css";

/* What you get: the three formats (D2, D1 for where each posts) and the same
   pick in three markets. Copy grounded in docs/language-ux.md §6. */
const FORMATS = [
  { name: "SLIDESHOW", line: "Narrated slides over your product's screens", where: "TikTok" },
  { name: "HOOK VIDEO", line: "A strong first line, then your product in use", where: "TikTok + Shorts" },
  { name: "PRESENTER", line: "Opens on your own photo, in the voice you choose", where: "TikTok + Shorts" },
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
          <p className="eyebrow">Any format · any language · every plan</p>
          <h2 className={`display ${styles.title}`}>One pick. Every market you sell to.</h2>
          <p className={styles.sub}>
            Friday writes in your site&apos;s language. Keep a pick, and one tap makes it for your other
            markets too: rewritten and voiced, not translated word for word.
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

        <div className={styles.show}>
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
