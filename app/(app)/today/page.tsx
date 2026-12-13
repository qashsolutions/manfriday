"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useUser } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { noteError } from "@/lib/report-context";
import { LAUNCH_ROLE_LABEL, daysBetween, goalSpec, shortDay, type GoalKey } from "@/lib/goals";
import { languageMeta } from "@/lib/languages";
import { compact } from "@/lib/pick-why";
import { IdeaToday } from "@/components/app/IdeaStart";
import app from "../app.module.css";
import styles from "@/components/app/Goals.module.css";

const FORMAT_WORDS: Record<string, string> = { slideshow: "Slideshow", hook_video: "Product demo", avatar: "Presenter video" };

function clock(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(ms));
}

function longDay(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^[\s\S]*ConvexError: /, "").replace(/^[\s\S]*Error: /, "").replace(/\n[\s\S]*$/, "") || "Something went wrong.";
}

/** Home = Today (design/HomeToday + HomeTodayPhone; plan Phase 7 step 1b). */
export default function TodayPage() {
  const data = useQuery(api.today.myToday);
  const router = useRouter();
  const { user } = useUser();
  const approve = useMutation(api.publishing.approvePost);
  const markPosted = useMutation(api.publishing.markTiktokPosted);
  const submit = useMutation(api.onboarding.submitUrl);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  useEffect(() => noteError(error), [error]);

  // No product yet: Friday's first day comes first. So does "Test your idea"
  // chosen on the home page by someone already signed in.
  useEffect(() => {
    let ideaStart = false;
    try {
      ideaStart = localStorage.getItem("mf-pending-start") === "idea";
    } catch {}
    if ((data && data.brand === null) || ideaStart) router.replace("/onboarding");
  }, [data, router]);

  if (data === undefined || data === null || data.brand === null) {
    return (
      <div className={app.wrap}>
        <p className={app.statusLine}>
          <span className={app.pulse} /> Loading your day…
        </p>
      </div>
    );
  }

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    }
  };
  const draftMore = async () => {
    setDrafting(true);
    await run(() => submit({ url: data.brand.url }));
    setDrafting(false);
  };

  const t = data.today;
  const tz = data.timezone;
  const tiktok = t?.publications.find((p) => p.platform === "tiktok");
  const youtube = t?.publications.find((p) => p.platform === "youtube");
  const tiktokWaiting = !!tiktok && tiktok.status === "draft_fallback" && !tiktok.posted;
  const y = data.yesterday;
  const secured = !!user && (user.twoFactorEnabled || (user.passkeys?.length ?? 0) > 0);
  const setUp = secured && (data.ready.tiktok || data.ready.youtube);

  const toDo =
    !t ? "Nothing to post today."
    : tiktokWaiting ? "One video to post."
    : !t.approved ? "One video waiting for your OK."
    : t.publications.some((p) => p.status === "queued") ? `One video going out at ${clock(t.publishAt, tz)}.`
    : "Today’s video is out.";
  const yesterdayLine =
    y.lead === "views"
      ? y.youtubeViews > 0 ? ` ${compact(y.youtubeViews)} YouTube views so far.` : ""
      : y.visits > 0 ? ` ${y.visits} ${y.visits === 1 ? "visit" : "visits"} yesterday.` : "";

  const copy = async () => {
    if (!t?.tiktokCaption) return;
    try {
      await navigator.clipboard.writeText(t.tiktokCaption);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn’t copy. Select the caption and copy it by hand.");
    }
  };

  const tuned = (data.goals as GoalKey[]).map((g) =>
    g === "launch" && data.launchDay ? `Launch ${shortDay(data.launchDay).replace(/^\w+ /, "")}` : goalSpec(g).short,
  );
  const delta = y.visits - y.visitsBefore;
  const launch = data.launch;
  const daysToLaunch = launch?.day ? daysBetween(data.todayKey, launch.day) : null;

  return (
    <div className={app.wrap} style={{ maxWidth: 1040 }}>
      <div className={styles.today}>
        <header className={styles.todayHead}>
          <p className={styles.date}>{longDay(data.todayKey)}</p>
          <h1 className={styles.summary}>
            {toDo}
            {yesterdayLine}
          </h1>
          <div className={styles.tuned}>
            {data.idea ? (
              <>
                <span>Testing your idea</span>
                <strong style={{ color: "var(--ink)", fontWeight: 600 }}>
                  {data.idea.pitches.length} {data.idea.pitches.length === 1 ? "pitch" : "pitches"}
                </strong>
                {data.idea.handle && (
                  <a href={`/p/${data.idea.handle}`} target="_blank" rel="noopener noreferrer">
                    See your idea page
                  </a>
                )}
              </>
            ) : tuned.length > 0 ? (
              <>
                <span>Tuned for</span>
                <strong style={{ color: "var(--ink)", fontWeight: 600 }}>{tuned.join(" · ")}</strong>
                <Link href="/settings#what-you-want">Change</Link>
              </>
            ) : (
              <Link href="/settings#what-you-want">Tell Friday what you want: first users, a launch, other markets →</Link>
            )}
          </div>
        </header>

        {error && <p className={styles.error}>{error}</p>}

        <div className={styles.grid}>
          <div className={styles.col}>
            {t ? (
              <section className={styles.block} aria-label="Today's post">
                <div className={styles.postRow}>
                  {t.videoUrl ? (
                    <video className={styles.video} src={t.videoUrl} poster={t.thumbUrl ?? undefined} controls playsInline preload="metadata" />
                  ) : (
                    <div className={styles.video} />
                  )}
                  <div className={styles.readyBody}>
                    <p className={styles.postHook}>{t.hook}</p>
                    <p className={styles.postMeta}>
                      {t.format ? FORMAT_WORDS[t.format] : "Video"}
                      {t.ending ? ` · ends on “${t.ending}”` : ""}
                      {t.language !== "en" ? ` · ${languageMeta(t.language).native}` : ""}
                    </p>
                    {tiktok && (
                      <div className={styles.status}>
                        <span className={styles.statusDot} data-live={tiktok.posted || tiktok.status === "live"} />
                        {tiktok.status === "draft_fallback"
                          ? tiktok.posted ? "TikTok · posted" : `TikTok · in your inbox since ${clock(tiktok.publishAt, tz)} · waiting for you`
                          : tiktok.status === "failed" ? "TikTok · didn’t go out (see Calendar)"
                          : `TikTok · ${tiktok.status === "live" ? "live" : `draft lands at ${clock(tiktok.publishAt, tz)}`}`}
                      </div>
                    )}
                    {youtube && (
                      <div className={styles.status}>
                        <span className={styles.statusDot} data-live={youtube.status === "live"} />
                        {youtube.status === "live"
                          ? `YouTube · live since ${clock(youtube.publishAt, tz)}, ${t.youtubeVisibility}${t.clicks ? ` · ${t.clicks} ${t.clicks === 1 ? "visit" : "visits"} so far` : ""}`
                          : youtube.status === "failed" ? "YouTube · didn’t go out (see Calendar)"
                          : `YouTube · posts at ${clock(youtube.publishAt, tz)}, ${t.youtubeVisibility}`}
                      </div>
                    )}
                  </div>
                </div>

                {!t.approved && (
                  <div className={styles.step}>
                    <p className={styles.dim}>Waiting for your approval. Nothing goes out before that.</p>
                    <div className={styles.btns}>
                      <button type="button" className="btn btn--accent" onClick={() => void run(() => approve({ postId: t.postId as Id<"posts"> }))}>
                        Approve
                      </button>
                      <Link href="/calendar" className="btn btn--ghost">
                        Change in Calendar
                      </Link>
                    </div>
                  </div>
                )}

                {tiktokWaiting && tiktok && (
                  <ol className={styles.steps}>
                    <li className={styles.step}>
                      <span className={styles.stepLabel}>1 · Copy the caption</span>
                      {t.tiktokCaption && <p className={styles.caption}>{t.tiktokCaption}</p>}
                      <div className={styles.btns}>
                        <button type="button" className="btn btn--ghost" onClick={() => void copy()}>
                          {copied ? "Copied ✓" : "Copy caption"}
                        </button>
                      </div>
                    </li>
                    <li className={styles.step}>
                      <span className={styles.stepLabel}>2 · In TikTok: Inbox → the draft → paste → Post</span>
                      <div className={styles.btns}>
                        <a className="btn btn--ghost" href="https://www.tiktok.com/" target="_blank" rel="noopener noreferrer">
                          Open TikTok
                        </a>
                      </div>
                    </li>
                    <li className={styles.step}>
                      <span className={styles.stepLabel}>3 · I posted it</span>
                      <div className={styles.btns}>
                        <button
                          type="button"
                          className="btn btn--accent"
                          onClick={() => void run(() => markPosted({ publicationId: tiktok.id as Id<"publications">, posted: true }))}
                        >
                          I posted it
                        </button>
                      </div>
                      <p className={styles.dim}>TikTok doesn&apos;t tell us when you post. This tap is how Friday knows.</p>
                    </li>
                  </ol>
                )}
              </section>
            ) : (
              <section className={styles.block}>
                <p className={styles.blockTitle}>Today</p>
                <p className={styles.dim}>Nothing booked for today. Keep a pick and Friday books it at your time.</p>
                <div className={styles.btns}>
                  <Link href="/picks" className="btn btn--accent">
                    Open Picks
                  </Link>
                  <Link href="/calendar" className="btn btn--ghost">
                    Calendar
                  </Link>
                </div>
              </section>
            )}
            {data.needsYou > 0 && (
              <Link href="/calendar" className={styles.dim}>
                {data.needsYou} more {data.needsYou === 1 ? "post needs" : "posts need"} you in the Calendar →
              </Link>
            )}

            {!setUp && (
              <section className={styles.block}>
                <p className={styles.blockTitle}>Get ready to post</p>
                <p className={styles.dim}>
                  {secured ? "Connect TikTok or YouTube so Friday can post what you keep." : "Add a passkey or 2FA, then connect TikTok or YouTube. About two minutes."}
                </p>
                <div className={styles.btns}>
                  <Link href="/ready" className="btn btn--accent">
                    Get ready →
                  </Link>
                </div>
              </section>
            )}

            <section className={styles.block} aria-label="New picks">
              <p className={styles.blockTitle}>Picks</p>
              {data.picks.count > 0 ? (
                <>
                  <p className={styles.postHook}>
                    {data.picks.count} new {data.picks.count === 1 ? "pick" : "picks"} for {data.brand.name}
                  </p>
                  {(data.picks.busy || drafting) && (
                    <p className={app.statusLine}>
                      <span className={app.pulse} /> Friday is drafting ten more…
                    </p>
                  )}
                  <p className={styles.dim}>
                    {data.picks.forGoals > 0 ? `${data.picks.forGoals} for your goals. ` : ""}
                    {data.picks.otherLanguages.length > 0
                      ? `Some arrive in ${data.picks.otherLanguages.map((l) => languageMeta(l).native).join(" and ")}.`
                      : ""}
                  </p>
                  <div className={styles.btns}>
                    <Link href="/picks" className="btn btn--accent">
                      Open Picks →
                    </Link>
                  </div>
                </>
              ) : data.picks.busy || data.picks.drafting > 0 ? (
                <p className={app.statusLine}>
                  <span className={app.pulse} /> Friday is drafting new picks…
                </p>
              ) : (
                <>
                  <p className={styles.dim}>
                    You&apos;ve seen everything. Friday drafts ten more{data.goals.length ? " for your goals" : ""}; previews are free.
                  </p>
                  <div className={styles.btns}>
                    <button type="button" className="btn btn--accent" disabled={drafting} onClick={() => void draftMore()}>
                      Draft ten more
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>

          <div className={styles.col}>
            {data.idea && <IdeaToday idea={data.idea} name={data.brand.name} />}
            <section className={styles.block} aria-label="Yesterday">
              <p className={styles.blockTitle}>Yesterday{data.goals.length ? ` · ${goalSpec(data.goals[0] as GoalKey).short}` : ""}</p>
              {y.lead === "views" ? (
                <>
                  <div className={styles.numLine}>
                    <p className={styles.bigNum}>{compact(y.youtubeViews)}</p>
                    <span className={styles.dim}>YouTube views so far</span>
                  </div>
                  <p className={styles.dim}>
                    {y.visits} {y.visits === 1 ? "visit" : "visits"} to {y.landing} yesterday.
                  </p>
                </>
              ) : (
                <>
                  <div className={styles.numLine}>
                    <p className={styles.bigNum}>{y.visits}</p>
                    <span className={styles.dim}>
                      {y.visits === 1 ? "visit" : "visits"} to {y.landing}
                    </span>
                    {delta !== 0 && (
                      <span className={styles.delta} data-down={delta < 0}>
                        {delta > 0 ? `↑ ${delta}` : `↓ ${-delta}`} on the day before
                      </span>
                    )}
                  </div>
                </>
              )}
              {y.perVideo.length > 0 && (
                <ul className={styles.videoList}>
                  {y.perVideo.map((v, i) => (
                    <li key={i} className={styles.videoItem}>
                      <span>
                        {v.hook}
                        {v.language !== "en" ? ` · ${languageMeta(v.language).native}` : ""}
                      </span>
                      <span>{v.clicks}</span>
                    </li>
                  ))}
                </ul>
              )}
              {y.emailsOn && (
                <p className={styles.dim}>
                  {y.signups} joined your email list · <Link href="/settings#link-page">See list</Link>
                </p>
              )}
              {y.lead !== "views" && y.youtubeViews > 0 && (
                <p className={styles.dim}>YouTube views: {compact(y.youtubeViews)}. Views come last; visits are what you asked for.</p>
              )}
              {y.visits === 0 && y.perVideo.length === 0 && (
                <p className={styles.dim}>No visits yet. They show here the day after your videos go out.</p>
              )}
            </section>

            {launch && (
              <section className={styles.block} aria-label="Launch">
                <p className={styles.blockTitle}>
                  {launch.day === null
                    ? "Launch"
                    : daysToLaunch! > 1 ? `Launch in ${daysToLaunch} days · ${shortDay(launch.day)}`
                    : daysToLaunch === 1 ? `Launch tomorrow · ${shortDay(launch.day)}`
                    : daysToLaunch === 0 ? "Launch day"
                    : `Launched ${shortDay(launch.day)}`}
                </p>
                {launch.day === null ? (
                  <p className={styles.dim}>
                    {launch.when === "out" ? "Already out: Friday leads with demos while it’s new." : "Pick a date and Friday plans a teaser, the reveal and a demo around it."}{" "}
                    <Link href="/settings#what-you-want">Set the date</Link>
                  </p>
                ) : (
                  launch.rows.map((r) => (
                    <div key={r.role} className={styles.runRow}>
                      <div>
                        <div className={styles.runRole}>
                          {LAUNCH_ROLE_LABEL[r.role]} · {shortDay(r.day)}
                        </div>
                        <div className={styles.runSub}>
                          {r.hook ? `“${r.hook}”`
                            : r.state === "choose" ? `${r.drafts} ${r.drafts === 1 ? "draft" : "drafts"} to choose from`
                            : r.state === "rendering" ? "Kept. Friday is rendering it."
                            : r.state === "drafting" ? "Friday is drafting it."
                            : r.state === "missed" ? "Its day has passed."
                            : "Not drafted yet."}
                        </div>
                      </div>
                      {r.state === "approve" && r.postId ? (
                        <button type="button" className="btn btn--accent" onClick={() => void run(() => approve({ postId: r.postId as Id<"posts"> }))}>
                          Approve
                        </button>
                      ) : r.state === "choose" ? (
                        <Link href="/picks" className="btn btn--ghost">
                          Choose →
                        </Link>
                      ) : r.state === "none" ? (
                        <button type="button" className="btn btn--ghost" disabled={drafting || data.picks.busy} onClick={() => void draftMore()}>
                          Draft it
                        </button>
                      ) : (
                        <span className={styles.tag} data-tone={r.state === "posted" ? "mint" : r.state === "scheduled" ? "amber" : undefined}>
                          {r.state === "posted" ? "POSTED" : r.state === "scheduled" ? "APPROVED" : r.state === "missed" ? "PASSED" : "IN PROGRESS"}
                        </span>
                      )}
                    </div>
                  ))
                )}
                {launch.day !== null && <p className={styles.dim}>Each post waits for its own Approve. Nothing goes out before that.</p>}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
