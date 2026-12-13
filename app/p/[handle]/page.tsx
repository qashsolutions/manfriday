import type { Metadata } from "next";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { platformFromReferer } from "@/lib/link-page";
import { notBuiltLine } from "@/lib/idea";
import styles from "./page.module.css";

/** manfriday.app/p/<handle>: a founder's link page. Viewers arrive from the
 *  TikTok bio or the YouTube channel links; each tile is one published video
 *  and carries that video's own tracked link (/l/<slug>), so one bio link still
 *  shows which video sent the visitor. Public; no sign-in, no cookies of ours. */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// One query per request, shared by the metadata and the page.
const load = cache(async (handle: string, via: string | null) => {
  const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
  return await client.query(api.linkPage.publicPage, { handle: handle.slice(0, 40), ...(via ? { from: via } : {}) });
});

/** Idea pages: the video a visitor came from (its tracked link's slug, added
 *  by /l). Only a well-formed slug is passed on; the server checks it belongs
 *  to this page's own videos and ignores anything else. */
function viaOf(sp: Record<string, string | string[] | undefined>): string | null {
  const raw = sp.from;
  return typeof raw === "string" && /^[A-Za-z0-9_-]{1,20}$/.test(raw) ? raw : null;
}

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const { handle } = await params;
  const page = await load(handle, viaOf(await searchParams));
  if (!page) return { title: "Not found", robots: { index: false } };
  const description = page.idea ? notBuiltLine(page.name) : page.oneLiner;
  return {
    title: { absolute: page.name },
    description,
    robots: { index: false, follow: false },
    openGraph: { title: page.name, description, images: [] },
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
  const via = viaOf(sp);
  const page = await load(handle, via);
  if (!page) {
    // An address the founder moved off still reaches them (with the video it came from).
    const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
    const moved = await client.query(api.linkPage.movedTo, { handle: handle.slice(0, 40) });
    if (moved) redirect(`/p/${encodeURIComponent(moved)}${via ? `?from=${via}` : ""}`);
    notFound();
  }
  if (page.idea) return <IdeaPage handle={handle} page={page} idea={page.idea} sp={sp} />;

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

type Page = NonNullable<Awaited<ReturnType<typeof load>>>;

/** An idea page (Idea start, signed off 12 Dec 2026): the product does not
 *  exist, and the page says so first. A visitor from a video sees that video's
 *  pitch; from the bio, the idea's own line. Join the list comes before the
 *  videos, because a sign-up is the whole test. */
async function IdeaPage({
  handle,
  page,
  idea,
  sp,
}: {
  handle: string;
  page: Page;
  idea: NonNullable<Page["idea"]>;
  sp: Record<string, string | string[] | undefined>;
}) {
  const from = platformFromReferer((await headers()).get("referer"));
  const joined = sp.joined === "1";
  const joinError = typeof sp.err === "string" ? JOIN_ERROR[sp.err] ?? JOIN_ERROR.missing : null;
  const headline = idea.pitch ? idea.pitch.name : page.oneLiner || page.name;
  const promise = idea.pitch ? idea.pitch.promise : null;

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <div className={styles.mark} aria-hidden="true">
          {page.name.trim().charAt(0).toUpperCase() || "·"}
        </div>
        <div className={styles.who}>
          <p className={styles.ideaName}>{page.name}</p>
          <span className={styles.notBuilt}>NOT BUILT YET</span>
        </div>
      </header>

      <section className={styles.ideaHero} aria-labelledby="idea-title">
        <h1 id="idea-title" className={styles.ideaTitle}>
          {headline}
        </h1>
        <p className={styles.ideaLine}>
          {promise ? `${promise} ` : ""}
          {notBuiltLine(page.name)}
        </p>
      </section>

      {page.emails && (
        <section id="join" className={`${styles.join} ${styles.ideaJoin}`} aria-labelledby="join-title">
          <h2 id="join-title" className={styles.joinTitle}>
            Join the list
          </h2>
          {joined ? (
            <p className={styles.joined} role="status">
              You&apos;re on the list. If {page.name} gets built, you&apos;ll hear first.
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
              <input className={styles.srOnly} type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
              <input type="hidden" name="src" value={from} />
              {idea.from && <input type="hidden" name="from" value={idea.from} />}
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

      {page.tiles.length > 0 && (
        <section aria-labelledby="videos">
          <h2 id="videos" className={styles.prompt}>
            Videos about {page.name}
          </h2>
          <ul className={styles.grid}>
            {page.tiles.map((t, i) => (
              <li key={t.slug}>
                {/* No website to send anyone to: a tile shows that video's pitch and the
                    list, and counts no tap (a tap is a viewer coming from a video). */}
                <a className={styles.tile} href={`/p/${encodeURIComponent(handle)}?from=${t.slug}#join`} rel="nofollow">
                  {t.thumbUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className={styles.thumb} src={t.thumbUrl} alt="" loading={i < 6 ? "eager" : "lazy"} />
                  )}
                  <span className={styles.date}>{t.day}</span>
                  {/* The first frame already shows the video's headline (no product
                      screenshots behind it on an idea), so printing it again ghosts. */}
                  <span className={t.thumbUrl ? styles.srOnly : styles.hook}>{t.hook || page.name}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className={styles.foot}>
        <a href="/?ref=linkpage">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/app-icon.png" width={16} height={16} alt="" aria-hidden="true" style={{ borderRadius: 4 }} />
          Made with Man Friday
        </a>
      </footer>
    </main>
  );
}
