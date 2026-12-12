"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { compact, outlierLine, patternWhy, PLATFORM_NAME, spaceName } from "@/lib/pick-why";
import { LAUNCH_ROLE_LABEL, goalSpec, shortDay, type GoalKey } from "@/lib/goals";
import { GoalIcon } from "./GoalSettings";
import styles from "./PickSheets.module.css";

export type PickWhy = {
  pattern: string;
  refHook: string | null;
  refConcept: string | null;
  refHandle: string | null;
  refUrl: string | null;
  refViews: number | null;
  refPlatform: string;
  outlierX: number | null;
  followers: number | null;
  fromYourSpace: boolean;
  trendSpace: string | null;
  yourSpace: string | null;
};

export type PickWord = { id: string; label: string; max: number; value: string };

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

/** A plain picture for each shape, so the sheet reads before the words do. */
function ShapeIcon({ pattern }: { pattern: string }) {
  const svg = {
    width: 24,
    height: 24,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  const key = pattern.replace(/-tools$|-receipts$/, "");
  switch (key) {
    case "tool-demo": // play
      return (<svg {...svg}><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M10 9l5 3-5 3z" /></svg>);
    case "before-after": // one frame, two halves
      return (<svg {...svg}><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M12 5v14" /><path d="M15 10.5l1.5 1.5-1.5 1.5" /></svg>);
    case "pov": // through your eyes
      return (<svg {...svg}><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></svg>);
    case "listicle": // a list
      return (<svg {...svg}><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth={3} /></svg>);
    case "confession-turn": // speaking honestly
      return (<svg {...svg}><path d="M4 5h16v11H9.5L4 20z" /><path d="M8 9.5h8M8 12.5h5" /></svg>);
    case "curiosity-gap-reveal":
    case "mystery-reveal": // a question
      return (<svg {...svg}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.7" /><path d="M12 17h.01" strokeWidth={2.6} /></svg>);
    case "bold-claim": // said out loud
      return (<svg {...svg}><path d="M3 10v4h3l6 4V6l-6 4z" /><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" /></svg>);
    case "wish-i-knew": // a lightbulb
      return (<svg {...svg}><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></svg>);
    case "day-n-buildlog": // day after day
      return (<svg {...svg}><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>);
    case "unpopular-opinion":
    case "hot-take": // a spark
      return (<svg {...svg}><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>);
    default: // a proven shape
      return (<svg {...svg}><path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" /></svg>);
  }
}

/** Why this pick: what it gets the founder first (the shape, in their terms,
 *  and the goal it serves), then the evidence as numbers you can see (the real
 *  post it is modelled on), then the fine print. Curated data only. */
export function WhySheet({
  why,
  goal,
  launch,
  onClose,
}: {
  why: PickWhy;
  goal?: GoalKey | null;
  launch?: { role: string; day: string } | null;
  onClose: () => void;
}) {
  useEscape(onClose);
  const shape = patternWhy(why.pattern);
  const platform = PLATFORM_NAME[why.refPlatform] ?? why.refPlatform;
  // A YouTube reference is credited by channel name, as YouTube shows it: no "@".
  const youtube = why.refPlatform === "youtube";
  const x = outlierLine(why.outlierX) ? why.outlierX! : null;
  const stats = [
    why.refViews ? { num: compact(why.refViews), label: "views" } : null,
    x ? { num: `${x >= 1000 ? compact(x) : x >= 10 ? Math.round(x) : x.toFixed(1)}×`, label: "its creator's usual" } : null,
    why.followers ? { num: compact(why.followers), label: youtube ? "subscribers" : "followers" } : null,
  ].filter(Boolean) as { num: string; label: string }[];
  const served = launch ? "launch" : (goal ?? null);

  return (
    <div className={styles.scrim} onClick={onClose} role="presentation">
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="why-title" onClick={(e) => e.stopPropagation()}>
        <div className={styles.grip} aria-hidden="true" />
        <div className={styles.body}>
          <p className={styles.eyebrow}>WHY THIS PICK</p>
          <div className={styles.shapeHead}>
            <span className={styles.shapeIcon}>
              <ShapeIcon pattern={why.pattern} />
            </span>
            <h2 id="why-title" className={styles.shapeName}>
              {shape.name}
            </h2>
          </div>
          <p className={styles.value}>{shape.forYou ?? shape.why}</p>

          {served && (
            <div className={styles.goalChip}>
              <span className={styles.goalChipIcon}>
                <GoalIcon goal={served} />
              </span>
              <span>
                {launch ? (
                  <>
                    Your launch <strong>{(LAUNCH_ROLE_LABEL[launch.role as keyof typeof LAUNCH_ROLE_LABEL] ?? launch.role).toLowerCase()}</strong>. Books for {shortDay(launch.day)}.
                  </>
                ) : (
                  <>
                    For your goal: <strong>{goalSpec(served).title}</strong>
                  </>
                )}
              </span>
            </div>
          )}

          {why.refUrl ? (
            <div className={styles.proof}>
              <p className={styles.proofLabel}>It already worked</p>
              {stats.length > 0 && (
                <div className={styles.stats}>
                  {stats.map((st) => (
                    <div key={st.label} className={styles.stat}>
                      <span className={styles.statNum}>{st.num}</span>
                      <span className={styles.statLabel}>{st.label}</span>
                    </div>
                  ))}
                </div>
              )}
              <a href={why.refUrl} target="_blank" rel="noopener noreferrer" className={styles.original}>
                {why.refHook && <span className={styles.originalHook}>“{why.refHook}”</span>}
                <span className={styles.originalMeta}>
                  {why.refHandle ? `${youtube ? "" : "@"}${why.refHandle} · ` : ""}
                  {platform} · <span className={styles.watch}>Watch it ↗</span>
                </span>
              </a>
            </div>
          ) : (
            <p className={styles.fine}>One of Friday&apos;s starter shapes: built from the pattern, not from one post, so there are no numbers to show.</p>
          )}

          {!why.fromYourSpace && (
            <p className={styles.spaceNote}>
              {why.yourSpace
                ? `From ${spaceName(why.trendSpace)} posts: Friday has none from ${spaceName(why.yourSpace)} yet. The shape carries over.`
                : `From ${spaceName(why.trendSpace)} posts.`}{" "}
              <Link href="/settings#s-brief">Change your space</Link>
            </p>
          )}

          <p className={styles.fine}>A proven shape is a good bet, not a promise. Analytics shows what really sends people to your product.</p>
        </div>
        <div className={styles.row}>
          <button type="button" className={styles.ghost} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** Edit a pick's words before keeping it. Nothing posts in the user's name
 *  that they can't change first. */
export function WordsSheet({
  words,
  onSave,
  onClose,
}: {
  words: PickWord[];
  onSave: (slots: Record<string, string>) => Promise<void>;
  onClose: () => void;
}) {
  useEscape(onClose);
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(words.map((w) => [w.id, w.value])));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const invalid = words.some((w) => !draft[w.id]?.trim() || draft[w.id].trim().length > w.max);
  const changed = words.filter((w) => draft[w.id].trim() !== w.value);

  const save = async () => {
    if (invalid || busy) return;
    if (changed.length === 0) return onClose();
    setBusy(true);
    setError(null);
    try {
      await onSave(Object.fromEntries(changed.map((w) => [w.id, draft[w.id].trim()])));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^.*(Uncaught Error|ConvexError): /, "").split("\n")[0] : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.scrim} onClick={onClose} role="presentation">
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="words-title" onClick={(e) => e.stopPropagation()}>
        <div className={styles.grip} aria-hidden="true" />
        <div className={styles.body}>
          <div>
            <h2 id="words-title" className={styles.title}>
              Edit the words
            </h2>
            <p className={styles.sub}>
              This goes out in your name, so make every line true for your product. Friday redraws
              the preview, and the video is made from these words when you keep it.
            </p>
          </div>
          {words.map((w) => {
            const len = draft[w.id]?.trim().length ?? 0;
            const long = w.max > 120;
            return (
              <label key={w.id} className={styles.field}>
                <span className={styles.fieldHead}>
                  <span className={styles.fieldLabel}>{w.label}</span>
                  <span className={styles.count} data-over={len > w.max}>
                    {len}/{w.max}
                  </span>
                </span>
                <textarea
                  className={styles.input}
                  rows={long ? 5 : 2}
                  value={draft[w.id]}
                  onChange={(e) => setDraft((d) => ({ ...d, [w.id]: e.target.value }))}
                />
              </label>
            );
          })}
          {error && <p className={styles.error}>{error}</p>}
        </div>
        <div className={styles.row}>
          <button type="button" className={styles.ghost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={styles.primary} disabled={invalid || busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Save words"}
          </button>
        </div>
      </div>
    </div>
  );
}
