from __future__ import annotations
import argparse
from array import array
from base64 import b64encode
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from ctypes import create_unicode_buffer, windll
from difflib import SequenceMatcher
from http.client import HTTPException
from io import BytesIO
import json
import math
import os
import ipaddress
import socket
from pathlib import Path
import re
import shutil
import subprocess
import sys
from time import monotonic
import unicodedata
import wave
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from PIL import Image, ImageDraw
from render_tiktok import FFMPEG, ROOT, backdrop, render, write_text
from tiktok_media import (
    clean_recording_title,
    deezer_metadata_hint,
    download_soundcloud_recording as _download_soundcloud_recording,
    download_youtube_recording as _download_youtube_recording,
    fast_youtube_innertube_search,
    fast_ytdlp_search,
    ipv4_urlopen,
    recording_matches,
    spotify_oembed_track,
)
from tiktok_common import (NUMBER, TEXT, _REUP_TAG_RE, _fast_lookup, _strip_noise_tags, lookup, normalized, schema, similarity, simplified_lyrics, stamp, title_matches)
from tiktok_search import (SOUNDCLOUD_FORMAT, _QUERY_NOISE_WORDS, _catalog_canonical_hints, _extract_youtube_title_artist, _spotify_access_token, fetch_lrclib_lines, fetch_plain_lrclib_lyrics, fetch_youtube_description_lyrics, find_tracks, localized_track, music_search, parse_song_query, released_audio_query, relevant_music_tracks, run_youtube, search_results, search_variant, soundcloud_recording_url, soundcloud_results, spotify_link_candidates, spotify_recording_matches, spotify_soundcloud_candidates, spotify_tracks, spotify_youtube_candidates, tracks_from_romanized_query, youtube_recording_id, youtube_results, youtube_song_credit, youtube_track)
from tiktok_translate import (DEFAULT_GEMINI_MODEL, GEMINI_FALLBACK_MODELS, LEGACY_GEMINI_MODEL_MAP, LYRIC_PRONOUNS, LYRIC_TRANSLATION_GUIDE, RESULT_SCHEMA, _GEMINI_API_HOST, _GTX_API_URL, _MODEL_COOLDOWN_UNTIL, _UNAVAILABLE_GEMINI_MODELS, _call_gemini_http_bounded, _extract_gemini_parsed_json, _extract_keyed_batch, _gemini_translate_batch, _gtx_translate_single_py, _is_pure_vocal_or_symbol, _prepare_gemini_body, clean_vietnamese_lyric, codex_data, gemini_json, gemini_translations, lyric_translation_context, nearby_lyrics, prompt, swap_segment_pronouns, translate_cues, translation_payload, valid_pronoun_swap)

def suggested_range(lines, duration):
    phrases = [normalized(line["text"]) for line in lines]
    times = [line["time"] for line in lines] + [duration or (lines[-1]["time"] + 3 if lines else 30)]
    starts = {}
    candidates = []
    for index, phrase in enumerate(phrases):
        if not phrase:
            continue
        for previous in starts.get(phrase, []):
            count = 1
            while (index + count < len(phrases) and previous + count < index
                   and phrases[previous + count] == phrases[index + count]
                   and times[index + count + 1] - times[index] <= 48):
                count += 1
            length = times[index + count] - times[index]
            if count >= 4 and 10 <= length <= 48:
                candidates.append((index + count < len(lines), count, -abs(length - 28),
                                   -index, times[index + count]))
        starts.setdefault(phrase, []).append(index)
    if candidates:
        _, _, _, negative_index, end = max(candidates)
        return times[-negative_index], end, True

    start = next((line["time"] for line in lines if line["text"] and line["time"] <= 20), 0)
    boundaries = [time for time in times if start + 15 <= time <= start + 45]
    end = min(boundaries, key=lambda time: abs(time - start - 30)) if boundaries else min(start + 30, times[-1])
    return (start if end - start >= 1 else 0), end, False

def _search_lrclib_fallback(title: str, artist: str, duration: float = 0):
    clean_t = clean_recording_title(title, artist)
    prim_a = str(artist or "").split(",")[0].split("&")[0].strip()
    queries = [q for q in (f"{clean_t} {prim_a}".strip(), clean_t.strip()) if len(q) >= 2]
    best_plain = ""
    seen_q = set()
    for q in queries:
        if q.lower() in seen_q:
            continue
        seen_q.add(q.lower())
        items = _fast_lookup("https://lrclib.net/api/search", {"q": q}, timeout=4.0)
        if not isinstance(items, list):
            continue
        scored = []
        for it in items:
            if not isinstance(it, dict):
                continue
            cand_t = str(it.get("trackName") or it.get("name") or "")
            cand_a = str(it.get("artistName") or "")
            t_sim = max(similarity(cand_t, clean_t), similarity(clean_recording_title(cand_t, cand_a), clean_t))
            if t_sim < 0.72:
                continue
            a_sim = similarity(cand_a, prim_a) if prim_a else 0.8
            if prim_a and a_sim < 0.45 and normalized(prim_a) not in normalized(cand_a):
                continue
            cand_dur = float(it.get("duration") or 0)
            if duration > 0 and cand_dur > 0 and abs(cand_dur - duration) > 14.0:
                continue
            dur_pen = abs(cand_dur - duration) * 0.015 if (duration > 0 and cand_dur > 0) else 0.05
            scored.append((t_sim + a_sim * 0.45 - dur_pen, it))
        scored.sort(key=lambda x: x[0], reverse=True)
        for _sc, winner in scored:
            synced = str(winner.get("syncedLyrics") or "").strip()
            if synced:
                parsed = _parse_lrc_synced_text(synced)
                if any(r["text"] for r in parsed):
                    src = f"https://lrclib.net/api/get/{winner.get('id')}" if winner.get("id") else "https://lrclib.net"
                    return parsed, src, str(winner.get("plainLyrics") or "")
            if not best_plain and winner.get("plainLyrics"):
                best_plain = str(winner.get("plainLyrics") or "").strip()
    return [], "", best_plain

def resolve_spotify_request_recording(request, folder, cached):
    """Resolve a Spotify draft that has metadata but no selected recording."""
    source_url = request.get("sourceUrl") or request.get("lookupUrl")
    match = re.fullmatch(r"https://open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?track/([A-Za-z0-9]{22})/?", str(source_url or ""))
    if not match:
        return None
    try:
        tracks = spotify_tracks(source_url, track_id=match[1])
    except (OSError, HTTPException, ValueError, KeyError):
        oembed = spotify_oembed_track(source_url)
        tracks = [oembed] if oembed else []
    if not tracks:
        title = str(request.get("title") or request.get("trackName") or "").strip()
        artist = str(request.get("artist") or request.get("artistName") or "").strip()
        duration = request.get("duration")
        if not title or not artist or not isinstance(duration, (int, float)) or duration <= 0:
            return None
        tracks = [{"title": title, "artist": artist, "duration": float(duration), "sourceUrl": source_url}]

    def collect(source, lookup):
        try:
            return lookup()
        except (OSError, KeyError, TypeError, HTTPException, subprocess.TimeoutExpired, ValueError):
            return []

    candidates = spotify_link_candidates(tracks[0], collect)
    expected = tracks[0]["duration"]
    for candidate in candidates[:3]:
        try:
            with TemporaryDirectory(dir=folder) as temp:
                if candidate.get("audioSource") == "soundcloud":
                    audio = download_soundcloud_recording(candidate["url"], Path(temp), timeout=24)
                elif candidate.get("audioSource") == "youtube" and re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate.get("youtubeId") or ""):
                    audio = download_youtube_recording(candidate["youtubeId"], Path(temp), timeout=24)
                else:
                    continue
                if abs(probe_audio({"audio": audio})["duration"] - expected) > 10:
                    continue
                audio.replace(cached)
                request.update({"recordingUrl": candidate.get("url") if candidate.get("audioSource") == "soundcloud" else "", "youtubeId": candidate.get("youtubeId") or "", "recordingResolved": True})
                return candidate
        except (OSError, KeyError, ValueError, subprocess.SubprocessError):
            continue
    title = tracks[0]["title"]
    artist = tracks[0]["artist"]
    try:
        audio, key = find_recording(title, artist, request.get("end") or 1, folder, expected,
                                    allow_music_video=True)
        candidate = resolved_recording_track(key, audio, title, artist, source_url)
        audio.replace(cached)
        request.update(youtubeId=candidate["youtubeId"],
                       recordingUrl=candidate["url"] if candidate["audioSource"] == "soundcloud" else None)
        return candidate
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return None
