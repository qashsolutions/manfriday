"""What the two Claude call sites (the brief, the slot-fill) share."""
from __future__ import annotations

import pydantic

# Claude Opus 5 thinks before it answers unless told not to, and that thinking
# counts toward max_tokens. Limits sized for the answer alone (2,000 for a
# brief, 8,000 for ten videos) cut the slot-fill off at video 9 on the first
# live idea run (14 Dec 2026). 16,000 is about the most a call can ask for
# without streaming; room that isn't used costs nothing.
MAX_TOKENS = 16000


class CutOff(RuntimeError):
    """Claude's answer came back incomplete or not in the shape asked for."""


def parse(client, label: str, **kwargs):
    """client.messages.parse with room to think. A cut-off answer becomes a
    CutOff that says so, and every call logs how much of the room it used."""
    try:
        response = client.messages.parse(max_tokens=MAX_TOKENS, **kwargs)
    except pydantic.ValidationError as exc:
        first = exc.errors()[0].get("msg", "") if exc.errors() else ""
        raise CutOff(f"{label}: Claude's answer didn't come back whole ({first[:120]})") from exc
    usage = getattr(response, "usage", None)
    if usage is not None:
        print(f"claude {label}: {usage.output_tokens}/{MAX_TOKENS} output tokens, stop={getattr(response, 'stop_reason', '?')}")
    return response
