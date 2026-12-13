"""Phase 7 step 1b: the founder's goals reach the batch (pick mix, launch run,
other markets, slot-fill lines) and sign-up/pricing pages are found on the site.
Convex owns the lookup table (pipeline:goalContext); these check the worker
applies what it is given. No network, no model."""
from __future__ import annotations

import sys
import types

# A stand-in Convex client: importing the real one loads config.py, which reads
# .env.local over the test environment (and would swap the fake voice for the
# real one in every test after this file). Each test sets what it needs.
if "cvx" not in sys.modules:
    _fake_cvx = types.ModuleType("cvx")
    _fake_cvx.query = lambda name, args=None: None
    _fake_cvx.mutation = lambda name, args=None: None
    sys.modules["cvx"] = _fake_cvx

import pipeline.generate as gen  # noqa: E402
from pipeline.match import GOAL_SHARE, plan_batch, plan_launch  # noqa: E402
from pipeline.scrape import find_site_links  # noqa: E402
from pipeline.slots import HONESTY_RULES, _prompt  # noqa: E402

PATTERNS = ["tool-demo", "before-after", "listicle", "pov", "curiosity-gap-reveal", "confession-turn"]


def library() -> list[dict]:
    return [
        {
            "id": f"{fmt}-{p}-{i}", "slug": f"{fmt}-{p}-{i}", "format": fmt, "hookPattern": p, "niches": ["x"],
            "engagementScore": 100 - i, "specVersion": 1, "structure": {"slots": [{"id": "hook", "maxChars": 80}]},
        }
        for fmt in ("slideshow", "hook_video", "avatar") for p in PATTERNS for i in range(3)
    ]


def test_goal_patterns_fill_most_of_each_format():
    weights = {"tool-demo": 3, "before-after": 3}
    batch = plan_batch(library(), "x", 10, pattern_weights=weights)
    assert len(batch) == 10
    by_fmt: dict[str, list[str]] = {}
    for t, _ in batch:
        by_fmt.setdefault(t["format"], []).append(t["hookPattern"])
    for fmt, pats in by_fmt.items():
        matched = sum(p in weights for p in pats)
        assert matched >= round(len(pats) * GOAL_SHARE) - 0.5, (fmt, pats)
        assert matched < len(pats) or len(pats) == 1, f"{fmt}: no room left for variety"
    # No goals: the batch is exactly what it was before goals existed.
    assert plan_batch(library(), "x", 10) == plan_batch(library(), "x", 10, pattern_weights={})


def test_build_in_public_with_a_photo_leans_on_presenter_videos():
    formats = [t["format"] for t, _ in plan_batch(library(), "x", 10, prefer_avatar=True)]
    assert formats.count("avatar") == 5
    without_photo = [t["format"] for t, _ in plan_batch(library(), "x", 10, allow_avatar=False, prefer_avatar=True)]
    assert "avatar" not in without_photo


def test_launch_run_prefers_role_patterns_and_skips_slideshows():
    roles = [{"role": "teaser", "count": 2}, {"role": "reveal", "count": 2}, {"role": "demo", "count": 2}]
    prefs = {"teaser": ["curiosity-gap-reveal"], "reveal": ["tool-demo"], "demo": ["before-after"]}
    picks = plan_launch(library(), roles, prefs, "x", limit=5)
    assert len(picks) == 5  # capped
    assert [r for _, _, r in picks] == ["teaser", "teaser", "reveal", "reveal", "demo"]
    assert all(t["format"] != "slideshow" for t, _, _ in picks)  # D1: launch posts reach YouTube too
    assert picks[0][0]["hookPattern"] == "curiosity-gap-reveal"
    assert picks[2][0]["hookPattern"] == "tool-demo"
    assert len({t["id"] for t, _, _ in picks}) == 5  # never the same trend twice
    # Launch picks are excluded from the rest of the batch.
    rest = plan_batch(library(), "x", 5, exclude={t["id"] for t, _, _ in picks})
    assert not {t["id"] for t, _ in rest} & {t["id"] for t, _, _ in picks}


def test_site_links_same_site_only():
    html = (
        '<a href="/pricing">Pricing</a><a href="https://app.loopnote.app/signup">Start free</a>'
        '<a href="https://other.example/signup">Sign up</a><a href="mailto:x@y.z">Join now</a>'
    )
    assert find_site_links(html, "https://loopnote.app/") == {
        "pricing": "https://loopnote.app/pricing",
        "signup": "https://app.loopnote.app/signup",
    }
    assert find_site_links('<a href="https://other.example/pricing">Pricing</a>', "https://loopnote.app/") == {}


def test_prompt_carries_goal_lines_before_the_honesty_rules_and_role_notes():
    t = library()[0]
    prompt = _prompt({"name": "Loopnote"}, "en", [(t, 0), (t, 1)], notes=["This is the TEASER", None], goal_lines=["Goal line A"])
    assert "Goal line A" in prompt
    assert prompt.index("Goal line A") < prompt.index(HONESTY_RULES)  # honesty still has the last word
    assert prompt.count("Note for this concept: This is the TEASER") == 1
    # No goals: no goal section at all.
    assert "What the founder wants" not in _prompt({"name": "x"}, "en", [(t, 0)])


def test_batch_wiring_launch_roles_and_market_languages(monkeypatch):
    lib = library()
    calls: list[tuple[str, int, list]] = []
    sent: dict = {}

    def fake_query(name, args=None):
        return {
            "pipeline:listActiveTemplates": lib,
            "pipeline:cachedBrand": {
                "brief": {"name": "Loopnote", "one_liner": "x", "audience": ["a"], "tone": ["t"], "niche": "x", "language": "en", "facts": []},
                "brandId": "b1", "briefVersion": 1, "hasPageShots": True, "hasSiteLinks": True,
            },
            "pipeline:brandHasPresenter": False,
            "pipeline:templateUseCounts": {},
            "pipeline:goalContext": {
                "patternWeights": {"tool-demo": 3},
                "preferAvatar": False,
                "launchRoles": [{"role": "reveal", "day": "2026-12-23", "note": "This is the REVEAL", "count": 2}],
                "launchRolePatterns": {"reveal": ["tool-demo"]},
                "markets": [{"language": "hi", "languageStyle": "code-mixed"}],
                "promptLines": ["Goals: first users"],
            },
        }[name]

    def fake_mutation(name, args=None):
        if name == "pipeline:createConcepts":
            sent.update(args)
        return None

    def fake_fill(brief, language, batch, notes=None, goal_lines=None, idea=False):
        calls.append((language, len(batch), list(notes or []), brief.get("languageStyle"), goal_lines))
        return [{"hook": f"{language}-{i}"} for i in range(len(batch))], 2

    monkeypatch.setattr(gen.cvx, "query", fake_query)
    monkeypatch.setattr(gen.cvx, "mutation", fake_mutation)
    monkeypatch.setattr(gen, "fill_batch", fake_fill)
    gen.generate_for_user("u1", "https://loopnote.app", count=10)

    concepts = sent["concepts"]
    assert len(concepts) == 10
    assert [c.get("launchRole") for c in concepts][:2] == ["reveal", "reveal"]
    hindi = [c for c in concepts if c.get("language") == "hi"]
    assert len(hindi) == 1 and hindi[0]["languageStyle"] == "code-mixed" and "launchRole" not in hindi[0]
    by_lang = {c[0]: c for c in calls}
    assert set(by_lang) == {"en", "hi"}  # one slot-fill call per language
    assert by_lang["en"][1] == 9 and by_lang["en"][2][:2] == ["This is the REVEAL"] * 2
    assert by_lang["hi"][3] == "code-mixed"
    assert all(c[4] == ["Goals: first users"] for c in calls)


def test_a_new_brands_first_batch_waits_for_the_goal_cards(monkeypatch):
    """The cards show while Friday reads the site; the goals can only be saved
    once the brand exists, so a new brand's first batch waits for the answer
    (bounded), and a brand drafted again never waits."""
    clock = {"now": 0.0}
    monkeypatch.setattr(gen.time, "monotonic", lambda: clock["now"])
    monkeypatch.setattr(gen.time, "sleep", lambda s: clock.__setitem__("now", clock["now"] + s))
    replies: list[dict] = []
    monkeypatch.setattr(gen.cvx, "query", lambda name, args=None: replies.pop(0) if len(replies) > 1 else replies[0])

    replies[:] = [{"answered": False}, {"answered": False}, {"answered": True, "patternWeights": {"tool-demo": 3}}]
    assert gen._goal_context("b1", wait=True)["patternWeights"] == {"tool-demo": 3}
    assert clock["now"] == 2 * gen.GOAL_POLL_SECONDS

    clock["now"] = 0.0
    replies[:] = [{"answered": False}]
    assert gen._goal_context("b1", wait=False) == {"answered": False}  # drafted again: no wait
    assert clock["now"] == 0.0

    replies[:] = [{"answered": False}]  # never answered (tab closed): drafts without goals
    assert gen._goal_context("b1", wait=True) == {"answered": False}
    assert gen.GOAL_WAIT_SECONDS <= clock["now"] <= gen.GOAL_WAIT_SECONDS + gen.GOAL_POLL_SECONDS
