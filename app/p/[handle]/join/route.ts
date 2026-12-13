import { NextRequest, NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { cleanSource } from "@/lib/link-page";
import { BOT_UA, visitorKey } from "@/lib/visitor";

/** The link page's email form posts here (a plain form, so it works in every
 *  in-app browser without JavaScript). Adds the address to the founder's list,
 *  then sends the visitor back to the page with the outcome. */
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, ctx: { params: Promise<{ handle: string }> }) {
  const { handle } = await ctx.params;
  const back = new URL(`/p/${encodeURIComponent(handle)}`, req.nextUrl.origin);
  // Idea pages: the video the visitor came from. Checked by the server; kept on
  // the way back so the page still shows that video's pitch.
  let via: string | undefined;
  const done = (query: Record<string, string>) => {
    for (const [k, val] of Object.entries(query)) back.searchParams.set(k, val);
    back.hash = "join";
    return NextResponse.redirect(back, { status: 303, headers: { "Cache-Control": "no-store" } });
  };

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return done({ err: "invalid" });
  }
  const rawVia = String(form.get("from") ?? "");
  if (/^[A-Za-z0-9_-]{1,20}$/.test(rawVia)) {
    via = rawVia;
    back.searchParams.set("from", via);
  }
  const email = String(form.get("email") ?? "").slice(0, 254);
  // The hidden field people never see: anything in it means a bot. Pretend it worked.
  if (String(form.get("website") ?? "") !== "" || BOT_UA.test(req.headers.get("user-agent") ?? "")) {
    return done({ joined: "1" });
  }
  const secret = process.env.LINK_SECRET;
  if (!secret) return done({ err: "missing" });
  try {
    const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);
    const result = await client.mutation(api.linkPage.signup, {
      handle: handle.slice(0, 40),
      email,
      secret,
      visitor: visitorKey(req.headers),
      referrerPlatform: cleanSource(String(form.get("src") ?? "")) ?? undefined,
      ...(via ? { from: via } : {}),
    });
    return result.ok ? done({ joined: "1" }) : done({ err: result.reason ?? "missing" });
  } catch (err) {
    console.error("link page sign-up failed", handle, err instanceof Error ? err.message : err);
    return done({ err: "missing" });
  }
}
