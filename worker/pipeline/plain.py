"""What a person sees when the worker can't finish their request.

A failure's own text is for us, not for them: on 14 Dec 2026 a tester was
shown a raw parser error ("1 validation error for BatchFill Invalid JSON…").
Only a PlainError's words reach the screen; anything else shows SOMETHING_WRONG
and its detail stays in the worker log."""
from __future__ import annotations

SOMETHING_WRONG = "Something went wrong on Friday's side."


class PlainError(RuntimeError):
    """A failure whose message is written for the person, in plain words."""


def for_people(exc: BaseException) -> str:
    if isinstance(exc, PlainError):
        return str(exc)[:300]
    return SOMETHING_WRONG
