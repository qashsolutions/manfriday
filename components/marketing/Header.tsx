import Link from "next/link";
import { Show } from "@clerk/nextjs";
import { AppIcon, Wordmark } from "@/components/ui/Logo";
import { ModeToggle } from "@/components/ui/ModeToggle";
import styles from "./Header.module.css";

export function Header() {
  return (
    <header className={styles.header}>
      <div className={`wrap ${styles.inner}`}>
        <Link href="/" className={styles.brand} aria-label="Man Friday home">
          <AppIcon size={30} />
          <Wordmark />
        </Link>
        <nav className={styles.nav} aria-label="Main">
          <Link href="/#how-it-works" className={`${styles.link} ${styles.wideOnly}`}>
            How it works
          </Link>
          <Link href="/pricing" className={`${styles.link} ${styles.navOnly}`}>
            Pricing
          </Link>
          <Link href="/#questions" className={`${styles.link} ${styles.wideOnly}`}>
            Questions
          </Link>
          <Link href="/blog" className={`${styles.link} ${styles.navOnly}`}>
            Blog
          </Link>
          <ModeToggle />
          <Show when="signed-out">
            <Link href="/login" className={styles.link}>
              Log in
            </Link>
            <Link href="/signup" className={`btn btn--accent ${styles.cta}`}>
              Start free
            </Link>
          </Show>
          <Show when="signed-in">
            <Link href="/today" className={`btn btn--accent ${styles.cta}`}>
              Open Friday →
            </Link>
          </Show>
        </nav>
      </div>
    </header>
  );
}
