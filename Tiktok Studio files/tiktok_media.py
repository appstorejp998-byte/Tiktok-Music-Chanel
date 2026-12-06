from pathlib import Path
import re
import unicodedata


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


def fast_ytdlp_search(target, *, flat=True, timeout=12):
    # In-process yt-dlp search to avoid spawning a new Python process on every query.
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
        "socket_timeout": min(10, timeout),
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
        ("--format", "bestaudio[protocol=https][ext=webm]/bestaudio[protocol=https][ext=m4a]/bestaudio/best",
         "--extractor-args", "youtube:player_client=android,web_safari"),
        ("--format", "bestaudio/best", "--extractor-args", "youtube:player_client=web_safari"),
        ("--format", "bestaudio/best",),
    )
    resolved_folder = folder.resolve()
    for options in attempts:
        try:
            result = run_youtube(
                "--js-runtimes", "node", "--remote-components", "ejs:github",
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
        "--no-playlist", "--max-filesize", "100M", "--format", soundcloud_format,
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


def recording_matches(entries, title, artist, end, duration, *, allow_music_video=False, duration_tolerance=12):
    # Score-based recording matcher (ISRC/Topic > Official Audio > Clean Lyrics/MV > Best fallback).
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
        length = entry.get("duration")
        channel = entry.get("channel") or entry.get("uploader") or ""
        label = entry.get("title") or ""
        if (not isinstance(video_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id)
                or video_id in seen or not isinstance(length, (int, float)) or length < end or not label):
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
        dur_diff = abs(length - duration) if duration else 0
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
            if t_ratio < 0.6 or (primary_words and a_ratio < 0.5 and not from_isrc):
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
                score -= 18
            elif official_video:
                score += 4
            else:
                score -= 10

        if is_bad:
            score -= 60

        if duration:
            if dur_diff <= 3:
                score += 25
            elif dur_diff <= 8:
                score += 15
            elif dur_diff <= 15:
                score += 5
            elif dur_diff <= 25:
                score -= 15
            else:
                continue

        if score >= 20:
            scored.append((score, -dur_diff, video_id))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [vid for _, _, vid in scored]
