import type { Metadata } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { platformFromReferer } from "@/lib/link-page";
import styles from "./page.module.css";

/** manfriday.app/p/<handle>: a founder's link page. Viewers arrive from the
 *  TikTok bio or the YouTube channel links; each tile is one published video
 *  and carries that video's own tracked link (/l/<slug>), so one bio link still
 *  shows which video sent the visitor. Public; no sign-in, no cookies of ours. */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// One query per request, shared by the metadata and the page.
const load = cache(async (handle: string) => {
  const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
  return await client.query(api.linkPage.publicPage, { handle: handle.slice(0, 40) });
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { handle } = await params;
  const page = await load(handle);
  if (!page) return { title: "Not found", robots: { index: false } };
  return {
    title: { absolute: page.name },
    description: page.oneLiner,
    robots: { index: false, follow: false },
    openGraph: { title: page.name, description: page.oneLiner, images: [] },
  };
}

const JOIN_ERROR: Record<string, string> = {
  invalid: "That doesn't look like an email address. Try again?",
  limit: "Thanks, we already have your details.",
  off: "Sign-ups are closed right now.",
  missing: "Something went wrong. Please try again in a moment.",
};

export default async function LinkPage({ params, searchParams }: Params) {
  const { handle } = await params;
  const sp = await searchParams;
  const page = await load(handle);
  if (!page) {
    // An address the founder moved off still reaches them.
    const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
    const moved = await client.query(api.linkPage.movedTo, { handle: handle.slice(0, 40) });
    if (moved) redirect(`/p/${encodeURIComponent(moved)}`);
    notFound();
  }

  // Where this visitor came from rides along on every tile, so the click is
  // credited to TikTok or YouTube rather than to this page.
  const from = platformFromReferer((await headers()).get("referer"));
  const src = from === "linkpage" ? "" : `?src=${from}`;
  const joined = sp.joined === "1";
  const joinError = typeof sp.err === "string" ? JOIN_ERROR[sp.err] ?? JOIN_ERROR.missing : null;

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <div className={styles.mark} aria-hidden="true">
          {page.name.trim().charAt(0).toUpperCase() || "·"}
        </div>
        <div className={styles.who}>
          <h1 className={styles.name}>{page.name}</h1>
          {page.oneLiner && <p className={styles.oneLiner}>{page.oneLiner}</p>}
        </div>
      </header>

      {page.tiles.length > 0 ? (
        <section aria-labelledby="videos">
          <h2 id="videos" className={styles.prompt}>
            Tap the video you just saw
          </h2>
          <ul className={styles.grid}>
            {page.tiles.map((t, i) => (
              <li key={t.slug}>
                <a className={`${styles.tile} ${i === 0 ? styles.newest : ""}`} href={`/l/${t.slug}${src}`} rel="nofollow">
                  {t.thumbUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className={styles.thumb} src={t.thumbUrl} alt="" loading={i < 6 ? "eager" : "lazy"} />
                  )}
                  <span className={styles.date}>{t.day}</span>
                  <span className={styles.hook}>{t.hook || page.name}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className={styles.empty}>New videos show up here as soon as they&apos;re posted.</p>
      )}

      {page.pageSlug && (
        <a className={styles.site} href={`/l/${page.pageSlug}${src}`} rel="nofollow">
          {page.tiles.length > 0 ? "Not sure? Go to " : "Go to "}
          {page.siteHost}
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </a>
      )}

      {page.emails && (
        <section id="join" className={styles.join} aria-labelledby="join-title">
          <h2 id="join-title" className={styles.joinTitle}>
            Get {page.name} updates
          </h2>
          {joined ? (
            <p className={styles.joined} role="status">
              You&apos;re on the list. {page.name} will be in touch.
            </p>
          ) : (
            <form className={styles.form} method="post" action={`/p/${encodeURIComponent(handle)}/join`}>
              <label className={styles.srOnly} htmlFor="join-email">
                Email address
              </label>
              <input
                id="join-email"
                className={styles.input}
                type="email"
                name="email"
                required
                maxLength={254}
                autoComplete="email"
                inputMode="email"
                placeholder="you@email.com"
              />
              {/* Left empty by people; bots fill it in. */}
              <input className={styles.srOnly} type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
              <input type="hidden" name="src" value={from} />
              <button className={styles.joinBtn} type="submit">
                Join
              </button>
            </form>
          )}
          {joinError && !joined && (
            <p className={styles.joinError} role="alert">
              {joinError}
            </p>
          )}
          <p className={styles.fine}>
            {page.name} may email you about the product. Unsubscribe any time. Collected by Man Friday for {page.name}
            {" · "}
            <a href="/privacy#link-pages">Privacy</a>
          </p>
        </section>
      )}

      <footer className={styles.foot}>
        <a href="/?ref=linkpage">
          {/* The Man Friday app icon, the same picture as the favicon and the TikTok app icon. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/app-icon.png" width={16} height={16} alt="" aria-hidden="true" style={{ borderRadius: 4 }} />
          Made with Man Friday
        </a>
      </footer>
    </main>
  );
}
