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
        raise ValueError("Dán link đến một video YouTube cụ thể.")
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
        raise ValueError("Hãy dán link đến một video YouTube cụ thể.")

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


def search_variant(query):
    if not re.fullmatch(r"[\w\s'’-]+", query) or not re.search(r"[a-z]", query, re.I):
        return query
    variant = re.sub(r"([a-z])\1{2,}", r"\1", query, flags=re.I)
    return re.sub(r"(?<=[a-z])[0-9]+$", "", variant, flags=re.I)


def search_results(query, *, youtube_only=False):
    if youtube_only and re.match(r"(?i)^(?:https?://|//|(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)/)", query):
        return youtube_results(query)
    variant = search_variant(query)
    queries = list(dict.fromkeys([query, variant]))
    with ThreadPoolExecutor(max_workers=len(queries) * 2) as pool:
        videos = [pool.submit(youtube_results, text, timeout=12) for text in queries]
        catalogs = [] if youtube_only else [pool.submit(find_tracks, text, discovery=True) for text in queries]
        youtube_groups = []
        for search in videos:
            try:
                youtube_groups.append(search.result())
            except (OSError, ValueError):
                youtube_groups.append([])
        if youtube_only and not any(youtube_groups):
            # Keep the explicit YouTube search error when the provider failed.
            videos[0].result()
        catalog_groups = [search.result() for search in catalogs]

    if len(queries) > 1:
        exact = any(normalized(track["title"]) == normalized(query) for track in youtube_groups[0])
        if catalog_groups:
            exact = exact or any(normalized(track["trackName"]) == normalized(query) for track in catalog_groups[0])
        if not exact:
            youtube_groups.reverse()
            catalog_groups.reverse()

    if len(youtube_groups) > 1:
        first, second = youtube_groups
        youtube_groups = [first[:5], second[:5], first[5:], second[5:]]
    if len(catalog_groups) > 1:
        first, second = catalog_groups
        catalog_groups = [first[:8], second[:8], first[8:], second[8:]]

    youtube = {}
    for group in youtube_groups:
        for track in group:
            youtube.setdefault(track["youtubeId"], track)
    catalog = {}
    for group in catalog_groups:
        for item in group:
            key = (normalized(item.get("trackName", "")), normalized(item.get("artistName", "")))
            catalog.setdefault(key, item)
    if youtube_only:
        return list(youtube.values())[:15]
    tracks = [
        {"title": item.get("trackName", ""), "artist": item.get("artistName", ""),
         "duration": item.get("duration") or (item.get("trackTimeMillis") or 0) / 1000,
         "catalogId": item.get("trackId"), "cover": item.get("artworkUrl100")}
        for item in list(catalog.values())[:15]
    ]
    videos = list(youtube.values())[:15]
    return videos[:5] + tracks + videos[5:]


SOUNDCLOUD_FORMAT = "bestaudio[format_id!*=preview]"


def soundcloud_recording_url(value):
    url = urlsplit(value)
    if (url.scheme != "https" or url.netloc.lower() not in ("soundcloud.com", "www.soundcloud.com", "m.soundcloud.com")
            or not re.fullmatch(r"/[\w-]+/[\w-]+/?", url.path)):
        raise ValueError("Hãy dán link đến một bài cụ thể trên SoundCloud.")
    return "https://soundcloud.com" + url.path.rstrip("/")


def soundcloud_results(query, *, link=False):
    target = soundcloud_recording_url(query) if link else f"scsearch5:{query}"
    data = fast_ytdlp_search(target, flat=False, timeout=7.5)
    if not isinstance(data, dict) and not link:
        data = fast_ytdlp_search(target, flat=True, timeout=5.5)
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


def _spotify_access_token(client_id, secret):
    import tempfile, time
    token_file = Path(tempfile.gettempdir()) / "tiktok_spotify_token.json"
    now = time.time()
    try:
        cached = json.loads(token_file.read_text(encoding="utf-8"))
        if cached.get("client_id") == client_id and cached.get("expires_at", 0) > now + 30 and cached.get("token"):
            return cached["token"]
    except Exception:
        pass
    basic = b64encode(f"{client_id}:{secret}".encode()).decode("ascii")
    auth = Request("https://accounts.spotify.com/api/token", data=b"grant_type=client_credentials",
                   headers={"Authorization": f"Basic {basic}",
                            "Content-Type": "application/x-www-form-urlencoded"})
    with urlopen(auth, timeout=5) as response:
        payload = json.load(response)
    token = payload["access_token"]
    expires_in = int(payload.get("expires_in") or 3600)
    try:
        token_file.write_text(json.dumps({"client_id": client_id, "token": token, "expires_at": now + expires_in}), encoding="utf-8")
    except Exception:
        pass
    return token


def spotify_tracks(query, *, track_id=None):
    client_id = os.environ.get("SPOTIFY_CLIENT_ID")
    secret = os.environ.get("SPOTIFY_CLIENT_SECRET")
    if not client_id or not secret:
        raise ValueError("Spotify cần SPOTIFY_CLIENT_ID và SPOTIFY_CLIENT_SECRET.")
    token = _spotify_access_token(client_id, secret)
    endpoint = f"tracks/{track_id}?market=VN" if track_id else "search?" + urlencode(
        {"q": query, "type": "track", "limit": 10, "market": "VN"})
    request = Request(f"https://api.spotify.com/v1/{endpoint}", headers={"Authorization": f"Bearer {token}"})
    with urlopen(request, timeout=5) as response:
        data = json.load(response)
    tracks = []
    for item in [data] if track_id else data["tracks"]["items"]:
        artists = item.get("artists") or []
        identifier = item.get("id") or ""
        isrc = (item.get("external_ids") or {}).get("isrc") or ""
        if artists and item.get("name") and re.fullmatch(r"[A-Za-z0-9]{22}", identifier):
            tracks.append({"title": item["name"][:300], "artist": artists[0]["name"][:300],
                           "duration": item["duration_ms"] / 1000, "isrc": isrc,
                           "sourceUrl": f"https://open.spotify.com/track/{identifier}"})
    return tracks


def youtube_track(track, *, spotify=None):
    url = f"https://www.youtube.com/watch?v={track['youtubeId']}"
    if spotify:
        return {**track, **spotify, "duration": track["duration"],
                "source": "spotify", "audioSource": "youtube", "url": url}
    return {**track, "source": "youtube", "audioSource": "youtube", "url": url, "sourceUrl": url}


def released_audio_query(title, artist):
    return f'"{title}" "{artist}" "Provided to YouTube"'


def spotify_recording_matches(tracks, videos):
    return {track["sourceUrl"]: matches[0] for track in tracks
            if (matches := spotify_youtube_candidates(track, videos))}


def spotify_youtube_candidates(track, videos):
    entries = [{"id": item["youtubeId"], "title": item["videoTitle"],
                "channel": item["artist"], "duration": item["duration"],
                "_isrc": bool(item.get("_isrc"))} for item in videos]
    by_id = {item["youtubeId"]: item for item in videos}
    matches = recording_matches(entries, track["title"], track["artist"], 1, track["duration"], allow_music_video=False)
    if not matches:
        matches = recording_matches(entries, track["title"], track["artist"], 1, track["duration"], allow_music_video=True)
    return [youtube_track(by_id[identifier], spotify=track) for identifier in dict.fromkeys(matches)]


def spotify_soundcloud_candidates(track, results):
    title, artist = normalized(track["title"]), normalized(track["artist"])
    titles = {title, f"{artist} {title}", f"{title} {artist}"}
    candidates = []
    for row in results:
        # Require agreement with the uploader as well as the track label.
        uploader = normalized(row["uploader"])
        if (uploader not in (artist, f"{artist} official", f"{artist} music")
                or normalized(row["recordingTitle"]) not in titles
                or normalized(row["title"]) not in titles
                or (track["duration"] and abs(row["duration"] - track["duration"]) > 5)):
            continue
        candidates.append({**row, **track, "duration": row["duration"], "source": "spotify"})
    return sorted(candidates, key=lambda row: abs(row["duration"] - track["duration"])
                  if track["duration"] else 0)


def spotify_link_candidates(track, collect):
    title, artist = track["title"], track["artist"]
    isrc = (track.get("isrc") or "").strip()
    with ThreadPoolExecutor(max_workers=4) as pool:
        isrc_job = pool.submit(youtube_results, f'"{isrc}"', timeout=10) if isrc else None
        released = pool.submit(youtube_results, released_audio_query(title, artist), timeout=10)
        official = pool.submit(youtube_results, f"{artist} {title} official audio", timeout=10)
        soundcloud = pool.submit(soundcloud_results, f"{title} {artist}")
        isrc_videos = [{**v, "_isrc": True} for v in collect("youtube", isrc_job.result)] if isrc_job else []
        videos = isrc_videos + collect("youtube", released.result) + collect("youtube", official.result)
        youtube_matches = spotify_youtube_candidates(track, videos)
        soundcloud_matches = spotify_soundcloud_candidates(track, collect("soundcloud", soundcloud.result))
    prioritized = youtube_matches[:2] + soundcloud_matches[:1] + youtube_matches[2:] + soundcloud_matches[1:]
    return list({row["url"]: row for row in prioritized}.values())[:3]


_QUERY_NOISE_WORDS = {
    "official", "audio", "video", "mv", "music", "lyric", "lyrics", "vietsub", "viet", "sub",
    "karaoke", "visualizer", "hd", "4k", "hq", "full", "ost",
}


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


def music_search(query):
    errors = {}

    def collect(source, lookup_tracks):
        try:
            return lookup_tracks()
        except ValueError as exc:
            errors[source] = str(exc) if type(exc) is ValueError else f"Không đọc được kết quả {source}."
        except (OSError, KeyError, TypeError, HTTPException, subprocess.TimeoutExpired):
            errors[source] = f"Không lấy được kết quả {source}. Kiểm tra kết nối hoặc cấu hình nguồn."
        return []

    if not isinstance(query, str) or not query.strip() or len(query) > 2048:
        raise ValueError("Nội dung tìm kiếm không hợp lệ.")
    query = re.sub(r"[\u200b-\u200d\ufeff]", "", query).strip().strip(" \x22\u201c\u201d")
    embedded_url = re.search(
        r"(https?://(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be|soundcloud\.com|open\.spotify\.com)/[^\s<>\x22\x27]+)",
        query, re.I,
    )
    if embedded_url:
        query = embedded_url.group(1)
    if re.match(r"(?i)^(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be|soundcloud\.com|open\.spotify\.com)/", query):
        query = "https://" + query
    if query.startswith("//"):
        query = "https:" + query
    address = urlsplit(query)
    if address.netloc:
        host = (address.hostname or "").lower()
        if host in ("soundcloud.com", "www.soundcloud.com", "m.soundcloud.com"):
            results = collect("soundcloud", lambda: soundcloud_results(query, link=True))
        elif host == "open.spotify.com":
            match = re.fullmatch(r"/(?:intl-[a-zA-Z-]+/)?track/([A-Za-z0-9]{22})/?", address.path)
            if address.scheme not in ("http", "https") or not match:
                raise ValueError("Hãy dán link đến một bài cụ thể trên Spotify.")
            canonical_sp = f"https://open.spotify.com/track/{match[1]}"
            tracks = collect("spotify", lambda: spotify_tracks(canonical_sp, track_id=match[1]))
            if not tracks:
                oembed = spotify_oembed_track(canonical_sp)
                if oembed:
                    errors.pop("spotify", None)
                    tracks = [oembed]
            results = spotify_link_candidates(tracks[0], collect) if tracks else []
            if tracks and not results:
                yt_fb = collect("youtube", lambda: youtube_results(f"{tracks[0]['title']} {tracks[0]['artist']}", timeout=9))
                results = [youtube_track(v, spotify=tracks[0]) for v in yt_fb[:3]]
            if tracks and not results and not errors:
                errors["spotify"] = "Chưa tìm thấy bản thu đủ khớp trên SoundCloud hoặc YouTube cho bài Spotify này."
        else:
            results = [youtube_track(track) for track in collect("youtube", lambda: youtube_results(query, timeout=14))]
        return {"results": results, "sourceErrors": errors}

    clean_q_title, clean_q_artist = parse_song_query(query)
    alt_clean_query = f"{clean_q_title} {clean_q_artist}".strip()
    providers = {
        "soundcloud": soundcloud_results,
        "spotify": spotify_tracks,
        "youtube": lambda term: youtube_results(term, timeout=9),
    }
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {source: pool.submit(search, query) for source, search in providers.items()}
        catalog_job = pool.submit(_catalog_canonical_hints, query)
        groups = {source: relevant_music_tracks(collect(source, job.result), query)
                  for source, job in jobs.items()}
        catalog_hints = catalog_job.result()

        if len(groups["youtube"]) < 4:
            followup_terms = list(catalog_hints)
            if alt_clean_query and normalized(alt_clean_query) != normalized(query):
                followup_terms.append(alt_clean_query)
            variant = search_variant(query)
            if variant and normalized(variant) != normalized(query):
                followup_terms.append(variant)

            seen_yt = {v["youtubeId"] for v in groups["youtube"]}
            for extra_term in dict.fromkeys(followup_terms):
                if normalized(extra_term) == normalized(query):
                    continue
                extra_vids = collect("youtube", lambda t=extra_term: youtube_results(t, timeout=7))
                if extra_vids:
                    errors.pop("youtube", None)
                for v in relevant_music_tracks(extra_vids, extra_term):
                    if v["youtubeId"] not in seen_yt:
                        seen_yt.add(v["youtubeId"])
                        groups["youtube"].append(v)
                if len(groups["youtube"]) >= 8:
                    break

    if groups["youtube"]:
        errors.pop("youtube", None)
    if groups["soundcloud"]:
        errors.pop("soundcloud", None)

    videos = groups["youtube"]
    spotify_metadata = groups["spotify"]
    spotify_matches = spotify_recording_matches(spotify_metadata, videos)
    spotify_results = []
    for track in spotify_metadata:
        url = track["sourceUrl"]
        spotify_results.append(spotify_matches.get(url) or {
            **track, "source": "spotify", "lookupUrl": url, "recordingPending": True,
        })
    results = {}
    matched_video_urls = {track["url"] for track in spotify_matches.values()}
    yt_mapped = list(map(youtube_track, videos))
    is_studio_audio = lambda item: bool(
        re.search(r"(?i)(?:-\s*topic$|official\s+audio|provided\s+to\s+youtube)",
                  f"{item.get('videoTitle', '')} {item.get('artist', '')}")
        and not re.search(r"(?i)\b(?:official\s+m/?v|music\s+video|karaoke|cover|reaction|live)\b",
                          item.get("videoTitle", ""))
    )
    yt_studio = [t for t in yt_mapped if is_studio_audio(t)]
    yt_other = [t for t in yt_mapped if not is_studio_audio(t)]
    for group in (spotify_results, yt_studio, yt_other, groups["soundcloud"]):
        for track in group:
            if track["source"] == "youtube" and track["url"] in matched_video_urls:
                continue
            results.setdefault((track["source"], track["sourceUrl"]), track)
    return {"results": list(results.values()), "sourceErrors": errors}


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
