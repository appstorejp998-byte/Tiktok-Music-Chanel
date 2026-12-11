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

def music_search(query, on_progress=None):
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
                raise ValueError("Hãy dán đường dẫn đến một bài cụ thể trên Spotify.")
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
        from concurrent.futures import as_completed
        groups = {}
        sources_by_job = {job: source for source, job in jobs.items()}
        for job in as_completed(sources_by_job):
            source = sources_by_job[job]
            tracks = relevant_music_tracks(collect(source, job.result), query)
            groups[source] = tracks
            if on_progress and tracks and source != "spotify":
                on_progress(list(map(youtube_track, tracks)) if source == "youtube" else tracks)

        if len(groups["youtube"]) < 4:
            followup_terms = list(catalog_job.result())
            if alt_clean_query and normalized(alt_clean_query) != normalized(query):
                followup_terms.append(alt_clean_query)
            variant = search_variant(query)
            if variant and normalized(variant) != normalized(query):
                followup_terms.append(variant)

            seen_yt = {v["youtubeId"] for v in groups["youtube"]}
            extra_terms = [term for term in dict.fromkeys(followup_terms)
                           if normalized(term) != normalized(query)][:2]
            extra_jobs = {
                pool.submit(youtube_results, term, timeout=7): term
                for term in extra_terms
            }
            for extra_job in as_completed(extra_jobs):
                extra_term = extra_jobs[extra_job]
                extra_vids = collect("youtube", extra_job.result)
                if extra_vids:
                    errors.pop("youtube", None)
                for video in relevant_music_tracks(extra_vids, extra_term):
                    if video["youtubeId"] not in seen_yt:
                        seen_yt.add(video["youtubeId"])
                        groups["youtube"].append(video)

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
