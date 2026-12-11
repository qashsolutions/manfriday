"use client";

import { useState } from "react";
import {
  LAUNCH_CHIPS,
  LAUNCH_ROLE_LABEL,
  launchDayFor,
  launchDayProblem,
  launchRun,
  parseLaunchDay,
  shortDay,
  type LaunchWhen,
} from "@/lib/goals";
import styles from "./Goals.module.css";

type Value = { when: LaunchWhen; day?: string | null } | null;

/** "Thu 24 Dec", with the year when it isn't this one. */
function dayWithYear(day: string, todayKey: string): string {
  return day.slice(0, 4) === todayKey.slice(0, 4) ? shortDay(day) : `${shortDay(day)} ${day.slice(0, 4)}`;
}

/** When do you launch? The quick chips, plus "Pick a date": the founder types
 *  their own day in plain words and sees it read back, with the run Friday
 *  will plan around it, before setting it (D6: no calendar pop-up). */
export function LaunchPicker({
  value,
  todayKey,
  onPick,
}: {
  value: Value;
  todayKey: string;
  /** Resolves false when the save was refused (the error shows elsewhere). */
  onPick: (when: LaunchWhen, day?: string) => Promise<boolean> | void;
}) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  // All-number dates: day first, except where the browser's region writes month first.
  const dayFirst = typeof navigator === "undefined" || !/^en-US$/i.test(navigator.language);
  const parsed = parseLaunchDay(text, todayKey, dayFirst);
  const problem = parsed ? launchDayProblem(parsed, todayKey) : null;
  const ownDay = value?.when === "date" && value.day ? value.day : null;

  const setDate = async () => {
    if (!parsed || problem) return;
    const ok = await onPick("date", parsed);
    if (ok !== false) {
      setTyping(false);
      setText("");
    }
  };

  const hint = !text.trim()
    ? "Write it any way: 24 Dec, Jan 15, 24/12, next Friday."
    : !parsed
      ? "Friday can’t read that yet. Try “24 Dec”."
      : problem
        ? problem
        : launchRun(parsed, todayKey)
            .map((r) => `${LAUNCH_ROLE_LABEL[r.role]} ${shortDay(r.day)}`)
            .join(" · ");

  return (
    <div className={styles.ask}>
      <div className={styles.chips} role="group" aria-label="Launch date">
        {LAUNCH_CHIPS.map((c) => {
          const picked = value?.when === c.when;
          const day = picked ? value?.day : launchDayFor(c.when, todayKey);
          return (
            <button
              key={c.when}
              type="button"
              className={styles.chip}
              aria-pressed={picked}
              onClick={() => {
                setTyping(false);
                void onPick(c.when);
              }}
            >
              {picked && day ? `${c.label} · ${shortDay(day)}` : c.label}
            </button>
          );
        })}
        <button
          type="button"
          className={`${styles.chip} ${styles.chipIcon}`}
          aria-pressed={!!ownDay}
          aria-expanded={typing}
          onClick={() => {
            setTyping((t) => !t);
            setText("");
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
            <path d="M3.5 10h17M8 3v4M16 3v4" />
          </svg>
          {ownDay ? `On ${dayWithYear(ownDay, todayKey)}` : "Pick a date"}
        </button>
      </div>

      {typing && (
        <form
          className={styles.dateBox}
          onSubmit={(e) => {
            e.preventDefault();
            void setDate();
          }}
        >
          <label className={styles.dateLabel} htmlFor="launch-day">
            Your launch day
          </label>
          <div className={styles.dateRow}>
            <input
              id="launch-day"
              className={styles.dateInput}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setTyping(false);
              }}
              placeholder="24 Dec"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!text.trim() && (!parsed || !!problem)}
              aria-describedby="launch-day-hint"
            />
            {parsed && !problem && <span className={styles.dateRead}>{dayWithYear(parsed, todayKey)}</span>}
            <button type="submit" className={styles.setBtn} disabled={!parsed || !!problem}>
              Set
            </button>
          </div>
          <p id="launch-day-hint" className={problem || (text.trim() && !parsed) ? styles.dateProblem : styles.dateHint} aria-live="polite">
            {hint}
          </p>
        </form>
      )}
    </div>
  );
}
