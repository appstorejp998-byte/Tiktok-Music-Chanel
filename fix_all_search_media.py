from pathlib import Path

ROOT = Path(__file__).resolve().parent
APP = ROOT / "Tiktok Music App"
ENGINE = ROOT / "Tiktok Studio files"

TIKTOK_MEDIA_PY = r"""from pathlib import Path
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
"""


def patch_once(text, old, new, label):
    if new in text:
        print(f"  [bo qua] {label} (da cap nhat)")
        return text
    if old not in text:
        raise RuntimeError(f"Khong tim thay doan code cho: {label}")
    print(f"  [OK] {label}")
    return text.replace(old, new, 1)


def main():
    print("[1/4] Tao module Tiktok Studio files/tiktok_media.py...")
    (ENGINE / "tiktok_media.py").write_text(TIKTOK_MEDIA_PY, encoding="utf-8")

    print("[2/4] Cap nhat Tiktok Music App/lib/discovery.cjs...")
    disc_path = APP / "lib" / "discovery.cjs"
    disc = disc_path.read_text(encoding="utf-8")
    disc = patch_once(
        disc,
        "module.exports = { soundCloudRecording, discoverItunes, discoverSpotify, discoverSoundCloud, discoverBillboard };",
        "module.exports = { fetchDiscovery, soundCloudRecording, discoverItunes, discoverSpotify, discoverSoundCloud, discoverBillboard };",
        "export fetchDiscovery"
    )
    disc_path.write_text(disc, encoding="utf-8")

    print("[3/4] Cap nhat Tiktok Music App/main.cjs...")
    main_path = APP / "main.cjs"
    main_cjs = main_path.read_text(encoding="utf-8")
    main_cjs = patch_once(
        main_cjs,
        "const { soundCloudRecording, discoverItunes, discoverSpotify, discoverSoundCloud, discoverBillboard } = require('./lib/discovery.cjs');",
        "const { fetchDiscovery, soundCloudRecording, discoverItunes, discoverSpotify, discoverSoundCloud, discoverBillboard } = require('./lib/discovery.cjs');",
        "import fetchDiscovery"
    )
    main_cjs = patch_once(
        main_cjs,
        """handle('suggest-music', async query => {
  const term = typeof query === 'string' ? query.trim() : '';
  if (term.length < 2 || term.length > 160) return [];
  const url = new URL('https://itunes.apple.com/search');
  url.search = new URLSearchParams({ term, country: 'VN', media: 'music', entity: 'song', limit: '16' });
  const { results } = await (await fetchDiscovery(url)).json();
  const suggestions = new Map();
  for (const song of results ?? []) {
    const title = song.trackName?.trim();
    const artist = song.artistName?.trim();
    if (!title || !artist) continue;
    const key = JSON.stringify([title.toLowerCase(), artist.toLowerCase()]);
    if (!suggestions.has(key)) suggestions.set(key, { title, artist });
    if (suggestions.size === 6) break;
  }
  return [...suggestions.values()];
});""",
        """const suggestCache = new Map();
handle('suggest-music', async query => {
  const term = typeof query === 'string' ? query.trim() : '';
  if (term.length < 2 || term.length > 160) return [];
  const cacheKey = term.toLowerCase();
  const cached = suggestCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.items;
  const url = new URL('https://itunes.apple.com/search');
  url.search = new URLSearchParams({ term, country: 'VN', media: 'music', entity: 'song', limit: '16' });
  const { results } = await (await fetchDiscovery(url)).json();
  const suggestions = new Map();
  for (const song of results ?? []) {
    const title = song.trackName?.trim();
    const artist = song.artistName?.trim();
    if (!title || !artist) continue;
    const key = JSON.stringify([title.toLowerCase(), artist.toLowerCase()]);
    if (!suggestions.has(key)) suggestions.set(key, { title, artist });
    if (suggestions.size === 6) break;
  }
  const items = [...suggestions.values()];
  if (suggestCache.size > 50) suggestCache.clear();
  suggestCache.set(cacheKey, { items, expiresAt: Date.now() + 120_000 });
  return items;
});""",
        "cache suggest-music 2 phut"
    )
    main_cjs = patch_once(
        main_cjs,
        """      const { results, spotifyUnconfigured, unavailableSources } = await searchMusic(url);
      const candidates = results.filter(item => item.source === 'spotify' && item.sourceUrl === url && hasRecording(item));
      if (!candidates.length) {
        if (spotifyUnconfigured) throw new Error('Spotify chưa được cấu hình.');
        if (unavailableSources.length) throw new Error('Chưa lấy được bản thu cho bài Spotify này. Hãy thử lại.');
        throw new Error('Chưa tìm thấy bản thu SoundCloud hoặc YouTube khớp với bài Spotify này.');
      }
      preparedFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
      const firstCandidate = candidates[0];
      const request = segmentRequest({ ...track, ...firstCandidate, title: track.title, artist: track.artist,
        catalogId: track.catalogId, duration: firstCandidate.duration || track.duration });
      const savedCandidate = readSavedSegment(segmentCacheId(request));
      if (!savedCandidate || (request.youtubeId && savedCandidate.lyricsLookupVersion !== 3)) {
        activeSpotifyLyrics = new AbortController();
        const input = JSON.stringify(request);
        const result = run('preview-segment', input, undefined, true, activeSpotifyLyrics.signal).catch(() => null);
        prefetchedLyrics = { input, result };
      }
      const resolved = await run('resolve-recording', JSON.stringify({ results: candidates, folder: preparedFolder }));""",
        """      let candidates = [];
      let spotifyUnconfigured = false;
      let unavailableSources = [];
      try {
        const found = await searchMusic(url);
        spotifyUnconfigured = found.spotifyUnconfigured;
        unavailableSources = found.unavailableSources;
        candidates = found.results.filter(item => item.source === 'spotify' && item.sourceUrl === url && hasRecording(item));
      } catch {}
      if (!candidates.length && validTrackMetadata(track)) {
        try {
          const fallback = await searchMusic(`${track.title} ${track.artist}`);
          candidates = fallback.results
            .filter(item => hasRecording(item))
            .map(item => item.source === 'spotify' ? item : { ...item, source: 'spotify', sourceUrl: url });
        } catch {}
      }
      preparedFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
      let resolved;
      if (candidates.length) {
        const firstCandidate = candidates[0];
        const request = segmentRequest({ ...track, ...firstCandidate, title: track.title, artist: track.artist,
          catalogId: track.catalogId, duration: firstCandidate.duration || track.duration });
        const savedCandidate = readSavedSegment(segmentCacheId(request));
        if (!savedCandidate || (request.youtubeId && savedCandidate.lyricsLookupVersion !== 3)) {
          activeSpotifyLyrics = new AbortController();
          const input = JSON.stringify(request);
          const result = run('preview-segment', input, undefined, true, activeSpotifyLyrics.signal).catch(() => null);
          prefetchedLyrics = { input, result };
        }
        resolved = await run('resolve-recording', JSON.stringify({ results: candidates, folder: preparedFolder }));
      } else if (validTrackMetadata(track)) {
        resolved = await run('resolve-recording', JSON.stringify({
          sourceUrl: url, lookupUrl: url, title: track.title, artist: track.artist,
          duration: Number(track.duration) || 0, folder: preparedFolder
        }));
      } else {
        if (spotifyUnconfigured) throw new Error('Spotify chưa được cấu hình.');
        if (unavailableSources.length) throw new Error('Chưa lấy được bản thu cho bài Spotify này. Hãy thử lại.');
        throw new Error('Chưa tìm thấy bản thu SoundCloud hoặc YouTube khớp với bài Spotify này.');
      }""",
        "fallback Spotify 3 tang trong segment"
    )
    main_path.write_text(main_cjs, encoding="utf-8")

    print("[4/4] Cap nhat Tiktok Studio files/tiktok_ai.py...")
    ai_path = ENGINE / "tiktok_ai.py"
    ai = ai_path.read_text(encoding="utf-8")

    ai = patch_once(
        ai,
        "from render_tiktok import FFMPEG, ROOT, backdrop, render, write_text",
        "from render_tiktok import FFMPEG, ROOT, backdrop, render, write_text\n"
        "from tiktok_media import (\n"
        "    clean_recording_title,\n"
        "    download_soundcloud_recording as _download_soundcloud_recording,\n"
        "    download_youtube_recording as _download_youtube_recording,\n"
        "    recording_matches,\n"
        ")",
        "import tiktok_media"
    )
    ai = patch_once(
        ai,
        '"--socket-timeout", "8", "--retries", "0", *args],',
        '"--socket-timeout", "12", "--retries", "1", *args],',
        "tang socket-timeout & retries cho yt-dlp"
    )
    ai = patch_once(
        ai,
        """def spotify_youtube_candidates(track, videos):
    entries = [{"id": item["youtubeId"], "title": item["videoTitle"],
                "channel": item["artist"], "duration": item["duration"]} for item in videos]
    by_id = {item["youtubeId"]: item for item in videos}
    matches = recording_matches(entries, track["title"], track["artist"], 1, track["duration"])
    return [youtube_track(by_id[identifier], spotify=track) for identifier in dict.fromkeys(matches)]""",
        """def spotify_youtube_candidates(track, videos):
    entries = [{"id": item["youtubeId"], "title": item["videoTitle"],
                "channel": item["artist"], "duration": item["duration"]} for item in videos]
    by_id = {item["youtubeId"]: item for item in videos}
    matches = recording_matches(entries, track["title"], track["artist"], 1, track["duration"], allow_music_video=False)
    if not matches:
        matches = recording_matches(entries, track["title"], track["artist"], 1, track["duration"], allow_music_video=True)
    return [youtube_track(by_id[identifier], spotify=track) for identifier in dict.fromkeys(matches)]""",
        "fallback Official MV khi khop Spotify -> YouTube"
    )

    old_dl_start = "def download_youtube_recording(video_id, folder, *, timeout=35):"
    old_dl_end = "\n\ndef find_recording("
    if old_dl_start in ai and old_dl_end in ai and "_download_youtube_recording(" not in ai.split(old_dl_start, 1)[1][:300]:
        s_idx = ai.index(old_dl_start)
        e_idx = ai.index(old_dl_end, s_idx)
        replacement = (
            "def download_youtube_recording(video_id, folder, *, timeout=35):\n"
            "    return _download_youtube_recording(video_id, folder, run_youtube, timeout=timeout)\n\n\n"
            "def download_soundcloud_recording(url, folder, *, timeout=45):\n"
            "    return _download_soundcloud_recording(\n"
            "        url, folder, run_youtube, soundcloud_recording_url, SOUNDCLOUD_FORMAT, timeout=timeout\n"
            "    )"
        )
        ai = ai[:s_idx] + replacement + ai[e_idx:]
        print("  [OK] tach download & recording_matches sang tiktok_media.py")
    else:
        print("  [bo qua] tach download & recording_matches (da cap nhat)")

    ai = patch_once(
        ai,
        """def find_recording(title, artist, end, folder, duration=None, *, skip=(), allow_music_video=True):
    if not title.strip() or not artist.strip():
        raise ValueError("Thiếu tên bài hoặc nghệ sĩ để tự tìm bản thu.")
    primary_artist = artist.partition(",")[0].strip()
    queries = (f"{artist} {title} official audio", f"{title} {artist}",
               released_audio_query(title, primary_artist))""",
        """def find_recording(title, artist, end, folder, duration=None, *, skip=(), allow_music_video=True):
    if not title.strip() or not artist.strip():
        raise ValueError("Thiếu tên bài hoặc nghệ sĩ để tự tìm bản thu.")
    clean_title = clean_recording_title(title, artist)
    primary_artist = artist.partition(",")[0].strip()
    queries = (f"{artist} {clean_title} official audio", f"{clean_title} {artist}",
               released_audio_query(clean_title, primary_artist))""",
        "lam sach ten bai truoc khi tim ban thay the"
    )
    ai = patch_once(
        ai,
        """                tolerance = 2 if skip else 5
                if actual + 0.1 < end or abs(actual - length) > 2 or (duration and abs(actual - duration) > tolerance):""",
        """                tolerance = 8
                if actual + 0.1 < end or abs(actual - length) > 4 or (duration and abs(actual - duration) > tolerance):""",
        "noi tolerance thoi luong khi doi ban thay the"
    )
    ai = patch_once(
        ai,
        """                        if actual + 0.1 < end or (expected and abs(actual - expected) > 2):""",
        """                        if actual + 0.1 < end or (expected and abs(actual - expected) > 6):""",
        "noi tolerance thoi luong trong preview_audio"
    )

    ai_path.write_text(ai, encoding="utf-8")
    print("\nHOAN TAT! Hay mo lai 'Mo Tiktok Music.bat' de kiem tra.")


if __name__ == "__main__":
    main()