import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    // Self-minted; authenticates the Railway/local render worker's calls.
    WORKER_TOKEN: v.optional(v.string()),
    // No ANTHROPIC_API_KEY here on purpose: both Claude call sites (brand brief,
    // slot-fill) run in the Python worker on Railway — worker/pipeline/brief.py
    // and slots.py — and read the key from that service's own environment.
    // M3 publishing (contract 3 adapters run as Convex actions)
    TIKTOK_CLIENT_KEY: v.optional(v.string()),
    TIKTOK_CLIENT_SECRET: v.optional(v.string()),
    GOOGLE_CLIENT_ID: v.optional(v.string()),
    GOOGLE_CLIENT_SECRET: v.optional(v.string()),
    // YouTube Data API daily limits granted to the project (convex/youtubeQuota.ts).
    // Uploads have their own bucket: YOUTUBE_DAILY_UPLOADS (Google's default 100).
    // Every other call: YOUTUBE_DAILY_QUOTA units (default 10,000). Raise them in
    // the Convex dashboard only when Google raises ours: compliance rule 7, never
    // work around the limit, schedule around it.
    YOUTUBE_DAILY_UPLOADS: v.optional(v.string()),
    YOUTUBE_DAILY_QUOTA: v.optional(v.string()),
    // M4 billing. Test-mode keys until launch; set in the Convex dashboard, never in code.
    STRIPE_SECRET_KEY: v.optional(v.string()),
    STRIPE_WEBHOOK_SECRET: v.optional(v.string()),
    // Where Checkout and the portal send people back to (default https://manfriday.app).
    APP_URL: v.optional(v.string()),
    // Alerting + product email (Resend). Alerts are recorded even without this.
    RESEND_API_KEY: v.optional(v.string()),
    ALERT_EMAIL: v.optional(v.string()),
    ALERT_FROM: v.optional(v.string()),
    EMAIL_FROM: v.optional(v.string()), // product email sender; defaults to Friday <friday@manfriday.app>
    // Guest accounts (guests.ts): deleting an expired guest's sign-in needs the
    // Clerk Backend API. Same instance as the site's CLERK_SECRET_KEY.
    CLERK_SECRET_KEY: v.optional(v.string()),
    // Shared with the website's server (Vercel env LINK_SECRET, same value):
    // only manfriday.app's own redirect and link-page routes can count a click
    // or add a sign-up. Unset = links still redirect, nothing is counted.
    LINK_SECRET: v.optional(v.string()),
  },
});

export default app;
