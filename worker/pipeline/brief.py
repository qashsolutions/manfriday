"""Claude call site 1 — brand brief synthesis.

One Claude Opus call per URL, cached forever (briefVersion pins it); the user
edits the result in onboarding (M2). Everything upstream/downstream is
deterministic.
"""
from __future__ import annotations

import re
from typing import List, Optional

import anthropic
from pydantic import BaseModel, Field

from . import claude
from .scrape import ScrapeResult

MODEL = "claude-opus-5"

LANGUAGE_CODES = ["en", "es", "pt-BR", "id", "hi", "bn", "ta", "te", "mr", "kn", "ml", "gu", "pa", "or"]


class Brief(BaseModel):
    name: str = Field(description="Product name, short")
    one_liner: str = Field(description="What it does, one plain sentence, no hype")
    audience: List[str] = Field(description="2-4 audience segments, short phrases")
    tone: List[str] = Field(description="2-3 tone words for the brand voice")
    niche: str = Field(description="one short-form content niche slug, kebab-case, e.g. build-in-public, productivity-tools, fitness, ecommerce")
    language: str = Field(description=f"primary content language code, one of {LANGUAGE_CODES}")
    facts: List[str] = Field(
        default_factory=list,
        description=(
            "up to 8 facts the site itself states — numbers (customers, schools, cities, prices, "
            "time saved), named features, concrete claims — each a short line close to the site's "
            "own wording. Only what the text says; never estimate or infer. Empty if there are none."
        ),
    )
    trend_niche: Optional[str] = Field(
        default=None,
        description="the trend-library space whose buyers and creators are closest to this product's, from the list given, or 'none' if no listed space is close",
    )


def synthesize_brief(scraped: ScrapeResult, library_niches: list[str] | None = None) -> tuple[Brief, int]:
    """Returns (brief, cost_cents_estimate)."""
    client = anthropic.Anthropic()
    response = claude.parse(
        client,
        "brief",
        model=MODEL,
        system=(
            "You write brand briefs for a short-form video engine. Read the site "
            "content and produce a precise, unhyped brief. The niche must be a "
            "short-form content niche where this product's buyers actually scroll. "
            "Choose the language the product's PRIMARY audience consumes content in. "
            "Facts must be stated on the site; never invent numbers. The one-liner "
            "and audience use only what the site says: never add platforms, "
            "channels, integrations or customers the text doesn't name."
        ),
        messages=[
            {
                "role": "user",
                "content": (
                    f"URL: {scraped.url}\nTitle: {scraped.title}\n"
                    f"Description: {scraped.description}\n\n"
                    f"Trend-library spaces for trend_niche: {', '.join(library_niches or []) or '(none)'}\n\n"
                    f"Site text:\n{scraped.text}"
                ),
            }
        ],
        output_format=Brief,
    )
    brief = response.parsed_output
    usage = response.usage
    cost_cents = int(round((usage.input_tokens * 5 + usage.output_tokens * 25) / 1_000_000 * 100))
    if brief.language not in LANGUAGE_CODES:
        brief.language = "en"
    if brief.trend_niche not in (library_niches or []):
        brief.trend_niche = "none"
    brief.facts = [f.strip()[:160] for f in brief.facts if f.strip()][:12]
    source = " ".join([scraped.title or "", scraped.description or "", scraped.text or ""])
    brief.one_liner = drop_unstated_platforms(brief.one_liner, source)
    return brief, max(cost_cents, 1)


# Platforms a one-liner may name only when the site does (10 Dec 2026: the brief
# for a TikTok + Shorts product said "TikTok and Reels"; slot-fill then repeats
# it in videos). Longest names first; each with the words that count as stated.
_PLATFORMS: list[tuple[str, tuple[str, ...]]] = [
    ("Instagram Reels", ("instagram", "reels")),
    ("YouTube Shorts", ("youtube", "shorts")),
    ("Reels", ("reels", "instagram")),
    ("Instagram", ("instagram",)),
    ("Shorts", ("shorts", "youtube")),
    ("YouTube", ("youtube",)),
    ("TikTok", ("tiktok", "tik tok")),
    ("LinkedIn", ("linkedin",)),
    ("Facebook", ("facebook",)),
    ("Snapchat", ("snapchat",)),
    ("Pinterest", ("pinterest",)),
    ("Twitter", ("twitter",)),
]


def drop_unstated_platforms(line: str, source: str) -> str:
    """Remove platform names the site never mentions from a one-liner.
    "TikTok and Reels" → "TikTok"; a platform standing alone becomes
    "social media". Deterministic; the founder can still edit the brief."""
    stated = source.lower()
    out = line
    for name, words in _PLATFORMS:
        if any(w in stated for w in words) or not re.search(rf"\b{re.escape(name)}\b", out):
            continue
        n = re.escape(name)
        # In a list: take it out with its joining word.
        new = re.sub(rf",?\s+(?:and|or|&)\s+{n}\b|,\s*{n}\b", "", out, count=1)
        if new == out:
            new = re.sub(rf"\b{n}\s*(?:,|and|or|&)\s+", "", out, count=1)
        if new == out:
            new = re.sub(rf"\b{n}\b", "social media", out, count=1)
        out = new
    return re.sub(r"\s{2,}", " ", out).strip()
