"""Full generation pass for one user request: scrape → brief → match → fill → queue.

Used by the M1 CLI (run.py) and the M2 onboarding flow (pipelineRequests).
"""
from __future__ import annotations

import os
import tempfile
import time
import uuid
from pathlib import Path

import requests

import cvx
from pipeline.brief import Brief, synthesize_brief
from pipeline.idea import synthesize_idea_brief
from pipeline.match import plan_batch, plan_launch
from pipeline.netguard import BlockedAddress
from pipeline.plain import PlainError
from pipeline.scrape import capture_page_shots, scrape, site_links
from pipeline.slots import fill_batch

# A new brand's first batch waits this long for the founder's goal cards (they
# show while Friday reads the site; a founder still choosing when the brief is
# done holds the drafting back, not the other way round). Then it drafts anyway.
GOAL_WAIT_SECONDS = float(os.environ.get("GOAL_WAIT_SECONDS", "90"))
GOAL_POLL_SECONDS = 2.0


def _goal_context(brand_id: str, wait: bool) -> dict:
    goal = cvx.query("pipeline:goalContext", {"brandId": brand_id}) or {}
    deadline = time.monotonic() + GOAL_WAIT_SECONDS
    while wait and goal and not goal.get("answered", True) and time.monotonic() < deadline:
        time.sleep(GOAL_POLL_SECONDS)
        goal = cvx.query("pipeline:goalContext", {"brandId": brand_id}) or {}
    return goal


def _upload_image(path: Path) -> str:
    url = cvx.mutation("worker:uploadUrl")
    resp = requests.post(url, data=path.read_bytes(), headers={"Content-Type": "image/png"}, timeout=120)
    resp.raise_for_status()
    return resp.json()["storageId"]


def generate_for_user(
    user_id: str, url: str, count: int = 10, request_id: str | None = None, worker_id: str | None = None
) -> dict:
    def progress(status: str, brand_id: str | None = None):
        if request_id:
            # Convex accepts progress only from the worker holding the request.
            args = {"requestId": request_id, "status": status, "workerId": worker_id}
            if brand_id:
                args["brandId"] = brand_id
            cvx.mutation("worker:updatePipelineRequest", args)

    progress("analyzing")
    templates = cvx.query("pipeline:listActiveTemplates")
    library_niches = sorted({n for t in templates for n in t.get("niches", [])})
    # Determinism-first: one brief per URL. A URL this user already gave Friday
    # reuses the stored brief (and any edits they made to it) — no scrape, no
    # Claude call, no new screenshots.
    cached = cvx.query("pipeline:cachedBrand", {"userId": user_id, "url": url})
    if cached:
        brief, brief_cost = Brief(**cached["brief"]), 0
        brand_id, brief_version = cached["brandId"], cached["briefVersion"]
        if cached.get("idea"):
            pass  # made from an idea: no site to capture or search
        elif not cached.get("hasPageShots"):
            # Briefed before phone captures existed: take them now (no Claude call).
            with tempfile.TemporaryDirectory() as tmp:
                shots = [_upload_image(p) for p in capture_page_shots(url, Path(tmp))]
            if shots:
                cvx.mutation("pipeline:setPageShots", {"brandId": brand_id, "pageShotIds": shots})
        if not cached.get("hasSiteLinks") and not cached.get("idea"):
            # Briefed before sign-up/pricing pages were looked for (no Claude call).
            cvx.mutation("pipeline:setSiteLinks", {"brandId": brand_id, "siteLinks": site_links(url)})
    else:
        with tempfile.TemporaryDirectory() as tmp:
            try:
                scraped = scrape(url, Path(tmp))
            except (requests.RequestException, BlockedAddress) as exc:
                raise PlainError("Friday couldn't open that site.") from exc
            brief, brief_cost = synthesize_brief(scraped, library_niches)
            screenshot_ids = [_upload_image(p) for p in scraped.image_paths]
            page_shot_ids = [_upload_image(p) for p in capture_page_shots(url, Path(tmp))]
        args = {
            "userId": user_id,
            "url": url,
            "name": brief.name,
            "oneLiner": brief.one_liner,
            "audience": brief.audience,
            "tone": brief.tone,
            "niche": brief.niche,
            "language": brief.language,
            "screenshotIds": screenshot_ids,
            "pageShotIds": page_shot_ids,
            "facts": brief.facts,
        }
        if brief.trend_niche:
            args["trendNiche"] = brief.trend_niche
        if scraped.site_links:
            args["siteLinks"] = scraped.site_links
        res = cvx.mutation("pipeline:upsertBrand", args)
        brand_id, brief_version = res["brandId"], res["briefVersion"]
    progress("drafting", brand_id=brand_id)

    has_presenter = bool(cvx.query("pipeline:brandHasPresenter", {"brandId": brand_id}))
    # Fresh picks: trends this brand has used least come first.
    used = cvx.query("pipeline:templateUseCounts", {"brandId": brand_id}) or {}
    # Trends come from the brand's trend-library space when it has one; "none"
    # (nothing from their space yet) still gets the best trends overall, and the
    # Picks card says they come from another space.
    space = brief.trend_niche if brief.trend_niche and brief.trend_niche != "none" else brief.niche
    # The founder's goals (plan Phase 7 step 1b), as Convex reads its lookup
    # table: pattern weights, launch-run roles still open, other markets, and
    # the lines slot-fill is given. No goals yet: an empty context, same batch as before.
    goal = _goal_context(brand_id, wait=not cached)
    launch = plan_launch(
        templates,
        goal.get("launchRoles") or [],
        goal.get("launchRolePatterns") or {},
        space,
        allow_avatar=has_presenter,
        used=used,
        limit=max(0, count - 4),
    )
    regular = plan_batch(
        templates,
        space,
        count - len(launch),
        allow_avatar=has_presenter,
        used=used,
        pattern_weights=goal.get("patternWeights") or {},
        prefer_avatar=bool(goal.get("preferAvatar")),
        exclude={t["id"] for t, _v, _r in launch},
        exclude_patterns=goal.get("excludePatterns") or [],
    )
    if not regular and not launch:
        raise RuntimeError("no usable templates in the library")
    notes_by_role = {r["role"]: r["note"] for r in goal.get("launchRoles") or []}

    # One slot-fill call per language: the brand's own, plus one pick in each
    # of up to two other markets (the "Reach other markets" goal).
    plan: list[dict] = [{"item": (t, v), "role": r, "language": None} for t, v, r in launch]
    plan += [{"item": item, "role": None, "language": None} for item in regular]
    # Testing an idea: the videos are shared out across the ticked pitches in
    # turn (ten over three = 4/3/3); each is told which pitch it tests.
    idea = goal.get("idea") or None
    pitches = (idea or {}).get("pitches") or []
    for i, p in enumerate(plan):
        if pitches:
            p["pitch"] = pitches[i % len(pitches)]
    for k, market in enumerate(goal.get("markets") or []):
        idx = len(plan) - 1 - k
        if idx >= len(launch):
            plan[idx]["language"] = market["language"]
            plan[idx]["style"] = market.get("languageStyle")
    lines = goal.get("promptLines") or []
    base = brief.model_dump()
    llm_cost = 0
    groups: dict[str | None, list[int]] = {}
    for i, p in enumerate(plan):
        groups.setdefault(p["language"], []).append(i)
    for language, idxs in groups.items():
        b = dict(base)
        if language:
            b["language"] = language  # another market: same brief, its own language
            if plan[idxs[0]].get("style"):
                b["languageStyle"] = plan[idxs[0]]["style"]
        fills, cost = fill_batch(
            b,
            language or brief.language,
            [plan[i]["item"] for i in idxs],
            notes=[_note(plan[i], notes_by_role) for i in idxs],
            goal_lines=lines,
            idea=bool(idea),
        )
        llm_cost += cost
        for i, f in zip(idxs, fills):
            plan[i]["slots"] = f
    kept = [p for p in plan if p.get("slots") is not None]
    if not kept:
        raise RuntimeError("slot-fill produced no valid concepts")
    per_concept_cost = max(1, (brief_cost + llm_cost) // len(kept))

    def concept(p: dict) -> dict:
        template = p["item"][0]
        out = {
            "templateId": template["id"],
            "specVersion": template["specVersion"],
            "slots": p["slots"],
            "kind": "preview",
            "priority": 5,
            "llmCostCents": per_concept_cost,
        }
        if p["role"]:
            out["launchRole"] = p["role"]
        if p.get("pitch"):
            out["pitchId"] = p["pitch"]["id"]
        if p["language"]:
            out["language"] = p["language"]
            if p.get("style"):
                out["languageStyle"] = p["style"]
        return out

    batch_id = f"batch-{uuid.uuid4().hex[:8]}"
    cvx.mutation(
        "pipeline:createConcepts",
        {
            "userId": user_id,
            "brandId": brand_id,
            "briefVersion": brief_version,
            "language": brief.language,
            "batchId": batch_id,
            "concepts": [concept(p) for p in kept],
        },
    )
    return {"brandId": brand_id, "batchId": batch_id, "conceptCount": len(kept), "brief": brief.model_dump()}


def _note(p: dict, notes_by_role: dict) -> str | None:
    if p.get("pitch"):
        return p["pitch"]["note"]
    return notes_by_role.get(p["role"]) if p["role"] else None


def generate_idea(user_id: str, idea: dict, request_id: str | None = None, worker_id: str | None = None) -> dict:
    """Idea start: one Claude call writes the brief and 2–3 pitches from the
    founder's answers; Convex makes the brand and its idea page. No videos
    yet: the founder ticks the pitches first (onboarding.choosePitches)."""
    if request_id:
        cvx.mutation("worker:updatePipelineRequest", {"requestId": request_id, "status": "analyzing", "workerId": worker_id})
    templates = cvx.query("pipeline:listActiveTemplates")
    library_niches = sorted({n for t in templates for n in t.get("niches", [])})
    brief, pitches, _cost = synthesize_idea_brief(idea["mode"], idea.get("answers") or {}, library_niches)
    args = {
        "userId": user_id,
        "name": brief.name,
        "oneLiner": brief.one_liner,
        "audience": brief.audience,
        "tone": brief.tone,
        "niche": brief.niche,
        "language": brief.language,
        "mode": idea["mode"],
        "answers": idea.get("answers") or {},
        "pitches": pitches,
    }
    if brief.trend_niche:
        args["trendNiche"] = brief.trend_niche
    res = cvx.mutation("pipeline:upsertIdeaBrand", args)
    return {"brandId": res["brandId"], "batchId": None, "conceptCount": 0, "brief": brief.model_dump()}


def generate_variant(
    user_id: str,
    concept_id: str,
    language: str,
    language_style: str | None = None,
    request_id: str | None = None,
    worker_id: str | None = None,
) -> dict:
    """docs/language-ux.md §2 — "also in": re-slot-fill one kept concept in
    another market's language (never a word-for-word translation) and queue
    its final render as a variant of the original."""
    ctx = cvx.query("pipeline:variantContext", {"conceptId": concept_id})
    if not ctx:
        raise RuntimeError("variant source concept not found")
    if request_id:
        cvx.mutation(
            "worker:updatePipelineRequest",
            {"requestId": request_id, "status": "drafting", "brandId": ctx["brandId"], "workerId": worker_id},
        )

    brief = dict(ctx["brief"])
    brief["language"] = language
    if language_style:
        brief["languageStyle"] = language_style
    brief["source_post_in_" + ctx["sourceLanguage"]] = ctx["sourceSlots"]  # same angle, new market
    template = ctx["template"]
    idea = ctx.get("idea") or None
    fills, llm_cost = fill_batch(
        brief,
        language,
        [(template, 0)],
        notes=[idea.get("note")] if idea else None,
        goal_lines=(idea or {}).get("promptLines") or None,
        idea=bool(idea),
    )
    if not fills or fills[0] is None:
        raise RuntimeError("slot-fill produced no valid variant")

    batch_id = f"variant-{uuid.uuid4().hex[:8]}"
    args = {
        "userId": ctx["userId"],
        "brandId": ctx["brandId"],
        "briefVersion": ctx["briefVersion"],
        "language": language,
        "batchId": batch_id,
        "concepts": [
            {
                "templateId": template["id"],
                "specVersion": template["specVersion"],
                "slots": fills[0],
                "kind": "final",
                "priority": 20,
                "llmCostCents": max(1, llm_cost),
                "variantOf": concept_id,
                **({"pitchId": idea["pitchId"]} if idea and idea.get("pitchId") else {}),
            }
        ],
    }
    if language_style:
        args["languageStyle"] = language_style
    cvx.mutation("pipeline:createConcepts", args)
    return {"brandId": ctx["brandId"], "batchId": batch_id, "conceptCount": 1}
