"use client";

import { useEffect, useState } from "react";
import { noteError } from "@/lib/report-context";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import styles from "../app.module.css";
import { TIKTOK_INBOX_NOTE, destination, statusLabel } from "@/lib/queue-copy";
import { YOUTUBE_VISIBILITIES, type YoutubeVisibility } from "@/lib/link-page";

const STATUS_COLOR: Record<string, string> = {
  queued: "var(--amber)",
  publishing: "var(--amber)",
  live: "var(--mint)",
  draft_fallback: "var(--mint)",
  failed: "var(--accent)",
};

/** Turn an adapter error code into one plain sentence the user can act on. */
function friendlyError(platform: string, error: string | null): string | null {
  if (!error) return null;
  const name = platform === "youtube" ? "YouTube" : "TikTok";
  if (error.startsWith("AUTH_EXPIRED")) return `${name} access expired before this post went out — reconnect in Settings, then schedule it again.`;
  if (/quota/i.test(error)) return `${name} upload limit reached for today — Friday will not retry on its own; schedule it again tomorrow.`;
  if (/too large|413|duration/i.test(error)) return `${name} rejected the video file — try a shorter concept.`;
  return `${name} didn't accept this post — Friday will not retry on its own; schedule it again or contact support.`;
}

/** Date → the value a datetime-local input wants. */
function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fridaySuggests(minutes = 17 * 60 + 30): string {
  // Friday suggests the founder's posting time (17:30 unless they chose one),
  // tomorrow if it has already passed today.
  const d = new Date();
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The caption Friday wrote, ready to paste into the TikTok draft. */
function CaptionHandoff({ caption, compact, onPosted }: { caption: string | null; compact: boolean; onPosted: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!caption) return;
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  // TikTok doesn't tell us when the draft is posted, so the founder does: only
  // then does the video show on their link page.
  const posted = (
    <button type="button" className={styles.postedBtn} onClick={onPosted}>
      Posted it
    </button>
  );
  const button = caption ? (
    <button type="button" className={styles.copyBtn} onClick={() => void copy()}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="9" width="12" height="12" rx="2" />
        <path d="M5 15V5a2 2 0 0 1 2-2h10" />
      </svg>
      {copied ? "Copied ✓" : compact ? "Copy TikTok caption" : "Copy caption"}
    </button>
  ) : null;
  if (compact || !caption)
    return (
      <div className={styles.handoffBtns}>
        {button}
        {posted}
      </div>
    );
  return (
    <div className={styles.captionBox}>
      <div>
        <p className={styles.captionHint}>Paste this when you post the draft in TikTok. TikTok doesn&apos;t let apps send a caption with a draft.</p>
        <p className={styles.captionText}>{caption}</p>
      </div>
      <div className={styles.handoffBtns}>
        {button}
        {posted}
      </div>
    </div>
  );
}

export default function CalendarPage() {
  const queue = useQuery(api.publishing.myQueue);
  const rendered = useQuery(api.feed.myRendered);
  const accounts = useQuery(api.oauth.myAccounts);
  const schedule = useMutation(api.publishing.schedulePost);
  const discard = useMutation(api.feed.discard);
  const approvePost = useMutation(api.publishing.approvePost);
  const markPosted = useMutation(api.publishing.markTiktokPosted);
  const setVisibility = useMutation(api.publishing.setPostVisibility);
  const linkPage = useQuery(api.linkPage.mine);
  const [now] = useState(() => Date.now());
  const [confirmDiscard, setConfirmDiscard] = useState<string | null>(null);
  const [when, setWhen] = useState(fridaySuggests());
  // Once the founder's posting time is known, suggest that instead (untouched input only).
  const me = useQuery(api.users.current);
  const [whenTouched, setWhenTouched] = useState(false);
  useEffect(() => {
    if (me && !whenTouched) setWhen(fridaySuggests(me.postMinutes));
  }, [me, whenTouched]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => noteError(error), [error]);
  // Compliance rule 7: the YouTube upload limit is shared by everyone until the
  // quota audit clears, so the Calendar checks for room BEFORE the user schedules.
  const slot = useQuery(api.publishing.youtubeSlot, { publishAt: new Date(when).getTime() });

  const tiktokConnected = accounts?.some((a) => a.platform === "tiktok" && a.status === "connected");
  const youtubeConnected = accounts?.some((a) => a.platform === "youtube" && a.status === "connected");
  const anyConnected = !!(tiktokConnected || youtubeConnected);
  // A platform whose access stopped working — the user needs to know posting is paused there.
  const expired = (accounts ?? []).filter((a) => a.status === "expired").map((a) => (a.platform === "youtube" ? "YouTube" : "TikTok"));
  // feed.myRendered already excludes concepts that have a post (they live in the queue below).
  const unscheduled = rendered ?? [];

  const onSchedule = async (conceptId: (typeof unscheduled)[number]["id"]) => {
    setError(null);
    try {
      await schedule({ conceptId, publishAt: new Date(when).getTime() });
    } catch (err) {
      const raw = err instanceof Error ? err.message.replace(/^.*Error: /, "") : "Couldn't schedule";
      if (raw.startsWith("QUOTA_FULL|")) {
        const [, next] = raw.split("|");
        if (next) {
          const at = new Date(Number(next));
          setError(
            `YouTube's upload limit for that day is already taken. The next open slot is ${at.toLocaleString()} — pick it above and schedule again.`,
          );
          setWhen(toLocalInput(at));
        } else {
          setError("YouTube's upload limit is taken for the next two weeks. Try a TikTok-only concept, or schedule this later.");
        }
        return;
      }
      setError(raw);
    }
  };

  return (
    <div className={styles.wrap}>
      <p className="eyebrow">Friday&apos;s queue</p>
      <h1 className={`display ${styles.title}`}>Calendar</h1>
      {linkPage?.handle ? (
        <p className={styles.linkPill}>
          <span className={styles.liveDot} aria-hidden="true" />
          <span>
            Link page live ·{" "}
            <a href={`/p/${linkPage.handle}`} target="_blank" rel="noopener noreferrer">
              manfriday.app/p/{linkPage.handle}
            </a>
          </span>
        </p>
      ) : linkPage ? (
        <p className={styles.linkPill}>
          Viewers can&apos;t tap links in captions. <Link href="/settings#s-linkpage">Set up your link page →</Link>
        </p>
      ) : null}

      {accounts !== undefined && !anyConnected && (
        <p className={styles.sub}>
          Friday can&apos;t post anywhere yet —{" "}
          <Link href="/settings">connect TikTok or YouTube in Settings</Link> first.
        </p>
      )}
      {expired.length > 0 && (
        <p className={styles.error}>
          {expired.join(" and ")} access expired, so posting there is paused.{" "}
          <Link href="/settings">Reconnect in Settings</Link> to keep posting.
        </p>
      )}

      {error && <p className={styles.error}>{error}</p>}

      {unscheduled.length > 0 && anyConnected && (
        <>
          <span className={styles.sectionTitle}>READY TO SCHEDULE</span>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
            <label className="mono" style={{ fontSize: 11.5, color: "var(--faint)" }}>
              FRIDAY SUGGESTS
              <input
                type="datetime-local"
                value={when}
                onChange={(e) => (setWhenTouched(true), setWhen(e.target.value))}
                style={{
                  display: "block",
                  marginTop: 6,
                  background: "var(--panel)",
                  color: "var(--ink)",
                  border: "1px solid var(--edge-2)",
                  borderRadius: 10,
                  padding: "10px 14px",
                  fontFamily: "var(--font-body)",
                  fontSize: 14,
                }}
              />
            </label>
            {slot && !slot.ok && (
              <p className={styles.destination} style={{ maxWidth: 320 }}>
                YouTube&apos;s uploads for that day are taken.{" "}
                {slot.nextOpenAt ? (
                  <>
                    Next open:{" "}
                    <button
                      type="button"
                      className={styles.linkBtn}
                      onClick={() => setWhen(toLocalInput(new Date(slot.nextOpenAt!)))}
                    >
                      {new Date(slot.nextOpenAt).toLocaleString()}
                    </button>
                    . TikTok is unaffected.
                  </>
                ) : (
                  "Try a later date. TikTok is unaffected."
                )}
              </p>
            )}
          </div>
          <div className={styles.renderedGrid}>
            {unscheduled.map((r) => (
              <div key={r.id} className={styles.renderedCard} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {r.videoUrl && <video src={r.videoUrl} controls playsInline preload="metadata" poster={r.thumbUrl ?? undefined} />}
                <button type="button" className={styles.keepBtn} style={{ padding: "10px 0", fontSize: 13.5 }} onClick={() => onSchedule(r.id)}>
                  Schedule →
                </button>
                {confirmDiscard === r.id ? (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className={styles.skipBtn}
                      style={{ flex: 1, padding: "8px 0", fontSize: 12.5 }}
                      onClick={() => { setConfirmDiscard(null); void discard({ conceptId: r.id }); }}
                    >
                      Yes, discard
                    </button>
                    <button type="button" className={styles.skipBtn} style={{ flex: 1, padding: "8px 0", fontSize: 12.5, opacity: 0.7 }} onClick={() => setConfirmDiscard(null)}>
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={styles.skipBtn}
                    style={{ padding: "8px 0", fontSize: 12.5 }}
                    title="Remove this video — it won't be scheduled and its file is deleted"
                    onClick={() => setConfirmDiscard(r.id)}
                  >
                    Discard
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {(queue ?? []).some((p) => !p.approved) && (
        <div className={styles.approvalBar}>
          <div>
            <p className={styles.approvalTitle}>
              {(queue ?? []).filter((p) => !p.approved).length} waiting for your approval
            </p>
            <p className={styles.approvalSub}>
              Friday schedules what you keep, but never posts it until you say so. Watch each one,
              then approve it, change the time, or discard it.
            </p>
          </div>
        </div>
      )}

      <span className={styles.sectionTitle}>THE QUEUE</span>
      {(queue ?? []).some((p) => p.publications.some((x) => x.platform === "tiktok")) && (
        <p className={styles.queueNote}>{TIKTOK_INBOX_NOTE}</p>
      )}
      {queue === undefined ? (
        <p className={styles.statusLine}>
          <span className={styles.pulse} /> Loading…
        </p>
      ) : queue.length === 0 ? (
        <div className={styles.stub}>
          Nothing scheduled yet. Right-swipe in Picks, then schedule the rendered videos here.
          YouTube posts go up on their own; TikTok posts land in your TikTok inbox for one tap,
          until TikTok approves direct posting for our app.
        </div>
      ) : (
        <div style={{ width: "100%", maxWidth: 640, display: "flex", flexDirection: "column", gap: 10 }}>
          {queue.map((post) => (
            <div
              key={post.id}
              className="panel"
              style={{ display: "flex", flexDirection: "column", gap: 8, padding: "14px 20px" }}
            >
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
                <div style={{ minWidth: 0, flex: "1 1 260px" }}>
                  <p style={{ margin: 0, fontSize: 14.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {post.hook || "(untitled concept)"}
                  </p>
                  <p className="mono" style={{ margin: "3px 0 0", fontSize: 11, color: "var(--faint)" }}>
                    {new Date(post.publishAt).toLocaleString()}
                    {post.link && <span title="This video's tracked link: on your link page and in the YouTube description. Clicks show in Analytics."> · {post.link}</span>}
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {!post.approved && (
                    <button
                      type="button"
                      className="btn btn--accent"
                      style={{ padding: "7px 18px", fontSize: 13.5 }}
                      onClick={() => void approvePost({ postId: post.id })}
                    >
                      Approve
                    </button>
                  )}
                  {post.publications.map((p) => (
                    <span
                      key={p.id}
                      className="mono"
                      title={p.error ?? undefined}
                      style={{
                        fontSize: 10,
                        letterSpacing: "0.08em",
                        color: STATUS_COLOR[p.status] ?? "var(--dim)",
                        border: `1px solid ${STATUS_COLOR[p.status] ?? "var(--edge-2)"}`,
                        borderRadius: 999,
                        padding: "3px 10px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {p.platform.toUpperCase()} ·{" "}
                      {statusLabel({ ...p, approved: post.approved, visibility: p.platform === "youtube" ? post.youtubeVisibility : undefined })}
                      {p.views !== null && p.status === "live" ? ` · ${p.views.toLocaleString()} VIEWS` : ""}
                    </span>
                  ))}
                </div>
              </div>
              {post.publications.map((p) => {
                const d = destination({ ...p, approved: post.approved, visibility: p.platform === "youtube" ? post.youtubeVisibility : undefined });
                return d ? (
                  <p key={`${p.id}-dest`} className={styles.destination}>
                    {d}
                  </p>
                ) : null;
              })}
              {post.publications
                .filter((p) => p.platform === "tiktok" && p.status === "draft_fallback")
                .map((p) =>
                  p.posted ? (
                    <button key={`${p.id}-undo`} type="button" className={styles.undoBtn} onClick={() => void markPosted({ publicationId: p.id, posted: false })}>
                      Not posted yet? Undo
                    </button>
                  ) : (
                    <CaptionHandoff
                      key={`${p.id}-handoff`}
                      caption={post.tiktokCaption}
                      compact={now - post.publishAt > 3 * DAY_MS}
                      onPosted={() => void markPosted({ publicationId: p.id, posted: true })}
                    />
                  ),
                )}
              {(() => {
                const youtube = post.publications.filter((p) => p.platform === "youtube");
                const canChange = youtube.length > 0 && youtube.every((p) => p.status === "queued");
                const out = post.publications.some((p) => p.status === "live" || p.status === "draft_fallback");
                if (!canChange && !out) return null;
                return (
                  <div className={styles.rowFoot}>
                    {out ? (
                      <p className={styles.clicks}>
                        <strong>{post.clicks.toLocaleString()}</strong>
                        {post.clicks === 1 ? "click" : "clicks"} to your site
                      </p>
                    ) : (
                      <span />
                    )}
                    {canChange && (
                      <div className={styles.visToggle}>
                        YouTube:
                        <div className={styles.visGroup} role="radiogroup" aria-label="YouTube visibility for this post">
                          {YOUTUBE_VISIBILITIES.map((value: YoutubeVisibility) => (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={post.youtubeVisibility === value}
                              className={`${styles.visBtn} ${post.youtubeVisibility === value ? styles.visOn : ""}`}
                              onClick={() =>
                                void setVisibility({ postId: post.id, visibility: value }).catch((err) =>
                                  setError(err instanceof Error ? err.message.replace(/^[\s\S]*ConvexError: /, "").replace(/\n[\s\S]*$/, "") : "Couldn't change it"),
                                )
                              }
                            >
                              {value.charAt(0).toUpperCase() + value.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
              {post.publications
                .filter((p) => p.status === "failed")
                .map((p) => (
                  <p key={`${p.id}-why`} style={{ margin: 0, fontSize: 12.5, color: "var(--accent)" }}>
                    {friendlyError(p.platform, p.error)}{" "}
                    {p.error?.startsWith("AUTH_EXPIRED") && <Link href="/settings">Reconnect →</Link>}
                  </p>
                ))}
            </div>
          ))}
          <p className={styles.destination} style={{ textAlign: "center" }}>
            Clicks count once per visitor, per video, per day. Your own clicks don&apos;t count.
          </p>
        </div>
      )}
    </div>
  );
}
