import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@clerk/nextjs/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { cleanSource, platformFromReferer } from "@/lib/link-page";
import { BOT_UA, visitorKey } from "@/lib/visitor";

/** manfriday.app/l/<slug>: every post's tracked link, and every tile on a link
 *  page. Counts one click per visitor per link per day (never bots, never the
 *  owner's own taps), then 302s to the user's product with UTM tags. Public
 *  route (see proxy.ts). The redirect never waits on counting succeeding. */
export const dynamic = "force-dynamic";

/** The signed-in founder, if this browser has their Clerk session cookie.
 *  This route sits outside the Clerk middleware (proxy.ts) so viewers go
 *  straight through; the cookie is checked here instead. A genuine token that
 *  has expired still identifies the founder: it only decides whether one click
 *  is skipped, never what anyone may see or do. */
const OWNER_TOKEN_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
async function viewerClerkId(req: NextRequest): Promise<string | undefined> {
  const token = req.cookies.getAll().find((c) => c.name === "__session" || c.name.startsWith("__session_"))?.value;
  if (!token || !process.env.CLERK_SECRET_KEY) return undefined;
  try {
    const claims = await verifyToken(token, {
      secretKey: process.env.CLERK_SECRET_KEY,
      jwtKey: process.env.CLERK_JWT_KEY, // offline check when set; otherwise Clerk's keys, cached
      clockSkewInMs: OWNER_TOKEN_GRACE_MS,
    });
    return typeof claims.sub === "string" ? claims.sub : undefined;
  } catch {
    return undefined;
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
  const ua = req.headers.get("user-agent") ?? "";
  // A link-page tile carries where the page's visitor came from (?src=tiktok).
  const referrerPlatform = cleanSource(req.nextUrl.searchParams.get("src")) ?? platformFromReferer(req.headers.get("referer"));
  let target = "https://manfriday.app/";
  try {
    const result = await client.mutation(api.links.click, {
      slug: slug.slice(0, 32),
      referrerPlatform,
      count: !BOT_UA.test(ua),
      secret: process.env.LINK_SECRET,
      visitor: visitorKey(req.headers),
      viewerClerkId: await viewerClerkId(req),
    });
    if (result) target = result.targetUrl;
  } catch (err) {
    console.error("tracked link lookup failed", slug, err instanceof Error ? err.message : err);
  }
  return NextResponse.redirect(target, { status: 302, headers: { "Cache-Control": "no-store" } });
}
