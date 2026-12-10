import "server-only";
import { createHash } from "node:crypto";

/** One visitor, for one UTC day, as an opaque hash. Used to count a click (or
 *  a sign-up) once per visitor per day. The IP and browser never leave this
 *  server: Convex stores only the hash, salted with LINK_SECRET, and the day is
 *  part of it, so the same person can't be followed from one day to the next.
 *  Undefined when the secret isn't configured (then nothing is counted). */
export function visitorKey(headers: Headers, now = new Date()): string | undefined {
  const secret = process.env.LINK_SECRET;
  if (!secret) return undefined;
  const ip = (headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || headers.get("x-real-ip") || "";
  const ua = headers.get("user-agent") ?? "";
  const day = now.toISOString().slice(0, 10);
  return createHash("sha256").update(`${secret}|${day}|${ip}|${ua}`).digest("hex").slice(0, 40);
}

/** Link-preview crawlers and bots: redirect them, never count them. */
export const BOT_UA =
  /bot|crawler|spider|preview|facebookexternalhit|bytespider|slurp|embedly|quora link|whatsapp|telegrambot|discordbot|linkedinbot|twitterbot|headless/i;
