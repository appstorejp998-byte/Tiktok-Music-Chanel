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

def ipv4_urlopen(request_or_url, *, data=None, timeout=6.0):
    if isinstance(request_or_url, str):
        req = Request(request_or_url, data=data, headers={"User-Agent": "Mozilla/5.0"})
    else:
        req = request_or_url
    return _IPV4_OPENER.open(req, data=data, timeout=timeout)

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

def _norm(text):
    text = unicodedata.normalize("NFKD", str(text or "").casefold().replace("đ", "d"))
    return " ".join(
        re.sub(r"[^\w]+", " ", "".join(ch for ch in text if not unicodedata.combining(ch))).split()
    )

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
                "--force-ipv4", *(("--js-runtimes", "node", "--remote-components", "ejs:github") if shutil.which("node") else ()),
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
    for attempt in range(2):
        try:
            result = run_youtube(
                "--force-ipv4", "--no-playlist", "--max-filesize", "100M", "--format", soundcloud_format,
                "--retries", "1", "--fragment-retries", "1",
                "--output", str(folder / "soundcloud.%(ext)s"),
                "--print", "after_move:filepath", "--", url, timeout=timeout,
            )
        except Exception:
            if attempt == 0:
                import time
                time.sleep(0.35)
                continue
            raise
        paths = result.stdout.strip().splitlines()
        if not result.returncode and paths:
            path = Path(paths[-1]).resolve()
            if (path.parent == folder.resolve() and path.name.startswith("soundcloud.")
                    and path.is_file() and 0 < path.stat().st_size <= 100 * 1024 * 1024):
                return path
        if attempt == 0:
            import time
            time.sleep(0.35)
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
        if not duration and not from_isrc and not (title_ok and channel_ok and not is_bad):
            continue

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

    if not scored and allow_music_video and base_titles:
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            vid = entry.get("id")
            label = str(entry.get("title") or "")
            raw_len = entry.get("duration")
            has_len = isinstance(raw_len, (int, float)) and raw_len > 0
            length = float(raw_len) if has_len else 0.0
            if not isinstance(vid, str) or not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid) or not label:
                continue
            if has_len and (length < max(15.0, float(end or 0)) or length > 900):
                continue
            if not _OFFICIAL_MV_RE.search(label):
                continue
            channel = _norm(entry.get("channel") or entry.get("uploader") or "")
            if not (entry.get("_isrc") or channel in artist_channels or channel.replace(" ", "") in artist_channels):
                continue
            label_norm = _norm(label)
            if any(bad in label_norm and bad not in requested_lower for bad in _UNWANTED_VARIANTS):
                continue
            label_key = _norm(clean_recording_title(label, artist))
            raw_label_key = _norm(_SUFFIX_RE.sub("", label))
            if label_key not in title_keys and raw_label_key not in title_keys:
                continue
            dur_diff = abs(length - duration) if duration and has_len else 30.0
            if dur_diff <= 150:
                scored.append((20, -dur_diff, vid))
    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [vid for _, _, vid in scored]
