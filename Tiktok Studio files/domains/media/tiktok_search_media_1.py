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

def tracks_from_romanized_query(query):
    try:
        search = run_youtube("--flat-playlist", "--dump-single-json", "--",
                             f"ytsearch10:{query}", timeout=18)
        entries = json.loads(search.stdout).get("entries", []) if not search.returncode else []
    except (OSError, ValueError, AttributeError, subprocess.TimeoutExpired):
        return []

    titles = Counter()
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        label = simplified_lyrics(entry.get("title") or "")
        titles.update(dict.fromkeys(re.findall(r"[\u3400-\u9fff]{2,16}", label)).keys())

    def catalog_matches(title):
        catalog = lookup("https://itunes.apple.com/search",
                         {"term": title, "entity": "song", "limit": 12}) or {}
        return [track for track in catalog.get("results", [])
                if simplified_lyrics(track.get("trackName") or "") == title]

    candidates = [title for title, _ in titles.most_common(6)]
    if not candidates:
        return []
    tracks = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        for matches in pool.map(catalog_matches, candidates):
            for track in matches:
                key = (normalized(track["trackName"]), normalized(track.get("artistName") or ""))
                tracks.setdefault(key, track)
            if tracks:
                break
    return list(tracks.values())[:15]

def parse_song_query(song):
    value = re.sub(r'\s+', ' ', song.strip())
    value = re.sub(r'\b(?:official|official music video|lyrics?|audio|visualizer|remix|sped up|slowed|nightcore)\b', '', value, flags=re.I)
    value = re.sub(r'\s+', ' ', value).strip(' -–—')
    for separator in (' - ', ' — ', ' – ', ' by '):
        if separator.lower() in value.lower():
            title, artist = re.split(re.escape(separator), value, maxsplit=1, flags=re.I)
            return title.strip(), artist.strip()
    return value, ''

def find_tracks(song, *, discovery=False):
    title, artist = parse_song_query(song)
    search_terms = [f'{title} {artist}'.strip(), song.strip()]
    if artist:
        search_terms += [f'{artist} {title}', title]
    catalog = {}
    for term in dict.fromkeys(search_terms):
        response = lookup("https://itunes.apple.com/search", {"term": term, "entity": "song", "limit": 50}) or {}
        for track in response.get("results", []):
            name, performer = track.get("trackName", ""), track.get("artistName", "")
            if name and performer:
                catalog.setdefault((normalized(name), normalized(performer)), track)
    catalog_results = list(catalog.values())
    if discovery:
        query_words = set(normalized(title).split())
        ranked = []
        for track in catalog_results:
            name = normalized(track.get("trackName", "")); performer = normalized(track.get("artistName", ""))
            title_score = similarity(name, normalized(title))
            artist_score = similarity(performer, normalized(artist)) if artist else .7
            if query_words and query_words <= set((name + ' ' + performer).split()):
                title_score = max(title_score, .94)
            score = title_score * .75 + artist_score * .25
            if score >= .52:
                ranked.append((score, track))
        return [track for _, track in sorted(ranked, key=lambda item: -item[0])][:15]
    candidates = []
    for track in catalog_results:
        title_score = similarity(track.get("trackName", ""), title)
        artist_score = similarity(track.get("artistName", ""), artist) if artist else .7
        score = title_score * .75 + artist_score * .25
        if score >= .55:
            candidates.append((score, track))
    candidates.sort(key=lambda item: -item[0])
    selected = candidates[0][1] if candidates else None
    if not selected:
        return [track for _, track in candidates[:8]]
    canonical_title = selected.get("trackName", title)
    canonical_artist = selected.get("artistName", artist)
    short_title = canonical_title.split("(")[0].strip()
    results = lookup("https://lrclib.net/api/search", {"track_name": short_title, "artist_name": canonical_artist}) or []
    results += lookup("https://lrclib.net/api/search", {"q": f"{short_title} {canonical_artist}"}) or []
    duration = (selected.get("trackTimeMillis", 0) or 0) / 1000
    matches, fuzzy = {}, []
    for lyric in results:
        if not lyric.get("syncedLyrics"):
            continue
        name, performer = lyric.get("trackName", ""), lyric.get("artistName", "")
        score = similarity(name, canonical_title) * .75 + similarity(performer, canonical_artist) * .25
        distance = abs(lyric.get("duration", 0) - duration) if duration else 0
        if score >= .55:
            fuzzy.append((score, distance, lyric))
    fuzzy.sort(key=lambda item: (-item[0], item[1]))
    return [track for _, _, track in fuzzy[:8]]

def youtube_recording_id(url):
    address = urlsplit(url)
    host = address.hostname
    parts = address.path.strip("/").split("/")
    if host in ("youtu.be", "www.youtu.be"):
        video_id = parts[0]
    elif host in ("youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"):
        if address.path == "/watch":
            video_id = parse_qs(address.query).get("v", [""])[0]
        else:
            video_id = parts[1] if len(parts) == 2 and parts[0] in ("shorts", "live", "embed") else ""
    else:
        return None
    if address.scheme not in ("http", "https") or address.username is not None or not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        raise ValueError("Dán đường dẫn đến một video YouTube cụ thể.")
    return video_id

def run_youtube(*args, timeout, cache_dir=None):
    env = os.environ.copy()
    env.pop("VHS_MODELAPI_KEY", None)
    env.pop("SPOTIFY_CLIENT_SECRET", None)
    env["PYTHONUTF8"] = "1"
    cache_options = ("--cache-dir", str(cache_dir)) if cache_dir else ("--no-cache-dir",)
    return subprocess.run(
        [sys.executable, "-m", "yt_dlp", "--ignore-config", "--force-ipv4", *cache_options,
         "--socket-timeout", "12", "--retries", "1", *args],
        capture_output=True, encoding="utf-8", errors="replace", timeout=timeout, env=env,
    )

def _extract_youtube_title_artist(label, channel, entry_track=None, entry_artist=None):
    clean_channel = (channel or "YouTube").removesuffix(" - Topic").strip()
    if entry_track and entry_artist:
        return _strip_noise_tags(entry_track) or entry_track, entry_artist
    parts = re.fullmatch(r"([^|]+)\|([^|]+)\|\s*official\s+(?:mv|music video|audio|lyric video)\s*",
                         label, flags=re.I)
    if parts:
        first, second = (part.strip() for part in parts.groups())
        channel_key = normalized(clean_channel)
        if channel_key == normalized(first) or channel_key.startswith(normalized(first) + " "):
            first, second = second, first
        return _strip_noise_tags(first) or first, second
    stripped = _strip_noise_tags(label)
    if channel and channel.endswith(" - Topic"):
        return stripped or label, clean_channel
    for sep in (" - ", " – ", " — "):
        if sep in stripped:
            left, right = (p.strip() for p in stripped.split(sep, 1))
            if left and right:
                ch_norm = normalized(clean_channel)
                if ch_norm and (ch_norm == normalized(left) or ch_norm in normalized(left)):
                    return right, left
                if ch_norm and (ch_norm == normalized(right) or ch_norm in normalized(right)):
                    return left, right
                return left, right
    return stripped or label, entry_artist or clean_channel

def youtube_results(query, *, timeout=10):
    query = str(query or "").strip()
    if not query.startswith(("http://", "https://", "//")) and re.match(
            r"(?i)^(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)/", query):
        query = "https://" + query
    is_link = bool(urlsplit(query).netloc)
    video_id = youtube_recording_id(query) if is_link else None
    if is_link and not video_id:
        raise ValueError("Hãy dán đường dẫn đến một video YouTube cụ thể.")

    entries = []
    if video_id:
        target = f"https://www.youtube.com/watch?v={video_id}"
        data = fast_ytdlp_search(target, flat=False, timeout=max(8, timeout))
        if isinstance(data, dict) and data.get("id"):
            entries = [data]
        else:
            innertube_hit = [e for e in fast_youtube_innertube_search(video_id, limit=5, timeout=5.0) if e.get("id") == video_id]
            if innertube_hit:
                entries = innertube_hit
            else:
                try:
                    result = run_youtube("--no-playlist", "--dump-single-json", "--", target, timeout=max(10, timeout))
                    if result.returncode == 0 and result.stdout.strip():
                        entries = [json.loads(result.stdout)]
                except (ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
                    pass
        if not entries:
            raise ValueError("Không đọc được kết quả YouTube. Kiểm tra link hoặc thử lại.")
    else:
        entries = fast_youtube_innertube_search(query, limit=14, timeout=min(timeout, 5.0))
        if len(entries) < 3:
            yt_data = fast_ytdlp_search(f"ytsearch10:{query}", flat=True, timeout=max(7, timeout))
            extra = (yt_data or {}).get("entries") if isinstance(yt_data, dict) else None
            if isinstance(extra, list):
                entries = list(entries) + [e for e in extra if isinstance(e, dict)]
        if not entries:
            try:
                res = run_youtube("--flat-playlist", "--dump-single-json", "--", f"ytsearch10:{query}", timeout=9)
                if res.returncode == 0 and res.stdout.strip():
                    parsed = json.loads(res.stdout).get("entries")
                    if isinstance(parsed, list):
                        entries = [e for e in parsed if isinstance(e, dict)]
            except Exception:
                pass

    tracks = {}
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        if entry.get("is_live") or entry.get("live_status") in ("is_live", "is_upcoming"):
            continue
        identifier = str(entry.get("id") or "").strip()
        label = str(entry.get("title") or "").strip()
        raw_dur = entry.get("duration")
        duration = float(raw_dur) if isinstance(raw_dur, (int, float)) and raw_dur > 0 else 0
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", identifier) or not label or duration > 86400:
            continue
        channel = entry.get("channel") or entry.get("uploader") or "YouTube"
        title, artist = _extract_youtube_title_artist(label, channel, entry.get("track"), entry.get("artist"))
        if identifier not in tracks:
            tracks[identifier] = {
                "title": title[:300],
                "artist": artist[:300],
                "duration": duration,
                "youtubeId": identifier,
                "videoTitle": label,
            }
        elif not tracks[identifier]["duration"] and duration > 0:
            tracks[identifier]["duration"] = duration
    return list(tracks.values())

def soundcloud_recording_url(value):
    url = urlsplit(value)
    if (url.scheme != "https" or url.netloc.lower() not in ("soundcloud.com", "www.soundcloud.com", "m.soundcloud.com")
            or not re.fullmatch(r"/[\w-]+/[\w-]+/?", url.path)):
        raise ValueError("Hãy dán đường dẫn đến một bài cụ thể trên SoundCloud.")
    return "https://soundcloud.com" + url.path.rstrip("/")

def soundcloud_results(query, *, link=False):
    target = soundcloud_recording_url(query) if link else f"scsearch5:{query}"
    data = fast_ytdlp_search(target, flat=not link, timeout=7.5)
    if not isinstance(data, dict) and not link:
        data = fast_ytdlp_search(target, flat=False, timeout=5.5)
    if not isinstance(data, dict):
        if not link:
            return []
        cache_root = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".cache")
        result = run_youtube("--no-playlist", "--format", SOUNDCLOUD_FORMAT, "--dump-single-json", "--", target,
                             timeout=12, cache_dir=cache_root / "Tiktok Studio" / "soundcloud-cache")
        if result.returncode:
            raise ValueError("SoundCloud không trả được bản thu phát được.")
        data = json.loads(result.stdout)
    raw_entries = [data] if link else (data.get("entries") or [])
    tracks = []
    for entry in raw_entries:
        if not isinstance(entry, dict):
            continue
        raw_dur = entry.get("duration")
        duration = float(raw_dur) if isinstance(raw_dur, (int, float)) and raw_dur > 0 else 0
        url = entry.get("webpage_url") or entry.get("url") or ""
        title = entry.get("track") or entry.get("title") or ""
        if not title or not url or duration > 86400:
            continue
        if not link and duration and 29 <= duration <= 31:
            continue
        try:
            url = soundcloud_recording_url(url)
        except ValueError:
            continue
        artist = ", ".join(entry.get("artists") or []) or entry.get("uploader") or "SoundCloud"
        tracks.append({
            "title": title[:300],
            "artist": artist[:300],
            "duration": duration,
            "source": "soundcloud",
            "audioSource": "soundcloud",
            "url": url,
            "sourceUrl": url,
            "uploader": entry.get("uploader") or "",
            "recordingTitle": entry.get("title") or title,
        })
    return tracks

def youtube_track(track, *, spotify=None):
    url = f"https://www.youtube.com/watch?v={track['youtubeId']}"
    if spotify:
        return {**track, **spotify, "duration": track["duration"],
                "source": "spotify", "audioSource": "youtube", "url": url}
    return {**track, "source": "youtube", "audioSource": "youtube", "url": url, "sourceUrl": url}

def released_audio_query(title, artist):
    return f'"{title}" "{artist}" "Provided to YouTube"'

def relevant_music_tracks(tracks, query):
    raw_words = set(normalized(query).split())
    core_words = raw_words - _QUERY_NOISE_WORDS
    words = core_words or raw_words
    if not words or not tracks:
        return tracks or []
    exact = []
    partial = []
    rest = []
    for track in tracks:
        label = normalized(f"{track.get('videoTitle', '')} {track['title']} {track['artist']}")
        terms = set(label.split())
        missing = {word for word in words - terms
                   if not (re.search(r"[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]", word) and word in label)}
        if not missing:
            exact.append(track)
        elif len(missing) == 1 and len(next(iter(missing))) >= 4 and any(
                abs(len(term) - len(next(iter(missing)))) <= 1
                and SequenceMatcher(None, next(iter(missing)), term).ratio() >= .78
                for term in terms):
            exact.append(track)
        elif len(words) - len(missing) > 0:
            partial.append((len(words) - len(missing), track))
        else:
            rest.append(track)
    partial_sorted = [t for _, t in sorted(partial, key=lambda item: -item[0])]
    return exact + partial_sorted + rest[:8]
