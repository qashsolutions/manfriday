"""The first live idea run (14 Dec 2026): Claude Opus 5 thinks before it
answers, the thinking counts toward max_tokens, and the slot-fill's 8,000 cut
the answer off at video 9. The person was then shown the raw parser error.
Each Claude call now asks for room to think, a cut-off answer is named as
such in the log, and only words written for people reach the screen.
No network, no model."""
from __future__ import annotations

import sys
import types

import pytest
import requests

if "cvx" not in sys.modules:
    _fake_cvx = types.ModuleType("cvx")
    _fake_cvx.query = lambda name, args=None: None
    _fake_cvx.mutation = lambda name, args=None: None
    sys.modules["cvx"] = _fake_cvx

import pipeline.brief as brief_mod  # noqa: E402
import pipeline.generate as gen  # noqa: E402
import pipeline.idea as idea_mod  # noqa: E402
import pipeline.slots as slots_mod  # noqa: E402
from pipeline import claude  # noqa: E402
from pipeline.plain import SOMETHING_WRONG, PlainError, for_people  # noqa: E402
from pipeline.scrape import ScrapeResult  # noqa: E402

CUT = '{"concepts":[{"concept_index":8,"slots":[{"id":"hook","text":"I want to bu'


def cut_off_error():
    try:
        slots_mod.BatchFill.model_validate_json(CUT)
    except Exception as exc:  # the exact error the live run raised
        return exc
    raise AssertionError("expected the cut-off JSON to fail")


def fake_client(calls: list, result=None, error=None):
    class Client:
        def __init__(self):
            self.messages = types.SimpleNamespace(parse=self.parse)

        def parse(self, **kw):
            calls.append(kw)
            if error is not None:
                raise error
            return result

    return Client


def test_every_claude_call_asks_for_room_to_think(monkeypatch):
    calls: list = []
    fill = types.SimpleNamespace(
        parsed_output=slots_mod.BatchFill(concepts=[]),
        usage=types.SimpleNamespace(input_tokens=1000, output_tokens=500),
        stop_reason="end_turn",
    )
    monkeypatch.setattr(slots_mod.anthropic, "Anthropic", fake_client(calls, result=fill))
    template = {"slug": "pov-1", "format": "hook", "hookPattern": "pov", "structure": {"slots": [{"id": "hook", "maxChars": 80, "guidance": "x"}]}}
    slots_mod.fill_batch({"name": "X", "one_liner": "x", "audience": [], "tone": [], "niche": "x", "facts": []}, "en", [(template, 0)])

    brief_out = brief_mod.Brief(name="X", one_liner="x", audience=["a"], tone=["t"], niche="x", language="en", facts=[])
    monkeypatch.setattr(brief_mod.anthropic, "Anthropic", fake_client(calls, result=types.SimpleNamespace(
        parsed_output=brief_out, usage=types.SimpleNamespace(input_tokens=1, output_tokens=1), stop_reason="end_turn")))
    brief_mod.synthesize_brief(ScrapeResult(url="https://example.com", title="X", description="", text="x"), [])

    idea_out = idea_mod.IdeaBrief(name="X", one_liner="x", audience=["a"], tone=["t"], niche="x", language="en",
                                  pitches=[idea_mod.PitchOut(name="A", promise="b", audience="c")])
    monkeypatch.setattr(idea_mod.anthropic, "Anthropic", fake_client(calls, result=types.SimpleNamespace(
        parsed_output=idea_out, usage=types.SimpleNamespace(input_tokens=1, output_tokens=1), stop_reason="end_turn")))
    idea_mod.synthesize_idea_brief("idea", {"idea": "x"}, [])

    assert len(calls) >= 3
    assert all(kw["max_tokens"] == claude.MAX_TOKENS == 16000 for kw in calls)


def test_a_cut_off_answer_is_named_in_the_log_not_shown_to_people(monkeypatch):
    calls: list = []
    monkeypatch.setattr(slots_mod.anthropic, "Anthropic", fake_client(calls, error=cut_off_error()))
    template = {"slug": "pov-1", "format": "hook", "hookPattern": "pov", "structure": {"slots": [{"id": "hook", "maxChars": 80, "guidance": "x"}]}}
    with pytest.raises(claude.CutOff) as caught:
        slots_mod.fill_batch({"name": "X", "one_liner": "x", "audience": [], "tone": [], "niche": "x", "facts": []}, "en", [(template, 0)])
    assert "slot-fill" in str(caught.value) and "didn't come back whole" in str(caught.value)
    shown = for_people(caught.value)
    assert shown == SOMETHING_WRONG
    assert "validation" not in shown.lower() and "json" not in shown.lower()


def test_only_words_written_for_people_reach_the_screen():
    assert for_people(PlainError("Friday couldn't open that site.")) == "Friday couldn't open that site."
    assert for_people(RuntimeError("slot-fill produced no valid concepts")) == SOMETHING_WRONG
    assert for_people(cut_off_error()) == SOMETHING_WRONG
    assert for_people(KeyError("brandId")) == SOMETHING_WRONG


def test_a_site_that_wont_open_says_so_plainly(monkeypatch):
    def fake_query(name, args=None):
        return {"pipeline:listActiveTemplates": [], "pipeline:cachedBrand": None}.get(name)

    def refuse(url, outdir):
        raise requests.ConnectionError("HTTPSConnectionPool(host='nope.example', port=443): Max retries exceeded")

    monkeypatch.setattr(gen.cvx, "query", fake_query)
    monkeypatch.setattr(gen, "scrape", refuse)
    with pytest.raises(PlainError) as caught:
        gen.generate_for_user("u1", "https://nope.example")
    assert for_people(caught.value) == "Friday couldn't open that site."


def test_idea_with_no_usable_pitch_says_so_plainly():
    out = idea_mod.IdeaBrief(name="X", one_liner="x", audience=["a"], tone=["t"], niche="x", language="en",
                             pitches=[idea_mod.PitchOut(name=" ", promise=" ", audience="c")])
    with pytest.raises(PlainError) as caught:
        idea_mod.clean(out, [])
    assert for_people(caught.value) == "Friday couldn't write pitches from those answers."
