"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useClerk, useUser } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { ConnectedAccounts } from "@/components/app/ConnectedAccounts";
import { LinkPageSettings } from "@/components/app/LinkPageSettings";
import app from "../app.module.css";
import styles from "@/components/app/Goals.module.css";

/** "Get ready to post" (design/GetReadyPhone.dc.html), after the first keep:
 *  secure the account (passkey or 2FA, the gate every connect enforces, D4),
 *  connect where you post, and optionally the website in the TikTok bio.
 *  Each step reuses the Settings control that does the same job. */
/** Right after a keep ("?from=keep"), the page says so; opened from Today or
 *  the menu, it doesn't claim a render that isn't happening. */
function KeptLine() {
  const fromKeep = useSearchParams().get("from") === "keep";
  return fromKeep ? <p className="eyebrow">Kept · Friday is rendering it</p> : null;
}

export default function ReadyPage() {
  const { user, isLoaded } = useUser();
  const clerk = useClerk();
  const today = useQuery(api.today.myToday);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const secured = !!user && (user.twoFactorEnabled || (user.passkeys?.length ?? 0) > 0);
  const ready = today && "ready" in today ? today.ready : null;
  const connected = !!ready && (ready.tiktok || ready.youtube);
  const product = today && "brand" in today && today.brand ? today.brand.name : "your product";

  const addPasskey = async () => {
    if (!user) return;
    setBusy(true);
    setPasskeyError(null);
    try {
      await user.createPasskey();
      await user.reload();
    } catch (err) {
      // Cancelled at the browser prompt, or this device can't hold one.
      const msg = err instanceof Error ? err.message : "";
      setPasskeyError(/cancel|abort|not allowed/i.test(msg) ? null : "This device couldn’t save a passkey. Use an authenticator app instead.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={app.wrap}>
      <div className={styles.ready}>
        <div className={styles.head}>
          <Suspense fallback={null}>
            <KeptLine />
          </Suspense>
          <h1 className={styles.question}>Get ready to post</h1>
          <p className={styles.hint}>About two minutes. Step 3 is optional: it lets TikTok viewers reach {product} with one tap.</p>
        </div>

        <section className={styles.block} aria-labelledby="ready-1">
          <div className={styles.readyStep}>
            <span className={styles.readyNum} data-done={secured}>{secured ? "✓" : "1"}</span>
            <div className={styles.readyBody}>
              <h2 id="ready-1" className={styles.readyTitle}>Secure your account</h2>
              <p className={styles.dim}>
                {secured
                  ? "Done. Your account has a passkey or two-factor authentication."
                  : "A passkey on this device, or an authenticator app. Needed before any account can connect: posting access is worth protecting."}
              </p>
              {isLoaded && !secured && (
                <div className={styles.btns}>
                  <button type="button" className="btn btn--accent" disabled={busy} onClick={() => void addPasskey()}>
                    {busy ? "Waiting for your device…" : "Add a passkey"}
                  </button>
                  <button type="button" className="btn btn--ghost" onClick={() => clerk.openUserProfile()}>
                    Use an authenticator app
                  </button>
                </div>
              )}
              {passkeyError && <p className={styles.error}>{passkeyError}</p>}
            </div>
          </div>
        </section>

        <section className={styles.block} aria-labelledby="ready-2">
          <div className={styles.readyStep}>
            <span className={styles.readyNum} data-done={connected}>{connected ? "✓" : "2"}</span>
            <div className={styles.readyBody}>
              <h2 id="ready-2" className={styles.readyTitle}>Connect where you post</h2>
              <p className={styles.dim}>TikTok sends drafts to your inbox for you to post. YouTube posts at the time you approve.</p>
              <Suspense fallback={null}>
                <ConnectedAccounts returnTo="/ready" />
              </Suspense>
            </div>
          </div>
        </section>

        <section className={styles.block} aria-labelledby="ready-3">
          <div className={styles.readyStep}>
            <span className={styles.readyNum} data-done={!!ready?.bio}>{ready?.bio ? "✓" : "3"}</span>
            <div className={styles.readyBody}>
              <h2 id="ready-3" className={styles.readyTitle}>
                Website in your TikTok bio <span className="mono" style={{ fontSize: 11, color: "var(--faint)" }}>OPTIONAL</span>
              </h2>
              <p className={styles.dim}>
                Only some TikTok accounts get a website field. If yours does, put your link page there: every video is on it, so each
                visit counts for the one they saw. Collecting emails is below it.
              </p>
              <LinkPageSettings />
            </div>
          </div>
        </section>

        <div className={styles.footer}>
          <Link href="/today" className={styles.skip}>
            Finish later
          </Link>
          <Link href="/picks" className="btn btn--accent">
            Back to Picks
          </Link>
        </div>
      </div>
    </div>
  );
}
