import styles from "./PhoneMock.module.css";

/* A phone showing one frame of a Friday video for the sample product
   (Loopnote, fictional): the product's own screen with the caption over it, as
   the worker renders them. "trend" is someone else's post, so it shows no
   product. Everything inside scales with the phone's width (cqw). */

const TODOS = [
  { text: "Fix onboarding copy", done: true },
  { text: "Email Priya about the beta", done: false },
  { text: "Record the launch demo", done: false },
  { text: "Reply to the 3 support notes", done: false },
] as const;

export function PhoneMock({
  caption,
  meta,
  kind = "pick",
  handle,
  slides = 0,
  lang,
  label,
  className,
}: {
  caption: string;
  meta?: string;
  kind?: "pick" | "trend";
  handle?: string;
  /** Story-style progress bars at the top; 0 hides them. */
  slides?: number;
  lang?: string;
  /** What a screen reader hears; the phone itself is a picture. */
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={`${styles.phone} ${kind === "pick" ? styles.pick : styles.trend} ${className ?? ""}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <div className={styles.screen}>
        {slides > 0 && (
          <div className={styles.bars}>
            {Array.from({ length: slides }, (_, i) => (
              <i key={i} data-on={i === 0 || undefined} />
            ))}
          </div>
        )}
        {handle && <span className={`mono ${styles.handle}`}>{handle}</span>}
        {kind === "pick" && (
          <div className={styles.app}>
            <div className={styles.top}>
              <span>Today</span>
              <span className={styles.mic}>
                <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              </span>
            </div>
            {TODOS.map((t) => (
              <div key={t.text} className={styles.todo}>
                <span className={styles.box} data-done={t.done || undefined} />
                {t.text}
              </div>
            ))}
          </div>
        )}
        <div className={styles.scrim} />
        <p className={styles.cap} lang={lang}>
          {caption}
          {meta && <small className="mono">{meta}</small>}
        </p>
      </div>
    </div>
  );
}
