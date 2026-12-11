"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { spaceName } from "@/lib/pick-why";
import { shortUrl } from "@/lib/goals";
import styles from "./BriefEditor.module.css";

const EDIT_BRIEF_EVENT = "manfriday:edit-brief";

/** Open the product brief editor on this page; `facts` puts the cursor there. */
export function openBriefEditor(focus?: "facts") {
  window.dispatchEvent(new CustomEvent(EDIT_BRIEF_EVENT, { detail: { focus } }));
}

const toLines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const FIRST_AUDIENCE = 2;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message.replace(/^.*(Uncaught Error|ConvexError): /, "").split("\n")[0] : "Couldn't save";
}

/** A labelled row lined up with the card's own rows (e.g. "Speaks"). */
export function BriefLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.line}>
      <span className={styles.lineLabel}>{label}</span>
      <div className={styles.tags}>{children}</div>
    </div>
  );
}

/** Friday's take on the product. One job: let the founder see in five seconds
 *  that Friday understood it, because every video is written from this, and
 *  the facts are the only claims a video may make. Picture, name, one
 *  sentence, who it's for; the facts fold to a count (each removable); one
 *  action, "Fix it", opens the full editor (where the trend space lives too). */
export function BriefEditor({
  canEdit = true,
  badge,
  extra,
}: {
  /** Editing waits until the first batch is drafted (onboarding). */
  canEdit?: boolean;
  /** A small tag beside the heading, e.g. "NOW" in Settings. */
  badge?: string;
  /** A row under the audience, e.g. the language chip on day one. */
  extra?: ReactNode;
  compact?: boolean;
}) {
  const brief = useQuery(api.brands.myBrief);
  const niches = useQuery(api.brands.libraryNiches);
  const update = useMutation(api.brands.updateBrief);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: "", oneLiner: "", audience: "", tone: "", facts: "", trendNiche: null as string | null });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [allAudience, setAllAudience] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const factsField = useRef<HTMLTextAreaElement>(null);
  const [focusFacts, setFocusFacts] = useState(false);

  // Another part of the page can open this editor (openBriefEditor), e.g.
  // "Add facts" in Settings › What you want, with the cursor in the facts box.
  useEffect(() => {
    if (!brief || !canEdit) return;
    const onEdit = (e: Event) => {
      setDraft({
        name: brief.name,
        oneLiner: brief.oneLiner,
        audience: brief.audience.join("\n"),
        tone: brief.tone.join(", "),
        facts: brief.facts.join("\n"),
        trendNiche: brief.trendNiche,
      });
      setError(null);
      setEditing(true);
      setFocusFacts((e as CustomEvent<{ focus?: string }>).detail?.focus === "facts");
    };
    window.addEventListener(EDIT_BRIEF_EVENT, onEdit);
    return () => window.removeEventListener(EDIT_BRIEF_EVENT, onEdit);
  }, [brief, canEdit]);
  useEffect(() => {
    if (!editing || !focusFacts || !factsField.current) return;
    factsField.current.scrollIntoView({ behavior: "smooth", block: "center" });
    factsField.current.focus({ preventScroll: true });
    setFocusFacts(false);
  }, [editing, focusFacts]);

  if (!brief) return null;

  const startEdit = () => window.dispatchEvent(new CustomEvent(EDIT_BRIEF_EVENT));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await update({
        brandId: brief.id,
        name: draft.name,
        oneLiner: draft.oneLiner,
        audience: toLines(draft.audience),
        tone: draft.tone.split(",").map((x) => x.trim()).filter(Boolean),
        facts: toLines(draft.facts),
        trendNiche: draft.trendNiche,
      });
      setEditing(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  /** Take one fact out: videos stop quoting it from the next pick. */
  const removeFact = async (fact: string) => {
    setError(null);
    try {
      await update({
        brandId: brief.id,
        name: brief.name,
        oneLiner: brief.oneLiner,
        audience: brief.audience,
        tone: brief.tone,
        facts: brief.facts.filter((f) => f !== fact),
        trendNiche: brief.trendNiche,
      });
    } catch (err) {
      setError(errorText(err));
    }
  };

  if (!editing) {
    const audience = allAudience ? brief.audience : brief.audience.slice(0, FIRST_AUDIENCE);
    const moreAudience = brief.audience.length - FIRST_AUDIENCE;
    const nFacts = brief.facts.length;
    return (
      <div className={styles.card}>
        <div className={styles.eyebrowRow}>
          <span className={styles.eyebrow}>FRIDAY&apos;S TAKE ON YOUR PRODUCT</span>
          {badge && <span className={styles.badge}>{badge}</span>}
        </div>

        <div className={styles.who}>
          <div className={styles.thumb} aria-hidden>
            {brief.thumbUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brief.thumbUrl} alt="" />
            ) : (
              <span className={styles.initial}>{brief.name.charAt(0)}</span>
            )}
          </div>
          <div className={styles.whoText}>
            <p className={styles.name}>{brief.name}</p>
            <a className={styles.url} href={brief.url} target="_blank" rel="noreferrer">
              {shortUrl(brief.url)} <span aria-hidden>↗</span>
            </a>
            <p className={styles.oneLiner}>{brief.oneLiner}</p>
          </div>
        </div>

        {brief.audience.length > 0 && (
          <div className={styles.line}>
            <span className={styles.lineLabel}>For</span>
            <div className={styles.tags}>
              {audience.map((a) => (
                <span key={a} className={styles.tag}>
                  {a}
                </span>
              ))}
              {moreAudience > 0 && (
                <button type="button" className={styles.tagMore} onClick={() => setAllAudience((x) => !x)} aria-expanded={allAudience}>
                  {allAudience ? "Fewer" : `+${moreAudience} more`}
                </button>
              )}
            </div>
          </div>
        )}

        {extra}

        <div className={styles.facts}>
          <button
            type="button"
            className={styles.factsHead}
            onClick={() => (nFacts > 0 ? setFactsOpen((o) => !o) : canEdit && startEdit())}
            aria-expanded={nFacts > 0 ? factsOpen : undefined}
          >
            <span className={styles.factsIcon} aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" />
                <path d="M9 12l2 2 4-4" />
              </svg>
            </span>
            <span className={styles.factsText}>
              {nFacts > 0 ? (
                <>
                  <strong>
                    {nFacts} {nFacts === 1 ? "fact" : "facts"}
                  </strong>{" "}
                  your videos may quote
                </>
              ) : (
                <>
                  <strong>No facts yet.</strong> Your videos won&apos;t quote any numbers.
                </>
              )}
            </span>
            <span className={styles.factsAction}>{nFacts > 0 ? (factsOpen ? "Hide" : "See them") : canEdit ? "Add some" : ""}</span>
          </button>
          {factsOpen && nFacts > 0 && (
            <ul className={styles.factList}>
              {brief.facts.map((f) => (
                <li key={f} className={styles.fact}>
                  <span>{f}</span>
                  {canEdit && (
                    <button type="button" className={styles.factX} onClick={() => void removeFact(f)} aria-label={`Remove: ${f}`} title="Remove">
                      ✕
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && <p className={styles.error}>{error}</p>}

        {canEdit && (
          <div className={styles.fixRow}>
            <span className={styles.fixQ}>Anything wrong?</span>
            <button type="button" className={styles.ghost} onClick={startEdit}>
              Fix it
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={styles.form}>
      <label className={styles.field}>
        <span>Product name</span>
        <input className={styles.input} value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </label>
      <label className={styles.field}>
        <span>What it does, in one plain sentence</span>
        <textarea className={styles.input} rows={2} maxLength={200} value={draft.oneLiner} onChange={(e) => setDraft({ ...draft, oneLiner: e.target.value })} />
      </label>
      <label className={styles.field}>
        <span>Who it&apos;s for — one group per line</span>
        <textarea className={styles.input} rows={3} value={draft.audience} onChange={(e) => setDraft({ ...draft, audience: e.target.value })} />
      </label>
      <label className={styles.field}>
        <span>Tone — a few words, commas between</span>
        <input className={styles.input} value={draft.tone} onChange={(e) => setDraft({ ...draft, tone: e.target.value })} />
      </label>
      <label className={styles.field}>
        <span>Facts Friday may use — one per line. Only true ones: these are the only numbers that will appear in your videos.</span>
        <textarea
          ref={factsField}
          className={styles.input}
          rows={4}
          placeholder={"Used by 40 schools in Telangana\nFee reminders go out on WhatsApp"}
          value={draft.facts}
          onChange={(e) => setDraft({ ...draft, facts: e.target.value })}
        />
      </label>
      <div className={styles.field}>
        <span>Trends from — the space closest to your buyers</span>
        <div className={styles.chips} role="radiogroup" aria-label="Trends from">
          {(niches ?? []).map((n) => (
            <button
              key={n.slug}
              type="button"
              role="radio"
              aria-checked={draft.trendNiche === n.slug}
              className={styles.chip}
              onClick={() => setDraft({ ...draft, trendNiche: n.slug })}
            >
              {spaceName(n.slug)} <span className={styles.dim}>{n.count}</span>
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={draft.trendNiche === "none" || draft.trendNiche === null}
            className={styles.chip}
            onClick={() => setDraft({ ...draft, trendNiche: "none" })}
          >
            None of these
          </button>
        </div>
      </div>
      {error && <p className={styles.error}>{error}</p>}
      <p className={styles.dim}>New picks use the brief as soon as you save. Videos already made keep their words.</p>
      <div className={styles.row}>
        <button type="button" className={styles.ghost} onClick={() => setEditing(false)}>
          Cancel
        </button>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Save the brief"}
        </button>
      </div>
    </div>
  );
}
