from pathlib import Path
import re
import unicodedata


_SUFFIX_RE = re.compile(
    r"\s*(?:[\[(]|\s[|–—-]\s)(?:official\s+)?"
    r"(audio|lyrics?(?:\s+video)?|visualizer|music\s+video|mv|video|hd|4k|hq|remastered)[\])]?\s*$",
    flags=re.I,
)
_OFFICIAL_MV_RE = re.compile(r"\bofficial\s+(?:music\s+video|mv)\s*[\])]?$", flags=re.I)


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


def recording_matches(entries, title, artist, end, duration, *, allow_music_video=False, duration_tolerance=8):
    cleaned_title = clean_recording_title(title, artist)
    title_key = _norm(cleaned_title)
    raw_title_key = _norm(title)
    artist_key = _norm(artist)
    primary, _, guests = artist.partition(",")
    primary_key = _norm(primary)
    artist_keys = {artist_key}
    if guests and (duration or f" feat {_norm(guests)} " in f" {title_key} "):
        artist_keys.add(primary_key)
    if guests:
        artist_keys.add(_norm(f"{primary} and {guests}"))
    artist_channels = {
        f"{name}{suffix}"
        for name in artist_keys if name
        for suffix in ("", " topic", " vevo", " official", " official artist channel")
    }
    base_titles = {k for k in (title_key, raw_title_key) if k}
    title_keys = set(base_titles)
    for base in base_titles:
        for name in artist_keys:
            if name:
                title_keys.update((f"{name} {base}", f"{base} {name}"))

    matches = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        video_id = entry.get("id")
        length = entry.get("duration")
        channel = entry.get("channel") or entry.get("uploader")
        label = entry.get("title")
        if (not isinstance(video_id, str) or not isinstance(length, (int, float))
                or not isinstance(channel, str) or not isinstance(label, str)):
            continue
        channel_norm = _norm(channel)
        suffix = _SUFFIX_RE.search(label)
        official_video = bool(_OFFICIAL_MV_RE.search(label))
        video = official_video or bool(suffix and suffix[1].lower() in ("music video", "video", "mv"))
        if video and not (allow_music_video and official_video):
            continue
        label_cleaned = clean_recording_title(label, artist)
        label_key = _norm(label_cleaned)
        label_raw_key = _norm(_SUFFIX_RE.sub("", label))
        title_ok = label_key in title_keys or label_raw_key in title_keys
        channel_ok = channel_norm in artist_channels
        if (re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id)
                and channel_ok and title_ok and length >= end
                and (not duration or abs(length - duration) <= duration_tolerance)):
            studio_audio = channel_norm.endswith(" topic") or bool(suffix and suffix[1].lower() == "audio")
            rank = (video, not studio_audio, abs(length - duration) if duration else 0)
            matches.append((rank, video_id))
    return [video_id for _, video_id in sorted(matches, key=lambda match: match[0])]
