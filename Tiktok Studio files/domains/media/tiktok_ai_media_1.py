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

def ffmpeg(*args, timeout=300):
    subprocess.run([str(FFMPEG), "-v", "error", "-y", *map(str, args)], check=True, timeout=timeout)

def _public_hostname(hostname):
    if not hostname:
        return False
    try:
        addresses = socket.getaddrinfo(hostname, None, type=socket.SOCK_STREAM)
    except socket.gaierror:
        return False
    return all(not ipaddress.ip_address(item[4][0]).is_private
               and not ipaddress.ip_address(item[4][0]).is_loopback
               and not ipaddress.ip_address(item[4][0]).is_link_local
               and not ipaddress.ip_address(item[4][0]).is_reserved
               for item in addresses)

def download_recording(url, destination):
    limit = 100 * 1024 * 1024
    deadline = monotonic() + 60
    address = urlsplit(url)
    if address.scheme not in ("http", "https") or not address.hostname or address.username is not None:
        raise ValueError("Link tệp nhạc không hợp lệ.")
    if not _public_hostname(address.hostname):
        raise ValueError("Không cho phép tải từ địa chỉ mạng nội bộ.")
    opener = build_opener(RecordingRedirectHandler())
    with opener.open(url, timeout=10) as response, destination.open("wb") as output:
        if response.headers.get_content_type().startswith("text/"):
            raise ValueError("Link trả về một trang web. Hãy dán đường dẫn tải trực tiếp đến tệp nhạc.")
        size = 0
        while chunk := response.read1(128 * 1024):
            size += len(chunk)
            if size > limit:
                raise ValueError("Tệp nhạc vượt giới hạn tải 100 MB.")
            if monotonic() > deadline:
                raise ValueError("Tải bản thu quá 60 giây. Kiểm tra link hoặc chọn tệp trên máy.")
            output.write(chunk)

def download_youtube_recording(video_id, folder, *, timeout=35):
    from domains.media.studio_track_lock import lookup_cached_audio_by_vid
    cached = lookup_cached_audio_by_vid(video_id)
    if cached:
        destination = folder / f"recording-{video_id}{cached.suffix}"
        try:
            return Path(shutil.copy2(cached, destination))
        except OSError:
            pass
    return _download_youtube_recording(video_id, folder, run_youtube, timeout=timeout)

def download_soundcloud_recording(url, folder, *, timeout=45):
    return _download_soundcloud_recording(
        url, folder, run_youtube, soundcloud_recording_url, SOUNDCLOUD_FORMAT, timeout=timeout
    )

def find_recording(title, artist, end, folder, duration=None, *, skip=(), allow_music_video=True):
    if not title.strip() or not artist.strip():
        raise ValueError("Thiếu tên bài hoặc nghệ sĩ để tự tìm bản thu.")
    clean_title = clean_recording_title(title, artist)
    primary_artist = artist.partition(",")[0].strip()
    queries = (f"{artist} {clean_title} official audio", f"{clean_title} {artist}",
               released_audio_query(clean_title, primary_artist))

    def youtube_entries(query):
        data = fast_ytdlp_search(f"ytsearch12:{query}", flat=True, timeout=10)
        if isinstance(data, dict) and isinstance(data.get("entries"), list):
            return data["entries"]
        search = run_youtube("--flat-playlist", "--dump-single-json", "--",
                             f"ytsearch12:{query}", timeout=12)
        if search.returncode:
            raise ValueError("YouTube search failed")
        entries = json.loads(search.stdout)["entries"]
        if not isinstance(entries, list):
            raise ValueError("Invalid YouTube search results")
        return entries

    with ThreadPoolExecutor(max_workers=4) as pool:
        youtube_jobs = [pool.submit(youtube_entries, query) for query in queries]
        soundcloud_job = pool.submit(soundcloud_results, queries[1])
        groups = []
        for job in [*youtube_jobs, soundcloud_job]:
            try:
                groups.append(job.result())
            except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError):
                groups.append(None)
    if all(group is None for group in groups):
        raise ValueError("Không lấy được kết quả từ YouTube hoặc SoundCloud. Kiểm tra kết nối rồi thử lại.")

    entries = [entry for group in groups[:3] for entry in (group or []) if isinstance(entry, dict)]
    lengths = {entry["id"]: entry["duration"] for entry in entries
               if isinstance(entry.get("id"), str) and isinstance(entry.get("duration"), (int, float))}
    youtube = recording_matches(entries, title, artist, end, duration)
    soundcloud = spotify_soundcloud_candidates(
        {"title": title, "artist": artist, "duration": duration}, groups[3] or [])
    videos = recording_matches(entries, title, artist, end, duration,
                               allow_music_video=allow_music_video)
    audio_candidates = [(identifier, lengths.get(identifier)) for identifier in dict.fromkeys(youtube)]
    soundcloud_candidates = list({row["url"]: (row["url"], row["duration"]) for row in soundcloud
                                  if row["duration"] >= end}.values())
    candidates = [*audio_candidates[:1], *soundcloud_candidates[:1],
                  *audio_candidates[1:], *soundcloud_candidates[1:]]
    candidates += [(identifier, lengths.get(identifier)) for identifier in dict.fromkeys(videos)
                   if identifier not in youtube]
    candidates = [(key, length) for key, length in candidates if key not in skip][:3]
    for key, length in candidates:
        try:
            with TemporaryDirectory(dir=folder) as staging:
                video_id = key if re.fullmatch(r"[A-Za-z0-9_-]{11}", key) else None
                download = (download_youtube_recording if video_id else download_soundcloud_recording)
                audio = download(key, Path(staging), timeout=24)
                actual = probe_audio({"audio": audio})["duration"]
                tolerance = 22
                if actual + 0.15 < end or (length and abs(actual - length) > 15) or (duration and abs(actual - duration) > tolerance):
                    continue
                return audio.replace(folder / f"matched-{Path(staging).name}{audio.suffix}"), key
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
    if candidates or skip:
        raise ValueError("Không tải được bản thu đã chọn hoặc bản thay thế đủ khớp. Hãy thử lại.")
    raise ValueError("Chưa tìm được đúng bản thu trên YouTube hoặc SoundCloud.")

def preview_segment(request):
    from domains.media.studio_track_lock import lookup_cached_audio_by_vid

    video_id = request.get("youtubeId")
    recording_url = request.get("recordingUrl")
    if video_id and not recording_url:
        cached_audio = lookup_cached_audio_by_vid(video_id)
        if cached_audio:
            try:
                bundle = json.loads((cached_audio.parent / "ready_bundle.json").read_text("utf-8"))
                duration = float(bundle["duration"])
                lines = bundle["lines"]
                if (bundle["vid"] == video_id and Path(bundle["audioPath"]).resolve() == cached_audio.resolve()
                        and 1 <= duration <= 86400 and isinstance(lines, list)
                        and all(isinstance(line.get("text"), str) and 0 <= line["time"] < duration for line in lines)
                        and any(line["text"].strip() for line in lines)):
                    lines = sorted(lines, key=lambda line: line["time"])
                    start, end, suggested = suggested_range(lines, duration)
                    words = [line["text"] for line in lines if line["text"].strip()]
                    return {"title": bundle.get("title") or request["title"],
                            "artist": bundle.get("artist") or request["artist"],
                            "start": start, "end": end, "duration": duration, "suggested": suggested,
                            "lines": lines, "youtubeId": video_id, "recordingUrl": None,
                            "originalVietnamese": sum(is_vietnamese_text(text) for text in words) >= max(1, len(words) // 3),
                            "lyricsLookupVersion": 3, "preparedLyrics": True,
                            "source": "https://www.youtube.com/watch?v=" + video_id, "poster": ""}
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                pass
    title, artist = localized_track(request)
    if recording_url:
        recording_url = soundcloud_recording_url(recording_url)
    duration = float(request.get("duration") or 0)
    if duration <= 0 and video_id and re.fullmatch(r"[A-Za-z0-9_-]{11}", str(video_id)):
        info = fast_ytdlp_search(f"https://www.youtube.com/watch?v={video_id}", flat=False, timeout=7)
        if isinstance(info, dict) and isinstance(info.get("duration"), (int, float)) and info["duration"] > 0:
            duration = float(info["duration"])
    title, artist, duration, lines, source = fetch_lrclib_lines(
        title, artist, duration, video_id, match_duration=bool(recording_url), allow_slow_credit=False)
    lrc_plain = ""
    if not any(line.get("text") for line in lines):
        fb_lines, fb_src, lrc_plain = _search_lrclib_fallback(title, artist, duration)
        if fb_lines:
            lines, source = fb_lines, fb_src
    if video_id:
        title = clean_recording_title(title, artist)
        if duration > 0:
            lines = [line for line in lines if line["time"] < duration]
        if not any(line["text"] for line in lines):
            lines = []
    if recording_url and duration > 0:
        lines = [line for line in lines if line["time"] < duration]
    start, end, suggested = suggested_range(lines, duration)
    non_empty_lines = [line["text"] for line in lines if line.get("text", "").strip()]
    vietnamese_lines = sum(is_vietnamese_text(t) for t in non_empty_lines)
    original_vietnamese = (
        (vietnamese_lines >= max(1, len(non_empty_lines) // 3))
        if non_empty_lines
        else (is_vietnamese_text(title) or is_vietnamese_text(artist))
    )
    return {"title": title, "artist": artist, "start": start, "end": end,
            "duration": duration, "suggested": suggested, "lines": lines, "youtubeId": video_id,
            "recordingUrl": recording_url,
            "originalVietnamese": original_vietnamese, "lyricsLookupVersion": 3,
            "lrclibPlainLyrics": lrc_plain,
            "source": source,
            "poster": ""}

def playback_speed(request):
    raw = request.get("playbackSpeed")
    if raw is None:
        return 1.0
    try:
        speed = float(raw)
    except (TypeError, ValueError):
        return 1.0
    return min(1.15, max(0.85, speed))

def probe_audio(request):
    audio = request.get("audio")
    audio_path = Path(audio) if audio else None
    if not audio_path or not audio_path.is_file():
        raise ValueError("Không tìm thấy tệp nhạc.")
    if audio_path.stat().st_size > MAX_AUDIO_FILE_BYTES:
        raise ValueError("Tệp nhạc vượt quá giới hạn 250 MB.")
    ffprobe = FFMPEG.with_name("ffprobe.exe")
    executable = str(ffprobe) if ffprobe.is_file() else shutil.which("ffprobe")
    if executable:
        result = subprocess.run(
            [executable, "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", str(audio_path)],
            capture_output=True, text=True, timeout=20, check=True,
        )
        duration = float(result.stdout.strip())
    else:
        result = subprocess.run(
            [str(FFMPEG), "-hide_banner", "-nostdin", "-i", str(audio_path)],
            capture_output=True, text=True, errors="replace", timeout=20,
        )
        match = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", result.stderr)
        if not match or not re.search(r"Stream #\S+.*\bAudio:", result.stderr):
            raise ValueError("Không đọc được thời lượng tệp nhạc.")
        hours, minutes, seconds = map(float, match.groups())
        duration = hours * 3600 + minutes * 60 + seconds
    if duration <= 0 or duration > 86400:
        raise ValueError("Thời lượng tệp nhạc không hợp lệ.")
    return {"duration": round(duration, 3)}

def resolve_recording(request):
    folder = Path(request["folder"])
    candidates = request.get("results")
    cached = folder / "recording"
    if cached.exists():
        raise ValueError("Cần danh sách bản thu và thư mục tạm mới.")
    if not isinstance(candidates, list):
        title, artist = str(request.get("title") or "").strip(), str(request.get("artist") or "").strip()
        candidate = resolve_spotify_request_recording(request, folder, cached)
        if not candidate:
            duration = request.get("duration")
            duration = duration if isinstance(duration, (int, float)) and 1 <= duration <= 86400 else None
            audio, key = find_recording(title, artist, request.get("end") or 1, folder, duration,
                                        allow_music_video=True)
            candidate = resolved_recording_track(key, audio, title, artist)
            audio.replace(cached)
        return {"track": candidate, "path": str(cached)}
    for track in candidates[:3]:
        if not isinstance(track, dict) or track.get("source") != "spotify":
            continue
        duration = track.get("duration")
        if not isinstance(duration, (int, float)) or not 1 <= duration <= 86400:
            continue
        try:
            with TemporaryDirectory(dir=folder) as temp:
                if track.get("audioSource") == "soundcloud":
                    audio = download_soundcloud_recording(track["url"], Path(temp), timeout=24)
                elif track.get("audioSource") == "youtube" and re.fullmatch(
                        r"[A-Za-z0-9_-]{11}", track.get("youtubeId") or ""):
                    audio = download_youtube_recording(track["youtubeId"], Path(temp), timeout=24)
                else:
                    continue
                if abs(probe_audio({"audio": audio})["duration"] - duration) > 10:
                    continue
                audio.replace(cached)
                return {"track": track, "path": str(cached)}
        except (OSError, KeyError, ValueError, subprocess.SubprocessError):
            continue
    raise ValueError("Không tải được bản thu đầy đủ khớp với bài Spotify này từ SoundCloud hoặc YouTube.")

def stream_url_action(request):
    # Lay link stream audio truc tiep, uu tien tuyet doi Official Audio khop thoi luong (tranh MV co intro phim)
    video_id = str(request.get("youtubeId") or "").strip()
    recording_url = str(request.get("recordingUrl") or "").strip()
    expected_dur = float(request.get("duration") or 0) or None
    if video_id and re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        target = f"https://www.youtube.com/watch?v={video_id}"
        fmt = "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio"
    elif recording_url:
        target = soundcloud_recording_url(recording_url)
        fmt = SOUNDCLOUD_FORMAT
    elif request.get("title") and request.get("artist"):
        q_title = clean_recording_title(str(request["title"]), str(request["artist"]))
        q_artist = str(request["artist"]).split(",")[0].strip()
        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(fast_ytdlp_search, f'ytsearch6:"{q_title}" "{q_artist}" "Provided to YouTube"', True, 5)
            f2 = pool.submit(fast_ytdlp_search, f"ytsearch8:{q_artist} {q_title} official audio", True, 5)
            e1 = (f1.result() or {}).get("entries") or []
            e2 = (f2.result() or {}).get("entries") or []
        entries = [e for e in (e1 + e2) if isinstance(e, dict)]
        matched = recording_matches(entries, str(request["title"]), str(request["artist"]), 1,
                                    expected_dur, allow_music_video=False)
        if not matched:
            matched = recording_matches(entries, str(request["title"]), str(request["artist"]), 1,
                                        expected_dur, allow_music_video=True)
        if not matched:
            return {"url": ""}
        video_id = matched[0]
        target = f"https://www.youtube.com/watch?v={video_id}"
        fmt = "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio"
    else:
        return {"url": ""}

    try:
        import yt_dlp
        opts = {
            "format": fmt,
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "socket_timeout": 8,
            "source_address": "0.0.0.0",
            "extract_flat": False,
        }
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(target, download=False)
            direct = info.get("url") or ""
            if direct.startswith(("https://", "http://")):
                return {"url": direct, "duration": float(info.get("duration") or 0), "youtubeId": video_id}
    except Exception:
        pass

    try:
        res = run_youtube("--no-playlist", "-f", fmt, "-g", "--", target, timeout=10)
        if res.returncode == 0:
            line = (res.stdout or "").strip().splitlines()[0].strip()
            if line.startswith(("https://", "http://")):
                return {"url": line, "youtubeId": video_id}
    except Exception:
        pass
    return {"url": ""}

def recording_range(request, *, clamp=True):
    start, end = float(request["start"]), float(request["end"])
    if not (0 <= start < end <= 86400 and round(end - start, 3) >= 1):
        raise ValueError("Chọn đoạn dài ít nhất 1 giây, với mốc đầu và cuối hợp lệ.")
    source_duration = request.get("duration")
    if isinstance(source_duration, (int, float)) and source_duration > 0 and round(end, 3) > round(source_duration, 3):
        if end <= source_duration + 5.0 and source_duration - start >= 0.8:
            if clamp:
                end = round(float(source_duration), 3)
        else:
            raise ValueError("Mốc kết thúc vượt quá thời lượng bản thu.")
    return start, end
