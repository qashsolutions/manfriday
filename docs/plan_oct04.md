# Man Friday — build + marketing checklist (from 4 Oct 2026)

Working rules: one phase at a time, top to bottom. Every item has an acceptance
test, because "done" means a user can do the thing on manfriday.app, not that
code exists. Progress and decisions are tracked in `docs/scratchpad.md`.

Status key: `[ ]` not started · `[~]` in progress · `[x]` done · `[!]` blocked

---

## Phase 0 — unblock the current week

- [x] Site favicon + app icons, same artwork as the TikTok app icon (TikTok rejected the update over this)
- [x] Resubmit the TikTok app with `design/manfriday-icon-1024.png` — **resubmitted 12 Dec 2026** (user approved; icon re-uploaded, since returning to Draft drops it), after the site logo became the same tile (commit 3b72d65). Waiting on TikTok's review.
      *Accept: TikTok review shows "in review", not rejected.*
- [x] **Railway credit runs out ~7 Oct** — it did; worker was down 7 Oct–21 Nov. Upgraded to Hobby ($5/mo) 21 Nov; smoke render passed the same day. Was: (dashboard showed "2 days or $4.40 left" on 5 Oct). When it does, the `manfriday` worker stops and every brief and render stops with it, mid-pilot. Hobby plan is ~$5/mo on project man-friday. — **user action, now time-critical**
- [x] Resend account + API key, with `ALERT_EMAIL` and `ALERT_FROM` set. Verified 4 Oct: alert delivered.
- [x] **manfriday.app verified in Resend** (4 Oct). DKIM TXT plus the two sending CNAMEs added at Hostinger; MX left alone, so admin@manfriday.app still receives. `ALERT_FROM` removed — alerts now send from alerts@manfriday.app and were delivered. We can email testers, not just ourselves.

## Phase 1 — before anyone else is invited

### 1a. Decide the auth instance FIRST (added 4 Oct — this was missed)

Inviting outsiders is not a pure code task. We are still on a Clerk
**development** instance, and that carries consequences for real testers:

- Clerk's emails carry a "development" prefix, and sign-in pages sit on an
  `accounts.dev` domain — it looks untrustworthy to someone you just invited.
- Google and GitHub sign-in use Clerk's **shared** OAuth credentials in
  development, so the consent screen is not ours.
- Development instances are capped at 100 users and lower rate limits.
- **User data does not transfer between instances.** Everyone who signs up on
  development has to register again at launch, and their Clerk ID changes — which
  orphans their Convex rows (brand, concepts, posts, Stripe customer) unless we
  write an email-to-ID remap.
- Passkeys and MFA are paid features in production (~$25/mo). Our own rule (D4)
  requires a passkey or 2FA **before** any social account can be connected, so
  without the paid plan the connect step — and therefore publishing — is blocked.

Two honest options:

- [ ] **Option A — move to a Clerk production instance now.** Paid plan, our own
      Google and GitHub credentials, DNS records for the Clerk domain, new keys in
      Vercel, `CLERK_JWT_ISSUER_DOMAIN` updated in Convex, the `convex` JWT
      template recreated, and the self-serve deletion switch turned on again.
      *Cost: ~$25/mo and an hour or two, most of it DNS and dashboard work.*
- [x] **Option B — pilot on development, knowingly (chosen 4 Oct).** One or two
      weeks with friendly testers who are told their account is temporary. If it
      goes well we move to production (Option A) and build an email-to-ID remap
      so nothing they made is lost.

### 1b. Build

- [x] **Beta invites.** Operator screen at `/admin`: send an invite, see its status, revoke it. Clerk sends the email and owns the sign-up link; every call is gated on the team flag, so a normal account cannot invite anyone.
      *Accept: an invited address can sign up; an uninvited one cannot.*
- [x] **Invite-only sign-up turned on** (Clerk → Configure → Access mode, Development instance), 4 Oct.
      *Verified 4 Oct: invite-only mode and invitations are available on all Clerk plans; allowlist/blocklist is the paid one, which we do not need.*
- [x] **Tester allowance: 25 videos.** `admin:setVideoGrant` replaces the 3 free videos for a named account; the meter and the at-zero sheet both respect it. Set to 25 for the founder account on 4 Oct.
- [x] **In-app feedback.** A "Something wrong?" button on every app screen; the message is stored, tagged with the screen they were on, and raised as an alert.
- [x] **Failure alerting.** A failed render, a failed brief and a failed post each raise an alert, recorded in the database and visible at `/admin`. Emails go out through Resend as soon as `RESEND_API_KEY` is set; until then nothing is lost and `alerts:flush` sends the backlog.
      *Accepted 4 Oct: a live alert was delivered to the operator inbox through Resend; the failure wiring (render, brief, post → alert naming the user) is covered by tests.*
- [ ] **Say the limits in the invite itself:** TikTok posts arrive as drafts until TikTok approves the app, and all users share roughly 6 YouTube uploads a day until the quota audit clears.
- [x] **Product email.** Five messages, each sent once, each with a one-click unsubscribe in the footer:
      welcome (first sign-in), "your first videos are ready" (3+ previews of a batch), "your video is live / waiting in TikTok" (first platform to succeed), "one video didn't render" (permanent failure, says the allowance was given back), and a Monday digest of last week's clicks and views (skipped for anyone who posted nothing).
      *Accepted 4 Oct: welcome, render-failed and post-draft each delivered live to a real inbox from friday@manfriday.app; unsubscribe, once-only sending and digest-skipping covered by tests.*
- [~] **Timed fresh-user walkthrough** — needs the user to sign in as a new account; everything else in Phase 1 is done. on an account without the team flag: paste URL → keep → schedule → posted.
      *Accept: written log of every step with timings and every moment of confusion.*
- [~] Fix whatever that walkthrough exposes before sending a single invite. (5 Oct: eight defects found and fixed — invited sign-up could never complete, the account modal's columns overlapped, /admin had no link, the sign-in redirect lost its destination, the markets sheet hid half the languages and would not scroll, the pick card printed its hook twice, every public page scrolled sideways on a phone, and the marketing header carried an avatar nobody asked for.)

## How the work runs from here — two tracks, in parallel

Marketing is not a phase that starts when building stops. From 5 Oct the build
track and the marketing track run at the same time, because the product *is* a
marketing tool: everything we ship can be demonstrated by using it on ourselves
and on prospects the same week.

**Track A — build** (below, Phases 2–4, in that order). Ships continuously.

**Track B — marketing** (Phase 5, reordered below). Runs every week from now,
not after launch.

**Track C — production gates** (Phase 6). Dated by when testers become customers.

### The weekly rhythm

| When | Build | Marketing |
|---|---|---|
| Monday | pick the week's build item | pick the week's 3–5 teardown targets (one language each) |
| Daily | ship | Man Friday posts about Man Friday, from its own accounts |
| Thursday | deploy + verify | send the teardowns the user asked for |
| Friday | EOD checkpoint agent | update the scorecard below |

### The scorecard (one table, updated Fridays in `docs/scratchpad.md`)

| Metric | Why it is the one that matters |
|---|---|
| Posts we published | the only input we fully control |
| Views on them | reach, not success |
| **Clicks to manfriday.app** | our own north star, measured with our own tracked links |
| Signups | conversion of that attention |
| Activated (pasted a URL) | the first real product moment |
| Kept ≥1 video / published ≥1 post | the moment the product worked for them |
| Feedback + failures | what to fix before more people arrive |

Everything in Track B is measured with our own product's attribution. If we
can't see which post earned a signup, we are selling something we don't use.

## Phase A1 — keep it and it's on your calendar (done 4 Oct)

- [x] A kept video books its own slot when its render finishes: **17:30 in the
      user's own time zone, one video a day**, never within 15 minutes of now,
      and moved to the next open day when the shared YouTube ceiling is full.
      Silent by design — no connected account, or nothing free for a fortnight,
      leaves the video in "ready to schedule" instead of failing at the user.
      Settings → Posting turns it off; the Calendar still changes or cancels
      anything. Time-zone arithmetic (DST, India's half-hour offset, month ends)
      lives in `lib/schedule.ts` with its own tests.
      *Accepted: 87 Convex tests including a two-video spacing case.*
- [x] **Nothing posts without a yes.** Friday schedules, the user confirms. Publishing
      is blocked until that specific post is approved — checked when selecting due
      publications and again at the moment of upload. Pressing Schedule yourself counts
      as the confirmation; an auto-scheduled video shows an amber "NEEDS YOUR OK" chip,
      a per-post Approve button and an Approve all bar, and an email asks for it.
      Approval can be withdrawn while the post still waits. The compliance guard fails
      the build if either check disappears (YouTube rule 2).

## Phase 2 — the format gap the research exposed

A live scan of 16 breakout posts in the solo-builder niche (4 Oct): 14 of 16 show a
human face, and the dominant tech format is a face next to the software actually
moving. We can produce neither the face nor the moving software.

- [ ] **Screen-recording b-roll.** Drive a headless browser through the user's own product and capture the clicks as video; use it where we currently use a static screenshot. Deterministic, no model, no new legal exposure.
      *Accept: a hook video whose middle section is the user's product in motion.*
- [ ] **Music bed** for slideshows and hook videos, from a licensed library.
      *Accept: every format ships with audio under the voice; licence recorded in the repo.*
- [ ] **Comment-gated call to action** as a caption option ("comment X and I'll send it"), paired with the tracked link.
      *Accept: selectable per concept, and the wording lands in both platforms' captions.*

## Phase 3 — what the user gets to see (the discovery layer)

- [ ] **Your own winners loop.** Rank the user's posts by clicks, name the pattern they share, bias the next drafts toward it.
      *Accept: after 10+ posts, the app states which pattern earns the most clicks for that user, and drafts shift measurably.*
- [ ] **Two-door onboarding.** "Paste your product URL" or "Show me what's working in my niche".
      *Accept: a signed-out visitor can browse the library before giving a URL.*
- [ ] **Library browse, free.** 141 curated templates, filtered by niche, format and hook pattern, each with its reference post and real numbers. Browsing is free; turning one into a video draws on the allowance exactly like a keep.
- [ ] **Example niche** so a signed-out visitor sees real output without burning a render.
- [ ] **Brand kit.** Lift colours, fonts and logo from the user's site once; every video matches.

## Phase 4 — the "what doesn't work" study (needs credits)

Outlier search only returns winners, so it cannot answer this. The valid method is a
representative sample.

- [ ] Pick 20 indie-builder accounts across TikTok, Instagram and Shorts.
- [ ] Pull each one's full library; compute that creator's median.
- [ ] Study the bottom quartile: which formats, hooks and lengths underperform **for the same creator who also has hits**.
- [ ] Write the findings into the template library as negative rules (what Friday should stop drafting).
      *Budget: ~5 credits per account, so ~100 credits. 68 now, 150 on 8 Oct.*

## Phase 5 — the marketing engine, running in parallel from 5 Oct

Ordered by what we can do *this week* with what exists, not by ambition.

### What this is NOT

Never, on any account we own or operate for a customer: bought or "warmed"
accounts, bulk account creation, near-duplicate accounts reposting the same
video, engagement pods, bots, or any automation that runs accounts we do not
own. TikTok's rules permit multiple accounts but prohibit exactly these
behaviours, and we hold YouTube API approval under a signed attestation plus a
TikTok submission in review. Losing either stops publishing for every customer.

### What it is, in order

**B1. Man Friday posts about Man Friday, daily (starts first).** Our own accounts, run by the product. It is marketing, the most credible demo we have, a daily test of the product, and the only way we ever get a case study. Zero dependencies.

**B2. Teardowns — the acquisition motion.** The user pings 3–5 people per language and asks them to share their URL. We return a one-page read of what works and what doesn't on their channel (done by hand with our research tooling until the in-product version is possible), plus videos made for their product in their language. No DMs, no blasts — personal notes only. Every result we're allowed to publish becomes proof.

**B3. Content that compounds.** Weekly blog cadence, the trend library as public indexable pages (an SEO surface and a demo in one), and posts in Portuguese, Spanish and Bahasa where the product already works end to end.

**B4. Proof capture.** Every tester number, with permission, goes on the landing page in place of the borrowed logo walls competitors use.

**B5. Paid creators ($100 × 10).** Only after the teardowns show strangers rate the output. Playbook: `docs/creator-pilots.md`.

**B6. Founding 200 as the affiliate payout.** 30% of a $20 plan is $6 and interests nobody; $200 up front does.

- [ ] **Owned accounts, one per platform per market.** Distinct content per account, never the same video reposted across them.
      *Accept: TikTok, YouTube and (later) Instagram accounts for Man Friday, posting daily.*
- [ ] **Dogfood: Man Friday posts about Man Friday, daily, run by Man Friday.** Marketing, demo and a daily product test in one.
      *Accept: 30 consecutive days posted with no manual editing.*
- [ ] **Paid creator pilot — 10 creators × $100.** Sourced with our own outlier search filtered to under 5,000 followers in the solo-builder niche; each posts one honest video from their own account with the paid-partnership label, and we take the raw file plus Spark Ads rights. Full playbook, rates, screening, outreach template and payback maths: `docs/creator-pilots.md`.
      *Accept: 10 posted videos, each with its own tracked link, judged at 14 days on clicks → signups → paid.*
- [ ] **Spark Ads / whitelisting.** The creator grants a code; the ad runs from the creator's own account. Permission must be agreed before filming, and typically adds 20–50% to the rate.
      *Accept: one creator post running as a Spark Ad with tracked clicks.*
- [ ] **Affiliate or referral.** Pricing note: 30% of a $20 plan is $6, too thin to interest a creator. The Founding 200 offer at $200 up front is the payout worth building on.
- [ ] **Language markets first where the product already works:** Brazil, Indonesia, Spanish-speaking Latin America. India waits for Instagram, because TikTok is banned there.
- [ ] **Blog + calculator pages** continue as the compounding channel.

## Service limits under a 5-tester pilot (checked 4 Oct)

| Service | What the pilot costs | Headroom |
|---|---|---|
| Convex | Worker polling was ~2.6M function calls/month against a **1M free allowance**; adaptive backoff cut it to ~260K. Video files count against 1 GB free storage — 5 testers × 25 videos is roughly half of it. | Fine now; watch file storage |
| FAL | ~2–6¢ a video. 125 videos ≈ $5–8 for the whole pilot. | Fine |
| Clerk | Development instance: 100-user cap, fine for 5. | Fine |
| Railway | One worker container renders sequentially; a render takes ~20–30 s, so ~100/hour. | Fine |
| YouTube | 100 uploads a day **shared by everyone** (Google's uploads bucket since 1 Jun 2026; our code counted 1,600 units an upload and stopped at 6 until 10 Dec). | Fine for the pilot |

- [ ] Watch Convex file storage during the pilot; old preview files are the first thing to prune if it gets close.

## Phase 6 — launch gates

- [ ] Clerk production instance: Pro plan (passkeys + MFA), own Google and GitHub credentials, self-serve deletion switch, production keys into Vercel.
- [ ] Stripe live mode: catalog, webhook, secret key (`docs/billing.md`).
- [ ] Counsel review of /terms and /privacy.
- [ ] Bing Webmaster Tools.

## Phase 7 — build ahead on the founder's real data (added 4 Dec 2026)

Source: a review of the 4 Dec audit (`docs/launch-audit-2026-12-04.md`). The review's
own caveat applies: these are judgments from research, not tested demand. The order
follows dependencies. Nothing measured is worth building until a viewer can tap
through to the product, and today no viewer can (audit B1: 0 clicks on 20 links).
Steps 1, 2 and 5 add screens, so each gets an artboard in `design/` before it is built.
Effort figures are rough guesses.

**Step 1 — the click path** (review #3; audit H1). **Chosen as the first build, 4 Dec.** Everything below depends on it. About 3–5 days.
**Status 4 Dec: all six items built and tested (156 Convex/lib tests, build, YouTube guard); NOT deployed.** Going live needs `LINK_SECRET` in Vercel + Convex, then Convex deploy, then push (that order — the new redirect route sends arguments the old mutation would refuse). Boxes stay open until the acceptance test passes on the live site. TikTok bio-link eligibility still unchecked.
- [ ] **Link-in-bio page per product**: one tile per published video, newest first. Each tile carries that video's own tracked link, so a single bio link still tells us which video sent the visitor.
- [ ] **Email capture on the page, in v1 (user, 4 Dec)**: a waitlist box for the founder, with a privacy and terms update, a CSV export for the founder, and deletion with the account.
- [ ] Settings: copy the page's link, with where it goes (TikTok bio, YouTube channel links). TikTok's bio-link eligibility rules still need checking.
- [ ] TikTok hand-off: the Calendar shows the caption with a Copy button. TikTok's inbox upload can't carry a caption.
- [ ] YouTube uploads are no longer hard-coded private: **default public, changeable in Settings (user, 4 Dec)**. Google stopped forcing unverified projects to private on 2 Nov 2026.
- [ ] Click counts that can be trusted: the public `links.click` mutation becomes server-only; one count per visitor, per link, per day; the owner's own clicks are excluded.
      *Accept: a viewer taps the bio link, picks the video they saw and lands on the product. Analytics shows the click against that video.*

**Step 1b — first day + Today, tailored to the founder's goals** (user, 9 Dec). Needs step 1 live. **Status 10 Dec: design signed off by the user (screens artifact, page "First day + Today (goals)"); build started 10 Dec.** Sign-off, 10 Dec (user): goal cards as drawn; Get ready to post, with the passkey-or-2FA gate enforced before any connect (either one, as D4 locks); where viewers land; Home = Today built now; privacy line says goals tailor the product and, in aggregate, improve it; the Launch goal books a launch run (teaser 5 days before, reveal on the day, demo the day after; each post still needs its own Approve).
- [x] Goal cards on first sign-in, shown while Friday reads the site and drafts (no added wait): six cards, tap up to three in order, skippable. Decided 9 Dec: the six cards as drawn; goals steer the videos as well as the app. *Built 10 Dec (components/app/GoalCards.tsx).*
- [x] A lookup table from goal to: pick mix (hook patterns), the video's closing line, where links land (a landing URL per goal, proposed from the site), link-page emails, and what Today leads with. Goals reach the videos through the existing slot-fill call; no third Claude call site. *Built 10 Dec: lib/goals.ts is the only copy; the worker applies pipeline:goalContext. Launch run and market-language picks included.*
- [x] Home = Today (replaces "Friday's week", never built): today's post with the TikTok hand-off and an "I posted it" tap, yesterday's results led by the top goal, the launch plan, fresh picks. Sign-in lands here, not on Picks. *Built 10 Dec (/today, convex/today.ts).*
- [x] "Get ready to post" after the first keep: passkey or 2FA, connect accounts, link page in the bio (ticks when the bio website is saved or the page gets its first click), emails. *Built 10 Dec (/ready).*
- [x] Settings › What you want: re-rank, launch date, where viewers land (+ markets, posting time). *Built 10 Dec (components/app/GoalSettings.tsx).*
- [x] Deployed 10 Dec (a3f7927: Convex, Vercel, Railway worker; CI green).
- [x] Accept test on the live site: different top goals differ in batch, endings, link target and Today (passed 10 Dec on one account with two goal sets; negative tests passed too — docs/scratchpad.md).
      *Accept: a new account ranks goals during the first render, and its next batch, its video endings, its link target and its Today screen all differ from an account that ranked differently. Measured: keep rate on goal-matched picks against the rest.*
- Settled 10 Dec (user): TikTok bio website is optional (9 Dec); privacy line = tailoring + aggregate improvement; launch runs are booked on their chosen days.

**Step 1c — idea start: test an idea before you have a website** (user, 12 Dec 2026). Plan + design signed off by the user 12 Dec (artboards design/Idea*.dc.html, canvas page 6; commits eeb9cd5, 6e75965). **Status 12 Dec: built and tested locally; not deployed.**
- [x] "No website yet? Test your idea →" under the home URL boxes and on onboarding; the choice rides through sign-up (`?start=idea`).
- [x] Fork (idea / problem) → 3–4 questions with tap-to-choose chips and own words → ONE brief call writes 2–3 pitches (call site 1; 5 a day; same answers reuse it).
- [x] Pitch cards: tick, edit, "Videos in this style did well" from the curated library (real posts only).
- [x] Ten picks shared across the ticked pitches; no styles that need a working product; `IDEA_RULES` (never says it exists); pitch chip on each card.
- [x] Idea page: NOT BUILT YET, the visitor's pitch from `?from=<slug>`, Join the list first; sign-ups keep their pitch.
- [x] Today "Is your idea working?": per pitch; too early until two pitches pass 1,000 views; then X in 10, rounded down.
- [x] Settings for an idea (posting time; goals come back with a website); privacy page lines.
- [ ] Deploy (Convex, then push), then one live run on a test account the user makes and names.
      *Accept: on the test account, the pitches read true, no video says the product exists, a sign-up from a video's link counts for that video's pitch, and Today shows it.*

**Step 2 — sign-ups and sales per video** (review #1). Needs step 1. About 3–4 days.
- [ ] The redirect passes a click ID. A one-line snippet on the founder's site keeps it and reports sign-up and purchase events back to us.
- [ ] Later option: a Stripe connection. Still to research: what access Stripe grants, and whether the click ID can ride in checkout metadata.
- [ ] Terms and privacy: we would process events about the founder's visitors, and the snippet's cookie falls under the founder's own consent banner.
      *Accept: a test purchase on a demo site shows against the video that sent it.*

**Step 3 — drafts from what actually happened** (review #2). Independent of steps 1–2. About 3 days.
- [ ] Inputs: a changelog page or RSS feed, and GitHub releases from a public repo URL. Stripe milestones wait for step 2's Stripe decision.
- [ ] Each event becomes a dated fact on the brief. Slot-fill may claim only what the facts and events say. Still two Claude call sites, no third.
      *Accept: a new GitHub release produces a pick that names it accurately, with no invented numbers.*

**Step 4 — real product footage** (review #6). This is Phase 2's "screen-recording b-roll", moved up. About 3–5 days.
- [ ] Extend the existing phone-width page capture (`scrape.capture_page_shots`) to record video of the site in use: scrolling, opening menus, public pages only for now.
      *Accept: a hook video whose middle is the product moving.*

**Step 5 — picks inside ChatGPT and Claude** (review #5). About 5+ days.
- [ ] An MCP server: today's picks, keep, skip, status. Approving an upload stays a human tap (YouTube rule 2): the assistant can't approve, it hands back a one-tap approval link.
      *Accept: a user keeps a pick from Claude and approves it from the link.*

**Step 6 — close the loop** (review #4, #7, #8). Needs real click and sign-up data from steps 1–2.
- [ ] Winner variants: three new takes on the best performer, each with a new hook. Never a repost.
- [ ] Per-market results: clicks and sign-ups by language for the same pick (needs native-speaker checks, audit D5).
- [ ] Weekly "what Friday learned", added to the Monday digest. Daily nudge by email now. Phone push needs the site to be an installable app, and today there is no manifest or service worker.
      *Accept: after 10+ posts, Friday names the winning pattern and the next batch shifts toward it.*

**Not in this phase:** the audit's other launch fixes stay open in the audit file: AI labels (H5), fact and originality checks (H2/H3), and site wording (H6). The YouTube quota code (H1/A5) was fixed 10 Dec: uploads count against their own 100-a-day bucket.
**After the features:** reprice the Founding plan to at least 50% margin at full use (user, 4 Dec). Start from measured cost per video: FAL and Sarvam bills are needed (audit F1/F3).

## Waiting on others

- TikTok app review (icon fix done; resubmission pending).
- YouTube quota audit, submitted 12 Sep; outcome unknown. All users share Google's default 100 uploads a day; the project's actual figure is on the Cloud console's Quotas page.

## Sources for the policy and rate claims

- TikTok, Integrity and Authenticity: https://www.tiktok.com/safety/en/policies-and-engagement/integrity-authenticity
- TikTok whitelisting / Spark Ads mechanics: https://insense.pro/blog/tiktok-whitelisting
- UGC creator rates 2026: https://influee.co/blog/ugc-price · https://joinbrands.com/blog/ugc-creator-rates/
