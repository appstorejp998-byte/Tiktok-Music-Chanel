from __future__ import annotations
import shutil
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
from pathlib import Path
import re
import socket
import ssl
import unicodedata
from urllib.parse import quote, urlencode
from urllib.request import HTTPSHandler, Request, build_opener

def _innertube_web_search(query, limit=12, timeout=4.5):
    payload = json.dumps({
        "context": {
            "client": {
                "hl": "vi",
                "gl": "VN",
                "clientName": "WEB",
                "clientVersion": "2.20261120.01.00",
            }
        },
        "query": query,
    }).encode("utf-8")
    req = Request(
        "https://www.youtube.com/youtubei/v1/search?prettyPrint=false",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
        },
    )
    with ipv4_urlopen(req, timeout=timeout) as resp:
        data = json.load(resp)

    entries = []
    seen = set()
    for node in _walk_dicts(data):
        vr = node.get("videoRenderer")
        if not isinstance(vr, dict):
            continue
        vid = str(vr.get("videoId") or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid) or vid in seen:
            continue
        if vr.get("upcomingEventData"):
            continue
        is_live = False
        for ov in vr.get("thumbnailOverlays") or []:
            st = ((ov.get("thumbnailOverlayTimeStatusRenderer") or {}).get("style") or "").upper()
            if st == "LIVE":
                is_live = True
                break
        if is_live:
            continue
        title = _runs_text(vr.get("title"))
        if not title:
            continue
        channel = (
            _runs_text(vr.get("ownerText"))
            or _runs_text(vr.get("longBylineText"))
            or _runs_text(vr.get("shortBylineText"))
            or "YouTube"
        )
        dur_text = _runs_text(vr.get("lengthText"))
        dur = _parse_duration_text(dur_text)
        if not dur:
            for ov in vr.get("thumbnailOverlays") or []:
                t_txt = _runs_text((ov.get("thumbnailOverlayTimeStatusRenderer") or {}).get("text"))
                dur = _parse_duration_text(t_txt)
                if dur:
                    break
        if dur < 0 or dur > 86400:
            continue
        seen.add(vid)
        entries.append({
            "id": vid,
            "title": title,
            "channel": channel,
            "uploader": channel,
            "duration": dur,
        })
        if len(entries) >= limit:
            break
    return entries

def _innertube_ytmusic_search(query, limit=8, timeout=4.5):
    payload = json.dumps({
        "context": {
            "client": {
                "hl": "vi",
                "gl": "VN",
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20261120.01.00",
            }
        },
        "query": query,
        "params": "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D",
    }).encode("utf-8")
    req = Request(
        "https://music.youtube.com/youtubei/v1/search?prettyPrint=false",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Origin": "https://music.youtube.com",
            "Referer": "https://music.youtube.com/",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        },
    )
    with ipv4_urlopen(req, timeout=timeout) as resp:
        data = json.load(resp)

    entries = []
    seen = set()
    for node in _walk_dicts(data):
        mr = node.get("musicResponsiveListItemRenderer")
        if not isinstance(mr, dict):
            continue
        vid = str((mr.get("playlistItemData") or {}).get("videoId") or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid) or vid in seen:
            continue
        cols = mr.get("flexColumns") or []
        if not cols:
            continue
        title = _runs_text(((cols[0].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text")))
        if not title:
            continue
        meta_runs = []
        if len(cols) > 1:
            t_obj = (cols[1].get("musicResponsiveListItemFlexColumnRenderer") or {}).get("text") or {}
            meta_runs = [str(r.get("text") or "").strip() for r in (t_obj.get("runs") or []) if isinstance(r, dict)]
        parts = [p for p in meta_runs if p and p not in ("•", "·", "-", "&", ",")]
        dur = 0
        for p in reversed(parts):
            d = _parse_duration_text(p)
            if d > 0:
                dur = d
                break
        artist = parts[0] if parts and _parse_duration_text(parts[0]) == 0 else "YouTube Music"
        seen.add(vid)
        entries.append({
            "id": vid,
            "title": f"{title} - {artist}" if artist else title,
            "track": title,
            "artist": artist,
            "channel": f"{artist} - Topic" if artist and not artist.endswith("Topic") else artist,
            "uploader": artist,
            "duration": dur,
        })
        if len(entries) >= limit:
            break
    return entries

def fast_youtube_innertube_search(query, *, limit=14, timeout=4.5):
    """Fast (~0.4s) zero-subprocess YouTube Music + YouTube Web search over IPv4."""
    q = str(query or "").strip()
    if not q:
        return []
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_music = pool.submit(_innertube_ytmusic_search, q, min(6, limit), timeout)
        f_web = pool.submit(_innertube_web_search, q, limit, timeout)
        try:
            music_items = f_music.result()
        except Exception:
            music_items = []
        try:
            web_items = f_web.result()
        except Exception:
            web_items = []
    merged = {}
    for item in (*music_items[:4], *web_items, *music_items[4:]):
        vid = item.get("id")
        if vid and vid not in merged:
            merged[vid] = item
        elif vid and not merged[vid].get("duration") and item.get("duration"):
            merged[vid]["duration"] = item["duration"]
    return list(merged.values())[:limit]

def spotify_oembed_track(track_url, *, timeout=4.0):
    """Keyless public Spotify metadata lookup via oEmbed + OpenGraph when SPOTIFY_CLIENT_ID is absent."""
    m = re.search(r"open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?track/([A-Za-z0-9]{22})", str(track_url or ""))
    if not m:
        return None
    track_id = m.group(1)
    canonical = f"https://open.spotify.com/track/{track_id}"
    title, artist = "", ""
    try:
        oembed_url = f"https://open.spotify.com/oembed?url={quote(canonical, safe='')}"
        req = Request(oembed_url, headers={"User-Agent": "Mozilla/5.0"})
        with ipv4_urlopen(req, timeout=timeout) as resp:
            data = json.load(resp)
        title = str(data.get("title") or "").strip()
        artist = str(data.get("author_name") or "").strip()
    except Exception:
        pass
    if title and not artist:
        try:
            req = Request(canonical, headers={"User-Agent": "Mozilla/5.0", "Accept-Language": "en-US,en;q=0.9"})
            with ipv4_urlopen(req, timeout=timeout) as resp:
                html = resp.read(160_000).decode("utf-8", errors="replace")
            og_desc = re.search(
                r"<meta[^>]+property=[\x22\x27]og:description[\x22\x27][^>]+content=[\x22\x27]([^\x22\x27]+)[\x22\x27]",
                html,
                re.I,
            )
            if og_desc:
                parts = [p.strip() for p in og_desc.group(1).split("·") if p.strip()]
                if parts:
                    artist = parts[0]
            if not artist:
                pg_title = re.search(r"<title>([^<]+)</title>", html, re.I)
                if pg_title and " by " in pg_title.group(1):
                    rhs = pg_title.group(1).split(" by ", 1)[1]
                    artist = rhs.split("|")[0].strip()
        except Exception:
            pass
    if not title:
        return None
    return {
        "title": title[:300],
        "artist": (artist or "Spotify")[:300],
        "duration": 0,
        "isrc": "",
        "sourceUrl": canonical,
    }

def fast_ytdlp_search(target, *, flat=True, timeout=12):
    """In-process yt-dlp search over IPv4 to avoid IPv6 stalls and subprocess overhead."""
    try:
        import yt_dlp
    except Exception:
        return None
    opts = {
        "quiet": True,
        "no_warnings": True,
        "logger": _NullLogger(),
        "skip_download": True,
        "extract_flat": "in_playlist" if flat else False,
        "noplaylist": True,
        "socket_timeout": min(10, max(4, timeout)),
        "source_address": "0.0.0.0",
        "retries": 1,
        "ignoreconfig": True,
    }
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            return ydl.extract_info(target, download=False)
    except Exception:
        return None
