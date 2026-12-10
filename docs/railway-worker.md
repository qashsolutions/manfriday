# Render worker on Railway — runbook (deployed 14 Sep 2026)

**Status:** live. Trial workspace (2 vCPU / 1 GB per replica, "23 days or $5" at deploy time) — upgrade to Hobby before the trial ends or the worker stops. Two gotchas hit during the first deploy: paste variable VALUES only (a `KEY=` prefix pasted from grep output makes Convex reject the token), and ffmpeg must be pinned to 2 threads (it sizes itself to the host's cores and the 1 GB cap SIGKILLs the encode — fixed in render/formats.py).

The worker (`worker/`) long-polls Convex `renderJobs` + `pipelineRequests`, renders with Pillow + ffmpeg,
calls Claude (brief + slot-fill), FAL (English TTS, lipsync) and Sarvam (Indic TTS), and uploads results to
Convex storage. It is stateless: N replicas are safe (each claims jobs under its own `WORKER_ID`).

## One-time setup in the Railway dashboard

1. **New Project → Deploy from GitHub repo** → `qashsolutions/manfriday`, branch `main`.
2. Service **Settings → Source → Root Directory**: `worker`. Railway detects `worker/Dockerfile` and builds it
   (build ≈ 3 min: ffmpeg + fonts are baked into the image).
3. **Settings → Deploy**: Restart policy "On failure", replicas 1 (raise to 2–3 when the queue backs up; no code change needed).
   No public networking — the worker makes outbound calls only.
4. **Variables** (all required unless noted):

   | Variable | Value / where it comes from |
   |---|---|
   | `CONVEX_URL` | `https://artful-fly-951.convex.cloud` (the deployment serving manfriday.app) |
   | `WORKER_TOKEN` | same value as the Convex env var `WORKER_TOKEN` (Convex dashboard → Settings → Environment variables) |
   | `ANTHROPIC_API_KEY` | Anthropic console — the worker runs the two Claude call sites (brand brief, slot-fill). Railway is the **only** place this key lives (rotated 10 Dec 2026); keep no copy in `.env.local` — for local runs use `ant auth login` |
   | `FAL_KEY` | fal.ai dashboard — English TTS (ElevenLabs via FAL) + lipsync |
   | `SARVAM_API_KEY` | Sarvam dashboard — Indic TTS (Bulbul v3) |
   | `TTS_PROVIDER` | `fal` (already set in the Dockerfile; override only for experiments) |
   | `FAL_TTS_VOICE` | `Rachel` (Dockerfile default) |
   | optional | `FAL_TTS_STABILITY`, `FAL_TTS_STYLE`, `FAL_TTS_SPEED`, `SARVAM_SPEAKER`, `SARVAM_PACE` — code defaults apply |

   Never put these in the repo; `.env.local` is gitignored and is the local equivalent (except the Anthropic key — see above). Never load `.env.local` into a shell (`source`, `export $(cat …)`): a bad line prints its value.
5. **Deploy.** Logs must show `worker <host>-<id> polling …` and NOT the line
   `WARNING: Pillow has no libraqm` (the Dockerfile asserts raqm at build time, so a missing-raqm image never ships).

## Verify after the first deploy

- Convex dashboard → Data → `renderJobs`: `claimedBy` on new jobs shows a Railway hostname instead of the iMac.
- Kick a job: `npx convex run dev:rerenderConcept '{"conceptId":"<a rendered concept id>"}'` and watch it complete.
- Then stop the iMac worker (`pkill -f "main.py"`), otherwise two workers compete (harmless but confusing in logs).

## Redeploys

Every push to `main` that touches `worker/**` redeploys automatically (Railway watches the root directory).
Convex functions deploy separately (`npx convex dev --once` / `npx convex deploy`), Next.js via Vercel.

**Worker identity (9 Dec 2026).** The worker sends its `workerId` (hostname + random suffix, `WORKER_ID` in
`worker/main.py`) with heartbeat, completeJob, failJob and the pipeline-request calls. Convex ignores a call
from a worker that no longer holds the job (it was reaped and handed to another worker, e.g. across a redeploy)
and deletes that worker's orphan upload. Required on every call since 10 Dec 2026, onboarding progress
(`updatePipelineRequest`) included: a call without it is refused, and a call from a worker that doesn't hold the
job (reaped back into the queue, or never claimed) changes nothing. Any worker started from an older commit is
refused too, so rebuild it before running it locally.

## Local build check (needs Docker Desktop)

```
docker build -t mf-worker worker && docker run --rm --env-file .env.local mf-worker python main.py --once
```
