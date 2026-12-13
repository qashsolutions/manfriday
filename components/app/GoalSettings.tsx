"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  GOALS,
  MAX_GOALS,
  POST_TIME_CHIPS,
  goalEffects,
  shortDay,
  shortUrl,
  toggleGoal,
  type GoalKey,
} from "@/lib/goals";
import { languageMeta } from "@/lib/languages";
import { openBriefEditor } from "./BriefEditor";
import { LaunchPicker } from "./LaunchPicker";
import { MarketPicker } from "./MarketPicker";
import panel from "./SettingsPanel.module.css";
import styles from "./Goals.module.css";

function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^[\s\S]*ConvexError: /, "").replace(/^[\s\S]*Error: /, "").replace(/\n[\s\S]*$/, "") || "Something went wrong.";
}

/** One plain picture per goal, so the tile reads before the words do. */
export function GoalIcon({ goal }: { goal: GoalKey }) {
  const svg = {
    width: 22,
    height: 22,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (goal) {
    case "firstUsers": // a person, and one more
      return (
        <svg {...svg}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
          <path d="M19 8v6M16 11h6" />
        </svg>
      );
    case "launch": // a flag on the day
      return (
        <svg {...svg}>
          <path d="M5 21V4" />
          <path d="M5 4h12l-2.5 4.5L17 13H5" />
        </svg>
      );
    case "markets": // the world
      return (
        <svg {...svg}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
        </svg>
      );
    case "customers": // a card: they pay
      return (
        <svg {...svg}>
          <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
          <path d="M3 10h18M7 15h4" />
        </svg>
      );
    case "buildInPublic": // telling people how it's going
      return (
        <svg {...svg}>
          <path d="M4 5h16v11H9.5L4 20z" />
          <path d="M8 9.5h8M8 12.5h5" />
        </svg>
      );
    case "everyDay": // one a day, ticked off
      return (
        <svg {...svg}>
          <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
          <path d="M9 15l2 2 4-4" />
        </svg>
      );
  }
}

/** Settings › What you want. The same six tiles as the goal cards the founder
 *  saw on day one: tap to pick (the number shows the order), tap again to take
 *  it off, "Make it number 1" to re-rank. A picked goal opens its one question
 *  inside its own tile. Then, in one sentence, where a tap on a video's link
 *  goes, and what Friday will do. Every change saves at once. */
export function GoalSettings() {
  const mine = useQuery(api.goals.mine);
  const setGoals = useMutation(api.goals.setGoals);
  const setLaunch = useMutation(api.goals.setLaunch);
  const setLanding = useMutation(api.goals.setLanding);
  const setMarkets = useMutation(api.goals.setMarkets);
  const setPostTime = useMutation(api.goals.setPostTime);
  // An error shows where it happened: in the tile, or under the landing box.
  const [error, setError] = useState<{ at: string; text: string } | null>(null);
  const [proofOpen, setProofOpen] = useState(false);
  const [saved, setSaved] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(0), 2200);
    return () => clearTimeout(t);
  }, [saved]);

  if (mine === undefined) return <div className={`${panel.panel} ${styles.gs}`} style={{ minHeight: 240 }} />;
  if (mine === null) {
    return (
      <div className={`${panel.panel} ${styles.gs}`}>
        <p className={styles.gsTitle}>What should Friday get you?</p>
        <p className={styles.gsSub}>Add your product first. Friday is still reading it if you just did.</p>
      </div>
    );
  }

  const run = async (fn: () => Promise<unknown>, at = "top") => {
    setError(null);
    try {
      await fn();
      setSaved(Date.now());
      return true;
    } catch (err) {
      setError({ at, text: errorText(err) });
      return false;
    }
  };
  // Testing an idea (no website yet): Friday writes for the pitches and sends
  // viewers to the idea page, so goals don't apply. The posting time still does.
  if (mine.idea) {
    return (
      <div className={`${panel.panel} ${styles.gs}`}>
        <p className={styles.gsTitle}>You&apos;re testing an idea</p>
        <p className={styles.gsSub}>
          Friday writes for your pitches and sends viewers to your idea page
          {mine.landingUrl ? (
            <>
              {" "}
              (<a href={mine.landingUrl} target="_blank" rel="noopener noreferrer">{mine.landingUrl.replace(/^https:\/\//, "")}</a>)
            </>
          ) : null}
          . Goals come back when you add your website.
        </p>
        <div className={styles.ask}>
          <span className={styles.askLabel}>What time should it post?</span>
          <div className={styles.chips} role="group" aria-label="Posting time">
            {POST_TIME_CHIPS.map((c) => (
              <button key={c.minutes} type="button" className={styles.chip} aria-pressed={mine.postMinutes === c.minutes} onClick={() => void run(() => setPostTime({ minutes: c.minutes }), "idea")}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        {error && (
          <p className={styles.error} role="alert">
            {error.text}
          </p>
        )}
        <p className={styles.gsSub}>
          Built it? <a href="/onboarding?start=site">Add your website →</a>
        </p>
      </div>
    );
  }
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
  const sub =
    goals.length === 0
      ? "Tap up to three. Your number 1 matters most."
      : goals.length < MAX_GOALS
        ? `You can pick ${MAX_GOALS - goals.length} more. Tap a picked one to take it off.`
        : "Three picked. Tap another to swap out number 3.";

  const landingNote =
    goals.length === 0
      ? "Your product’s address. Pick a goal and Friday can send people to your sign-up or pricing page instead."
      : mine.landingSource === "chosen"
        ? "You chose this page."
        : mine.landingSource === "found"
          ? "Friday found this page on your site, for your number 1 goal."
          : "Your product’s address. Tap Change to send people to a sign-up or pricing page.";

  return (
    <div className={`${panel.panel} ${styles.gs}`}>
      <div className={styles.gsHead}>
        <div>
          <p className={styles.gsTitle}>What should Friday get you?</p>
          <p className={styles.gsSub}>{sub}</p>
        </div>
        <span className={styles.saved} aria-live="polite">
          {saved ? "✓ Saved" : ""}
        </span>
      </div>
      {error?.at === "top" && (
        <p className={styles.error} role="alert">
          {error.text}
        </p>
      )}

      <div className={styles.tiles}>
        {GOALS.map((g) => {
          const rank = goals.indexOf(g.key);
          const on = rank >= 0;
          return (
            <div key={g.key} className={styles.tile} data-picked={on}>
              <button type="button" className={styles.tileTap} aria-pressed={on} onClick={() => void save(toggleGoal(goals, g.key))}>
                <span className={styles.tileIcon}>
                  <GoalIcon goal={g.key} />
                </span>
                <span className={styles.tileText}>
                  <span className={styles.tileTitle}>{g.title}</span>
                  <span className={styles.tileLine}>{g.plain}</span>
                </span>
                <span className={styles.badge} aria-label={on ? `Number ${rank + 1}` : "Not picked"}>
                  {on ? rank + 1 : ""}
                </span>
              </button>

              {on && (rank > 0 || g.key === "launch" || g.key === "markets" || g.key === "customers" || g.key === "everyDay") && (
                <div className={styles.tileMore}>
                  {g.key === "launch" && (
                    <div className={styles.ask}>
                      <span className={styles.askLabel}>When do you launch?</span>
                      <LaunchPicker
                        value={mine.launch}
                        todayKey={mine.todayKey}
                        onPick={(when, day) => run(() => setLaunch({ when, ...(day ? { day } : {}) }), "launch")}
                      />
                    </div>
                  )}

                  {g.key === "markets" && (
                    <MarketPicker
                      primary={mine.language}
                      markets={markets}
                      proposed={mine.marketsProposed}
                      onChange={(next) => run(() => setMarkets({ markets: next }), "markets")}
                    />
                  )}

                  {g.key === "customers" && (
                    // Customer videos are built on proof, and Friday may only quote the
                    // brief's facts (slot-fill honesty rules): show what it has to work with.
                    <div className={styles.proof} data-empty={mine.facts.length === 0}>
                      <button
                        type="button"
                        className={styles.proofHead}
                        onClick={() => (mine.facts.length > 0 ? setProofOpen((o) => !o) : openBriefEditor("facts"))}
                        aria-expanded={mine.facts.length > 0 ? proofOpen : undefined}
                      >
                        <span className={styles.proofIcon} aria-hidden>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" />
                            {mine.facts.length > 0 ? <path d="M9 12l2 2 4-4" /> : <path d="M12 9v4M12 16h.01" />}
                          </svg>
                        </span>
                        <span className={styles.proofText}>
                          {mine.facts.length > 0 ? (
                            <>
                              <strong>Proof Friday can quote:</strong> {mine.facts.length} {mine.facts.length === 1 ? "fact" : "facts"} about {mine.product}
                            </>
                          ) : (
                            <>
                              <strong>No proof yet.</strong> Add a price or a result so your videos can show it.
                            </>
                          )}
                        </span>
                        <span className={styles.proofAction}>{mine.facts.length > 0 ? (proofOpen ? "Hide" : "See them") : "Add facts"}</span>
                      </button>
                      {proofOpen && mine.facts.length > 0 && (
                        <>
                          <ul className={styles.proofList}>
                            {mine.facts.map((f) => (
                              <li key={f}>{f}</li>
                            ))}
                          </ul>
                          <button type="button" className={styles.proofEdit} onClick={() => openBriefEditor("facts")}>
                            Add or change facts
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {g.key === "everyDay" && (
                    <div className={styles.ask}>
                      <span className={styles.askLabel}>What time should it post?</span>
                      <div className={styles.chips} role="group" aria-label="Posting time">
                        {POST_TIME_CHIPS.map((c) => (
                          <button key={c.minutes} type="button" className={styles.chip} aria-pressed={mine.postMinutes === c.minutes} onClick={() => void run(() => setPostTime({ minutes: c.minutes }), "everyDay")}>
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {error?.at === g.key && (
                    <p className={styles.error} role="alert">
                      {error.text}
                    </p>
                  )}
                  {rank > 0 && (
                    <button type="button" className={styles.makeFirst} onClick={() => void save([g.key, ...goals.filter((x) => x !== g.key)])}>
                      Make it number 1
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className={styles.land}>
        <p className={styles.landLabel}>When someone taps the link on your video, they go to</p>
        {editing ? (
          <form
            className={styles.landRow}
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => setLanding({ url: draft }), "landing").then((ok) => ok && setEditing(false));
            }}
          >
            <input
              className={styles.input}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (error?.at === "landing") setError(null);
              }}
              autoFocus
              spellCheck={false}
              aria-label="Where people go"
              aria-invalid={error?.at === "landing"}
              aria-describedby={error?.at === "landing" ? "landing-error" : undefined}
            />
            <button type="submit" className={panel.accentBtn}>
              Save
            </button>
            <button
              type="button"
              className={panel.ghostBtn}
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </form>
        ) : (
          <div className={styles.landRow}>
            <a className={styles.landUrl} href={mine.landingUrl} target="_blank" rel="noreferrer">
              {shortUrl(mine.landingUrl)} <span aria-hidden>↗</span>
            </a>
            {goals.length > 0 && (
              <button
                type="button"
                className={panel.ghostBtn}
                onClick={() => {
                  setDraft(mine.landingUrl);
                  setEditing(true);
                }}
              >
                Change
              </button>
            )}
            {mine.landingSource === "chosen" && (
              <button type="button" className={panel.ghostBtn} onClick={() => void run(() => setLanding({ url: "" }), "landing")}>
                Use Friday&apos;s pick
              </button>
            )}
          </div>
        )}
        {error?.at === "landing" ? (
          <p id="landing-error" className={styles.landError} role="alert">
            <span aria-hidden>!</span> {error.text}
          </p>
        ) : (
          <p className={styles.landNote}>{landingNote}</p>
        )}
      </div>

      {goals.length > 0 && (
        <div className={styles.will}>
          <p className={styles.willTitle}>What Friday will do</p>
          <ul className={styles.willList}>
            {effects.map((e) => (
              <li key={e.title} className={styles.willItem}>
                <span className={styles.tick} aria-hidden>
                  ✓
                </span>
                <span>
                  <span className={styles.willHead}>{e.title}</span>
                  <span className={styles.willDetail}>{e.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className={styles.note}>
            Videos you already kept or booked stay as they are. Sign-up emails on your link page are{" "}
            <Link href="#link-page">{mine.linkEmails ? "on" : "off"}</Link>.
          </p>
        </div>
      )}
    </div>
  );
}
