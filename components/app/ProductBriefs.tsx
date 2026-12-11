"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { shortUrl } from "@/lib/goals";
import { BriefEditor } from "./BriefEditor";
import styles from "./ProductBriefs.module.css";

/** Older briefs shown before "Show N more". */
const FIRST_OLDER = 3;

function added(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** Settings › Your product: every brief Friday has, newest first. The one
 *  Friday works from now is open and editable; earlier ones fold away, and a
 *  long list shows only the latest few until asked. */
export function ProductBriefs() {
  const list = useQuery(api.brands.myBriefs);
  const [showAll, setShowAll] = useState(false);
  const current = list?.[0];
  const older = list?.slice(1) ?? [];
  const shown = showAll ? older : older.slice(0, FIRST_OLDER);

  return (
    <div className={styles.stack}>
      <div className={styles.current}>
        {current && older.length > 0 && (
          <div className={styles.head}>
            <span className={styles.now}>NOW</span>
            <span className={styles.meta}>
              {shortUrl(current.url)} · added {added(current.addedAt)}
            </span>
          </div>
        )}
        <BriefEditor />
      </div>

      {older.length > 0 && (
        <div className={styles.older}>
          <p className={styles.olderTitle}>
            Earlier products <span className={styles.count}>{older.length}</span>
          </p>
          {shown.map((b) => (
            <details key={b.id} className={styles.item}>
              <summary className={styles.summary}>
                <span className={styles.name}>{b.name}</span>
                <span className={styles.meta}>
                  {shortUrl(b.url)} · added {added(b.addedAt)}
                </span>
                <span className={styles.chev} aria-hidden>
                  ›
                </span>
              </summary>
              <div className={styles.body}>
                <p className={styles.line}>{b.oneLiner}</p>
                {b.audience.length > 0 && (
                  <p className={styles.small}>
                    <span className={styles.label}>For</span> {b.audience.join(" · ")}
                  </p>
                )}
                {b.facts.length > 0 && (
                  <p className={styles.small}>
                    <span className={styles.label}>Facts</span> {b.facts.join(" · ")}
                  </p>
                )}
              </div>
            </details>
          ))}
          {older.length > FIRST_OLDER && (
            <button type="button" className={styles.more} onClick={() => setShowAll((s) => !s)} aria-expanded={showAll}>
              {showAll ? "Show fewer" : `Show ${older.length - FIRST_OLDER} more`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
