# Man Friday: answers to the pre-launch audit (4 Dec 2026)

Checked against the code on `main` (commit 1de3bab), the live Convex deployment that serves manfriday.app (`artful-fly-951`, read-only, 4 Dec 2026), the Convex environment (variable names and key prefixes only) and the repo docs. I had no access to the TikTok developer portal, Google Cloud console, Stripe, FAL or Sarvam dashboards. Anything only those can confirm is marked Unknown or Partly verified.

**Status key.** Verified: checked today in code, live data or the live config. Partly verified: written in our docs or notes, but not confirmed at the source. Unknown: not answerable from what I could see; what's needed is stated.

## What matters most

1. **The click promise doesn't work today.** The TikTok caption, which carries the tracked link, is built but never sent to TikTok: the inbox upload sends only the video file. On YouTube, Shorts descriptions don't make URLs tappable at all. The product sets no bio or channel link. Result: 20 tracked links, **0 clicks ever**.
2. **Nothing the product has published is public.** Every YouTube upload is hard-coded `private`. YouTube no longer forces unverified projects to upload privately (reversed 2 Nov 2026), so this is our setting alone. TikTok runs on **sandbox** credentials, so only accounts listed as sandbox target users can connect, and posts arrive as inbox drafts.
3. **Our YouTube quota code is out of date and limits us 16 times below what YouTube allows.** Since 1 Jun 2026 an upload uses its own quota bucket: 1 unit per call, 100 uploads a day by default. Our code still charges 1,600 units per upload against the general 10,000-unit budget, so it stops at 6 uploads a day for all users. CLAUDE.md compliance rule 7 and the guard script encode the old model.
4. **No AI-content label is set on either platform.**
5. **The fact guard and the originality guard are prompt instructions only.** Nothing checks the output. The reference creator's hook is passed word-for-word to the model, and several templates explicitly ask for numbers.
6. **The site advertises a learning loop that isn't built:** "Friday makes more of whatever sent people your way, and quietly retires what didn't."
7. **Real usage is close to zero:** 7 accounts (all team, test or invited), 0 paying customers (the one subscription is Stripe test mode), 7 private YouTube uploads with 5 views in total.
8. **Founding Studio loses money at full use.** Pausing and then resuming early adds about 10% free time on every paid plan.
9. **Legal pages are incomplete.** Governing law, liability and disputes are still open. The privacy policy is missing TikTok detail, retention periods, processor locations, a postal address and a cookie statement. It omits Railway as a processor, and it says we read TikTok performance, which we don't.

---

## A. Platform access

**A1. TikTok audit**
- **Answer:** The audit has not passed. The production app was first submitted on 10 Sep 2026 at 11:37 with video.upload only (Direct Post off). An app update was rejected on 4 Oct because the app icon didn't match the website. The favicon was fixed the same day, but the plan still lists the resubmission as an open action for the owner. Its current portal status is unknown. The live Convex deployment uses the **sandbox** client key (prefix `sb`, checked 4 Dec), and no production key is set.
- **Evidence:** `docs/tiktok-app-config.md` ("Submitted for review 10 Sep 2026 11:37"); `docs/plan_oct04.md` Phase 0 ("[ ] Resubmit the TikTok app … user action"); Convex env `TIKTOK_CLIENT_KEY` prefix `sb`. App ID 7683180632180279303.
- **Status:** Partly verified. **Needed:** a screenshot of the TikTok developer portal's app page (Status, plus History → Review comments).

**A2. TikTok mode and scopes**
- **Answer:** Inbox upload (draft to inbox), not Direct Post. Requested scopes: `user.info.basic`, `video.upload`. `video.publish` is not requested (the sandbox refuses it, and the production submission had Direct Post off). Production approval of any scope is unknown, because the review has not cleared.
- **Evidence:** `convex/oauth.ts:16` `TIKTOK_SCOPES = "user.info.basic,video.upload"`; `convex/publishing.ts` calls `/v2/post/publish/inbox/video/init/` with `source: "FILE_UPLOAD"`.
- **Status:** Verified for what the code requests. Unknown for what TikTok has approved.

**A3. TikTok caps, and what the product does at a cap**
- **Answer:** The binding cap today is the sandbox. Only accounts added under Sandbox → Target Users can authorise the app, so no outside user can connect TikTok at all. TikTok's published limits (developers.tiktok.com, pages updated 26–30 Nov 2026):
  - **Sandbox:** up to 10 target users per sandbox (`/doc/add-a-sandbox`).
  - **Inbox upload (our mode):** "at most 5 pending shares within any 24-hour period" per user, error 403 `spam_risk_too_many_pending_share`, and 6 requests per minute per user token (`/doc/content-posting-api-reference-upload-video`). The docs say nothing specific about unaudited clients in inbox mode.
  - **Direct Post, unaudited:** up to 5 users posting in 24 hours, private accounts only, `SELF_ONLY` visibility (`/doc/content-sharing-guidelines`).
  - **Direct Post, after audit:** "typically around 15 posts per day/creator account", shared across every API client, plus a per-client cap on active creators set from the usage estimate in the audit form (same page).

  Auto-scheduling books one video a day, so the 5-pending cap is reached only if a user schedules several by hand or leaves drafts unposted.

  How the product behaves when TikTok refuses an upload:
  - `rate_limit_exceeded` and 5xx errors are retried after 2, 10 and 60 minutes (3 attempts in total).
  - Any other error is marked failed immediately, including a pending-drafts cap error. The Calendar shows FAILED with TikTok's raw error text, and an operator alert (`publish_failed`) is raised.
  - The user gets no email, and nothing is checked at scheduling time.
  - YouTube is different: scheduling refuses a full quota day and offers the next open slot, and a quota 403 at publish time defers the upload to the next quota day (up to 5 times).
- **Evidence:** `convex/publishing.ts` (`retryable = initResp.status >= 500 || code === "rate_limit_exceeded"`; `finishPublish`; `youtubeCapacity`); `docs/tiktok-app-config.md` ("Sandbox OAuth only works for accounts added under Sandbox settings → Target Users").
- **Status:** Verified for product behaviour. Platform caps: Verified on TikTok's developer pages (4 Dec). What applies to our app specifically is Unknown until the portal shows its review state.

**A4. YouTube verification, audit, and private uploads**
- **Answer:** OAuth verification was approved on 14 Sep 2026 for `youtube.upload` and `youtube.readonly`. The API compliance (quota) audit was submitted on 12 Sep 2026. The repo records no result: as of 4 Oct it was "pending on someone else", and nothing later mentions it. **Uploads are private for every user, because the code hard-codes `privacyStatus: "private"`.** **The platform no longer forces this.** On 2 Nov 2026 Google reversed the July 2020 rule: "Videos uploaded through the `videos.insert` method from unverified API projects are no longer restricted to private viewing mode" (developers.google.com/youtube/v3/revision_history). Private uploads now come only from our own code. So passing the audit is not enough: the code has to change, and the user needs a visibility choice. Separately, the Calendar labels these private uploads "LIVE" and says "Live on your channel", which is misleading.
- **Evidence:** CLAUDE.md pre-build checklist; `docs/google-verification-round2.md`; `convex/publishing.ts` YouTube init body `status: { privacyStatus: "private", selfDeclaredMadeForKids: false }`; `lib/queue-copy.ts` (`live: "LIVE"`, "Live on your channel. Views land here every morning.").
- **Status:** Verified for the code and Google's rule change. Partly verified for the audit: submitted, outcome unknown. **Needed:** Google Cloud console → APIs & Services → YouTube Data API v3 → Quotas, plus any reply in the admin@manfriday.app inbox.

**A5. YouTube quota**
- **Answer:**
  - **What YouTube allows now:** uploads have their own quota bucket. `videos.insert` "uses the dedicated Video Uploads quota bucket (1 unit per call, with default limits of 100 uploads per day and 100 per minute per project)". Every other call shares a separate 10,000 units a day. The change was announced on 1 Jun 2026, after a 4 Dec 2025 cut from about 1,600 to about 100 units.
  - **What our code enforces:** 1,600 units per upload, counted against one 10,000-unit budget. `YOUTUBE_DAILY_QUOTA` is unset in Convex (checked 4 Dec), so the code default applies. That makes **6 uploads a day shared by all users**. The binding limit is our own code, not YouTube.
  - **Increase request:** the 12 Sep audit form asked for 300,000 units a day for `videos.insert`, under the old unit model.
  - **Usage:** the busiest day so far used 1,601 units (one upload), so neither limit has been hit.
  - **To fix:** `convex/youtubeQuota.ts`, the guard script in `validation/compliance/youtube-compliance.mjs` and CLAUDE.md rule 7 all describe the old model. They should count uploads against a 100-a-day bucket, once the project's actual figure is confirmed in the Cloud console.
- **Evidence:** developers.google.com/youtube/v3/docs/videos/insert; developers.google.com/youtube/v3/revision_history (entries for 4 Dec 2025 and 1 Jun 2026); `convex/youtubeQuota.ts`, `convex/publishing.ts` (`UPLOAD_UNITS`); Convex `quotaCounters` (83 days, max used 1,601, limit 10,000).
- **Status:** Verified for our code, usage and Google's published defaults. Unknown for what our project is actually granted: the Cloud console's Quotas page is needed.
- **Fixed 10 Dec 2026:** uploads now count against their own bucket (`youtube-uploads:<day>`, limit `YOUTUBE_DAILY_UPLOADS`, default 100), other calls against the 10,000-unit ledger; guard script and CLAUDE.md rule 7 updated. Google's pages re-checked the same day. The project's actual grant is still unchecked.

**A6. AI-content labels**
- **Answer:** None, on either platform, and nothing is set automatically. The YouTube upload sends only title, description, category, privacy and made-for-kids; it sends no synthetic-media flag. The TikTok inbox upload sends only the file, and the user finishes the post in the TikTok app, so any label is theirs to add. What is synthetic in our videos: the voice-over (ElevenLabs via FAL, or Sarvam) and the AI-written script. The presenter photo is the user's own and is not altered. What the platforms provide and require:
  - **YouTube field:** `status.containsSyntheticMedia` on `videos.insert` and `videos.update`, available since 30 Oct 2024. It uses the same endpoint and no new scope.
  - **YouTube policy:** creators must disclose realistic altered or synthetic content (support.google.com/youtube/answer/14328491). AI-written scripts are exempt ("production assistance … script"). Generic text-to-speech isn't addressed directly.
  - **TikTok field:** `post_info.is_aigc` exists for **Direct Post only**. The inbox upload we use has no such field.
  - **TikTok policy:** generic TTS narration needs no label "when the TTS isn't a recognizable voice of a known individual" (tiktok.com/community-guidelines/en/integrity-authenticity).

  Most of our videos (stock voice, AI script, real screenshots) likely need no label on either platform. That is my reading, not counsel's. Presenter videos, which put the user's real photo with a voice that isn't theirs, are a judgment call the owner should make.
- **Evidence:** `convex/publishing.ts` (both request bodies). A repo search for `containsSyntheticMedia|is_aigc|aigc|AI-generated` finds nothing in the code.
- **Status:** Verified for the code and the platform fields. Partly verified for whether a label is required: that is a policy reading, not counsel's.

**A7. Expired or revoked tokens**
- **Answer:**
  - **YouTube:** the access token is refreshed when it's about to expire. If Google refuses the refresh, or an upload returns 401, the account is marked `expired`, both tokens are wiped and its stored view counts are deleted.
  - **TikTok:** the token is refreshed at publish time. A failed refresh marks the account expired the same way. Gap: if TikTok rejects a token that hasn't expired yet (for example, revoked in the app), the post fails, but the account is not marked expired.
  - **Is the user told?** In the app only. Settings › Connected accounts shows "expired … Reconnect", the Calendar shows a banner ("access expired, so posting there is paused"), and the failed post says "reconnect in Settings, then schedule it again". No email goes to the user; the operator gets an alert. After reconnecting, the user must reschedule by hand.
- **Evidence:** `convex/oauth.ts:343` (`markAuthExpired`); `convex/google.ts`; `convex/publishing.ts`; `components/app/ConnectedAccounts.tsx:89,128`; `app/(app)/calendar/page.tsx:23,103`; `convex/email.ts` has no expiry message.
- **Status:** Verified in code. Not exercised live: the guest-rehearsal results section in `docs/guest-rehearsal.md` is empty.

## B. The click promise

The site says (`components/marketing/Attribution.tsx`): "Every caption carries a tracked link. Views are vanity; clicks are the signal." The product generates one tracked link per post. Whether a viewer can use it depends on the path, below.

**B1. Every path from a video to the product**

| Path | Today |
|---|---|
| TikTok caption | The caption plus link is built and stored, but **never sent**: the inbox upload carries no caption, and the user types one in the app. The Calendar shows the link as text, with no copy button. Even if pasted, TikTok captions don't make URLs tappable (our own code comment says so). |
| YouTube Shorts description | The full `https://manfriday.app/l/<slug>` is in the description. **Not tappable:** "URLs placed in YouTube Shorts comments and Shorts descriptions are non-clickable" (support.google.com/youtube/answer/13748639). What is still tappable: the channel page's links (up to 14), and the "related video" link, which can point only to YouTube content and needs advanced-feature access. Every upload is private anyway. |
| Bio link / channel link | Not set, not suggested, not documented to the user. Our scopes can't write it. |
| Pinned comment | Not built. YouTube comments are outside our declared API use (compliance rule 1). |
| On-screen text / end card | The end card shows a model-written "closing card naming the product". No URL, no short code, no QR code. |
| Typed URL | If a viewer types the product's domain, the visit reaches the product but is not attributed. |
| YouTube "related video" link | Not used. |

- **Evidence:** `convex/publishing.ts` (`createPost` builds `captionByPlatform`; the TikTok init body has only `source_info`); `app/(app)/calendar/page.tsx:240`; `worker/pipeline/build_templates.py` (`cta` slot guidance); `worker/render/formats.py` (end card).
- **Status:** Verified.

**B2. Attributing a click to one video**
- **Answer:** Today it can't be done. Each post gets its own random 7-character slug (`manfriday.app/l/<slug>`). A click is logged, the platform is guessed from the Referer header, and the visitor is redirected to the product with `utm_source=manfriday&utm_medium=social`, without a per-post `utm_content`. If the only tappable link is a single bio link, every click lands on that one link, and per-video attribution is lost.
  The click counts also can't be trusted as they stand:
  - There's no de-duplication, and the user's own clicks count.
  - Bots are filtered by a User-Agent regex only.
  - The `links.click` mutation is public: anyone who knows a slug can call it with `count: true` and inflate the number.
- **Evidence:** `convex/links.ts`; `app/l/[slug]/route.ts`.
- **Status:** Verified.

**B3. Setting the bio or channel link**
- **Answer:** No, the product doesn't set or update either. Our TikTok scope (`user.info.basic`) is read-only, and the YouTube scopes cover upload and read only. Does it need to? For TikTok, yes, at least as guided setup: under inbox upload, the bio is the only tappable route. That alone gives no per-video attribution (see B2). TikTok's eligibility rules for bio links were not checked.
- **Evidence:** `convex/oauth.ts` scopes; no profile-writing code anywhere.
- **Status:** Verified for the product. Unknown for platform eligibility rules.

**B4. Real click data**
- **Answer (live database, 4 Dec):**
  - 27 posts: 26 on the founder account, 1 on a test fixture.
  - 35 platform attempts: YouTube 7 uploaded (all private) + 2 queued; TikTok 24 delivered to the inbox as drafts + 2 queued.
  - YouTube views at the latest daily snapshot: **5 in total** (one video at 5, six at 0).
  - TikTok views: not readable (see E5). Whether any of the 24 drafts was ever posted is unknown.
  - **Tracked links: 20 created, 0 clicks.** The click rate is 0, or undefined.
  - No account other than the founder's has published anything.
- **Evidence:** Convex tables `posts`, `publications`, `metrics`, `trackedLinks`, `linkClicks` (empty).
- **Status:** Verified.

## C. Trend library and originality

**C1. Where data on other creators' videos comes from**
- **Answer:** vidIQ's outlier search, through vidIQ's Claude connector, for TikTok and Instagram posts. Results are parsed by `ingest_vidiq.py`, hand-tagged in `candidates.jsonl` and built into templates by `build_templates.py`. A second intake tool, `curate.py`, fetches public TikTok and YouTube pages with a desktop-browser User-Agent; that is scraping of public page metadata. Whether any live reference came through it is unknown. No official TikTok, Instagram or YouTube API is used for other creators' data. The live library has 214 active templates: references from TikTok 111, Instagram 96, YouTube 1, plus 6 starter templates with placeholder references. For each reference we store the URL, handle, views, followers, outlier ratio, hook text (on-screen, or the spoken opener) and a concept summary. No video or audio is downloaded.
- **Evidence:** `worker/pipeline/ingest_vidiq.py`, `curate.py`, `build_templates.py`; Convex `trendTemplates`.
- **Status:** Verified.

**C2. Do the sources' terms allow this use?**
- **Answer:** Not established. The repo has no licence and no legal review. `curate.py` itself says vidIQ becomes an enrichment provider "when credits/licensing are in place". What vidIQ's terms say (vidiq.com/terms, effective 19 Oct 2026):
  - Use through their MCP or other programmatic interfaces is exempt from the no-database, no-data-mining and no-scraper clauses "when used as documented". Data from other platforms stays "subject to those platforms' terms, including storage limits".
  - Still in force: clause 5(t), no "commercially redistribute the Services or the Materials", and Section 4, the licence "does not include consent to … incorporate the Materials in any data base or other compilation".
  - Showing other creators' titles, hooks, views, outlier ratios and links to our paying users is therefore **not clearly allowed**.

  For the one YouTube-sourced reference, and for anything `curate.py` fetches from YouTube, YouTube's Developer Policies also apply: data about other channels may be kept 30 days at most, derived metrics such as an outlier ratio are not allowed, and scraped YouTube data is not allowed (developers.google.com/youtube/terms/developer-policies). TikTok's and Instagram's terms on fetching their pages (`curate.py`) were not reviewed.
- **Status:** Unknown. **Needed:** counsel, or a written answer from vidIQ on commercial reuse and display of their data inside our product.

**C3. Reuse and similarity**
- **Answer:** No footage, audio or images from reference videos are used. Renders use only the user's site captures, gradients, the user's own photo and text-to-speech. **Wording:** the reference hook's first 80 characters are inserted word-for-word into the instructions sent to Claude (`Reference hook shape: "…"`). The prompt asks for the "shape", but nothing forbids copying. There is **no similarity check**: the only output check is that every slot is present and within its length limit. No similarity limit is defined anywhere.
- **Evidence:** `worker/pipeline/build_templates.py` (the hook slot guidance in all three builders); `worker/pipeline/slots.py` (`_violations`).
- **Status:** Verified.

**C4. How the niche is decided, and how many references per niche**
- **Answer:** The brief call (Claude Opus) picks a free-form `niche` plus a `trend_niche` from the library's list, or "none". The user can change it in Settings › Your product. Matching is rule-based: the reference's engagement score is doubled if its niches include the user's, templates already used for this brand go to the back, and each batch has a fixed format mix (40/30/30 slideshow/hook/presenter, or 50/50 without a presenter photo). Active templates per niche (a template can carry more than one niche):

| Niche | Total | Hook | Presenter | Slideshow |
|---|--:|--:|--:|--:|
| ai-tools | 68 | 46 | 22 | 0 |
| dev-tools | 45 | 32 | 13 | 0 |
| build-in-public | 43 | 19 | 20 | 4 |
| solo-saas | 28 | 14 | 13 | 1 |
| local-services | 27 | 17 | 9 | 1 |
| edtech | 22 | 11 | 11 | 0 |
| productivity-tools | 20 | 11 | 7 | 2 |
| consumer-apps | 20 | 11 | 8 | 1 |
| d2c-ecommerce | 17 | 10 | 7 | 0 |
| b2b-smb | 14 | 5 | 9 | 0 |

  There are **only 6 slideshow templates in the whole library**, yet slideshows are 40–50% of every batch. In most niches, slideshow picks come from other niches or reuse the same few templates with "creative angle #n".
- **Evidence:** `worker/pipeline/brief.py`, `match.py`, `generate.py`; Convex `trendTemplates`.
- **Status:** Verified.

**C5. Credit and link to the reference**
- **Answer:** Yes, in the app. The Picks "Why?" sheet shows "THE ORIGINAL · @HANDLE · PLATFORM", the original hook, its views, how far it beat that creator's usual views (only when 1.5× or more), and a link to the post. Starter templates claim no numbers. Nothing credits the reference in the published post. That fits, because no footage is reused, but see C3 on wording.
- **Evidence:** `components/app/PickSheets.tsx:73–90`; `lib/pick-why.ts`.
- **Status:** Verified in code. Not browser-checked today.

## D. Accuracy of generated content

**D1. What stops untrue claims**
- **Answer:** Prompt rules only. `HONESTY_RULES` in the slot-fill prompt says:
  - numbers may appear only if they are in the brief's `facts`;
  - no invented customers, quotes or events;
  - the maker speaks, never the customer;
  - only features the brief lists.

  The brief prompt says facts must be stated on the site. **Nothing checks the output.** Meanwhile, the template guidance asks for numbers ("specific numbers", "a bold, numeric claim … (revenue, users, days)", "one concrete number", "the proof: a number"). The conflict is settled only by the line "these override every slot's guidance". The test only checks that the prompt contains the rules (`worker/tests/test_review_fixes.py`), not what the model writes. The remaining safeguards are the user: edit before keep, and approval before anything posts.
- **Evidence:** `worker/pipeline/slots.py`, `brief.py`, `build_templates.py` (`PATTERN_GUIDE`, slot guidance).
- **Status:** Verified. How well it works has not been measured: there is no evaluation set.

**D2. Can every claim be traced to the brief or the site?**
- **Answer:** No. Facts are stored as up to 12 short strings on the brand, editable by the user, with no source snippet or URL for each. Drafts carry no reference showing which fact a sentence uses.
- **Evidence:** `worker/pipeline/brief.py` (`facts`); `convex/schema.ts` (brands).
- **Status:** Verified.

**D3. Editing a draft**
- **Answer:** Yes, before keeping. "Edit the words" covers the headline, the voice script, the closing card and the post caption, with length limits. After a keep there is no editing: the user can only discard the video (if it isn't scheduled) or cancel the post.
- **Evidence:** `convex/feed.ts` (`editableSlots`; edit allowed only when `preview_ready`); `components/app/PickSheets.tsx` (`WordsSheet`).
- **Status:** Verified.

**D4. Likeness and voice**
- **Answer:** **Likeness:** only a photo the user uploads (or their profile image), after ticking "This is a photo of me, or of someone who has given me written permission to use their likeness…". The time of consent is stored (`presenterConsentAt`). There is no animation, and the photo is cropped only. **Voice:** stock provider voices, with no cloning. They are ElevenLabs multilingual v2 through FAL (defaults "Rachel" and "Adam") and Sarvam Bulbul v3 speakers for Indic languages. The licence for commercial use of the generated audio rests on FAL/ElevenLabs and Sarvam terms. **No licence review is recorded in the repo.**
- **Evidence:** `components/app/PresenterPanel.tsx:127`; `convex/brands.ts` (`presenterConsentAt`); `worker/render/tts.py:110–116`, Sarvam section.
- **Status:** Verified for the consent flow. Unknown for the voice licence; FAL's, ElevenLabs' and Sarvam's commercial terms are needed.

**D5. Language quality**
- **Answer:** No native-speaker review is recorded for any of the 14 languages. `docs/status.md` notes "Roman-script style untested". Only 20 non-English drafts have ever been generated (Hindi 13, Telugu 2, Portuguese 2, Spanish 2, Tamil 1), all on team accounts. The automated tests check that Indic text is shaped correctly (libraqm), not language quality.
- **Evidence:** Convex `concepts` by language; `docs/status.md`; `worker/tests`.
- **Status:** Unknown. **Needed:** a named reviewer and a sign-off for each language.

## E. Learning loop

**E1. Signals behind "more of what works"**
- **Answer:** None feed drafting today. The product collects keeps and skips, YouTube views, likes and comments (daily) and tracked-link clicks, but picking ignores all of them. The only inputs are each reference's engagement score (its views and outlier ratio), a niche match and a per-brand rotation. Watch percentage is not collected; it would need the YouTube Analytics API, which is outside our declared use. **Site versus product:** the site says "Friday makes more of whatever sent people your way, and quietly retires what didn't" (`Attribution.tsx`) and "Friday watches which posts send people to your product and makes more of those" (`HowItWorks.tsx`). The plan lists "Your own winners loop" as not started, and "More like this" as not built.
- **Evidence:** `worker/pipeline/match.py`; `convex/pipeline.ts` (`templateUseCounts`); `docs/plan_oct04.md` Phase 3.
- **Status:** Verified.

**E2. Thresholds, and the low-click user**
- **Answer:** There is no threshold, because nothing changes. A user with 20 videos a month and almost no clicks gets the same rotation through the library, ranked by reference engagement.
- **Status:** Verified.

**E3. Does the user see why a pick was suggested?**
- **Answer:** Partly. The "Why?" sheet shows the reference post and its numbers, a fixed one-line explanation for each hook pattern, and a note when the trend comes from a different niche. It doesn't explain why the pick fits this product or audience.
- **Evidence:** `lib/pick-why.ts`; `components/app/PickSheets.tsx`.
- **Status:** Verified.

**E4. Learning across users, and disclosure**
- **Answer:** No. Nothing learned from one user affects another, because nothing is learned at all. The privacy policy says only "Product analytics — which features get used and how posts perform, to make Friday better at the job". That is vague, and it doesn't mention any use across users. It also names PostHog and Axiom as processors, but neither is integrated: no code references either.
- **Evidence:** `app/(marketing)/privacy/page.tsx:47`; repo search for posthog/axiom finds only the privacy page.
- **Status:** Verified.

**E5. TikTok numbers we can read back**
- **Answer:** None. We store only TikTok's `publish_id`. Inbox upload returns no video ID until the user posts it, and we have no scope to read video data, so we can't even tell whether a draft was posted. The only TikTok signal possible is a tracked-link click with a TikTok Referer, and B1 shows that link never reaches TikTok.
- **Evidence:** `convex/stats.ts:16` ("TikTok stats need a scope we have not requested — not fetched"); `convex/publishing.ts`.
- **Status:** Verified.

## F. Cost and pricing

**F1. Cost per video**
- **Answer:** Only the Claude cost is measured (from token usage, at the rates hard-coded in `slots.py`/`brief.py`: $5 in and $25 out per million tokens; I didn't check these against Anthropic's current price list). Render and voice costs are a **fixed estimate written into the code**: slideshow 2¢, hook 6¢, presenter 6¢. They are not measured.

  Stored cost per rendered video (live data):

  | Format | Median | Range | Videos |
  |---|--:|--:|--:|
  | Hook video | 7.5¢ | 7–25¢ | 12 |
  | Slideshow | 3.5¢ | 0–5¢ | 20 |
  | Presenter | — | — | 0 rendered so far |

  By provider:
  - **Anthropic:** about 10–20¢ per batch of 10 drafts (brief plus slot-fill), so 1–2¢ a draft. One batch recorded 198¢; the cause is unknown.
  - **FAL / ElevenLabs and Sarvam (voice):** not measured; inside the fixed 6¢.
  - **Railway** ($5/mo Hobby plus usage) and **Convex** storage: not allocated per video.

  An extra language costs a new single-draft Claude call plus a render: about the same as one more video.

  The unit-economics doc (6 Sep) says to recompute from real costs after the first 100 renders. There have been 32, and it hasn't been done.
- **Evidence:** `worker/render/dispatch.py:14` (`FINAL_COST_CENTS`); `worker/pipeline/slots.py`, `brief.py`; Convex `concepts.costCents`; `docs/unit-economics.md`.
- **Status:** Partly verified. **Needed:** FAL and Sarvam billing for real cost per call.

**F2. Free previews: cost and abuse**
- **Answer:** Each submitted URL triggers:
  - one Claude brief (the first time per user and URL);
  - one slot-fill call for 10 drafts;
  - a scrape plus headless-browser page captures;
  - 10 still-image previews (no voice);
  - storage.

  The Claude part runs about 10–20¢ a batch. **Controls today:** sign-up is invite-only (Clerk access mode, since 4 Oct), and guests are capped at 10 at a time, 25 videos and deletion after 21 days. **No limit on preview batches:** `onboarding.submitUrl` has no rate limit and no allowance check, and resubmitting the same URL produces 10 new drafts. The pricing page promises "Unlimited previews in Picks" on every plan, Free included. Once sign-up opens, nothing caps this.
- **Evidence:** `convex/onboarding.ts`; `worker/pipeline/generate.py`; `app/(marketing)/pricing/page.tsx`; `lib/site.ts` (`GUEST`).
- **Status:** Verified.

**F3. Is Founding 200 profitable?**
- **Answer:**
  - **Solo, $200 for 720 videos (27.8¢ a video):** profitable. At full use and about 7.5¢ a video, cost is about $54, before Stripe fees and previews.
  - **Studio, $300 for 3,600 videos (8.3¢ a video):** not profitable at full use. 3,600 × about 7.5¢ is about $270 before Stripe fees, fixed costs and previews. Two previews per keep at 1–2¢ adds $70–145, which makes it a loss. It pays only at low use.

  Our own unit-economics doc already calls Founding "40–120% COGS worst-case … a known, capped CAC bet". The pause loophole (F6) adds about 108 extra days on a 3-year plan. These figures rest on the unmeasured render estimate in F1.
- **Status:** Partly verified.

**F4. Does Free publish, with every format and language?**
- **Answer:** Yes. Nothing in publishing checks the plan, so a Free user who connects an account (passkey or 2FA required) can post their 3 videos. Any format is allowed (presenter needs a photo), and any language: each "also in" language uses one of the 3. **Site versus our own notes:** the Free card lists only "3 videos, once / Unlimited previews / No card", but the page header says "Every plan gets every feature — all formats, both platforms, all 14 languages", and the "Every plan includes" list sits under all three cards. CLAUDE.md (D4) says Free has "no avatar"; the code doesn't enforce that.
- **Evidence:** `convex/publishing.ts` (`createPost`, no plan check); `convex/allowance.ts`; `app/(marketing)/pricing/page.tsx`.
- **Status:** Verified.

**F5. Unused top-ups when a plan ends**
- **Answer:** They stay on the account but can't be used. A lapsed plan shows 0 remaining. They aren't refunded, and they come back if the user subscribes again. Deleting the account loses them. The terms say only "stay available while your plan is active", and are silent on what happens after.
- **Evidence:** `convex/allowance.ts` (`plainMeter`, lapsed branch); `app/(marketing)/terms/page.tsx:32–34`.
- **Status:** Verified.

**F6. Does pause apply to Founding?**
- **Answer:** Yes. Pausing pushes the Founding end date out by the paused days. **Loophole:** "Resume now" keeps the added days (deliberately, per the code comment), so any paid user can pause for 3 days and resume at once, every 30 days. On subscriptions, the next charge moves 3 days later each time while the monthly allowance still refills on schedule: about 10% free. On Founding, that's up to about 108 extra days over 36 months.
- **Evidence:** `convex/billing.ts` (`pausePlan`, `applyPause`, `resumePlan`).
- **Status:** Verified.

**F7. What a Founding customer gets if we shut down**
- **Answer:** Nothing is promised. The terms say Founding is "pay-today, non-cancellable, and non-refundable", with no clause on shutdown, pro-rata refund or data export.
- **Evidence:** `app/(marketing)/terms/page.tsx:29–31`.
- **Status:** Verified.

## G. Legal, privacy, support

**G1. When will the terms be final?**
- **Answer:** No date. The terms (last updated 11 Sep) say "Liability limits, dispute resolution, and governing law are finalised in the counsel-reviewed version before beta launch". The plan lists "[ ] Counsel review of /terms and /privacy" as a launch gate, with no date and no named counsel.
- **Evidence:** `app/(marketing)/terms/page.tsx:69–71`; `docs/plan_oct04.md` Phase 6.
- **Status:** Verified that it's open. Unknown when it will close.

**G2. Privacy policy items**

| Item | Status |
|---|---|
| TikTok handling at YouTube's level of detail | **Not done.** Two sentences. They also claim tokens are used "to read the performance of those posts", but no TikTok performance is read (E5). |
| Retention for analytics and logs | **Not done.** Only YouTube count snapshots (30 days) and problem reports are covered. |
| Processor locations | **Not done.** |
| Postal address | **Not done.** Email only. |
| Cookie statement | **Not done.** Clerk sets authentication cookies; no analytics cookies are known, since PostHog isn't integrated. |
| Also wrong | **Railway is not listed**, though it scrapes the site, captures pages, renders and handles the presenter photo. PostHog and Axiom are listed but not integrated. "Tokens are encrypted": tokens are stored as plain strings in Convex; the schema comment says "encrypted", but there is no encryption code, so the claim relies on Convex's own at-rest encryption, which I didn't verify. "Access to production data … is logged": not verifiable from the repo. |

- **Evidence:** `app/(marketing)/privacy/page.tsx`; `convex/schema.ts:235`; `convex/oauth.ts`.
- **Status:** Verified for the page text.

**G3. The legal entity**
- **Answer:** The site says "operated by Qash Solutions". The Stripe account is "Qash Solutions, Inc." (`docs/billing.md`). Where it's registered, and its registration number, are not in the repo.
- **Status:** Partly verified. **Needed:** incorporation documents.

**G4. Support channel and response time**
- **Answer:** Email admin@manfriday.app, shown only on /terms and /privacy, not in the footer or on pricing. Signed-in users also have the "Something wrong?" button, which stores the report and alerts the operator (20 a day at most per user). **No response time is promised anywhere.** The footer links only Blog, Privacy and Terms.
- **Evidence:** `components/marketing/Footer.tsx`; `convex/feedback.ts`; repo search for "response time|within N hours" finds nothing.
- **Status:** Verified.

**G5. The "$149/mo category leader" claim**
- **Answer:** It's on the landing page: `components/marketing/Markets.tsx:69`, "THE CATEGORY LEADER GATES THIS AT $149/MO". The source is an internal note: `docs/unit-economics.md`, "Competitor ladder (checked 6 Sep 2026, screenshots on file)". The screenshots aren't in the repo. Project rules forbid naming competitors in our docs and artifacts, so the product name and the link must come from the owner. Its price hasn't been re-checked since 16 Sep. Whether to keep or remove the claim is the owner's decision.
- **Status:** Partly verified.

**G6. Currency and local pricing**
- **Answer:** Dollars only: the Stripe catalog is created in `usd`. The repo records no local-pricing plan. An internal note from 16 Sep says "$20 is steep at Indian purchasing power", with no decision. Also relevant: TikTok isn't available in India, so Indian-language users get YouTube only, and slideshows (TikTok-only) can't post for them.
- **Evidence:** `scripts/stripe-catalog.ts:66,77`; `lib/billing-catalog.ts`.
- **Status:** Verified for currency. Unknown for a plan.

## H. Launch features

Effort estimates are mine: rough engineering days for one person, excluding platform review time.

| # | Feature | State | What exists | Effort to finish | Platform rule in the way |
|---|---|---|---|---|---|
| H1 | Click path with per-video attribution | Partly built | A slug per post, redirect, click log, Analytics column | 2–5 days: copy-caption hand-off for TikTok; a per-video short code or URL on the end card; a "link in bio" page listing recent posts, one tracked tile each; de-duplicate clicks and stop public count inflation | TikTok: inbox upload carries no caption; caption URLs not tappable. Shorts description and comment links are not tappable; channel links and the related-video link (YouTube content only) are. YouTube comments outside declared use |
| H2 | Fact guard | Partly built | Prompt rules, editable `facts` | 1–2 days for a check that drops or flags any number not in `facts`. A claim-level check needs a model, which would be a third Claude call site against the two-call-site rule: owner's decision | — |
| H3 | Originality guard | Not built | Reference hook passed word-for-word to the model | About 1 day: stop quoting the hook, describe the pattern instead; add a word-overlap check against the reference hook, redraft or drop | — |
| H4 | "Why this pick" | Partly built | Reference, handle, link, views, outlier ratio, reason per pattern | 1–2 days for a deterministic product/audience fit line from the brief | — |
| H5 | AI labels on upload | Not built | — | YouTube: hours, plus a rule for when to set it (presenter videos at least). TikTok: only possible with Direct Post | YouTube: `status.containsSyntheticMedia` on the same `videos.insert` call. TikTok: `is_aigc` exists only for Direct Post, so it needs the audit plus `video.publish`. |
| H6 | Public TikTok posting, or honest wording | Partly built | Pricing and Calendar are honest ("sends the video to your TikTok inbox — you tap post"). The landing page isn't: "live on TikTok and Shorts" (`HowItWorks.tsx:59`), a "LIVE · TIKTOK" demo card, and `SITE.description` "posts them to TikTok and YouTube Shorts — every day". The same card says "best time picked", but the time is a fixed 17:30 local (`lib/schedule.ts:9–10`) | Wording: hours. Direct Post: 3–5 days after approval | Needs the audit to pass, plus `video.publish` |
| H7 | Edit before keep | Built | Headline, script, closing card, caption | Editing after keep: 1–2 days (re-render costs a render) | — |
| H8 | Named competitor tracking | Not built | — | 5+ days | YouTube: other channels' data is outside our declared use; needs a use-case change with Google. Otherwise depends on vidIQ terms (C2) |
| H9 | Remix and repost winners | Not built | — | 3–5 days, once performance data exists | Needs E1/E5 first; TikTok has no metrics for us. Our own rule bans reposting the same video |
| H10 | Hook testing | Not built | — | 2–3 days after H1 | Needs working per-video attribution (H1) |
| H11 | Audience suggestion | Not built | The brief has an audience list; picks don't show it | 1–2 days | — |
| H12 | Weekly summary | Partly built | Monday email: last week's clicks and views; skipped if nothing was posted | "What Friday will do differently" needs the learning loop (E1) | — |
| H13 | Agent access (API / MCP) | Not built | No public API: `app/api` has only invites, oauth, og, unsubscribe | 5+ days | YouTube rule 2: every upload must be user-approved, so an agent can't approve on the user's behalf without explicit confirmation |
| H14 | Instagram Reels, other networks | Not built | — | 5+ days plus Meta app review | Meta review |
| H15 | Comment reading and replies | Not built | — | — | YouTube comments are outside declared use (needs a Google change request); no TikTok comment scope |
| H16 | More products, team seats, agency | Not built | "One product per account" on pricing | 5+ days | — |

## I. Evidence

**I1. Screenshots or a recording of the full flow**
- **Answer:** Not produced in this pass. What exists is from September and covers only part of the flow:
  - `docs/quota-screenshots/1–9` (12 Sep, made for Google): consent screen, connected account, queue, calendar, published Short.
  - `docs/youtube-demo.mp4` and `docs/youtube-demo-v2.mp4`.
  - `docs/tiktok-demo.mp4` (10 Sep, sandbox).

  The MP4s are gitignored and exist only locally. URL entry, brief, picks, swipe and the Analytics dashboard on the current build are not captured.
- **Status:** To do. Needs a fresh signed-in recording.

**I2. Three published videos with views and clicks**
- **Answer:** None can be given. The 7 YouTube uploads are private (5 views in total, 0 clicks). What happened to the 24 TikTok drafts is unknown. No public video exists.
- **Status:** To do. Verified that none exist yet.

**I3. Sign-ups, free users, paying users**
- **Answer (live database, 4 Dec):**
  - 7 accounts: the founder (unlimited team account), 2 test fixtures, 2 on team addresses, 1 invited test account (6 Oct; 10 drafts, no posts) and 1 guest (signed in 22 Nov; 21 drafts, no posts).
  - 6 are on Free.
  - **Paying: 0 real.** The only active subscription is on the founder account in Stripe test mode (the Convex `STRIPE_SECRET_KEY` prefix is `sk_test_`).
  - Public sign-ups: 0 (invite-only).
- **Status:** Verified.

**I4. TikTok and Google dashboard screenshots**
- **Answer:** Not attached; this needs portal access. TikTok: developer portal, app 7683180632180279303 (Status and Review comments). Google: Cloud project 845649489196 (OAuth consent screen → verification status; YouTube Data API v3 → Quotas). The only existing image is the September consent-screen screenshot (`docs/quota-screenshots/1-google-consent-screen.png`).
- **Status:** Unknown until captured.
