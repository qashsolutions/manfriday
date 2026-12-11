"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  DEFAULT_POST_MINUTES,
  GOALS,
  goalEffects,
  landingFor,
  launchDayFor,
  shortDay,
  shortUrl,
  toggleGoal,
  type GoalKey,
  type LaunchWhen,
} from "@/lib/goals";
import { languageMeta } from "@/lib/languages";
import { LaunchPicker } from "./LaunchPicker";
import styles from "./Goals.module.css";

type Props = {
  /** Friday's work, still going above the question. */
  progress: { label: string; step: number; of: number; fraction: number };
  /** The address Friday is reading: named in the summary until the brief exists. */
  productUrl?: string;
  onDone: () => void;
};

/** First sign-in (design/GoalsPhone + GoalsDesktop): shown while Friday reads
 *  the site and drafts, so ranking goals adds no wait. Tap up to three, most
 *  important first; tap again to remove. Skippable; Settings › What you want
 *  changes it later. Picks made before the brand exists are saved when it does. */
export function GoalCards({ progress, productUrl, onDone }: Props) {
  const mine = useQuery(api.goals.mine);
  const setGoals = useMutation(api.goals.setGoals);
  const setLaunch = useMutation(api.goals.setLaunch);
  const [picked, setPicked] = useState<GoalKey[]>([]);
  const [when, setWhen] = useState<LaunchWhen | null>(null);
  const [ownDay, setOwnDay] = useState<string | null>(null); // "Pick a date"
  const [pending, setPending] = useState<null | "done" | "skip">(null);
  const [showEffects, setShowEffects] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(false);

  // Coming back to the page: start from what was saved.
  useEffect(() => {
    if (loaded.current || !mine) return;
    loaded.current = true;
    if (mine.goals.length) setPicked(mine.goals);
    if (mine.launch) {
      setWhen(mine.launch.when);
      if (mine.launch.when === "date") setOwnDay(mine.launch.day);
    }
  }, [mine]);

  // Done or skipped before Friday had read the site: save once the brand exists.
  const saving = useRef(false);
  useEffect(() => {
    if (!pending || !mine || saving.current) return;
    saving.current = true;
    const goals = pending === "skip" ? [] : picked;
    void (async () => {
      try {
        if (pending === "done" && goals.includes("launch") && when) await setLaunch({ when, ...(when === "date" && ownDay ? { day: ownDay } : {}) });
        await setGoals({ goals });
        onDone();
      } catch (err) {
        setError(err instanceof Error ? err.message.replace(/^[\s\S]*Error: /, "") : "Couldn't save. Try again.");
      } finally {
        saving.current = false;
        setPending(null);
      }
    })();
  }, [pending, mine, picked, when, ownDay, setGoals, setLaunch, onDone]);

  const todayKey = mine?.todayKey ?? new Date().toISOString().slice(0, 10);
  const launchDay = when === "date" ? (ownDay ?? undefined) : when ? launchDayFor(when, todayKey) : undefined;
  const effects = goalEffects(
    {
      goals: picked,
      // Before the brief exists: the address being read, and no claims about it.
      product: mine?.product ?? (productUrl ? shortUrl(productUrl).split("/")[0] : "your product"),
      briefRead: !!mine,
      free: mine?.free ?? false,
      landingUrl: mine ? landingFor({ url: mine.productUrl, goals: picked, siteLinks: mine.siteLinks }) : (productUrl ?? "your site"),
      launchDay,
      launchWhen: when ?? undefined,
      todayKey,
      marketNames: (mine?.markets.length ? mine.markets : (mine?.marketsProposed ?? [])).map((c) => languageMeta(c).native),
      hasPresenter: mine?.hasPresenter ?? false,
      postMinutes: mine?.postMinutes ?? DEFAULT_POST_MINUTES,
    },
    shortDay,
  );

  return (
    <div className={styles.shell}>
      <div className={styles.progressBar} style={{ gridColumn: "1 / -1" }}>
        <div className={styles.progressTop}>
          <span>{progress.label}</span>
          <span className="mono">
            {progress.step} / {progress.of}
          </span>
        </div>
        <div className={styles.progressTrack}>
          <div className={styles.progressFill} style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
        </div>
      </div>

      <section className={styles.head} style={{ gap: 14 }} aria-labelledby="goals-q">
        <div className={styles.head}>
          <h1 id="goals-q" className={styles.question}>
            What should Friday get you?
          </h1>
          <p className={styles.hint}>Tap up to three, most important first. Tap again to remove. Friday shapes your videos and your home around them.</p>
        </div>
        <div className={styles.cards}>
          {GOALS.map((g) => {
            const rank = picked.indexOf(g.key);
            const on = rank >= 0;
            return (
              <div key={g.key} className={styles.card} data-picked={on}>
                <button type="button" className={styles.cardTap} aria-pressed={on} onClick={() => setPicked((p) => toggleGoal(p, g.key))}>
                  <span className={styles.cardText}>
                    <span className={styles.cardTitle}>{g.title}</span>
                    <span className={styles.cardBlurb}>{g.blurb}</span>
                    <span className={styles.cardGet}>You get: {g.youGet.charAt(0).toLowerCase() + g.youGet.slice(1)}</span>
                  </span>
                  <span className={styles.rank} aria-label={on ? `Number ${rank + 1}` : "Not picked"}>
                    {on ? rank + 1 : ""}
                  </span>
                </button>
                {on && g.key === "launch" && (
                  <div className={styles.subQ}>
                    <span className={styles.subLabel}>When?</span>
                    <LaunchPicker
                      value={when ? { when, day: launchDay ?? null } : null}
                      todayKey={todayKey}
                      onPick={(w, d) => {
                        setWhen(w);
                        setOwnDay(d ?? null);
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className={styles.footer}>
          <button type="button" className={styles.skip} disabled={!!pending} onClick={() => setPending("skip")}>
            Skip for now
          </button>
          {picked.length > 0 && !showEffects ? (
            <button
              type="button"
              className="btn btn--accent"
              onClick={() => {
                setShowEffects(true);
                document.getElementById("goal-effects")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              See what changes →
            </button>
          ) : (
            <button type="button" className="btn btn--accent" disabled={picked.length === 0 || !!pending} onClick={() => setPending("done")}>
              {pending === "done" && !mine ? "Saving once Friday has read your site…" : "Done"}
            </button>
          )}
        </div>
        {error && <p className={styles.error}>{error}</p>}
      </section>

      {picked.length > 0 && (
        <aside id="goal-effects" className={styles.effects} aria-label="What Friday will do">
          <p className={styles.effectsTitle}>FRIDAY WILL</p>
          {effects.map((e) => (
            <div key={e.title} className={styles.effect}>
              <span className={styles.effectTitle}>{e.title}</span>
              <span className={styles.effectDetail}>{e.detail}</span>
            </div>
          ))}
          <button type="button" className="btn btn--accent" disabled={!!pending} onClick={() => setPending("done")}>
            {pending === "done" && !mine ? "Saving once Friday has read your site…" : "Done"}
          </button>
        </aside>
      )}
    </div>
  );
}
