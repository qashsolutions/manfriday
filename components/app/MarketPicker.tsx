"use client";

import { useState } from "react";
import { LANGUAGE_META, languageMeta, searchLanguages, type LanguageMeta } from "@/lib/languages";
import styles from "./Goals.module.css";

/** Other languages besides the brand's own (convex/goals.ts setMarkets). */
export const MAX_MARKETS = 4;
const POPULAR = ["es", "pt-BR", "hi", "id"];

/** "Reach other markets": which languages Friday also makes videos in.
 *  What is picked, a few one-tap suggestions, and every language Friday speaks
 *  in a list that opens inside the card, with type-ahead in any script
 *  (D6: never a dropdown, select or pop-up grid). */
export function MarketPicker({
  primary,
  markets,
  proposed,
  onChange,
}: {
  primary: string;
  markets: string[];
  proposed: string[];
  onChange: (next: string[]) => Promise<boolean> | void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const full = markets.length >= MAX_MARKETS;
  const add = (code: string) => {
    if (!full && code !== primary && !markets.includes(code)) void onChange([...markets, code]);
  };
  const remove = (code: string) => void onChange(markets.filter((m) => m !== code));
  const toggle = (code: string) => (markets.includes(code) ? remove(code) : add(code));

  const suggested = [...proposed, ...languageMeta(primary).suggests, ...POPULAR]
    .filter((c, i, all) => all.indexOf(c) === i && c !== primary && !markets.includes(c))
    .slice(0, 3);
  const found = query.trim() ? searchLanguages(query) : [];
  const groups: { label: string; langs: LanguageMeta[] }[] = query.trim()
    ? [{ label: found.length ? "Matches" : "No language matches that", langs: found }]
    : [
        { label: "Worldwide", langs: LANGUAGE_META.filter((l) => !l.indic) },
        { label: "India", langs: LANGUAGE_META.filter((l) => l.indic) },
      ];

  // A plain render function, not a nested component: no remount on each render.
  const langChip = (l: LanguageMeta) => {
    const isPrimary = l.code === primary;
    const picked = markets.includes(l.code);
    return (
      <button
        key={l.code}
        type="button"
        className={styles.langChip}
        aria-pressed={picked || isPrimary}
        disabled={isPrimary || (full && !picked)}
        onClick={() => toggle(l.code)}
        title={isPrimary ? "Your videos are already in this language" : undefined}
      >
        <span className={styles.langNative} lang={l.code}>
          {picked || isPrimary ? "✓ " : ""}
          {l.native}
        </span>
        <span className={styles.langName}>{isPrimary ? "your language" : l.native !== l.name ? l.name : " "}</span>
      </button>
    );
  };

  return (
    <div className={styles.ask}>
      <div className={styles.askHead}>
        <span className={styles.askLabel}>Which languages?</span>
        <span className={styles.countPill}>Friday speaks {LANGUAGE_META.length}</span>
      </div>

      {markets.length > 0 && (
        <div className={styles.chips} role="group" aria-label="Your other languages">
          {markets.map((m) => (
            <button key={m} type="button" className={styles.chip} aria-pressed aria-label={`${languageMeta(m).name}: tap to remove`} onClick={() => remove(m)}>
              <span lang={m}>{languageMeta(m).native}</span> ✕
            </button>
          ))}
        </div>
      )}

      {!full && suggested.length > 0 && (
        <div className={styles.suggestRow}>
          <span className={styles.suggestLabel}>{proposed.some((c) => suggested.includes(c)) ? "Your buyers may speak" : "Popular"}</span>
          {suggested.map((c) => (
            <button key={c} type="button" className={styles.chip} onClick={() => add(c)} aria-label={`Add ${languageMeta(c).name}`}>
              + <span lang={c}>{languageMeta(c).native}</span>
            </button>
          ))}
        </div>
      )}

      <button type="button" className={styles.moreToggle} aria-expanded={open} aria-controls="all-languages" onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the list" : `See all ${LANGUAGE_META.length} languages`}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: open ? "rotate(180deg)" : undefined }}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div id="all-languages" className={styles.langPanel}>
          <input
            className={styles.input}
            placeholder="Find one: español, हिन्दी, tamil…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const first = found.find((l) => l.code !== primary && !markets.includes(l.code));
                if (first) {
                  add(first.code);
                  setQuery("");
                }
              }
              if (e.key === "Escape") setOpen(false);
            }}
            aria-label="Find a language"
          />
          {groups.map((g) => (
            <div key={g.label} className={styles.langGroup}>
              <span className={styles.langGroupLabel}>{g.label}</span>
              {g.langs.length > 0 && (
                <div className={styles.langGrid}>
                  {g.langs.map(langChip)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <p className={styles.note}>
        {full
          ? `Four picked, the most at once. Remove one to add another.`
          : `Up to ${MAX_MARKETS} besides ${languageMeta(primary).name}. Some picks arrive in them; after a keep, each extra language is one more video.`}
      </p>
    </div>
  );
}
