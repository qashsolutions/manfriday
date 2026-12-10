"use client";

import { useEffect, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/convex/_generated/api";
import styles from "./SettingsPanel.module.css";

/** Where a connect started, when not in Settings. The callback routes always
 *  come back to /settings; this sends the founder on to where they were. Only
 *  this fixed path is honoured. */
const AFTER_CONNECT_KEY = "mf-after-connect";
const AFTER_CONNECT_PATHS = ["/ready"];

/** Auth policy v2: passkey OR 2FA required before any social account connects. */
export function ConnectedAccounts({ returnTo }: { returnTo?: "/ready" } = {}) {
  const { user, isLoaded } = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const accounts = useQuery(api.oauth.myAccounts);
  const startTikTok = useMutation(api.oauth.startTikTok);
  const startGoogle = useMutation(api.oauth.startGoogle);
  const disconnect = useMutation(api.oauth.disconnect);
  const params = useSearchParams();
  const connectResult = params.get("connect");

  const mfaSatisfied =
    !!user && (user.twoFactorEnabled || (user.passkeys?.length ?? 0) > 0);

  const tiktok = accounts?.find((a) => a.platform === "tiktok" && a.status === "connected");
  const youtube = accounts?.find((a) => a.platform === "youtube" && a.status === "connected");
  // A grant that stopped working (refresh refused, revoked at the provider, or
  // disconnected here). Tokens are already wiped; the user has to reconnect.
  const tiktokStale = !tiktok && accounts?.find((a) => a.platform === "tiktok" && a.status !== "connected");
  const youtubeStale = !youtube && accounts?.find((a) => a.platform === "youtube" && a.status !== "connected");
  const [confirmDisconnect, setConfirmDisconnect] = useState<"tiktok" | "youtube" | null>(null);

  useEffect(() => {
    if (!connectResult) return;
    let back: string | null = null;
    try {
      back = localStorage.getItem(AFTER_CONNECT_KEY);
      localStorage.removeItem(AFTER_CONNECT_KEY);
    } catch {}
    if (back && AFTER_CONNECT_PATHS.includes(back) && back !== pathname) {
      router.replace(`${back}?connect=${encodeURIComponent(connectResult)}`);
    }
  }, [connectResult, pathname, router]);
  const remember = () => {
    try {
      if (returnTo) localStorage.setItem(AFTER_CONNECT_KEY, returnTo);
      else localStorage.removeItem(AFTER_CONNECT_KEY);
    } catch {}
  };

  // Don't paint the "add a passkey" gate while Clerk/Convex are still loading —
  // it flashes amber for a beat on every settings visit otherwise.
  if (!isLoaded || accounts === undefined) return <div className={styles.panel} />;

  const onConnect = async () => {
    const { url } = await startTikTok();
    remember();
    window.location.href = url;
  };
  const onConnectYouTube = async () => {
    const { url } = await startGoogle();
    remember();
    window.location.href = url;
  };

  return (
    <div className={styles.panel}>
      {connectResult === "tiktok_ok" && (
        <div className={styles.row}>
          <p className={styles.rowSub} style={{ color: "var(--mint)" }}>
            TikTok connected — Friday can post here now.
          </p>
        </div>
      )}
      {(connectResult === "tiktok_failed" || connectResult === "tiktok_denied") && (
        <div className={styles.row}>
          <p className={styles.rowSub} style={{ color: "var(--accent)" }}>
            TikTok connection didn&apos;t complete — try again.
          </p>
        </div>
      )}
      {(connectResult === "youtube_signin" || connectResult === "tiktok_signin") && (
        <div className={styles.row}>
          <p className={styles.rowSub} style={{ color: "var(--accent)" }}>
            Not connected: you were signed out partway through. Sign in, then connect again.
          </p>
        </div>
      )}
      {(connectResult === "youtube_wrong_account" || connectResult === "tiktok_wrong_account") && (
        <div className={styles.row}>
          <p className={styles.rowSub} style={{ color: "var(--accent)" }}>
            Not connected: that connect was started from a different Man Friday account. Start it again from
            this one.
          </p>
        </div>
      )}
      {(connectResult === "youtube_mfa" || connectResult === "tiktok_mfa") && (
        <div className={styles.row}>
          <p className={styles.rowSub} style={{ color: "var(--accent)" }}>
            Not connected: add a passkey or two-factor authentication first (Security, above), then connect again.
          </p>
        </div>
      )}
      {connectResult === "youtube_ok" && (
        <div className={styles.row}>
          <p className={styles.rowSub} style={{ color: "var(--mint)" }}>
            YouTube connected — Friday can post Shorts now.
          </p>
        </div>
      )}
      {(connectResult === "youtube_failed" || connectResult === "youtube_denied") && (
        <div className={styles.row}>
          <p className={styles.rowSub} style={{ color: "var(--accent)" }}>
            YouTube connection didn&apos;t complete — try again.
          </p>
        </div>
      )}

      <div className={styles.row}>
        <div>
          <p className={styles.rowTitle}>TikTok</p>
          <p className={styles.rowSub}>
            {tiktok
              ? `Connected as ${tiktok.handle}. Posts publish to this account.`
              : tiktokStale
                ? tiktokStale.status === "expired"
                  ? "TikTok stopped accepting Friday's access, so posting is paused. Reconnect to keep posting."
                  : "Disconnected. Friday no longer has access to this account."
                : "Friday can't post here yet."}
          </p>
        </div>
        {tiktok ? (
          confirmDisconnect === "tiktok" ? (
            <span className={styles.confirmRow}>
              <button className={styles.dangerBtn} type="button" onClick={() => { setConfirmDisconnect(null); void disconnect({ accountId: tiktok.id }); }}>
                Yes, disconnect
              </button>
              <button className={styles.ghostBtn} type="button" onClick={() => setConfirmDisconnect(null)}>
                Keep
              </button>
            </span>
          ) : (
            <button className={styles.dangerBtn} type="button" onClick={() => setConfirmDisconnect("tiktok")}>
              Disconnect
            </button>
          )
        ) : mfaSatisfied ? (
          <button className={styles.ghostBtn} type="button" onClick={onConnect}>
            {tiktokStale ? "Reconnect TikTok" : "Connect TikTok"}
          </button>
        ) : (
          <span className={`mono ${styles.fixed}`} style={{ color: "var(--amber)" }}>
            ADD A PASSKEY OR 2FA FIRST
          </span>
        )}
      </div>

      <div className={styles.row}>
        <div>
          <p className={styles.rowTitle}>YouTube Shorts</p>
          <p className={styles.rowSub}>
            {youtube
              ? `Connected as ${youtube.handle}. Hook and avatar videos cross-post here.`
              : youtubeStale
                ? youtubeStale.status === "expired"
                  ? "Google stopped accepting Friday's access (expired or revoked in your Google account), so Shorts are paused. Reconnect to keep posting."
                  : "Disconnected. Friday's access was revoked at Google and the tokens were deleted."
                : "Friday can't post here yet."}
          </p>
        </div>
        {youtube ? (
          confirmDisconnect === "youtube" ? (
            <span className={styles.confirmRow}>
              <button className={styles.dangerBtn} type="button" onClick={() => { setConfirmDisconnect(null); void disconnect({ accountId: youtube.id }); }}>
                Yes, disconnect
              </button>
              <button className={styles.ghostBtn} type="button" onClick={() => setConfirmDisconnect(null)}>
                Keep
              </button>
            </span>
          ) : (
            <button className={styles.dangerBtn} type="button" onClick={() => setConfirmDisconnect("youtube")}>
              Disconnect
            </button>
          )
        ) : mfaSatisfied ? (
          <button className={styles.ghostBtn} type="button" onClick={onConnectYouTube}>
            {youtubeStale ? "Reconnect YouTube" : "Connect YouTube"}
          </button>
        ) : (
          <span className={`mono ${styles.fixed}`} style={{ color: "var(--amber)" }}>
            ADD A PASSKEY OR 2FA FIRST
          </span>
        )}
      </div>

      {!mfaSatisfied && (
        <div className={styles.row}>
          <p className={styles.rowSub}>
            Posting permissions are the most sensitive thing in your account, so Friday requires
            a passkey or two-factor authentication before connecting one — set either up in the
            Security section above.
          </p>
        </div>
      )}
    </div>
  );
}
