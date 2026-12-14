"use client";

import { useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { LINK_PAGE_PATH } from "@/lib/link-page";
import styles from "./SettingsPanel.module.css";
import own from "./LinkPageSettings.module.css";

const SITE_HOST = "manfriday.app";

function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // ConvexError messages arrive as "...Uncaught ConvexError: <text>"
  return raw.replace(/^[\s\S]*ConvexError: /, "").replace(/\n[\s\S]*$/, "") || "Something went wrong.";
}

/** One CSV cell: quoted, and never read as a formula by a spreadsheet. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Settings › Link page (design/SettingsLinkPage.dc.html): the one link viewers
 *  can tap, where to paste it, the website in the TikTok bio (optional), and
 *  the email list it collects. */
export function LinkPageSettings() {
  const data = useQuery(api.linkPage.mine);
  const claim = useMutation(api.linkPage.claim);
  const setEmails = useMutation(api.linkPage.setEmails);
  const deleteList = useMutation(api.linkPage.deleteMySignups);
  const setTiktokBio = useMutation(api.linkPage.setTiktokBio);
  // The list is other people's emails: the server checks for a passkey or an
  // authenticator app first (convex/signupLock.ts), then lets it be read.
  const openLists = useAction(api.signupLock.openSignupLists);
  const [opening, setOpening] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [bioDraft, setBioDraft] = useState<string | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const [bioError, setBioError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const signups = useQuery(api.linkPage.mySignups, exporting ? {} : "skip");
  const handle = data?.handle ?? null;

  // The list loads only when asked for, then downloads once it arrives.
  useEffect(() => {
    if (!exporting || signups === undefined) return;
    if (signups === null) {
      setListError("Your sign-up list locked again. Download once more.");
      setExporting(false);
      return;
    }
    const rows = [["email", "joined", "came_from"], ...signups.map((s) => [s.email, new Date(s.joinedAt).toISOString(), s.from])];
    const csv = rows.map((r) => r.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${handle ?? "link-page"}-signups.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setExporting(false);
  }, [exporting, signups, handle]);

  const downloadCsv = async () => {
    setListError(null);
    setOpening(true);
    try {
      const r = await openLists({});
      if (r.ok) setExporting(true);
      else setListError(r.error);
    } catch (err) {
      setListError(errorText(err));
    } finally {
      setOpening(false);
    }
  };

  if (data === undefined) return <div className={styles.panel} />;
  if (data === null) {
    return (
      <div className={styles.panel}>
        <div className={styles.row}>
          <div>
            <p className={styles.rowTitle}>Your link page</p>
            <p className={styles.rowSub}>Add your product first. The page shows the videos Friday posts for it.</p>
          </div>
        </div>
      </div>
    );
  }

  const url = data.handle ? `https://${SITE_HOST}${LINK_PAGE_PATH}${data.handle}` : null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the address and copy it by hand.");
    }
  };

  const pageAddress = `${SITE_HOST}${LINK_PAGE_PATH}${data.handle ?? ""}`;
  const savedBio = data.tiktokBio ?? "";
  const bioValue = bioDraft ?? savedBio;
  const saveBio = async (value: string) => {
    setBioBusy(true);
    setBioError(null);
    try {
      await setTiktokBio({ url: value });
      setBioDraft(null);
    } catch (err) {
      setBioError(errorText(err));
    } finally {
      setBioBusy(false);
    }
  };
  // What the captions will say, from what's saved (not the unsaved draft).
  const bioNote = !savedBio
    ? `Empty, so TikTok captions end with ${data.siteHost}, which viewers can type.`
    : savedBio === pageAddress
      ? "TikTok captions end with \u201cLink in bio\u201d. Visits count per video."
      : "TikTok captions end with \u201cLink in bio\u201d. Visits to your own site aren\u2019t counted per video; your link page does that.";

  if (!url) {
    return (
      <div className={styles.panel}>
        <div className={styles.row}>
          <div>
            <p className={styles.rowTitle}>The one link viewers can tap</p>
            <p className={styles.rowSub}>
              Links in TikTok captions and Shorts descriptions can&apos;t be tapped. A link page goes in your bio
              instead: each video on it carries its own tracked link, so Analytics still shows which video sent
              each visitor.
            </p>
          </div>
          <button type="button" className={styles.accentBtn} disabled={busy} onClick={() => void run(() => claim({}))}>
            Create my link page
          </button>
        </div>
        {error && <p className={own.error}>{error}</p>}
      </div>
    );
  }

  return (
    <div className={styles.panel}>
      <div className={own.block}>
        <div>
          <p className={styles.rowTitle}>The one link viewers can tap</p>
          <p className={styles.rowSub}>
            Links in TikTok captions and Shorts descriptions can&apos;t be tapped. Put this page in your bio: each video
            on it carries its own tracked link, so Analytics still shows which video sent each visitor.
          </p>
        </div>

        {editing ? (
          <form
            className={own.urlRow}
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => claim({ handle: draft })).then((ok) => ok && setEditing(false));
            }}
          >
            <label className={own.url} htmlFor="link-handle">
              <span className={own.prefix}>{SITE_HOST}{LINK_PAGE_PATH}</span>
              <input
                id="link-handle"
                className={own.handleInput}
                value={draft}
                onChange={(e) => setDraft(e.target.value.toLowerCase())}
                maxLength={30}
                autoFocus
                spellCheck={false}
                autoCapitalize="off"
              />
            </label>
            <button type="submit" className={styles.accentBtn} disabled={busy}>
              Save
            </button>
            <button type="button" className={styles.ghostBtn} onClick={() => { setEditing(false); setError(null); }}>
              Cancel
            </button>
          </form>
        ) : (
          <div className={own.urlRow}>
            <code className={own.url}>{url.replace("https://", "")}</code>
            <button type="button" className={styles.accentBtn} onClick={() => void copy()}>
              {copied ? "Copied ✓" : "Copy link"}
            </button>
            <a className={styles.ghostBtn} href={url} target="_blank" rel="noopener noreferrer">
              Open
            </a>
          </div>
        )}
        {editing && <p className={own.hint}>The old address stops working, so update your bio and channel links too.</p>}
        {error && <p className={own.error}>{error}</p>}

        <div className={own.where}>
          <div className={own.whereCard}>
            <p className={own.whereTitle}>TikTok</p>
            <p className={own.whereSub}>Profile → Edit profile → Website, if your account shows it</p>
          </div>
          <div className={own.whereCard}>
            <p className={own.whereTitle}>YouTube</p>
            <p className={own.whereSub}>Studio → Customisation → Profile → Links</p>
          </div>
        </div>
        <p className={own.hint}>
          {data.pageClicks > 0
            ? `${data.pageClicks.toLocaleString()} ${data.pageClicks === 1 ? "visitor" : "visitors"} went from the page to your site without picking a video. `
            : ""}
          {!editing && (
            <button type="button" className={own.linkBtn} onClick={() => { setDraft(data.handle ?? ""); setEditing(true); }}>
              Change the address
            </button>
          )}
        </p>
      </div>

      <form
        className={own.block}
        onSubmit={(e) => {
          e.preventDefault();
          void saveBio(bioValue);
        }}
      >
        <div>
          <label htmlFor="tiktok-bio" className={`${styles.rowTitle} ${own.label}`}>
            Website in your TikTok bio <span className={own.optional}>Optional</span>
          </label>
          <p className={styles.rowSub}>
            TikTok shows a website field only to some accounts. If yours has one, put your link page there and add it
            here. Leave it empty and Friday never writes &ldquo;Link in bio&rdquo;.
          </p>
        </div>
        <div className={own.urlRow}>
          <div className={own.url}>
            <input
              id="tiktok-bio"
              className={own.handleInput}
              value={bioValue}
              onChange={(e) => setBioDraft(e.target.value)}
              placeholder={pageAddress}
              maxLength={220}
              inputMode="url"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
            />
          </div>
          <button
            type="submit"
            className={styles.accentBtn}
            disabled={bioBusy || bioDraft === null || bioDraft.trim() === savedBio}
          >
            Save
          </button>
          {savedBio !== pageAddress && (
            <button type="button" className={styles.ghostBtn} disabled={bioBusy} onClick={() => void saveBio(pageAddress)}>
              Use my link page
            </button>
          )}
        </div>
        {bioError ? <p className={own.error}>{bioError}</p> : <p className={own.hint} aria-live="polite">{bioNote}</p>}
      </form>

      <div className={styles.row}>
        <div>
          <p className={styles.rowTitle}>Collect emails on the page</p>
          <p className={styles.rowSub}>Friday keeps the list for you; you send the emails. Deleted with your account.</p>
        </div>
        <div className={styles.toggleGroup} role="radiogroup" aria-label="Collect emails on the link page">
          <button
            type="button"
            role="radio"
            aria-checked={data.emails}
            className={`${styles.toggleBtn} ${data.emails ? styles.toggleOn : ""}`}
            onClick={() => void run(() => setEmails({ on: true }))}
          >
            On
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={!data.emails}
            className={`${styles.toggleBtn} ${!data.emails ? styles.toggleOn : ""}`}
            onClick={() => void run(() => setEmails({ on: false }))}
          >
            Off
          </button>
        </div>
      </div>

      {(data.emails || data.signups > 0) && (
        <div className={styles.row}>
          <div>
            <p className={own.count}>
              {data.signups.toLocaleString()}
              {data.signupsCapped ? "+" : ""}
            </p>
            <p className={styles.rowSub}>{data.signups === 1 ? "sign-up" : "sign-ups"} so far</p>
            {listError && (
              <p className={own.rowError} role="alert">
                {listError}
              </p>
            )}
          </div>
          {data.signups > 0 &&
            (confirmDelete ? (
              <span className={styles.confirmRow}>
                <button
                  type="button"
                  className={styles.dangerBtn}
                  disabled={busy}
                  onClick={() => void run(() => deleteList({})).then(() => setConfirmDelete(false))}
                >
                  Yes, delete the list
                </button>
                <button type="button" className={styles.ghostBtn} onClick={() => setConfirmDelete(false)}>
                  Keep it
                </button>
              </span>
            ) : (
              <span className={styles.btnRow}>
                <button type="button" className={styles.ghostBtn} disabled={exporting || opening} onClick={() => void downloadCsv()}>
                  {exporting || opening ? "Preparing…" : "Download CSV"}
                </button>
                <button type="button" className={styles.ghostBtn} onClick={() => setConfirmDelete(true)}>
                  Delete list
                </button>
              </span>
            ))}
        </div>
      )}

      <details className={own.preview}>
        <summary>See what viewers see</summary>
        <iframe className={own.frame} src={`${LINK_PAGE_PATH}${data.handle}`} title="Your link page" loading="lazy" />
      </details>
    </div>
  );
}
