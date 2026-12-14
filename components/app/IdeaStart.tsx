"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import {
  IDEA_LIMITS,
  IDEA_QUESTIONS,
  PITCH_LIMITS,
  chipOn,
  toggleChip,
  type IdeaAnswers,
  type IdeaMode,
  type Pitch,
} from "@/lib/idea";
import styles from "./IdeaStart.module.css";

/** Idea start (no website yet; design/Idea*.dc.html, signed off 12 Dec 2026):
 *  the fork, the short questions with tap-to-choose options, and the pitch
 *  cards. The questions are plain code; only the finished answers go to
 *  Friday (one call, in the worker). */

/** The server's own words for a refusal ("Tick at least one pitch to test."),
 *  never the transport's ("[CONVEX M(...)] Server Error"). */
function errText(err: unknown): string {
  if (err instanceof ConvexError && typeof err.data === "string") return err.data;
  if (!(err instanceof Error)) return "Something went wrong. Try again.";
  const text = err.message
    .replace(/^[\s\S]*ConvexError: /, "")
    .replace(/^[\s\S]*Error: /, "")
    .replace(/\n[\s\S]*$/, "")
    .trim();
  return !text || /^\[CONVEX|Server Error/.test(text) ? "Something went wrong. Try again." : text;
}

// ── the fork ────────────────────────────────────────────────────────────────

export function IdeaFork({ onPick, onWebsite }: { onPick: (mode: IdeaMode) => void; onWebsite: () => void }) {
  return (
    <div className={styles.screen}>
      <p className="eyebrow">Friday&apos;s first day</p>
      <h1 className={`display ${styles.title}`}>No website yet? Start here.</h1>
      <p className={styles.lead}>Answer a few short questions. Friday then shows you 2–3 ways to test your idea with videos.</p>
      <div className={styles.doors}>
        <button type="button" className={styles.door} onClick={() => onPick("idea")}>
          <span className={styles.doorIcon} data-tone="amber" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />
            </svg>
          </span>
          <span className={styles.doorText}>
            <strong>I have an idea</strong>
            <span>Friday writes 2–3 ways to pitch it, then makes videos for each.</span>
          </span>
          <span className={styles.chev} aria-hidden="true">›</span>
        </button>
        <button type="button" className={styles.door} onClick={() => onPick("problem")}>
          <span className={styles.doorIcon} data-tone="mint" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.3-4.3" />
            </svg>
          </span>
          <span className={styles.doorText}>
            <strong>I know a problem, but no idea yet</strong>
            <span>Friday suggests 2–3 product ideas, then makes videos to test them.</span>
          </span>
          <span className={styles.chev} aria-hidden="true">›</span>
        </button>
      </div>
      <div className={styles.youGet}>
        <p className={styles.youGetTitle}>What you get</p>
        <ul>
          <li>Short videos for each pitch. Nothing posts without your OK.</li>
          <li>
            A page for your idea on manfriday.app with a <strong>Join the list</strong> box. Every video links to it.
          </li>
          <li>Sign-ups for each pitch, so you see what people want.</li>
        </ul>
      </div>
      <p className={styles.aside}>
        Have a website?{" "}
        <button type="button" className={styles.textBtn} onClick={onWebsite}>
          Paste your link instead
        </button>
      </p>
    </div>
  );
}

// ── the questions ───────────────────────────────────────────────────────────

const draftKey = (mode: IdeaMode) => `mf-idea-${mode}`;

export function IdeaQuestions({ mode, start, onBack, onSent }: { mode: IdeaMode; start?: IdeaAnswers; onBack: () => void; onSent: () => void }) {
  const questions = IDEA_QUESTIONS[mode];
  const submit = useMutation(api.onboarding.submitIdea);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<IdeaAnswers>(() => {
    if (start) return start;
    try {
      const saved = sessionStorage.getItem(draftKey(mode));
      if (saved) return JSON.parse(saved) as IdeaAnswers;
    } catch {}
    return {};
  });
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    try {
      sessionStorage.setItem(draftKey(mode), JSON.stringify(answers));
    } catch {}
  }, [answers, mode]);

  const q = questions[step];
  const value = answers[q.field] ?? "";
  const max = IDEA_LIMITS[q.field];
  const ready = value.trim().length >= 3;
  const last = step === questions.length - 1;
  const recap = step > 0 ? (mode === "idea" ? answers.idea : answers.problem) : null;
  const set = (v: string) => setAnswers((a) => ({ ...a, [q.field]: v.slice(0, max) }));

  const next = async () => {
    if (!ready || sending) return;
    setError(null);
    if (!last) {
      setStep(step + 1);
      return;
    }
    setSending(true);
    try {
      await submit({ mode, answers });
      onSent();
    } catch (err) {
      setError(errText(err));
      setSending(false);
    }
  };

  return (
    <div className={styles.screen}>
      <div className={styles.qTop}>
        <button type="button" className={styles.back} onClick={() => (step === 0 ? onBack() : setStep(step - 1))}>
          <span aria-hidden="true">‹</span> Back
        </button>
        <div className={styles.dots} aria-hidden="true">
          {questions.map((_, i) => (
            <span key={i} data-state={i < step ? "done" : i === step ? "now" : "todo"} />
          ))}
        </div>
        <span className={`mono ${styles.stepOf}`}>
          {step + 1} OF {questions.length}
        </span>
      </div>

      {recap && (
        <div className={styles.recap}>
          <span className="mono">{mode === "idea" ? "YOUR IDEA" : "THE PROBLEM"}</span>
          <p>{recap}</p>
        </div>
      )}

      <div className={styles.qHead}>
        <h1 className={`display ${styles.qTitle}`} id="q-title">
          {q.title}
        </h1>
        <p className={styles.qHelp}>{q.help}</p>
      </div>

      <Chips options={q.chips} text={value} starter={q.starter} max={max} onChange={set} label={q.title} />
      {q.more && (
        <div className={styles.moreGroup}>
          <p className={styles.moreLabel}>{q.more.label}</p>
          <Chips options={q.more.chips} text={value} max={max} onChange={set} label={q.more.label} />
        </div>
      )}

      <label className={styles.ownWords}>
        <span>
          In your own words <span className={styles.faint}>(change anything)</span>
        </span>
        <textarea
          aria-labelledby="q-title"
          value={value}
          placeholder={q.placeholder}
          maxLength={max}
          rows={4}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void next();
            }
          }}
        />
        <span className={`mono ${styles.counter}`}>
          {value.length} / {max}
        </span>
      </label>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <div className={styles.nextBar}>
        <button type="button" className="btn btn--accent" disabled={!ready || sending} onClick={() => void next()}>
          {last ? (sending ? "Sending…" : mode === "idea" ? "Write my pitches →" : "Suggest ideas →") : "Next →"}
        </button>
      </div>
    </div>
  );
}

function Chips({
  options,
  text,
  starter,
  max,
  onChange,
  label,
}: {
  options: readonly string[];
  text: string;
  starter?: boolean;
  max: number;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <div className={styles.chips} role="group" aria-label={label}>
      {options.map((c) => {
        const on = starter ? text.toLowerCase().startsWith(c.toLowerCase()) : chipOn(text, c);
        return (
          <button
            key={c}
            type="button"
            className={styles.chip}
            aria-pressed={on}
            onClick={() => onChange(toggleChip(text, c, starter, max))}
          >
            {on && <span aria-hidden="true">✓ </span>}
            {starter ? `${c}…` : c}
          </button>
        );
      })}
    </div>
  );
}

export function clearIdeaDrafts() {
  try {
    sessionStorage.removeItem(draftKey("idea"));
    sessionStorage.removeItem(draftKey("problem"));
  } catch {}
}

// ── while Friday writes ─────────────────────────────────────────────────────

export function IdeaWriting({ mode }: { mode: IdeaMode }) {
  return (
    <div className={styles.screen}>
      <p className="eyebrow">Friday&apos;s first day</p>
      <h1 className={`display ${styles.title}`}>{mode === "idea" ? "Writing your pitches" : "Thinking up product ideas"}</h1>
      <p className={styles.status} role="status">
        <span className={styles.pulse} aria-hidden="true" />
        About 20 seconds. You can leave this page; they&apos;ll wait for you here.
      </p>
    </div>
  );
}

// ── the pitches ─────────────────────────────────────────────────────────────

const fmtViews = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n);
const PLATFORM: Record<string, string> = { tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram" };

export function IdeaPitches({
  onChangeAnswers,
  onChosen,
}: {
  onChangeAnswers: (mode: IdeaMode, answers: IdeaAnswers) => void;
  /** Called once the pitches are saved and the videos are queued. */
  onChosen?: () => void;
}) {
  const idea = useQuery(api.onboarding.myIdea);
  const examples = useQuery(api.onboarding.ideaExamples);
  const choose = useMutation(api.onboarding.choosePitches);
  const [draft, setDraft] = useState<Pitch[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const pitches = useMemo(() => draft ?? idea?.pitches ?? [], [draft, idea?.pitches]);
  if (!idea) return null;

  const on = pitches.filter((p) => p.on).length;
  const update = (id: string, patch: Partial<Pitch>) => setDraft(pitches.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const go = async () => {
    setError(null);
    setSending(true);
    try {
      await choose({ brandId: idea.brandId, pitches });
      clearIdeaDrafts();
      onChosen?.();
    } catch (err) {
      setError(errText(err));
      setSending(false);
    }
  };
  const many = pitches.length === 1 ? "One way" : pitches.length === 2 ? "Two ways" : "Three ways";

  return (
    <div className={styles.screen}>
      <p className={styles.ready} role="status">
        <span className={styles.readyDot} aria-hidden="true" /> {idea.mode === "idea" ? "Your pitches are ready" : "Your product ideas are ready"}
      </p>
      <p className={`mono ${styles.kicker}`}>
        {idea.name.toUpperCase()} · {idea.mode === "idea" ? "YOUR IDEA" : "YOUR PROBLEM"}
      </p>
      <h1 className={`display ${styles.title}`}>{idea.mode === "idea" ? `${many} to pitch it` : `${many} to solve it`}</h1>
      <p className={styles.lead}>Friday makes videos for each pitch. The one that gets the most sign-ups shows you what people want.</p>

      <ul className={styles.pitchList}>
        {pitches.map((p, i) => {
          const ex = examples?.examples[p.id] ?? [];
          const isEditing = editing === p.id;
          return (
            <li key={p.id} className={styles.pitch} data-on={p.on}>
              <button
                type="button"
                role="checkbox"
                aria-checked={p.on}
                aria-label={`Test pitch ${i + 1}: ${p.name}`}
                className={styles.tick}
                onClick={() => update(p.id, { on: !p.on })}
              >
                {p.on && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                )}
              </button>
              <div className={styles.pitchBody}>
                <div className={styles.pitchTop}>
                  <span className="mono">
                    PITCH {i + 1}
                    {isEditing ? " · EDITING" : ""}
                  </span>
                  {!isEditing && (
                    <button type="button" className={styles.textBtn} onClick={() => setEditing(p.id)}>
                      Edit
                    </button>
                  )}
                </div>
                {isEditing ? (
                  <div className={styles.editFields}>
                    <label>
                      <span className={styles.srOnly}>Name</span>
                      <input value={p.name} maxLength={PITCH_LIMITS.name} onChange={(e) => update(p.id, { name: e.target.value })} />
                    </label>
                    <label>
                      <span className={styles.srOnly}>What it promises</span>
                      <textarea rows={2} value={p.promise} maxLength={PITCH_LIMITS.promise} onChange={(e) => update(p.id, { promise: e.target.value })} />
                    </label>
                    <label>
                      <span className={styles.srOnly}>Who it&apos;s for</span>
                      <input value={p.audience} maxLength={PITCH_LIMITS.audience} onChange={(e) => update(p.id, { audience: e.target.value })} />
                    </label>
                    <div className={styles.editFoot}>
                      <span className="mono">
                        {p.promise.length} / {PITCH_LIMITS.promise}
                      </span>
                      <button type="button" className={styles.doneBtn} onClick={() => setEditing(null)}>
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <h2 className={styles.pitchName}>{p.name}</h2>
                    <p className={styles.pitchPromise}>{p.promise}</p>
                    <p className={styles.pitchWho}>{p.audience}</p>
                  </>
                )}
                {ex.length > 0 && (
                  <details className={styles.examples}>
                    <summary>
                      <span className={styles.exThumbs} aria-hidden="true">
                        <i />
                        <i />
                      </span>
                      <span className={styles.exText}>
                        Videos in this style did well: <strong>{fmtViews(ex[0].views)}</strong>
                        {ex[1] && (
                          <>
                            {" "}
                            and <strong>{fmtViews(ex[1].views)}</strong>
                          </>
                        )}{" "}
                        views
                      </span>
                      <span className={styles.exSee}>See ›</span>
                    </summary>
                    <ul>
                      {ex.map((e) => (
                        <li key={e.url}>
                          <span>
                            <strong>{fmtViews(e.views)} views</strong> on {PLATFORM[e.platform] ?? e.platform}
                            {e.handle ? ` · ${e.platform === "youtube" ? e.handle.replace(/^@/, "") : e.handle}` : ""}
                            {e.hook ? <em> “{e.hook}”</em> : null}
                          </span>
                          <a href={e.url} target="_blank" rel="noopener noreferrer nofollow">
                            Watch ↗
                          </a>
                        </li>
                      ))}
                    </ul>
                    <p className={styles.exNote}>
                      Same {examples?.fromYourSpace ? "space and " : ""}style as Friday would use, not the same topic. Made by other creators; Friday never copies them.
                    </p>
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <p className={styles.honest}>
        <span className={styles.amberDot} aria-hidden="true" />
        The videos say it is an idea and ask people to join the list. They never say it is built or ready.
      </p>
      <p className={styles.aside}>
        Not right?{" "}
        <button type="button" className={styles.textBtn} onClick={() => onChangeAnswers(idea.mode, idea.answers)}>
          Change your answers
        </button>
      </p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.nextBar}>
        <button type="button" className="btn btn--accent" disabled={on === 0 || sending} onClick={() => void go()}>
          {sending ? "Starting…" : on === 0 ? "Tick a pitch to test" : `Make videos for ${on === 1 ? "this one" : `these ${on}`} →`}
        </button>
        <p className={styles.nextNote}>Ten videos to choose from, shared across your pitches. Keeping one uses one of your videos.</p>
      </div>
    </div>
  );
}

// ── Today: is your idea working? ────────────────────────────────────────────

type TodayIdea = NonNullable<NonNullable<FunctionReturnType<typeof api.today.myToday>>["idea"]>;

const num = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

export function IdeaToday({ idea, name }: { idea: TodayIdea; name: string }) {
  const v = idea.verdict;
  const leader = "leaderId" in v ? idea.pitches.find((p) => p.id === v.leaderId) : undefined;
  const most = idea.pitches.length > 2 ? "the most" : "more";
  const headline =
    v.kind === "none" ? "Nothing is out yet. Post your first video and Friday starts counting."
    : v.kind === "early" ? "Too early to tell. Friday is still counting."
    : v.kind === "close" ? `Pitch ${leader?.n} is a little ahead, but it's too close to call.`
    : v.kind === "leaning" ? `Pitch ${leader?.n} is ahead. Friday leans that way.`
    : `Pitch ${leader?.n} is the clear winner so far.`;
  const levels = [
    { kind: "close", label: "Too close to call", scale: v.kind === "close" ? `${v.inTen} IN 10` : "UNDER 7 IN 10" },
    { kind: "leaning", label: "Leaning", scale: v.kind === "leaning" ? `${v.inTen} IN 10` : "7–8 IN 10" },
    { kind: "clear", label: "Clear winner", scale: "9 IN 10" },
  ] as const;
  const ordered = [...idea.pitches].sort((a, b) => (a.id === leader?.id ? -1 : b.id === leader?.id ? 1 : a.n - b.n));

  return (
    <section className={styles.todayIdea} aria-labelledby="idea-working">
      <div className={styles.tiHead}>
        <h2 id="idea-working">Is your idea working?</h2>
        <span className={`mono ${styles.tiChip}`}>{name}</span>
      </div>
      <p className={styles.tiHeadline}>{headline}</p>

      {"inTen" in v && (
        <>
          <ol className={styles.levels} aria-label="How sure Friday is">
            {levels.map((l) => (
              <li key={l.kind} data-on={l.kind === v.kind}>
                <strong>{l.label}</strong>
                <span className="mono">{l.scale}</span>
              </li>
            ))}
          </ol>
          <p className={styles.tiDim}>
            Chance Pitch {leader?.n} really gets {most} sign-ups: about <strong>{v.inTen} in 10</strong>.
            {v.kind === "clear" ? "" : " More views will tell."}
          </p>
        </>
      )}

      {idea.signups > 0 && (
        <p className={styles.tiDim}>
          {idea.signupsCapped ? `More than ${num(idea.signups)} people joined` : plural(idea.signups, "person joined", "people joined")} your list
          {idea.fromPage > 0 ? ` (${num(idea.fromPage)} from the page itself, not a video)` : ""} ·{" "}
          <a href="/settings#link-page">See list</a>
        </p>
      )}

      <ul className={styles.tiRows}>
        {ordered.map((p) => {
          const seen = p.views >= idea.minViews;
          return (
            <li key={p.id} className={styles.tiRow} data-lead={p.id === leader?.id}>
              <div className={styles.tiRowTop}>
                <span className={styles.tiName}>
                  Pitch {p.n} · {p.name}
                </span>
                {p.id === leader?.id && <span className={`mono ${styles.tiAhead}`}>AHEAD</span>}
              </div>
              {p.posted === 0 ? (
                <p className={styles.tiDim}>No video out yet.</p>
              ) : !p.youtube ? (
                <p className={styles.tiDim}>
                  Friday can&apos;t see TikTok views yet. {plural(p.taps, "tap", "taps")} · {plural(p.signups, "sign-up", "sign-ups")}
                </p>
              ) : !seen ? (
                <p className={styles.tiDim}>
                  Too early to tell: {plural(p.views, "person has", "people have")} seen it so far. {plural(p.taps, "tap", "taps")} ·{" "}
                  {plural(p.signups, "sign-up", "sign-ups")}
                </p>
              ) : (
                <dl className={styles.tiNums}>
                  <div>
                    <dt>views</dt>
                    <dd>{num(p.views)}</dd>
                  </div>
                  <div>
                    <dt>taps</dt>
                    <dd>{num(p.taps)}</dd>
                  </div>
                  <div>
                    <dt>sign-ups</dt>
                    <dd>{num(p.signups)}</dd>
                  </div>
                </dl>
              )}
            </li>
          );
        })}
      </ul>
      <p className={styles.tiFoot}>
        Friday compares pitches once each has been seen by {num(idea.minViews)} people on YouTube. The chance is simple maths on
        sign-ups per view, rounded down so it never says more than it knows.
      </p>
    </section>
  );
}
