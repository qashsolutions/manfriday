"use client";

import { useCallback, useEffect, useState } from "react";
import { noteError } from "@/lib/report-context";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import styles from "../app.module.css";
import { LanguageChip } from "@/components/app/LanguageChip";
import { BriefEditor, BriefLine } from "@/components/app/BriefEditor";
import { GoalCards } from "@/components/app/GoalCards";
import { IdeaFork, IdeaPitches, IdeaQuestions, IdeaWriting } from "@/components/app/IdeaStart";
import ideaStyles from "@/components/app/IdeaStart.module.css";
import { previewLine, stageIndex } from "@/lib/onboarding-copy";
import type { IdeaAnswers, IdeaMode } from "@/lib/idea";

// Each stage says what Friday is doing AND roughly how long it takes, so the
// wait never looks like a hang. Times are the observed p50 of a real batch.
const STAGES: { key: string; label: string; eta: string }[] = [
  { key: "analyzing", label: "Reading your site", eta: "about 20 seconds" },
  { key: "drafting", label: "Writing ten concepts", eta: "about a minute" },
  { key: "rendering", label: "Rendering previews", eta: "a few minutes" },
];

const STATUS_COPY: Record<string, string> = {
  pending: "Friday is picking this up…",
  claimed: "Friday is picking this up…",
  analyzing: "Friday is reading your site — the brief lands in about 20 seconds.",
  drafting: "Brief done. Friday is writing your first ten concepts, about a minute.",
};

// Idea start (no website yet): the first stage is the pitches already chosen.
const IDEA_FIRST_STAGE = { key: "analyzing", label: "Getting your pitches ready", eta: "a few seconds" };

type View = null | "url" | "fork" | "pitches" | { mode: IdeaMode; start?: IdeaAnswers };

export default function OnboardingPage() {
  const [url, setUrl] = useState("");
  // What the person chose to see; null = follow their latest request.
  const [view, setView] = useState<View>(null);
  const [wantIdea, setWantIdea] = useState(false);
  const goals = useQuery(api.goals.mine);
  const [error, setError] = useState<string | null>(null);
  const submit = useMutation(api.onboarding.submitUrl);
  const request = useQuery(api.onboarding.myLatestRequest);
  // Answered or skipped for THIS request: a new address asks again (skipping
  // the old product's cards must not hide the new product's).
  const [goalsClosedFor, setGoalsClosedFor] = useState<string | null>(null);
  const requestId = request?.id ?? null;
  const closeGoals = useCallback(() => setGoalsClosedFor(requestId), [requestId]);
  useEffect(() => noteError(error), [error]);
  useEffect(() => {
    if (request?.status === "failed") {
      const what = request.kind === "idea" ? "write the pitches" : request.idea ? "make the videos" : `read ${request.url}`;
      noteError(`Friday couldn't ${what}${request.error ? `: ${request.error}` : ""}`);
    }
  }, [request?.status, request?.url, request?.error]);
  const brand = useQuery(api.brands.myBrand);
  const setBrandLanguage = useMutation(api.brands.setLanguage);

  const busy = request && ["pending", "claimed", "analyzing", "drafting"].includes(request.status);
  const previews = request?.previews ?? { ready: 0, total: 0 };
  const stage = stageIndex(request?.status, previews);

  // The landing hero's URL rides through signup in localStorage (see RememberUrl),
  // and so does "No website yet? Test your idea" (?start=idea).
  useEffect(() => {
    try {
      const pending = localStorage.getItem("mf-pending-url");
      if (pending) {
        setUrl((u) => u || pending);
        localStorage.removeItem("mf-pending-url");
      }
      if (localStorage.getItem("mf-pending-start") === "idea") {
        setWantIdea(true);
        localStorage.removeItem("mf-pending-start");
      }
    } catch {}
    const start = new URLSearchParams(window.location.search).get("start");
    if (start === "idea") setWantIdea(true);
    // "Built it? Add your website" (Settings, idea brands): the URL form.
    if (start === "site") setView("url");
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await submit({ url });
      setWantIdea(false);
      setView(null);
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^.*Error: /, "") : "Something went wrong");
    }
  };

  // Plan step 1b: while Friday reads the site and drafts (dead time today),
  // ask what the founder wants. Shown until answered or skipped; a brand that
  // doesn't exist yet (still reading) counts as not answered.
  const ideaRequest = request?.kind === "idea";
  const ideaBrand = !!request?.idea;
  const askGoals =
    !ideaRequest &&
    !ideaBrand &&
    !goals?.idea &&
    goalsClosedFor !== requestId &&
    goals !== undefined &&
    (goals === null || !goals.answered) &&
    !!request &&
    request.status !== "failed" &&
    (busy || request.status === "done");
  // ── idea start (no website yet) ──
  const toQuestions = (mode: IdeaMode, start?: IdeaAnswers) => setView({ mode, start });
  if (view && typeof view === "object") {
    return (
      <div className={styles.wrap}>
        <IdeaQuestions
          key={view.mode}
          mode={view.mode}
          start={view.start}
          onBack={() => setView("fork")}
          onSent={() => {
            setWantIdea(false);
            setView(null);
          }}
        />
      </div>
    );
  }
  if (view === "pitches")
    return (
      <div className={styles.wrap}>
        <IdeaPitches onChangeAnswers={(m, a) => toQuestions(m, a)} onChosen={() => setView(null)} />
      </div>
    );
  if (view === "fork" || (view === null && wantIdea && !busy)) {
    return (
      <div className={styles.wrap}>
        <IdeaFork
          onPick={(mode) => toQuestions(mode)}
          onWebsite={() => {
            setWantIdea(false);
            setView("url");
          }}
        />
      </div>
    );
  }
  if (view === null && ideaRequest && request) {
    const mode = (request.ideaMode ?? "idea") as IdeaMode;
    if (busy)
      return (
        <div className={styles.wrap}>
          <IdeaWriting mode={mode} />
        </div>
      );
    if (request.status === "failed")
      return (
        <div className={styles.wrap}>
          <div className={ideaStyles.screen}>
            <h1 className={`display ${ideaStyles.title}`}>Friday couldn&apos;t write your pitches</h1>
            <p className={ideaStyles.lead}>{request.error ?? "Something went wrong on Friday's side."} Your answers are kept. Try again.</p>
            <div className={ideaStyles.nextBar}>
              <button type="button" className="btn btn--accent" onClick={() => toQuestions(mode)}>
                Back to my answers
              </button>
            </div>
          </div>
        </div>
      );
    if (request.status === "done" && request.idea && !request.idea.chosen)
      return (
        <div className={styles.wrap}>
          <IdeaPitches onChangeAnswers={(m, a) => toQuestions(m, a)} />
        </div>
      );
  }

  // Making the videos for an idea failed: say so, and one tap back to the
  // pitches tries again. (The site wording below would send them to a URL box
  // an idea doesn't have.)
  if (view === null && !ideaRequest && ideaBrand && request?.status === "failed")
    return (
      <div className={styles.wrap}>
        <div className={ideaStyles.screen}>
          <h1 className={`display ${ideaStyles.title}`}>Friday couldn&apos;t make your videos</h1>
          <p className={ideaStyles.lead}>
            {request.error ?? "Something went wrong on Friday's side."} Your pitches are kept. Try again.
          </p>
          <div className={ideaStyles.nextBar}>
            <button type="button" className="btn btn--accent" onClick={() => setView("pitches")}>
              Back to my pitches
            </button>
          </div>
        </div>
      </div>
    );

  if (askGoals) {
    const step = Math.min(stage + 1, 3);
    const fraction = Math.min(1, (stage + (stage === 2 && previews.total ? previews.ready / previews.total : 0.5)) / 3);
    return (
      <div className={`${styles.wrap} ${styles.wrapRoomy}`} style={{ maxWidth: 1080 }}>
        <GoalCards
          progress={{
            label:
              request!.status === "done"
                ? previewLine(previews.ready, previews.total)
                : `${STAGES[Math.min(stage, 2)].label} · ${STAGES[Math.min(stage, 2)].eta}`,
            step,
            of: 3,
            fraction,
          }}
          productUrl={request!.url}
          onDone={closeGoals}
        />
      </div>
    );
  }

  return (
    <div className={`${styles.wrap} ${styles.wrapRoomy}`}>
      <p className="eyebrow">Friday&apos;s first day</p>
      {ideaBrand && view === null ? (
        <>
          <h1 className={`display ${styles.title}`}>Making videos for your pitches</h1>
          <p className={styles.sub}>
            Ten videos to choose from, shared across your pitches. Each one says it is an idea and asks people to join
            the list.
          </p>
        </>
      ) : (
        <>
          <h1 className={`display ${styles.title}`}>Where does your product live?</h1>
          <p className={styles.sub}>
            Friday reads your site to learn the product, audience, voice, and language — then
            drafts your first ten videos. Everything Friday makes starts from this.
          </p>
        </>
      )}

      {!busy && (!ideaBrand || view === "url") && (
        <form className={styles.urlRow} onSubmit={onSubmit}>
          <input
            className={styles.urlInput}
            placeholder="yourproduct.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-label="Your product's URL"
          />
          <button type="submit" className="btn btn--accent">
            Analyze →
          </button>
        </form>
      )}
      {!busy && (!ideaBrand || view === "url") && (
        <p className={ideaStyles.aside}>
          No website yet?{" "}
          <button type="button" className={ideaStyles.textBtn} onClick={() => setView("fork")}>
            Test your idea →
          </button>
        </p>
      )}
      {error && <p className={styles.error}>{error}</p>}

      {(busy || request?.status === "done") && (
        <div className={styles.progress}>
          <p className={styles.statusLine}>
            <span className={stage === 3 ? styles.liveDot : styles.pulse} />
            {request?.status === "done"
              ? previewLine(previews.ready, previews.total)
              : (STATUS_COPY[request!.status] ?? request!.status)}
          </p>
          <ol className={styles.stageList}>
            {(ideaBrand ? [IDEA_FIRST_STAGE, ...STAGES.slice(1)] : STAGES).map((s, i) => (
              <li key={s.key} className={styles.stage} data-state={i < stage ? "done" : i === stage ? "active" : "todo"}>
                <span className={styles.stageDot} />
                <span className={styles.stageLabel}>{s.label}</span>
                <span className={`mono ${styles.stageEta}`}>
                  {i < stage ? "DONE" : i === stage ? s.eta.toUpperCase() : ""}
                </span>
              </li>
            ))}
          </ol>
          {stage < 3 && (
            <p className={styles.stageNote}>
              You can leave this page — Friday keeps working and everything waits for you in Picks.
            </p>
          )}
        </div>
      )}

      {request?.status === "failed" && !ideaBrand && (
        <p className={styles.error}>
          Friday hit a wall reading that site{request.error ? ` (${request.error})` : ""} — try
          another URL.
        </p>
      )}

      {request?.brand && !ideaBrand && (
        <div className={styles.briefCard}>
          {/* Friday's take: correctable once the first batch is drafted. */}
          <BriefEditor
            canEdit={request.status === "done"}
            extra={
              brand && (
                <BriefLine label="Speaks">
                  <LanguageChip
                    language={brand.language}
                    languageStyle={brand.languageStyle}
                    inferred
                    onChange={(next) => setBrandLanguage({ brandId: brand.id, ...next })}
                  />
                </BriefLine>
              )
            }
          />
        </div>
      )}

      {request?.status === "done" && (
        <Link href="/picks" className="btn btn--accent">
          {previews.ready > 0 ? `Open Picks (${previews.ready} ready) →` : "Open Picks →"}
        </Link>
      )}
    </div>
  );
}
