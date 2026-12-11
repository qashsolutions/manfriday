import styles from "./Trust.module.css";

/* "Can I trust it with my accounts?" Each line must stay true: one Approve per
   post and no bulk approve (CLAUDE.md YouTube rule 2); TikTok is upload-to-inbox
   until Direct Post is approved, with the caption copied from the Calendar; no
   AI faces (D2); disconnect and delete-account in Settings. */
const TILES = [
  {
    title: "Nothing posts without you",
    line: "Friday schedules. Each post waits for your Approve. No bulk posting, ever.",
    icon: (
      <>
        <path d="M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6l-8-3Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
  },
  {
    title: "TikTok lands in your inbox",
    line: "Friday sends the video to your TikTok inbox. Copy the caption, and post it from the app.",
    icon: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
      </>
    ),
  },
  {
    title: "No AI faces",
    line: "Videos use your product's real screens, and your own photo only if you add one.",
    icon: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
      </>
    ),
  },
  {
    title: "Leave whenever you like",
    line: "Disconnect any account, or delete everything from Settings in one step.",
    icon: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  },
] as const;

export function Trust() {
  return (
    <section className={styles.section}>
      <div className="wrap">
        <div className={styles.head}>
          <p className="eyebrow eyebrow--dim">You stay in control</p>
          <h2 className={`display ${styles.title}`}>Your accounts. Your call. Every time.</h2>
        </div>
        <ul className={styles.grid}>
          {TILES.map((t) => (
            <li key={t.title} className={`panel ${styles.tile}`}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {t.icon}
              </svg>
              <h3 className={styles.tileTitle}>{t.title}</h3>
              <p className={styles.tileLine}>{t.line}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
