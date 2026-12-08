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

def fetch_lrclib_lines(title, artist, duration, video_id=None, *, match_duration=False, allow_slow_credit=True):
    clean_raw = _strip_noise_tags(title)
    lookup_title = _strip_noise_tags(clean_recording_title(clean_raw, artist))
    lookup_title = re.sub(r"\s*\((?:feat\.?|ft\.?)\s+[^)]+\)\s*$", "", lookup_title, flags=re.I).strip() or clean_raw or title
    primary_artist = _strip_noise_tags(artist.split(",", 1)[0].strip() if "," in artist else artist)

    candidate_pairs = [(lookup_title, primary_artist), (primary_artist, lookup_title)]
    for sep in (" - ", " – ", " — "):
        if sep in clean_raw:
            p1, p2 = (_strip_noise_tags(x) for x in clean_raw.split(sep, 1))
            if p1 and p2:
                candidate_pairs.extend([(p1, p2), (p2, p1)])

    queries = [
        {"track_name": lookup_title, "artist_name": primary_artist},
        {"q": f"{lookup_title} {primary_artist}".strip()},
    ]
    if clean_raw and normalized(clean_raw) != normalized(f"{lookup_title} {primary_artist}"):
        queries.append({"q": clean_raw})

    with ThreadPoolExecutor(max_workers=len(queries)) as pool:
        futures = [pool.submit(_fast_lookup, "https://lrclib.net/api/search", q_params, 3.8) for q_params in queries]
        tracks = [item for fut in futures for item in (fut.result() or []) if isinstance(item, dict)]

    def _pair_matches(item):
        if not item.get("syncedLyrics"):
            return False
        max_tol = 2.2 if (video_id or match_duration) else 6.0
        if duration and abs((item.get("duration") or 0) - duration) > max_tol:
            return False
        t_norm = normalized(item.get("trackName", ""))
        a_norm = normalized(item.get("artistName", "")).replace(" ", "")
        for cand_t, cand_a in candidate_pairs:
            ct = normalized(cand_t)
            ca = normalized(cand_a).replace(" ", "")
            if ct and t_norm == ct and (not ca or ca in a_norm or a_norm in ca):
                return True
        return False

    matches = [item for item in tracks if _pair_matches(item)]
    track = min(matches, key=lambda item: abs((item.get("duration") or 0) - (duration or 0)), default={})
    if track and video_id and track.get("trackName") and track.get("artistName"):
        title, artist = track["trackName"], track["artistName"]
    if not track and allow_slow_credit and video_id and re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        credit = youtube_song_credit(video_id)
        if credit:
            credited_title, credited_artist = credit
            titles = {normalized(credited_title)}
            if credited_title.casefold().endswith("s"):
                titles.add(normalized(credited_title[:-1]))
            c_artist_key = normalized(credited_artist).replace(" ", "")
            options = _fast_lookup("https://lrclib.net/api/search", {"track_name": credited_title}) or []
            matches = [item for item in options if item.get("syncedLyrics")
                       and normalized(item["trackName"]) in titles
                       and normalized(item["artistName"]).replace(" ", "") == c_artist_key
                       and (not duration or abs((item.get("duration") or 0) - duration) <= 8)]
            track = min(matches, key=lambda item: abs(item["duration"] - (duration or 0)), default={})
            if track:
                title, artist = track["trackName"], track["artistName"]
    resolved_duration = max(1, duration) if video_id else (
        duration if match_duration and duration else (track.get("duration") or duration))
    lines = []
    for minutes, seconds, lyric in re.findall(r"(?m)^\[(\d+):(\d+(?:\.\d+)?)\][ \t]*(.*)$",
                                              track.get("syncedLyrics", "")):
        lines.append({"time": int(minutes) * 60 + float(seconds), "text": simplified_lyrics(lyric.strip())})
    lines.sort(key=lambda line: line["time"])
    source = f"https://lrclib.net/api/get/{track['id']}" if track else ""
    return title, artist, resolved_duration, lines, source

def fetch_plain_lrclib_lyrics(request):
    title = str(request.get("title") or "").strip()
    artist = str(request.get("artist") or "").strip()
    if not title:
        return ""
    lookup_title = clean_recording_title(title, artist)
    primary_artist = artist.split(",", 1)[0].strip() if "," in artist else artist
    getter = globals().get("_fast_lookup") or lookup
    tracks = getter("https://lrclib.net/api/search", {"q": f"{lookup_title} {primary_artist}".strip()}) or []
    for item in tracks:
        if isinstance(item, dict) and item.get("plainLyrics"):
            if normalized(item.get("trackName", "")) == normalized(lookup_title):
                return simplified_lyrics(str(item["plainLyrics"]))
    for item in tracks:
        if isinstance(item, dict) and item.get("plainLyrics"):
            return simplified_lyrics(str(item["plainLyrics"]))
    return ""

def fetch_youtube_description_lyrics(video_id):
    if not video_id or not re.fullmatch(r"[A-Za-z0-9_-]{11}", str(video_id)):
        return ""
    try:
        import yt_dlp
        with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "skip_download": True, "noplaylist": True, "socket_timeout": 6}) as ydl:
            info = ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
        desc = str((info or {}).get("description") or "")
    except Exception:
        return ""
    if not desc:
        return ""
    # Extract clean lyric-like lines from video description (ignore links, credits, hashtags)
    lyric_lines = []
    skip_re = re.compile(r"(?:https?://|www\.|#|@|subscribe|đăng ký|copyright|bản quyền|composer|sáng tác|executive|producer|mix|master|facebook|instagram|tiktok|gmail|liên hệ|contact|\d{9,11})", re.I)
    for raw in desc.splitlines():
        line = " ".join(raw.split()).strip(" -–—•*♪♫")
        if not line or len(line) < 6 or len(line) > 95:
            continue
        if skip_re.search(line) or ":" in line[:18]:
            continue
        lyric_lines.append(line)
    return "\n".join(lyric_lines[:70]) if len(lyric_lines) >= 4 else ""
