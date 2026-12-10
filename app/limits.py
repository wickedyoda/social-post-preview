"""Platform rules and the analysis the preview is built on.

Everything here is deliberately data, not markup: the browser renders the cards,
this module decides where each platform would cut the text and what it would
complain about. Constants are the published limits; the ``feed_cut`` values are
where a feed trims the post behind "See more" and are approximations, because
each app tunes that per surface and per device.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

URL_RE = re.compile(r"https?://[^\s<>\"']+", re.IGNORECASE)
HASHTAG_RE = re.compile(r"(?<!\w)#(\w{1,100})", re.UNICODE)
MENTION_RE = re.compile(r"(?<!\w)@(\w{1,64})", re.UNICODE)
WORD_RE = re.compile(r"[A-Za-z][A-Za-z']*")


@dataclass(frozen=True)
class Platform:
    key: str
    label: str
    limit: int
    feed_cut: int
    hashtag_max: int | None = None
    link_weight: int | None = None  # X counts every URL as a fixed length
    media: str = "landscape"        # how the feed crops an attached image
    reels: bool = False             # the platform shows vertical full-screen video


PLATFORMS: tuple[Platform, ...] = (
    Platform("facebook", "Facebook", 63_206, 250, reels=True),
    Platform("instagram", "Instagram", 2_200, 125, hashtag_max=30, media="portrait", reels=True),
    Platform("x", "X", 280, 280, link_weight=23),
    Platform("linkedin", "LinkedIn", 3_000, 210),
    Platform("threads", "Threads", 500, 500, media="portrait"),
    Platform("bluesky", "Bluesky", 300, 300, link_weight=24),
    Platform("tiktok", "TikTok", 2_200, 150, hashtag_max=30, media="portrait", reels=True),
    Platform("mastodon", "Mastodon", 500, 500),
)

BY_KEY = {p.key: p for p in PLATFORMS}


def count_chars(text: str, platform: Platform) -> int:
    """Length as the platform counts it.

    Only X and Bluesky are modelled with a link weight; the others count the
    literal characters, which is how their counters behave for ordinary text.
    """
    if platform.link_weight is None:
        return len(text)
    weight = platform.link_weight
    spans = [m.span() for m in URL_RE.finditer(text)]
    if not spans:
        return len(text)
    total = 0
    cursor = 0
    for start, end in spans:
        total += len(text[cursor:start]) + min(weight, end - start)
        cursor = end
    return total + len(text[cursor:])


def truncate(text: str, at: int) -> str:
    """Cut on a word boundary near ``at`` and append an ellipsis."""
    if len(text) <= at:
        return text
    window = text[:at]
    space = window.rfind(" ")
    if space > at * 0.6:
        window = window[:space]
    return window.rstrip() + "…"


@dataclass
class Warnings:
    blocking: list[str] = field(default_factory=list)
    advisory: list[str] = field(default_factory=list)


def _shouting(text: str) -> bool:
    words = WORD_RE.findall(text)
    long_words = [w for w in words if len(w) >= 3]
    if len(long_words) < 6:
        return False
    caps = [w for w in long_words if w.isupper()]
    return len(caps) / len(long_words) > 0.6


def analyse_text(text: str) -> dict:
    urls = URL_RE.findall(text)
    hashtags = HASHTAG_RE.findall(text)
    mentions = MENTION_RE.findall(text)
    return {
        "urls": urls,
        "hashtags": hashtags,
        "mentions": mentions,
        "shouting": _shouting(text),
        "whitespace": text != text.strip(),
    }


def analyse(text: str, keys: Iterable[str] | None = None) -> dict:
    """Per-platform verdict for ``text``.

    Returns a JSON-ready dict: one entry per platform plus the shared reading of
    the text (links, hashtags, mentions) the UI shows once instead of per card.
    """
    shared = analyse_text(text)
    results = []

    for platform in PLATFORMS:
        if keys is not None and platform.key not in keys:
            continue

        used = count_chars(text, platform)
        warnings = Warnings()

        if used > platform.limit:
            warnings.blocking.append(
                f"{used - platform.limit:,} characters over the {platform.limit:,} limit"
            )
        if platform.hashtag_max and len(shared["hashtags"]) > platform.hashtag_max:
            warnings.advisory.append(
                f"{len(shared['hashtags'])} hashtags, the guidance is {platform.hashtag_max}"
            )
        if shared["shouting"]:
            warnings.advisory.append("most of the words are capitalised; it reads as shouting")
        if shared["whitespace"]:
            warnings.advisory.append("leading or trailing whitespace")

        results.append(
            {
                "key": platform.key,
                "label": platform.label,
                "limit": platform.limit,
                "feedCut": platform.feed_cut,
                "media": platform.media,
                "linkWeight": platform.link_weight,
                "reels": platform.reels,
                "chars": used,
                "remaining": platform.limit - used,
                "over": used > platform.limit,
                "feedText": truncate(text, platform.feed_cut),
                "truncated": len(text) > platform.feed_cut,
                "hashtags": len(shared["hashtags"]),
                "blocking": warnings.blocking,
                "advisory": warnings.advisory,
            }
        )

    return {
        "chars": len(text),
        "words": len(text.split()) if text.strip() else 0,
        "urls": shared["urls"],
        "hashtags": shared["hashtags"],
        "mentions": shared["mentions"],
        "platforms": results,
    }
