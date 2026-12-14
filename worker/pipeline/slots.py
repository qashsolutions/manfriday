"""Claude call site 2 — creative slot-fill.

One batched Claude Opus call fills every concept in the batch (user directive:
Opus, never Haiku). Structured outputs; maxChars enforced with one retry per
failing concept, then the concept is dropped (never silently truncated) —
templateSpec v1.1 generation-time rules.
"""
from __future__ import annotations

import json
from typing import Dict, List

import anthropic
from pydantic import BaseModel, Field

from . import claude

MODEL = "claude-opus-5"

LANGUAGE_NAMES = {
    "en": "English", "es": "Spanish", "pt-BR": "Brazilian Portuguese", "id": "Indonesian",
    "hi": "Hindi", "bn": "Bengali", "ta": "Tamil", "te": "Telugu", "mr": "Marathi",
    "kn": "Kannada", "ml": "Malayalam", "gu": "Gujarati", "pa": "Punjabi", "or": "Odia",
}


class SlotValue(BaseModel):
    id: str = Field(description="the slot id exactly as listed in the request")
    text: str = Field(description="the creative text for this slot, within its limit")


class ConceptFill(BaseModel):
    concept_index: int = Field(description="index of the concept being filled, from the request")
    slots: List[SlotValue] = Field(description="one entry per listed slot — every slot filled")

    def slot_dict(self) -> Dict[str, str]:
        return {s.id: s.text for s in self.slots}


class BatchFill(BaseModel):
    concepts: List[ConceptFill]


def _slot_spec_lines(structure: dict) -> str:
    lines = []
    for s in structure.get("slots", []):
        limit = f"max {s['maxChars']} characters" if "maxChars" in s else f"spoken script, about {s.get('targetSeconds', 20)} seconds (~{int(s.get('targetSeconds', 20) * 2.6)} words)"
        lines.append(f"  - {s['id']} ({limit}): {s.get('guidance', '')}")
    return "\n".join(lines)


STYLE_LINES = {
    # docs/language-ux.md §1 — the "how it sounds" control
    "code-mixed": "Write it the way creators in this market actually talk: {lang} freely mixed with English words and phrases in one sentence (Hinglish/Tanglish-style code-mixing), in the {lang} native script. Do not write pure formal {lang}.",
    "native": "Write pure, natural {lang} in its native script — no English words except product names.",
    "roman": "Write {lang} transliterated into Latin (Roman) letters the way people type it on phones, mixing in English where natural.",
}


# The user posts these words as their own. Template guidance written from
# winning posts asks for "receipts" and "one concrete number"; with no real
# number to hand, a model invents one ("14 times", "87 percent"). These rules
# win over any slot guidance (review of 23 Nov 2026).
HONESTY_RULES = """Honesty rules — these override every slot's guidance:
1. Numbers, metrics, percentages, prices, counts, durations and results may appear ONLY if they are in the brief's "facts" list, used as stated. If a slot asks for a number or receipts and no fact fits, make it concrete with a specific feature, step, screen or everyday situation instead — never a made-up figure.
2. Never invent customers, users, quotes, testimonials, or events ("a parent called us", "she canceled", "I lost 14 months"). Hypothetical framing is fine when it is plainly hypothetical ("POV:", "imagine", "if you…").
3. The speaker is the team that makes the product, talking to the people in the brief's audience. Never speak as one of the product's customers (a product for schools must not say "our school").
4. Only describe features the brief says the product has."""

# Idea brands (no website yet, lib/idea.ts): the product isn't built. Viewers
# must never come away thinking it exists (user, 12 Dec 2026: "absolutely not
# mislead any viewer"). Added to the honesty rules; these win over everything.
IDEA_RULES = """Idea rules — the product does NOT exist yet; these override every slot's guidance and every template's angle:
5. The maker speaks, testing an idea: "I want to build this. Would you use it?" Never say or imply that it exists, is built, is being built, is ready, is available, launches soon, has users, has results or has a price.
6. Never describe using it or show it working ("I tried it", "it saved me", "here's how it works"). Talk about the problem the audience has and what the idea would do: "What if…", "Imagine…", "I want to make…".
7. Every closing card invites viewers to join the list to hear first if it gets built. Never "try it", "download", "sign up now", "link to buy"."""


def _prompt(
    brief: dict,
    language: str,
    batch: list[tuple[dict, int]],
    notes: list[str | None] | None = None,
    goal_lines: list[str] | None = None,
    idea: bool = False,
) -> str:
    lang = LANGUAGE_NAMES.get(language, "English")
    style = brief.get("languageStyle")
    style_line = STYLE_LINES[style].format(lang=lang) if style in STYLE_LINES and language != "en" else ""
    parts = [
        f"Brand brief:\n{json.dumps({k: v for k, v in brief.items() if k not in ('languageStyle', 'trend_niche')} | {'facts': brief.get('facts') or []}, indent=2)}\n",
        f"Write ALL slot text in {lang}. Hashtags may stay in English where that is the platform norm. {style_line}".strip(),
        "Fill the creative slots for each concept below. Every concept must feel like a distinct post — different angle, different specifics — never a rephrase of another. Follow each slot's guidance and character limits exactly. Concrete beats generic; write like a real creator in this niche, not like an ad.",
    ]
    if goal_lines:
        # What the founder told Friday they want (lib/goals.ts, via Convex).
        parts.append("What the founder wants from these videos (the honesty rules below still win):\n" + "\n".join(f"- {line}" for line in goal_lines))
    parts += [HONESTY_RULES + ("\n" + IDEA_RULES if idea else ""), ""]
    for i, (template, variant) in enumerate(batch):
        st = template["structure"]
        parts.append(
            f"Concept {i} — template '{template['slug']}' ({template['format']}, hook pattern: {template['hookPattern']})"
            + (f", creative angle #{variant + 2} (must differ clearly from earlier concepts using this template)" if variant else "")
        )
        if notes and i < len(notes) and notes[i]:
            parts.append(f"  Note for this concept: {notes[i]}")
        parts.append(_slot_spec_lines(st))
        parts.append("")
    return "\n".join(parts)


def _violations(fill: ConceptFill, structure: dict) -> list[str]:
    problems = []
    slots = {s["id"]: s for s in structure.get("slots", [])}
    values = fill.slot_dict()
    for sid, spec in slots.items():
        val = values.get(sid)
        if not val:
            problems.append(f"missing slot '{sid}'")
        elif "maxChars" in spec and len(val) > spec["maxChars"]:
            problems.append(f"slot '{sid}' is {len(val)} chars (max {spec['maxChars']})")
    return problems


def fill_batch(
    brief: dict,
    language: str,
    batch: list[tuple[dict, int]],
    notes: list[str | None] | None = None,
    goal_lines: list[str] | None = None,
    idea: bool = False,
) -> tuple[list[dict | None], int]:
    """Returns (slot dicts aligned with batch — None = dropped, cost_cents).
    notes: one extra instruction per concept (a launch-run role, or the pitch
    a video tests), or None. goal_lines: the founder's goals as Convex phrased
    them. idea: the product isn't built yet (IDEA_RULES)."""
    client = anthropic.Anthropic()
    system = (
        "You are Friday, a short-form content engine's creative writer. You fill "
        "text slots inside fixed video templates. You write scroll-stopping, "
        "specific, honest copy grounded in the brand brief. You respect every "
        "character limit exactly. You never invent numbers, customers or events: "
        "figures come only from the brief's facts."
    )

    def call(prompt: str) -> tuple[BatchFill, int]:
        response = claude.parse(
            client,
            "slot-fill",
            model=MODEL,
            system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
            messages=[{"role": "user", "content": prompt}],
            output_format=BatchFill,
        )
        u = response.usage
        cents = int(round((u.input_tokens * 5 + u.output_tokens * 25) / 1_000_000 * 100))
        return response.parsed_output, cents

    result, cost = call(_prompt(brief, language, batch, notes, goal_lines, idea))
    by_index = {f.concept_index: f for f in result.concepts}

    out: list[dict | None] = []
    retry: list[int] = []
    for i, (template, _v) in enumerate(batch):
        fill = by_index.get(i)
        problems = _violations(fill, template["structure"]) if fill else ["no fill returned"]
        if problems:
            retry.append(i)
            out.append(None)
        else:
            out.append(fill.slot_dict())

    if retry:
        retry_batch = [batch[i] for i in retry]
        retry_notes = [notes[i] if notes and i < len(notes) else None for i in retry]
        prompt = (
            "Your previous fills violated limits; rewrite ONLY these concepts, shorter and within every limit:\n\n"
            + _prompt(brief, language, retry_batch, retry_notes, goal_lines, idea)
        )
        result2, cost2 = call(prompt)
        cost += cost2
        by_index2 = {f.concept_index: f for f in result2.concepts}
        for pos, orig_i in enumerate(retry):
            fill = by_index2.get(pos)
            if fill and not _violations(fill, batch[orig_i][0]["structure"]):
                out[orig_i] = fill.slot_dict()
            # still failing -> stays None: dropped from the batch, never truncated

    return out, max(cost, 1)
