"""What to look for on YouTube, given a Spotify track link. No API key: the public page carries it in <meta> tags."""

import urllib.error
import urllib.request
from html.parser import HTMLParser
from typing import NamedTuple


MAX_DIFFERENCE_S = 5  # the same recording differs by 0-2 s between the two sites, a music video or a live version by more


class Track(NamedTuple):
    artist: str
    title: str
    seconds: int


def is_track(url: str) -> bool:
    return url.startswith("https://open.spotify.com/track/")


def parse_track(html: str) -> Track:
    meta: dict[str, str] = {}
    parser = HTMLParser()

    def on_tag(tag, attrs):
        a = dict(attrs)
        if tag == "meta" and a.get("content"):
            meta[a.get("property") or a.get("name") or ""] = a["content"]

    parser.handle_starttag = on_tag
    parser.feed(html)
    return Track(meta["music:musician_description"], meta["og:title"], int(meta["music:duration"]))


def read_track(url: str) -> Track | None:
    try:
        with urllib.request.urlopen(url, timeout=15) as res:
            return parse_track(res.read().decode())
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise  # 429, 5xx: the worker loop tries again later


def pick_video(videos: list[dict], seconds: int) -> dict | None:
    """The search result that is the same recording, or None. `videos` keep YouTube's order, best match first."""
    # a live stream has no duration
    close = [v for v in videos if v.get("duration") and abs(v["duration"] - seconds) <= MAX_DIFFERENCE_S]
    return min(close, key=lambda v: abs(v["duration"] - seconds), default=None)
