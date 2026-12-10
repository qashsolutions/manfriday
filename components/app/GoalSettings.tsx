"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  GOALS,
  LAUNCH_CHIPS,
  MAX_GOALS,
  POST_TIME_CHIPS,
  goalEffects,
  goalSpec,
  launchDayFor,
  moveGoal,
  shortDay,
  shortUrl,
  toggleGoal,
  type GoalKey,
} from "@/lib/goals";
import { languageMeta, searchLanguages } from "@/lib/languages";
import panel from "./SettingsPanel.module.css";
import styles from "./Goals.module.css";

function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^[\s\S]*ConvexError: /, "").replace(/^[\s\S]*Error: /, "").replace(/\n[\s\S]*$/, "") || "Something went wrong.";
}

/** Settings › What you want (design/SettingsGoals.dc.html): re-rank with ↑ ↓
 *  (not drag), the one extra question per goal, where viewers land, and what
 *  it all changes. Every change saves at once. */
export function GoalSettings() {
  const mine = useQuery(api.goals.mine);
  const setGoals = useMutation(api.goals.setGoals);
  const setLaunch = useMutation(api.goals.setLaunch);
  const setLanding = useMutation(api.goals.setLanding);
  const setMarkets = useMutation(api.goals.setMarkets);
  const setPostTime = useMutation(api.goals.setPostTime);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");

  if (mine === undefined) return <div className={panel.panel} />;
  if (mine === null) {
    return (
      <div className={panel.panel}>
        <div className={panel.row}>
          <div>
            <p className={panel.rowTitle}>What you want from Friday</p>
            <p className={panel.rowSub}>Add your product first.</p>
          </div>
        </div>
      </div>
    );
  }

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  };
  const goals = mine.goals;
  const save = (next: GoalKey[]) => run(() => setGoals({ goals: next }));
  const markets = mine.markets;
  const effects = goalEffects(
    {
      goals,
      product: mine.product,
      free: mine.free,
      landingUrl: mine.landingUrl,
      launchDay: mine.launch?.day ?? undefined,
      launchWhen: mine.launch?.when,
      todayKey: mine.todayKey,
      marketNames: markets.map((c) => languageMeta(c).native),
      hasPresenter: mine.hasPresenter,
      postMinutes: mine.postMinutes,
    },
    shortDay,
  );
  const unpicked = GOALS.filter((g) => !goals.includes(g.key));
  const results = adding ? searchLanguages(query).filter((l) => l.code !== mine.language && !markets.includes(l.code)) : [];

  return (
    <div className={panel.panel}>
      <div className={styles.rows}>
        {goals.length === 0 && (
          <div className={styles.goalRow} style={{ gridTemplateColumns: "1fr" }}>
            <p className={panel.rowSub}>Nothing picked yet. Tap a goal below: Friday shapes your videos and your home around it.</p>
          </div>
        )}
        {goals.map((key, i) => {
          const g = goalSpec(key);
          return (
            <div key={key} className={styles.goalRow}>
              <span className={styles.rank} style={{ background: "var(--accent)", borderColor: "var(--accent)", color: "#14060b" }}>
                {i + 1}
              </span>
              <div className={styles.goalBody}>
                <div>
                  <p className={panel.rowTitle}>{g.title}</p>
                  <p className={panel.rowSub}>{g.blurb}</p>
                </div>
                {key === "launch" && (
                  <div className={styles.chips} role="group" aria-label="Launch date">
                    {LAUNCH_CHIPS.map((c) => {
                      const on = mine.launch?.when === c.when;
                      const day = on ? mine.launch?.day : launchDayFor(c.when, mine.todayKey);
                      return (
                        <button key={c.when} type="button" className={styles.chip} aria-pressed={on} onClick={() => void run(() => setLaunch({ when: c.when }))}>
                          {on && day ? shortDay(day) : c.label}
                        </button>
                      );
                    })}
                  </div>
                )}
                {key === "markets" && (
                  <>
                    <div className={styles.chips} role="group" aria-label="Your other languages">
                      {markets.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={styles.chip}
                          aria-pressed
                          title="Tap to remove"
                          onClick={() => void run(() => setMarkets({ markets: markets.filter((x) => x !== m) }))}
                        >
                          <span lang={m}>{languageMeta(m).native}</span> ✓
                        </button>
                      ))}
                      {markets.length === 0 &&
                        mine.marketsProposed.map((m) => (
                          <button key={m} type="button" className={styles.chip} onClick={() => void run(() => setMarkets({ markets: [...markets, m] }))}>
                            + <span lang={m}>{languageMeta(m).native}</span>
                          </button>
                        ))}
                      {markets.length < 4 && (
                        <button type="button" className={styles.chip} onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
                          + Add a language
                        </button>
                      )}
                    </div>
                    {adding && (
                      // Type-ahead in any script, keyboard-first (D6: never a dropdown).
                      <div className={styles.subQ}>
                        <input
                          className={styles.input}
                          placeholder="Type a language: español, हिन्दी, tamil…"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          autoFocus
                          aria-label="Find a language"
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && results[0]) {
                              e.preventDefault();
                              void run(() => setMarkets({ markets: [...markets, results[0].code] })).then(() => { setAdding(false); setQuery(""); });
                            }
                            if (e.key === "Escape") setAdding(false);
                          }}
                        />
                        <div className={styles.chips}>
                          {results.slice(0, 8).map((l) => (
                            <button
                              key={l.code}
                              type="button"
                              className={styles.chip}
                              onClick={() => void run(() => setMarkets({ markets: [...markets, l.code] })).then(() => { setAdding(false); setQuery(""); })}
                            >
                              <span lang={l.code}>{l.native}</span>
                              {l.native !== l.name ? ` · ${l.name}` : ""}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
                {key === "everyDay" && (
                  <div className={styles.chips} role="group" aria-label="Posting time">
                    {POST_TIME_CHIPS.map((c) => (
                      <button key={c.minutes} type="button" className={styles.chip} aria-pressed={mine.postMinutes === c.minutes} onClick={() => void run(() => setPostTime({ minutes: c.minutes }))}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className={styles.rowBtns}>
                <button type="button" className={styles.iconBtn} disabled={i === 0} aria-label={`Move ${g.short} up`} onClick={() => void save(moveGoal(goals, key, -1))}>
                  ↑
                </button>
                <button type="button" className={styles.iconBtn} disabled={i === goals.length - 1} aria-label={`Move ${g.short} down`} onClick={() => void save(moveGoal(goals, key, 1))}>
                  ↓
                </button>
                <button type="button" className={styles.iconBtn} onClick={() => void save(goals.filter((x) => x !== key))}>
                  Remove
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {unpicked.length > 0 && (
        <div className={styles.unpicked}>
          <span className={panel.rowSub} style={{ width: "100%" }}>
            Not picked · tap to add as number {Math.min(goals.length + 1, MAX_GOALS)}
            {goals.length >= MAX_GOALS ? " (number 3 goes out)" : ""}
          </span>
          {unpicked.map((g) => (
            <button key={g.key} type="button" className={styles.chip} onClick={() => void save(toggleGoal(goals, g.key))}>
              {g.title}
            </button>
          ))}
        </div>
      )}

      <div className={panel.row} style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
        <div>
          <p className={panel.rowTitle}>Where viewers land</p>
          <p className={panel.rowSub}>
            {goals.length === 0
              ? "Your product’s address. Pick a goal to send viewers to a sign-up or pricing page instead."
              : mine.landingSource === "chosen"
                ? "Set by your top goal. You chose this page."
                : mine.landingSource === "found"
                  ? "Set by your top goal. Friday found it on your site."
                  : "Set by your top goal: your product’s address, until you choose a page."}
          </p>
        </div>
        {editing ? (
          <form
            className={styles.landingRow}
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => setLanding({ url: draft })).then((ok) => ok && setEditing(false));
            }}
          >
            <input className={styles.input} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus spellCheck={false} aria-label="Where viewers land" />
            <button type="submit" className={panel.accentBtn}>
              Save
            </button>
            <button type="button" className={panel.ghostBtn} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <div className={styles.landingRow}>
            <code className={styles.landingUrl}>{shortUrl(mine.landingUrl)}</code>
            {goals.length > 0 && (
              <button
                type="button"
                className={panel.ghostBtn}
                onClick={() => {
                  setDraft(mine.landingUrl);
                  setEditing(true);
                }}
              >
                Edit
              </button>
            )}
            {mine.landingSource === "chosen" && (
              <button type="button" className={panel.ghostBtn} onClick={() => void run(() => setLanding({ url: "" }))}>
                Use Friday&apos;s pick
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className={styles.error} style={{ padding: "0 18px 12px" }}>
          {error}
        </p>
      )}

      {goals.length > 0 && (
        <div className={panel.row} style={{ flexDirection: "column", alignItems: "stretch", gap: 12 }}>
          <p className={styles.effectsTitle}>WHAT THIS CHANGES</p>
          {effects.map((e) => (
            <div key={e.title} className={styles.effect}>
              <span className={styles.effectTitle}>{e.title}</span>
              <span className={styles.effectDetail}>{e.detail}</span>
            </div>
          ))}
          <p className={styles.note}>
            Videos already kept or scheduled stay as they are. Emails on your link page: <Link href="#link-page">{mine.linkEmails ? "on" : "off"}</Link>.
          </p>
        </div>
      )}
    </div>
  );
}
