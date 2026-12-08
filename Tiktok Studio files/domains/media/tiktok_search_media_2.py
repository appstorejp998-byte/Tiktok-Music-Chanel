from __future__ import annotations
from base64 import b64encode
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen
from tiktok_media import (clean_recording_title, deezer_metadata_hint, download_soundcloud_recording, download_youtube_recording, fast_youtube_innertube_search, fast_ytdlp_search, ipv4_urlopen, recording_matches, spotify_oembed_track)
from tiktok_common import (NUMBER, TEXT, _REUP_TAG_RE, _fast_lookup, _strip_noise_tags, lookup, normalized, schema, similarity, simplified_lyrics, stamp, title_matches)

def _catalog_canonical_hints(query):
    """Query iTunes + Deezer metadata in parallel to resolve unaccented/lyric/alias queries."""
    title, artist = parse_song_query(query)
    term = f"{title} {artist}".strip() or query
    hints = []

    def _from_itunes():
        for country in ("VN", ""):
            params = {"term": term, "media": "music", "entity": "song", "limit": "5"}
            if country:
                params["country"] = country
            try:
                req = Request(
                    "https://itunes.apple.com/search?" + urlencode(params),
                    headers={"User-Agent": "Tiktok Studio music lookup"},
                )
                with ipv4_urlopen(req, timeout=3.2) as resp:
                    items = (json.load(resp) or {}).get("results") or []
                for item in items:
                    t_name = str(item.get("trackName") or "").strip()
                    a_name = str(item.get("artistName") or "").strip()
                    if t_name and a_name:
                        return [(t_name, a_name)]
            except Exception:
                continue
        return []

    def _from_deezer():
        return [(d["title"], d["artist"]) for d in deezer_metadata_hint(term, limit=3, timeout=3.2)]

    with ThreadPoolExecutor(max_workers=2) as pool:
        f_it = pool.submit(_from_itunes)
        f_dz = pool.submit(_from_deezer)
        hints.extend(f_it.result())
        hints.extend(f_dz.result())
    seen = set()
    unique_hints = []
    for t_name, a_name in hints:
        k = (normalized(t_name), normalized(a_name))
        if k not in seen and k[0]:
            seen.add(k)
            unique_hints.append(f"{t_name} {a_name}".strip())
    return unique_hints[:3]

def localized_track(request):
    title, artist = request["title"], request["artist"]
    catalog_id = request.get("catalogId")
    if not catalog_id or not re.search(r"[\u3400-\u9fff]", title):
        return title, artist
    catalog = lookup("https://itunes.apple.com/lookup", {"id": catalog_id, "country": "tw"}) or {}
    for track in catalog.get("results", []):
        if track.get("trackId") == catalog_id and track.get("trackName") and track.get("artistName"):
            return track["trackName"], track["artistName"]
    return title, artist

def youtube_song_credit(video_id):
    try:
        result = run_youtube("--no-playlist", "--dump-single-json", "--",
                             f"https://www.youtube.com/watch?v={video_id}", timeout=20)
        if result.returncode:
            return None
        description = json.loads(result.stdout).get("description") or ""
    except (OSError, ValueError, AttributeError, subprocess.TimeoutExpired):
        return None
    song = re.search(r"(?im)^\s*(?:song|track|bài hát)\s*:\s*([^\r\n]+)", description)
    artist = re.search(r"(?im)^\s*(?:singer|artist|ca sĩ)\s*:\s*([^\r\n]+)", description)
    if song and artist:
        return song[1].strip(), artist[1].strip()
    return None
