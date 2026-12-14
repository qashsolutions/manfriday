import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const youtubeVisibility = v.union(v.literal("public"), v.literal("unlisted"), v.literal("private"));

// What the founder wants from Friday (lib/goals.ts; plan Phase 7 step 1b).
export const goalKey = v.union(
  v.literal("firstUsers"),
  v.literal("launch"),
  v.literal("markets"),
  v.literal("customers"),
  v.literal("buildInPublic"),
  v.literal("everyDay"),
);
// "date": the founder typed their own launch day (Settings › Pick a date).
export const launchWhen = v.union(v.literal("out"), v.literal("week"), v.literal("twoWeeks"), v.literal("month"), v.literal("unsure"), v.literal("date"));
export const launchRole = v.union(v.literal("teaser"), v.literal("reveal"), v.literal("demo"));
// Idea start (no website yet; lib/idea.ts): the answers, and the 2–3 pitches
// Friday wrote from them. A pitch is one way to sell the idea (idea start) or
// one product idea (problem start); "on" = the founder is testing it.
export const ideaMode = v.union(v.literal("idea"), v.literal("problem"));
export const ideaAnswers = v.object({
  idea: v.optional(v.string()),
  who: v.optional(v.string()),
  problem: v.optional(v.string()),
  now: v.optional(v.string()),
  different: v.optional(v.string()),
});
export const ideaPitch = v.object({ id: v.string(), name: v.string(), promise: v.string(), audience: v.string(), on: v.boolean() });
const landingUrls = v.object({
  firstUsers: v.optional(v.string()),
  launch: v.optional(v.string()),
  markets: v.optional(v.string()),
  customers: v.optional(v.string()),
  buildInPublic: v.optional(v.string()),
  everyDay: v.optional(v.string()),
});

// Friday Internals · contract 1 (+ learning-loop tables from contract 4),
// updated for D4v4/D5v5: Free tier (no timed trial; card only at checkout),
// two tiers × four terms, videos/month as the visible unit, Founding (100 since 10 Dec 2026), pause. Key choices: publications are normalized away
// from posts (one post → N platform publications); the render queue lives in
// the DB (Python worker long-polls renderJobs); credits are an append-only
// ledger with users.credits as cache; YouTube's daily quota gets its own
// transactional counter table.

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    email: v.string(),
    foundingNumber: v.optional(v.number()), // 1–FOUNDING.cap; cleared if the member leaves early
    tier: v.optional(v.union(v.literal("solo"), v.literal("studio"))),
    term: v.optional(
      v.union(
        v.literal("monthly"),
        v.literal("quarterly"),
        v.literal("annual"),
        v.literal("threeYear"),
      ),
    ),
    plan: v.union(
      v.literal("free"),
      v.literal("trial"),
      v.literal("active"),
      v.literal("paused"),
      v.literal("canceled"),
      v.literal("none"),
    ),
    trialEndsAt: v.optional(v.number()),
    cardAddedAt: v.optional(v.number()), // D4v4: card appears only at paid checkout
    pausedUntil: v.optional(v.number()), // pause ≤3 days; days added to term
    stripeCustomerId: v.optional(v.string()),
    // ── billing (M4, 16 Sep 2026) — written only by convex/billing.ts ──
    stripeSubscriptionId: v.optional(v.string()),
    accessEndsAt: v.optional(v.number()), // Founding: purchase + 3 years (+ paused days)
    cancelAt: v.optional(v.number()), // subscription set to end at period end
    paymentFailedAt: v.optional(v.number()), // last invoice failed; cleared when one is paid
    periodAnchorAt: v.optional(v.number()), // monthly allowance resets on this day of the month
    periodStartsAt: v.optional(v.number()), // start of the allowance month videosUsedThisPeriod counts
    topupVideos: v.optional(v.number()), // bought top-up videos left; used after the monthly allowance
    lastPauseStartedAt: v.optional(v.number()),
    // ── leaving early + moving up (10 Dec 2026, convex/leave.ts) ──
    // Start of the subscription period the latest payment covers (Stripe's item
    // period start when a paid period begins; a pause's trial doesn't move it).
    termStartsAt: v.optional(v.number()),
    // Which tier was in force from when: each month of an early leave is
    // charged at the monthly price of the tier it began on. Last 24 entries.
    planLog: v.optional(v.array(v.object({ at: v.number(), tier: v.union(v.literal("solo"), v.literal("studio")) }))),
    // The Founding payment, and the plan it was moved from (with credit).
    founding: v.optional(
      v.object({
        paidAt: v.number(),
        cents: v.number(), // charged at checkout, after any credit
        paymentIntentId: v.optional(v.string()),
        creditCents: v.number(),
        tier: v.union(v.literal("solo"), v.literal("studio")),
        from: v.optional(
          v.object({
            subscriptionId: v.string(),
            termStartsAt: v.number(),
            termCents: v.number(),
            steps: v.array(v.object({ at: v.number(), tier: v.union(v.literal("solo"), v.literal("studio")) })),
          }),
        ),
      }),
    ),
    leavingAt: v.optional(v.number()), // an early leave in progress (refund being issued)
    leftAt: v.optional(v.number()),
    leftRefundCents: v.optional(v.number()),
    // Team test account: unlimited videos, no allowance charge. Billing flows still
    // work so checkout can be tested. Set only via internal admin:setSuperUser.
    superUser: v.optional(v.boolean()),
    // Beta testers: replaces the 3 free videos with a larger one-time allowance.
    // Set only via internal admin:setVideoGrant.
    videoGrant: v.optional(v.number()),
    // Guest (friend tester) account: deleted, data and sign-in both, at this time.
    // Set on first sign-in from a guest invite (guests.ts); cleared if they pay.
    guestExpiresAt: v.optional(v.number()),
    // Deletion in progress (account.ts purge runs in batches until the row is gone).
    deletingAt: v.optional(v.number()),
    signupListsOpenUntil: v.optional(v.number()), // sign-up lists readable (passkey/2FA checked); a scheduled job clears it (signupLock.ts)
    // "Keep it and it's on your calendar" — on unless the user turns it off.
    autoSchedule: v.optional(v.boolean()),
    // How YouTube uploads go up (Settings › Posting). Absent = public, the
    // default since 4 Dec 2026; each post copies it and can change it before it goes out.
    youtubeVisibility: v.optional(youtubeVisibility),
    // Product email: one welcome per account, an unsubscribe token, and the opt-out.
    welcomeEmailedAt: v.optional(v.number()),
    emailToken: v.optional(v.string()),
    emailOptOut: v.optional(v.boolean()),
    credits: v.number(), // cached sum of creditLedger (internal metering)
    videosUsedThisPeriod: v.number(), // rendered videos this period (the visible unit); lifetime on Free
    avatarVideosUsedThisPeriod: v.optional(v.number()), // deprecated 15 Sep 2026 (sub-caps dropped); unused
    timezone: v.string(), // IANA; publish slots resolve here
    // Stripe's created time (ms) of the newest subscription event applied. Stripe
    // doesn't promise delivery order: an older event arriving later is ignored.
    stripeEventAt: v.optional(v.number()),
    // When this user last asked for a presenter-photo upload URL: setPresenter
    // only accepts an image stored after it (not anyone else's file).
    presenterUploadAt: v.optional(v.number()),
    // Clerk didn't vouch for the email at sign-up (no email_verified claim):
    // invites and grants for that address wait until it does.
    emailUnverified: v.optional(v.boolean()),
    // "Edit the words" redraws today (UTC day): each one jumps the shared
    // render queue, so there's a daily ceiling (WORD_EDITS_PER_DAY in feed.ts).
    wordEdits: v.optional(v.object({ day: v.string(), count: v.number() })),
    // When Friday books a kept video: minutes after local midnight (absent = 17:30).
    // Chosen with the "Every day" goal (Settings › What you want).
    postMinutes: v.optional(v.number()),
    // Idea briefs asked for today (UTC day): each is one Claude call (IDEA_BRIEFS_PER_DAY).
    ideaBriefs: v.optional(v.object({ day: v.string(), count: v.number() })),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"])
    .index("by_emailToken", ["emailToken"])
    .index("by_guestExpiresAt", ["guestExpiresAt"])
    .index("by_stripeCustomerId", ["stripeCustomerId"])
    .index("by_foundingNumber", ["foundingNumber"]),

  brands: defineTable({
    // the brand brief (Claude call site 1 output; user edits it)
    userId: v.id("users"),
    url: v.string(),
    name: v.string(),
    oneLiner: v.string(),
    audience: v.array(v.string()),
    tone: v.array(v.string()),
    niche: v.string(),
    language: v.string(), // D6: per-brand content language (en, es, pt-BR, id, hi, …)
    // D6 v3 (docs/language-ux.md): how Indic languages sound, and the
    // brand's other markets for the "also in" sheet (inferred, user-editable).
    languageStyle: v.optional(v.union(v.literal("code-mixed"), v.literal("native"), v.literal("roman"))),
    markets: v.optional(v.array(v.string())),
    screenshotIds: v.array(v.id("_storage")), // scraped product shots for slides
    // Phone-width captures of the site, top to bottom (1080 wide, one screen each):
    // the b-roll after the hook, full-bleed instead of a shrunken share image.
    pageShotIds: v.optional(v.array(v.id("_storage"))),
    // Facts the site itself states (numbers, customers, features). Slot-fill may
    // only use figures from here — never invented ones. User-editable.
    facts: v.optional(v.array(v.string())),
    // The trend-library niche this brand draws references from (a library slug),
    // or "none" when the library has nothing from its space yet. User-editable.
    trendNiche: v.optional(v.string()),
    // D2 (amended 14 Sep 2026): the presenter is the user's own uploaded photo —
    // animated for the hook of avatar videos. Consent timestamp = the user
    // attested it is them (or someone who gave written permission).
    presenterImageId: v.optional(v.id("_storage")),
    presenterConsentAt: v.optional(v.number()),
    // Presenter voice for every format (TTS): explicit user choice, never inferred.
    voice: v.optional(v.union(v.literal("female"), v.literal("male"))),
    status: v.union(v.literal("analyzing"), v.literal("ready")),
    briefVersion: v.number(), // bumped on user edit; concepts pin it
    // The link page, manfriday.app/p/<linkHandle>: the one link viewers can tap
    // (bio / channel links). Unique; set from Settings. linkEmails = the page
    // shows the email sign-up box (off until the founder turns it on).
    linkHandle: v.optional(v.string()),
    linkEmails: v.optional(v.boolean()),
    // What the founder says their TikTok bio links to (optional; Settings › Link page).
    // Unset: TikTok captions end with the product's address instead of "Link in bio".
    tiktokBio: v.optional(v.string()),
    // What the founder wants (goal cards, Settings › What you want): up to three,
    // most important first. goalsAt = when they answered or skipped the cards.
    goals: v.optional(v.array(goalKey)),
    goalsAt: v.optional(v.number()),
    // "Launch something new": when, as a chip; day = the founder's local launch
    // day for the dated chips. setAt marks which launch-run picks belong to it.
    launch: v.optional(v.object({ when: launchWhen, day: v.optional(v.string()), setAt: v.number() })),
    // Where a viewer's tap lands, per goal, when the founder chose it; the top
    // goal decides (lib/goals.ts landingFor).
    landing: v.optional(landingUrls),
    // Sign-up and pricing pages found on the site at scrape time (proposals).
    siteLinks: v.optional(v.object({ signup: v.optional(v.string()), pricing: v.optional(v.string()) })),
    // Set on a brand made from an idea instead of a website (lib/idea.ts). Its
    // url is then its own idea page, manfriday.app/p/<linkHandle>, which says
    // the product isn't built yet and collects sign-ups. chosenAt = when the
    // founder ticked the pitches to test (videos are drafted after that).
    idea: v.optional(v.object({ mode: ideaMode, answers: ideaAnswers, pitches: v.array(ideaPitch), chosenAt: v.optional(v.number()) })),
  })
    .index("by_userId", ["userId"])
    .index("by_linkHandle", ["linkHandle"]),

  // Link-page addresses a founder moved away from. The old address is already
  // in bios and video descriptions, so it stays theirs and redirects to the
  // current one; nobody else can take it. Kept 5 per account; on account
  // deletion every address (current one too) is held 90 days, then released.
  retiredHandles: defineTable({
    handle: v.string(),
    userId: v.optional(v.id("users")), // unset once the account is deleted
    releaseAt: v.optional(v.number()), // set once the account is deleted
  })
    .index("by_handle", ["handle"])
    .index("by_userId", ["userId"])
    .index("by_releaseAt", ["releaseAt"]),

  trendTemplates: defineTable({
    // the curated library
    slug: v.string(),
    format: v.union(
      v.literal("slideshow"),
      v.literal("hook_video"),
      v.literal("avatar"),
    ),
    niches: v.array(v.string()),
    hookPattern: v.string(), // "confession-turn", "pov", "listicle", …
    refUrl: v.string(), // link only — reference video is NEVER rehosted
    refStats: v.object({
      platform: v.string(),
      views: v.number(),
      capturedAt: v.number(),
    }),
    structure: v.any(), // templateSpec v1.1 JSON — see contract 2
    specVersion: v.number(),
    engagementScore: v.number(), // curation-time score, drives matching
    active: v.boolean(),
  })
    .index("by_slug", ["slug"])
    .index("by_format", ["format"])
    .index("by_active_and_engagementScore", ["active", "engagementScore"]),

  concepts: defineTable({
    // one generated candidate
    userId: v.id("users"),
    brandId: v.id("brands"),
    templateId: v.id("trendTemplates"),
    briefVersion: v.number(),
    specVersion: v.number(),
    language: v.string(), // pinned at generation time (brand language then)
    languageStyle: v.optional(v.union(v.literal("code-mixed"), v.literal("native"), v.literal("roman"))),
    variantOf: v.optional(v.id("concepts")), // "also in" variant of a kept concept
    status: v.union(
      v.literal("draft"),
      v.literal("preview_ready"),
      v.literal("kept"),
      v.literal("skipped"),
      v.literal("render_queued"),
      v.literal("rendered"),
      v.literal("failed"),
    ),
    slots: v.any(), // call site 2 output, schema-validated at generation
    previewThumbId: v.optional(v.id("_storage")),
    videoId: v.optional(v.id("_storage")),
    batchId: v.string(), // groups one generation batch
    costCents: v.number(), // running media+LLM cost, for telemetry
    // Which allowance paid for this video, so a failed render can give it back.
    billedFrom: v.optional(v.union(v.literal("free"), v.literal("plan"), v.literal("topup"), v.literal("unlimited"))),
    billedPeriodStartsAt: v.optional(v.number()),
    swipedAt: v.optional(v.number()),
    // Part of the founder's launch run: booked on its role's day when kept.
    launchRole: v.optional(launchRole),
    // At the swipe: did this pick serve the founder's goals? (success check:
    // keep rate on goal-matched picks against the rest)
    goalMatched: v.optional(v.boolean()),
    // Idea brands: the pitch this video tests (brands.idea.pitches[].id).
    pitchId: v.optional(v.string()),
  })
    .index("by_userId_and_status", ["userId", "status"])
    .index("by_batchId", ["batchId"])
    .index("by_brandId", ["brandId"]),

  pipelineRequests: defineTable({
    // "Friday's first day": user submits a URL; the Python worker runs
    // scrape -> brief -> match -> slot-fill -> concepts (reusing M1 code).
    userId: v.id("users"),
    url: v.string(),
    // kind "variant": re-slot-fill one kept concept in another language
    // (docs/language-ux.md §2); url is the brand url for logging only.
    // kind "idea": write the pitches for an idea (no website); url is "" and
    // the answers ride in `idea`. The brand is made when they are written.
    kind: v.optional(v.union(v.literal("generate"), v.literal("variant"), v.literal("idea"))),
    idea: v.optional(v.object({ mode: ideaMode, answers: ideaAnswers })),
    conceptId: v.optional(v.id("concepts")),
    language: v.optional(v.string()),
    languageStyle: v.optional(v.union(v.literal("code-mixed"), v.literal("native"), v.literal("roman"))),
    status: v.union(
      v.literal("pending"),
      v.literal("claimed"),
      v.literal("analyzing"),
      v.literal("drafting"),
      v.literal("done"),
      v.literal("failed"),
    ),
    brandId: v.optional(v.id("brands")),
    batchId: v.optional(v.string()),
    error: v.optional(v.string()),
    claimedBy: v.optional(v.string()),
    claimedAt: v.optional(v.number()),
    // "also in" variants are charged when requested; refunded if the request fails.
    billedFrom: v.optional(v.union(v.literal("free"), v.literal("plan"), v.literal("topup"), v.literal("unlimited"))),
    billedPeriodStartsAt: v.optional(v.number()),
    previewsEmailedAt: v.optional(v.number()), // "your first videos are ready", sent once per batch
  })
    .index("by_status", ["status"])
    .index("by_userId", ["userId"]),

  renderJobs: defineTable({
    // the Python worker's queue
    conceptId: v.id("concepts"),
    kind: v.union(v.literal("preview"), v.literal("final")),
    status: v.union(
      v.literal("pending"),
      v.literal("claimed"),
      v.literal("running"),
      v.literal("done"),
      v.literal("failed"),
    ),
    priority: v.number(), // final > preview; paid > trial
    claimedBy: v.optional(v.string()), // worker instance id
    claimedAt: v.optional(v.number()), // stale-claim reaper uses this
    attempts: v.number(),
    error: v.optional(v.string()),
  })
    .index("by_status_and_priority", ["status", "priority"])
    .index("by_conceptId", ["conceptId"]),

  oauthStates: defineTable({
    // CSRF state for platform OAuth; minted per attempt, single-use, short-lived
    userId: v.id("users"),
    provider: v.union(v.literal("tiktok"), v.literal("youtube"), v.literal("google")),
    state: v.string(),
    used: v.boolean(),
  })
    .index("by_state", ["state"])
    .index("by_userId", ["userId"]),

  socialAccounts: defineTable({
    userId: v.id("users"),
    platform: v.union(v.literal("tiktok"), v.literal("youtube")),
    handle: v.string(),
    platformUserId: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    accessToken: v.string(), // encrypted; touched only in actions
    refreshToken: v.string(),
    expiresAt: v.number(),
    status: v.union(
      v.literal("connected"),
      v.literal("expired"),
      v.literal("revoked"),
    ),
  })
    .index("by_userId", ["userId"])
    .index("by_platform_and_status", ["platform", "status"]),

  posts: defineTable({
    // one scheduling decision
    userId: v.id("users"),
    conceptId: v.id("concepts"),
    publishAt: v.number(),
    captionByPlatform: v.any(),
    liveEmailedAt: v.optional(v.number()), // "your post went out", sent once per post
    // NOTHING publishes without this. Set when the user confirms the post —
    // immediately when they press Schedule themselves, or by tapping Approve on
    // a video Friday scheduled for them. (YouTube attestation: every upload is
    // user-initiated.)
    approvedAt: v.optional(v.number()),
    // YouTube privacyStatus for this upload, copied from the user's setting when
    // the post is made; changeable until it goes out. Absent on posts made before
    // 4 Dec 2026, which were uploaded private.
    youtubeVisibility: v.optional(youtubeVisibility),
  })
    .index("by_userId", ["userId"])
    .index("by_userId_and_conceptId", ["userId", "conceptId"])
    .index("by_userId_and_publishAt", ["userId", "publishAt"]),

  publications: defineTable({
    // one post × one platform (contract 3)
    postId: v.id("posts"),
    accountId: v.id("socialAccounts"),
    platform: v.union(v.literal("tiktok"), v.literal("youtube")),
    status: v.union(
      v.literal("queued"),
      v.literal("publishing"),
      v.literal("live"),
      v.literal("draft_fallback"),
      v.literal("failed"),
    ),
    platformPostId: v.optional(v.string()),
    publishAt: v.number(),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    // TikTok drafts: when the founder said they posted it from their TikTok
    // inbox (Calendar › Posted it). TikTok doesn't tell us, and until then the
    // video isn't public, so it stays off the link page.
    postedAt: v.optional(v.number()),
    // When a pause slid this upload back: the time it would otherwise have
    // gone out. Resuming early slides it forward from here (billing.resumePlan).
    heldFrom: v.optional(v.number()),
    idempotencyKey: v.string(), // = publication _id; adapters retry safely
  })
    .index("by_status_and_publishAt", ["status", "publishAt"]) // scheduler scan
    .index("by_postId", ["postId"])
    .index("by_accountId", ["accountId"]) // purge on disconnect
    // Daily stats refresh: a channel's live videos, newest first (convex/stats.ts).
    .index("by_accountId_and_status", ["accountId", "status"]),

  metrics: defineTable({
    // time-series snapshots per publication
    publicationId: v.id("publications"),
    capturedAt: v.number(),
    views: v.number(),
    likes: v.number(),
    comments: v.number(),
    shares: v.number(),
  }).index("by_publicationId_and_capturedAt", ["publicationId", "capturedAt"]),

  creditLedger: defineTable({
    // append-only; users.credits is a cache
    userId: v.id("users"),
    delta: v.number(), // negative on spend
    reason: v.string(), // "final_render" | "avatar_render" | "monthly_grant" | "call_bonus" | "topup" | …
    refId: v.optional(v.string()),
  }).index("by_userId", ["userId"]),

  feedback: defineTable({
    // "Tell us what broke" from inside the app. Never auto-deleted; read by admin:listFeedback.
    userId: v.optional(v.id("users")),
    email: v.string(),
    page: v.string(),
    message: v.string(),
    handled: v.optional(v.boolean()),
    // Attached by the button (lib/report-context.ts), checked and trimmed by
    // feedback.submit. The pick is recorded only if it is the reporter's own.
    context: v.optional(
      v.object({
        pick: v.optional(
          v.object({
            id: v.id("concepts"),
            status: v.string(),
            format: v.string(),
            language: v.string(),
            batchId: v.string(),
            hasVideo: v.boolean(),
          }),
        ),
        lastError: v.optional(v.object({ message: v.string(), at: v.number(), page: v.string() })),
        device: v.optional(v.object({ userAgent: v.string(), viewport: v.string(), timezone: v.string(), language: v.string() })),
      }),
    ),
  })
    .index("by_handled", ["handled"])
    .index("by_userId", ["userId"]),

  // Free videos used by deleted accounts, so deleting and signing up again
  // doesn't refill the free tier. Holds only a keyed one-way fingerprint of the
  // normalised email (HMAC, secret FREE_REUSE_SECRET), never the address.
  // 12 months, then deleted (crons.ts).
  freeUsage: defineTable({
    fp: v.string(),
    used: v.number(),
    expiresAt: v.number(),
  })
    .index("by_fp", ["fp"])
    .index("by_expiresAt", ["expiresAt"]),

  pendingGrants: defineTable({
    // A tester's allowance set BEFORE they sign up. admin:setVideoGrant writes
    // one of these when no users row exists yet; users:ensureCurrent consumes it
    // on the first sign-in, so the invite → sign-up → 25 videos path needs no
    // hand-timed command. Consumed rows are deleted.
    email: v.string(), // lower-cased
    videos: v.number(),
    // Guest invite (guests.ts): the account becomes a 21-day guest on first
    // sign-in. expiresAt = when the invite link lapses; an unused reservation
    // stops counting toward the guest cap then.
    guest: v.optional(v.boolean()),
    expiresAt: v.optional(v.number()),
  })
    .index("by_email", ["email"])
    .index("by_guest", ["guest"]),

  alerts: defineTable({
    // Something failed that a human should see: a render, a post, a brief.
    kind: v.string(), // "render_failed" | "publish_failed" | "brief_failed" | "feedback"
    message: v.string(),
    userEmail: v.optional(v.string()),
    refId: v.optional(v.string()),
    notifiedAt: v.optional(v.number()), // set once the email is away
  }).index("by_notifiedAt", ["notifiedAt"]),

  stripeEvents: defineTable({
    // Webhook idempotency: an event is applied and recorded in the same mutation.
    eventId: v.string(),
    type: v.string(),
  }).index("by_eventId", ["eventId"]),

  quotaCounters: defineTable({
    // Project-wide YouTube quota per Pacific day (convex/youtubeQuota.ts):
    // "youtube-uploads:2026-12-10" counts uploads; "youtube:2026-12-10" counts other units.
    key: v.string(),
    used: v.number(),
    limit: v.number(),
  }).index("by_key", ["key"]),

  // ── learning loop (contract 4) ──────────────────────────────────────────

  voiceEdits: defineTable({
    // Friday's draft → the user's rewrite; last N ride into call site 2 as few-shots
    userId: v.id("users"),
    brandId: v.id("brands"),
    slotType: v.string(), // "hook" | "slide" | "caption"
    draft: v.string(),
    rewrite: v.string(),
  }).index("by_brandId", ["brandId"]),

  trackedLinks: defineTable({
    // one short link per post, UTM-tagged: manfriday.app/l/<slug>. A link with
    // brandId and no postId is the link page's own "Not sure?" button: clicks
    // that reached the product without picking a video.
    postId: v.optional(v.id("posts")),
    brandId: v.optional(v.id("brands")),
    slug: v.string(),
    targetUrl: v.string(),
    // Running click total (humans only), kept by links.click. Absent on links
    // created before 21 Nov 2026 until their first click after that.
    clickCount: v.optional(v.number()),
  })
    .index("by_slug", ["slug"])
    .index("by_postId", ["postId"])
    .index("by_brandId", ["brandId"]),

  linkClicks: defineTable({
    // the money signal, one row per click
    linkId: v.id("trackedLinks"),
    clickedAt: v.number(),
    referrerPlatform: v.optional(v.string()),
    // Salted hash of (day, IP, browser), made by the redirect route; the salt
    // is server-only and the day is in it, so it can't follow anyone across
    // days. One click per visitor per link per day.
    visitor: v.optional(v.string()),
  })
    .index("by_linkId_and_clickedAt", ["linkId", "clickedAt"])
    .index("by_linkId_and_visitor", ["linkId", "visitor"]),

  linkSignups: defineTable({
    // Emails left on a founder's link page, kept for that founder (CSV export
    // in Settings). Deleted with the list, the brand or the account.
    brandId: v.id("brands"),
    email: v.string(), // lower-cased
    referrerPlatform: v.optional(v.string()),
    visitor: v.optional(v.string()), // same daily hash as linkClicks: the spam brake
    // Idea pages: the video the visitor came from (its tracked-link slug) and
    // that video's pitch, both worked out on the server from ?from=<slug>.
    linkSlug: v.optional(v.string()),
    pitchId: v.optional(v.string()),
  })
    .index("by_brandId_and_email", ["brandId", "email"])
    .index("by_brandId_and_visitor", ["brandId", "visitor"])
    // Counting: by day (Convex ends every index with _creationTime), and per pitch.
    .index("by_brandId", ["brandId"])
    .index("by_brandId_and_pitchId", ["brandId", "pitchId"]),
});
