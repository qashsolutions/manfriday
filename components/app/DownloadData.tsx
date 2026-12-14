"use client";

import { useState } from "react";
import { useAction, useConvex } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import styles from "./SettingsPanel.module.css";

/** Rows per request: small enough for any account, few enough to be quick. */
const PAGE = 200;

type Part = "picks" | "posts" | "usage" | "requests" | "signups" | "taps";

/** Settings › Your data › Download: one JSON file with what Friday keeps about
 *  you. Built here, in the browser, from paged reads (convex/dataExport.ts);
 *  nothing is stored on our side. */
export function DownloadData() {
  const convex = useConvex();
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Sign-up lists are other people's emails: the server checks for a passkey
  // or an authenticator app before they can be read (convex/signupLock.ts).
  const openLists = useAction(api.signupLock.openSignupLists);

  const all = async (part: Part, of?: string) => {
    const rows: unknown[] = [];
    let cursor: string | null = null;
    for (;;) {
      const r: { page: unknown[]; isDone: boolean; continueCursor: string } = await convex.query(api.dataExport.exportRows, {
        part,
        of,
        paginationOpts: { numItems: PAGE, cursor },
      });
      rows.push(...r.page);
      if (r.isDone) return rows;
      cursor = r.continueCursor;
    }
  };

  const run = async () => {
    setState("busy");
    setError(null);
    setNote(null);
    try {
      const start = await convex.query(api.dataExport.exportStart, {});
      // Ask once, and only if there is a list to read.
      const opened = start.products.some((p) => p.linkPage) ? await openLists({}) : { ok: true as const };
      const listsShut = opened.ok ? null : opened.error;
      const [picks, posts, usage, requests] = await Promise.all([all("picks"), all("posts"), all("usage"), all("requests")]);
      const products = [];
      for (const p of start.products) {
        const signups = !p.linkPage ? [] : listsShut ? `Not in this file. ${listsShut}` : await all("signups", p.id);
        const notSureLink = p.linkPage?.notSureLink
          ? { ...p.linkPage.notSureLink, tapLog: p.linkPage.notSureLink.taps > 0 ? await all("taps", p.linkPage.notSureLink.id) : [] }
          : null;
        products.push({ ...p, linkPage: p.linkPage ? { ...p.linkPage, notSureLink, signups } : null });
      }
      type Post = { link: { id: string; taps: number } | null };
      const withTaps = [];
      for (const post of posts as Post[]) {
        const link = post.link ? { ...post.link, tapLog: post.link.taps > 0 ? await all("taps", post.link.id) : [] } : null;
        withTaps.push({ ...post, link });
      }
      const file = {
        about: {
          what: "Everything Man Friday keeps about you, as of the date below.",
          times: "Times are milliseconds since 1 Jan 1970 UTC (JavaScript time).",
          notInHere:
            "Your sign-in and passkeys stay with Clerk, your card and invoices with Stripe, and your posted videos on YouTube and TikTok. " +
            "Posting access to your channels is never put in this file. Taps and sign-ups leave out the daily visitor codes, which are about other people.",
          views: "YouTube views are the latest daily count; Friday keeps only the last 30 days of them.",
        },
        downloadedAt: new Date().toISOString(),
        account: start.account,
        products,
        connectedAccounts: start.connectedAccounts,
        picks,
        posts: withTaps,
        videoUsage: usage,
        requests,
        reports: start.reports,
        heldAddresses: start.heldAddresses,
      };
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
      a.download = `manfriday-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      if (listsShut) setNote(`Downloaded, without your sign-up lists. ${listsShut}`);
      setState("idle");
    } catch (err) {
      setError(err instanceof ConvexError && typeof err.data === "string" ? err.data : "Couldn't make the file. Try again.");
      setState("error");
    }
  };

  return (
    <div className={styles.row}>
      <div>
        <p className={styles.rowTitle}>Download your data</p>
        <p className={styles.rowSub}>
          One file with what Friday keeps about you: your account, products, picks, posts, taps and sign-up lists.
          Access to your channels is never in it.
        </p>
        {note && state !== "error" && (
          <p className={styles.rowSub} role="status">
            {note}
          </p>
        )}
        {state === "error" && (
          <p className={styles.rowSub} role="alert">
            {error}
          </p>
        )}
      </div>
      <button className={styles.ghostBtn} type="button" onClick={() => void run()} disabled={state === "busy"}>
        {state === "busy" ? "Preparing…" : "Download"}
      </button>
    </div>
  );
}
