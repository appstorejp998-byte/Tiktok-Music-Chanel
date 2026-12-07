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


_SUFFIX_RE = re.compile(
    r"\s*(?:[\[(]|\s[|–—-]\s)(?:official\s+)?"
    r"(audio|lyrics?(?:\s+video)?|vietsub|visualizer|music\s+video|mv|video|hd|4k|hq|remastered)[\])]?\s*$",
    flags=re.I,
)
_OFFICIAL_MV_RE = re.compile(r"\bofficial\s+(?:music\s+video|mv)\s*[\])]?$", flags=re.I)
_UNWANTED_VARIANTS = (
    "cover", "karaoke", "instrumental", "live", "remix", "slowed", "sped up",
    "speed up", "nightcore", "1 hour", "8d", "reaction", "tutorial", "piano",
    "guitar", "acoustic", "mashup", "parody", "chipmunk",
)


class _NullLogger:
    def debug(self, msg): pass
    def info(self, msg): pass
    def warning(self, msg): pass
    def error(self, msg): pass


class _IPv4HTTPSConnection(http.client.HTTPSConnection):
    def connect(self):
        last_err = None
        for family in (socket.AF_INET, socket.AF_UNSPEC):
            try:
                infos = socket.getaddrinfo(self.host, self.port or 443, family, socket.SOCK_STREAM)
            except OSError as err:
                last_err = err
                continue
            for af, socktype, proto, _canon, sa in infos:
                sock = None
                try:
                    sock = socket.socket(af, socktype, proto)
                    if self.timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
                        sock.settimeout(self.timeout)
                    sock.connect(sa)
                    server_hostname = self.host if ssl.HAS_SNI else None
                    self.sock = self._context.wrap_socket(sock, server_hostname=server_hostname)
                    return
                except OSError as err:
                    last_err = err
                    if sock is not None:
                        try:
                            sock.close()
                        except OSError:
                            pass
        if last_err:
            raise last_err
        raise OSError(f"Cannot connect to {self.host}")


class _IPv4HTTPSHandler(HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_IPv4HTTPSConnection, req, context=self._context)


_IPV4_OPENER = build_opener(_IPv4HTTPSHandler())


def ipv4_urlopen(request_or_url, *, data=None, timeout=6.0):
    if isinstance(request_or_url, str):
        req = Request(request_or_url, data=data, headers={"User-Agent": "Mozilla/5.0"})
    else:
        req = request_or_url
    return _IPV4_OPENER.open(req, data=data, timeout=timeout)


def _parse_duration_text(text):
    raw = str(text or "").strip()
    if not raw or not re.fullmatch(r"\d{1,2}:\d{2}(?::\d{2})?", raw):
        return 0
    parts = [int(p) for p in raw.split(":")]
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    return parts[0] * 3600 + parts[1] * 60 + parts[2]


def _runs_text(node):
    if not isinstance(node, dict):
        return ""
    if isinstance(node.get("simpleText"), str):
        return node["simpleText"].strip()
    runs = node.get("runs")
    if isinstance(runs, list):
        return "".join(str(r.get("text") or "") for r in runs if isinstance(r, dict)).strip()
    return ""


def _walk_dicts(obj):
    stack = [obj]
    while stack:
        cur = stack.pop()
        if isinstance(cur, dict):
            yield cur
            for val in cur.values():
                if isinstance(val, (dict, list)):
                    stack.append(val)
        elif isinstance(cur, list):
            for item in reversed(cur):
                if isinstance(item, (dict, list)):
                    stack.append(item)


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


def deezer_metadata_hint(query, *, limit=5, timeout=3.2):
    """Public keyless Deezer API lookup for canonical song title + artist."""
    q = str(query or "").strip()
    if not q:
        return []
    try:
        url = "https://api.deezer.com/search?" + urlencode({"q": q, "limit": str(limit)})
        req = Request(url, headers={"User-Agent": "Tiktok Studio music lookup"})
        with ipv4_urlopen(req, timeout=timeout) as resp:
            payload = json.load(resp)
        out = []
        for item in (payload or {}).get("data") or []:
            if not isinstance(item, dict):
                continue
            title = str(item.get("title_short") or item.get("title") or "").strip()
            artist = str((item.get("artist") or {}).get("name") or "").strip()
            dur = int(item.get("duration") or 0)
            if title and artist:
                out.append({"title": title, "artist": artist, "duration": dur})
        return out
    except Exception:
        return []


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


def _norm(text):
    text = unicodedata.normalize("NFKD", str(text or "").casefold().replace("đ", "d"))
    return " ".join(
        re.sub(r"[^\w]+", " ", "".join(ch for ch in text if not unicodedata.combining(ch))).split()
    )


def clean_recording_title(title, artist=""):
    cleaned = str(title or "").strip()
    while True:
        updated = _SUFFIX_RE.sub("", cleaned).strip()
        if updated == cleaned:
            break
        cleaned = updated
    cleaned = re.sub(r"\s*\|\s*official\s+mv\s*$", "", cleaned, flags=re.I).strip()
    if artist and " - " in cleaned:
        left, right = cleaned.split(" - ", 1)
        artist_norm = _norm(artist)
        primary_norm = _norm(artist.partition(",")[0])
        left_norm = _norm(left)
        if left_norm and left_norm in (artist_norm, primary_norm):
            cleaned = right.strip()
    return cleaned or str(title or "").strip()


def download_youtube_recording(video_id, folder, run_youtube, *, timeout=35):
    destination = folder / f"recording-{video_id}.%(ext)s"
    url = f"https://www.youtube.com/watch?v={video_id}"
    attempts = (
        ("--format", "bestaudio[protocol=https][ext=webm]/bestaudio[protocol=https][ext=m4a]/bestaudio/best",),
        ("--format", "bestaudio/best", "--extractor-args", "youtube:player_client=ios,web_safari"),
        ("--format", "bestaudio/best", "--extractor-args", "youtube:player_client=tv,android_vr"),
    )
    resolved_folder = folder.resolve()
    for options in attempts:
        try:
            result = run_youtube(
                "--force-ipv4", "--js-runtimes", "node", "--remote-components", "ejs:github",
                "--no-playlist", "--max-filesize", "100M", *options,
                "--output", str(destination), "--print", "after_move:filepath", "--", url, timeout=timeout,
            )
        except Exception:
            continue
        if result.returncode != 0:
            continue
        for line in reversed(result.stdout.strip().splitlines()):
            candidate = Path(line.strip())
            if (candidate.is_file() and candidate.resolve().parent == resolved_folder
                    and 0 < candidate.stat().st_size <= 100 * 1024 * 1024):
                return candidate
        for extension in ("webm", "m4a", "mp4", "mkv", "opus", "ogg", "mp3"):
            path = destination.with_suffix("." + extension)
            if path.is_file() and 0 < path.stat().st_size <= 100 * 1024 * 1024:
                return path
    raise ValueError("Không tải được âm thanh từ video YouTube.")


def download_soundcloud_recording(url, folder, run_youtube, soundcloud_recording_url, soundcloud_format, *, timeout=45):
    url = soundcloud_recording_url(url)
    result = run_youtube(
        "--force-ipv4", "--no-playlist", "--max-filesize", "100M", "--format", soundcloud_format,
        "--output", str(folder / "soundcloud.%(ext)s"),
        "--print", "after_move:filepath", "--", url, timeout=timeout,
    )
    paths = result.stdout.strip().splitlines()
    if not result.returncode and paths:
        path = Path(paths[-1]).resolve()
        if (path.parent == folder.resolve() and path.name.startswith("soundcloud.")
                and path.is_file() and 0 < path.stat().st_size <= 100 * 1024 * 1024):
            return path
    raise ValueError("Không tải được bản đầy đủ từ SoundCloud. Hãy chọn bản thu khác hoặc tệp nhạc trên máy.")


def recording_matches(entries, title, artist, end, duration, *, allow_music_video=False, duration_tolerance=16):
    cleaned_title = clean_recording_title(title, artist)
    core_title = re.sub(r"\s*[\[(](?:feat\.?|ft\.?|with)\s+[^)\]]+[\])]", "", cleaned_title, flags=re.I).strip() or cleaned_title
    title_key = _norm(core_title)
    cleaned_key = _norm(cleaned_title)
    raw_title_key = _norm(title)
    artist_key = _norm(artist)
    primary, _, guests = artist.partition(",")
    primary_key = _norm(primary)
    artist_keys = {k for k in (artist_key, primary_key) if k}
    if guests:
        artist_keys.add(_norm(f"{primary} and {guests}"))

    artist_channels = set()
    for name in artist_keys:
        compact = name.replace(" ", "")
        for suffix in ("", " topic", " vevo", " official", " official artist channel", " music"):
            artist_channels.add(f"{name}{suffix}")
        artist_channels.add(f"{compact}vevo")
        artist_channels.add(f"{compact}official")

    base_titles = {k for k in (title_key, cleaned_key, raw_title_key) if k}
    title_keys = set(base_titles)
    for base in base_titles:
        for name in artist_keys:
            title_keys.update((f"{name} {base}", f"{base} {name}"))

    title_words = [w for w in title_key.split() if len(w) >= 2] or title_key.split()
    primary_words = [w for w in primary_key.split() if len(w) >= 2] or primary_key.split()
    requested_lower = raw_title_key

    scored = []
    seen = set()
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        video_id = entry.get("id")
        raw_len = entry.get("duration")
        has_len = isinstance(raw_len, (int, float)) and raw_len > 0
        length = float(raw_len) if has_len else 0.0
        channel = entry.get("channel") or entry.get("uploader") or ""
        label = entry.get("title") or ""
        if (not isinstance(video_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id)
                or video_id in seen or (has_len and length < end) or not label):
            continue
        seen.add(video_id)

        channel_norm = _norm(channel)
        channel_compact = channel_norm.replace(" ", "")
        suffix = _SUFFIX_RE.search(label)
        official_video = bool(_OFFICIAL_MV_RE.search(label))
        video = official_video or bool(suffix and suffix[1].lower() in ("music video", "video", "mv"))

        label_cleaned = clean_recording_title(label, artist)
        label_core = re.sub(r"\s*[\[(](?:feat\.?|ft\.?|with)\s+[^)\]]+[\])]", "", label_cleaned, flags=re.I).strip() or label_cleaned
        label_key = _norm(label_core)
        label_raw_key = _norm(_SUFFIX_RE.sub("", label))
        label_full_norm = _norm(label)

        channel_ok = channel_norm in artist_channels or channel_compact in artist_channels
        title_ok = label_key in title_keys or label_raw_key in title_keys
        dur_diff = abs(length - duration) if (duration and has_len) else 0
        from_isrc = bool(entry.get("_isrc"))
        is_bad = any(bad in label_full_norm and bad not in requested_lower for bad in _UNWANTED_VARIANTS)

        score = 0
        if from_isrc:
            score += 90
        if channel_norm.endswith(" topic"):
            score += 45
        elif channel_ok:
            score += 35
        if title_ok:
            score += 40
        else:
            combined_norm = f"{label_full_norm} {channel_norm}"
            combined_tokens = set(combined_norm.split())
            t_hits = sum(1 for w in title_words if (w in combined_tokens or (len(w) >= 4 and w in label_full_norm)))
            a_hits = sum(1 for w in primary_words if (w in combined_tokens or (len(w) >= 4 and w in combined_norm)))
            t_ratio = t_hits / max(1, len(title_words))
            a_ratio = a_hits / max(1, len(primary_words))
            if t_ratio < 0.55 or (primary_words and a_ratio < 0.45 and not from_isrc):
                continue
            score += int(25 * t_ratio + 15 * a_ratio)

        if suffix and suffix[1].lower() == "audio":
            score += 20
        elif "official audio" in label_full_norm:
            score += 18
        elif "lyrics" in label_full_norm or (suffix and "lyric" in suffix[1].lower()):
            score += 10
        elif video:
            if not allow_music_video and not from_isrc:
                score -= 14
            elif official_video:
                score += 4
            else:
                score -= 8

        if is_bad:
            score -= 60

        if duration and has_len:
            if dur_diff <= 3:
                score += 25
            elif dur_diff <= 8:
                score += 15
            elif dur_diff <= duration_tolerance:
                score += 5
            elif dur_diff <= 32:
                score -= 12
            else:
                continue
        elif not has_len:
            score -= 5

        if score >= 18:
            scored.append((score, -dur_diff, video_id))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [vid for _, _, vid in scored]
