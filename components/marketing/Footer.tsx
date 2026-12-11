import Link from "next/link";
import { FOUNDING } from "@/lib/site";
import { Bolt, Wordmark } from "@/components/ui/Logo";
import styles from "./Footer.module.css";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/#how-it-works", label: "How it works" },
      { href: "/pricing", label: "Pricing" },
      { href: "/pricing#founding", label: FOUNDING.label },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/blog", label: "Blog" },
      { href: "/#questions", label: "Questions" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
    ],
  },
] as const;

export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={`wrap ${styles.inner}`}>
        <div className={styles.brand}>
          <Link href="/" className={styles.logo}>
            <Bolt size={16} />
            <Wordmark size={15} />
          </Link>
          <p className={styles.tagline}>You build. Friday posts.</p>
          <p className={`mono ${styles.copyright}`}>© {new Date().getFullYear()} Man Friday · manfriday.app</p>
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} className={styles.col} aria-label={c.title}>
            <p className={`mono ${styles.colTitle}`}>{c.title.toUpperCase()}</p>
            {c.links.map((l) => (
              <Link key={l.href} href={l.href}>
                {l.label}
              </Link>
            ))}
            {c.title === "Company" && <a href="mailto:admin@manfriday.app">admin@manfriday.app</a>}
          </nav>
        ))}
      </div>
    </footer>
  );
}
