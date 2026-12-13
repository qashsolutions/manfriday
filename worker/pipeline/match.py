"""Trend matching — rule-based tag scoring. No embeddings (determinism-first)."""
from __future__ import annotations

import math

# Share of each format's slots that goes to picks the founder's goals asked for
# (plan Phase 7 step 1b). The rest keeps the batch varied.
GOAL_SHARE = 0.6


def score(template: dict, niche: str) -> float:
    overlap = 1.0 if niche in template.get("niches", []) else 0.0
    return template.get("engagementScore", 0) * (1.0 + overlap)


def _usable(t: dict) -> bool:
    return isinstance(t.get("structure"), dict) and bool(t["structure"].get("slots"))


def plan_batch(
    templates: list[dict],
    niche: str,
    count: int,
    allow_avatar: bool = True,
    used: dict[str, int] | None = None,
    pattern_weights: dict[str, int] | None = None,
    prefer_avatar: bool = False,
    exclude: set[str] | None = None,
    exclude_patterns: list[str] | set[str] | None = None,
) -> list[tuple[dict, int]]:
    """Pick (template, variant_index) pairs, guaranteeing all three formats
    appear, weighted toward slideshows (cheap) per the format mix.
    allow_avatar=False (no presenter photo on the brand, D2 amended 14 Sep 2026)
    hands the avatar share to hook videos.
    used = {templateId: times already used for this brand}: least-used trends
    come first, best score breaking ties, so a second batch for the same
    product brings new trends instead of repeating the first. Still deterministic.
    pattern_weights = {hookPattern: weight} from the founder's goals (Convex
    pipeline:goalContext): about 60% of each format's slots go to those
    patterns, higher weight first. prefer_avatar (Build in public with a
    photo) gives presenter videos the biggest share. exclude = template ids
    already taken by the launch run. exclude_patterns = hook patterns never
    used (an idea brand: no demo, before/after or proof — nothing is built)."""
    used = used or {}
    weights = pattern_weights or {}
    exclude = exclude or set()
    banned = set(exclude_patterns or [])
    by_format: dict[str, list[dict]] = {"slideshow": [], "hook_video": [], "avatar": []}
    for t in sorted(templates, key=lambda t: (used.get(t.get("id", ""), 0), -score(t, niche))):
        if _usable(t) and t.get("id") not in exclude and t.get("hookPattern") not in banned:
            by_format.setdefault(t["format"], []).append(t)

    if not allow_avatar:
        mix = {"slideshow": 0.5, "hook_video": 0.5, "avatar": 0.0}
    elif prefer_avatar:
        mix = {"slideshow": 0.3, "hook_video": 0.2, "avatar": 0.5}
    else:
        mix = {"slideshow": 0.4, "hook_video": 0.3, "avatar": 0.3}
    quota = {f: (max(1, round(count * w)) if w > 0 else 0) for f, w in mix.items()}
    while sum(quota.values()) > count:
        quota["slideshow"] -= 1

    picked: list[tuple[dict, int]] = []
    for fmt, n in quota.items():
        pool = by_format.get(fmt, [])
        if not pool or n <= 0:
            continue
        if weights:
            matched = sorted(
                (t for t in pool if weights.get(t.get("hookPattern", ""), 0) > 0),
                key=lambda t: (used.get(t.get("id", ""), 0), -weights[t["hookPattern"]], -score(t, niche)),
            )
            rest = [t for t in pool if weights.get(t.get("hookPattern", ""), 0) <= 0]
            want = math.ceil(n * GOAL_SHARE)
            pool = matched[:want] + rest + matched[want:]
        for i in range(n):
            template = pool[i % len(pool)]
            variant = i // len(pool)
            picked.append((template, variant))
    return picked[:count]


def plan_launch(
    templates: list[dict],
    roles: list[dict],
    role_patterns: dict[str, list[str]],
    niche: str,
    allow_avatar: bool = True,
    used: dict[str, int] | None = None,
    limit: int = 6,
) -> list[tuple[dict, int, str]]:
    """The launch run's picks: (template, variant_index, role) for each role
    Convex says is still open, `count` drafts each, up to `limit` in all.
    Prefers each role's hook patterns, then the least-used trend, then score.
    Slideshows only when nothing else fits: they post to TikTok alone (D1),
    and a launch post should reach both platforms."""
    used = used or {}
    taken: set[str] = set()
    picks: list[tuple[dict, int, str]] = []
    for r in roles:
        prefs = role_patterns.get(r["role"], [])

        def key(t: dict) -> tuple:
            p = t.get("hookPattern", "")
            return (prefs.index(p) if p in prefs else len(prefs), used.get(t.get("id", ""), 0), -score(t, niche))

        for _ in range(int(r.get("count", 1))):
            if len(picks) >= limit:
                return picks
            ok = [t for t in templates if _usable(t) and t.get("id") not in taken and (allow_avatar or t["format"] != "avatar")]
            cands = [t for t in ok if t["format"] != "slideshow"] or ok
            if not cands:
                return picks
            best = min(cands, key=key)
            taken.add(best["id"])
            picks.append((best, 0, r["role"]))
    return picks
