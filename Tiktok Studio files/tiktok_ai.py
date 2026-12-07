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


class RecordingRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        address = urlsplit(newurl)
        if address.scheme not in ("http", "https") or not _public_hostname(address.hostname):
            raise ValueError("Link chuyển hướng đến địa chỉ không được hỗ trợ.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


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
            raise ValueError("Link trả về một trang web. Hãy dán link tải trực tiếp đến tệp nhạc.")
        size = 0
        while chunk := response.read1(128 * 1024):
            size += len(chunk)
            if size > limit:
                raise ValueError("Tệp nhạc vượt giới hạn tải 100 MB.")
            if monotonic() > deadline:
                raise ValueError("Tải bản thu quá 60 giây. Kiểm tra link hoặc chọn tệp trên máy.")
            output.write(chunk)


def download_youtube_recording(video_id, folder, *, timeout=35):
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
    audio_candidates = [(identifier, lengths[identifier]) for identifier in dict.fromkeys(youtube)]
    soundcloud_candidates = list({row["url"]: (row["url"], row["duration"]) for row in soundcloud
                                  if row["duration"] >= end}.values())
    candidates = [*audio_candidates[:1], *soundcloud_candidates[:1],
                  *audio_candidates[1:], *soundcloud_candidates[1:]]
    candidates += [(identifier, lengths[identifier]) for identifier in dict.fromkeys(videos)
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


def _validate_render_data(data):
    if not isinstance(data, dict):
        raise ValueError("Dữ liệu render không hợp lệ.")
    for key in ("title", "artist", "source"):
        if not isinstance(data.get(key), str):
            raise ValueError(f"Thiếu trường {key} trong dữ liệu render.")
    for key in ("start", "duration"):
        value = data.get(key)
        if not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
            raise ValueError(f"Mốc {key} không hợp lệ.")
    if data["duration"] < 0.5 or data["duration"] > 600:
        raise ValueError("Thời lượng video phải từ 0.5 đến 600 giây.")
    if not isinstance(data.get("cues"), list):
        raise ValueError("Danh sách lời bài hát không hợp lệ.")
    previous_end = 0.0
    for index, cue in enumerate(data["cues"], 1):
        if not isinstance(cue, dict):
            raise ValueError(f"Câu lời {index} không hợp lệ.")
        start, end = cue.get("start"), cue.get("end")
        if (not isinstance(start, (int, float)) or not isinstance(end, (int, float))
                or not math.isfinite(start) or not math.isfinite(end)
                or start < 0 or end <= start or end > data["duration"]
                or (index > 1 and start < previous_end)):
            raise ValueError(f"Mốc câu lời {index} không hợp lệ.")
        for field in ("original", "translation"):
            if not isinstance(cue.get(field), str) or not cue[field].strip():
                raise ValueError(f"Nội dung câu lời {index} không hợp lệ.")
        previous_end = end


def create_video(data, folder, audio=None, audio_url="", gui=False, auto_audio=False, track=None,
                 prepared_audio=None, recording_id=None):
    _validate_render_data(data)
    if data["error"]:
        raise ValueError(data["error"])
    if not 0.5 <= data["duration"] or not (data["cues"] or prepared_audio):
        raise ValueError("Thiếu lời có mốc hoặc thời lượng video không hợp lệ.")
    subtitle_mode = data.get("subtitleMode") or "bilingual"
    font_scale = data.get("fontScale") or "medium"
    subtitle_position = data.get("subtitlePosition") or "bottom"
    if subtitle_position not in ("bottom", "middle", "high"):
        subtitle_position = "bottom"
    fade_audio = True if data.get("fadeAudio") is None else bool(data.get("fadeAudio"))
    export_mode = data.get("exportMode") or "both"
    if export_mode not in ("both", "audio_only", "silent_only"):
        export_mode = "both"
    theme = data.get("theme") or "classic"
    background_image = data.get("backgroundImage") or None
    save_srt = bool(data.get("saveSrt", False))

    files = {}
    for field in ("original", "translation"):
        if not data["cues"] or (field == "original" and (data.get("originalVietnamese") or subtitle_mode == "vi_only")):
            files[field] = None
            continue
        path = folder / f"{field}.srt"
        blocks = []
        for index, cue in enumerate(data["cues"], 1):
            words = cue[field].strip()
            if not words or any(not line.strip() for line in words.splitlines()):
                raise ValueError(f"Nội dung câu {index} không hợp lệ.")
            blocks.append(f"{index}\n{stamp(cue['start'])} --> {stamp(cue['end'])}\n{words}")
        path.write_text("\n\n".join(blocks), encoding="utf-8")
        files[field] = path

    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", f"{data['title']} - {data['artist']}").strip(" .")[:100]
    output_dir = ROOT.parent / "Video Tiktok"
    output_dir.mkdir(exist_ok=True)
    output = output_dir / f"{name} - Tiktok.mp4"
    render_target = folder / "silent.mp4" if export_mode == "audio_only" else output
    render(SimpleNamespace(**files, title=data["title"], artist=data["artist"],
                           duration=data["duration"], audio=None, output=render_target, preview=None,
                           font_scale=font_scale, font_family=data.get("fontFamily"),
                           font_size=data.get("fontSize"), subtitle_position=subtitle_position,
                           show_subtitle_progress=data.get("showSubtitleProgress") is not False,
                           first_cue_progress_start=data.get("firstCueProgressStart"),
                           theme=theme, background_image=background_image))
    with_audio = None
    audio_error = None
    want_audio = export_mode != "silent_only"
    if want_audio and (audio or audio_url or auto_audio or prepared_audio):
        audio_clip = folder / "audio.wav"
        target = output.with_name(f"{output.stem} - co nhac.mp4")
        input_options = []
        if not audio and not prepared_audio:
            if gui:
                print(json.dumps({"stage": "audio"}), flush=True)
            try:
                if audio_url:
                    recording_id = youtube_recording_id(audio_url)
                    if recording_id:
                        audio = download_youtube_recording(recording_id, folder)
                    else:
                        audio = folder / "downloaded-recording"
                        download_recording(audio_url, audio)
                else:
                    recording = track or {}
                    audio, recording_key = find_recording(
                        recording.get("trackName") or data["title"],
                        recording.get("artistName") or data["artist"],
                        data["start"] + data["duration"], folder, recording.get("duration"),
                    )
                    recording_id = recording_key if not recording_key.startswith("https://") else None
                input_options = ["-protocol_whitelist", "file",
                                 "-format_whitelist", "aac,flac,matroska,mov,mp3,ogg,wav"]
            except json.JSONDecodeError:
                audio_error = "YouTube trả dữ liệu tìm kiếm không hợp lệ. Đã xuất bản không tiếng."
            except ValueError as exc:
                audio_error = str(exc)
            except (OSError, HTTPException, subprocess.TimeoutExpired):
                audio_error = "Không tải được bản thu. Đã xuất bản không tiếng."
    if want_audio and (audio or prepared_audio) and audio_error is None:
        try:
            if prepared_audio:
                audio_clip = prepared_audio
            else:
                ffmpeg(*input_options, "-ss", data["start"], "-i", audio, "-t", data["duration"],
                       "-map", "0:a:0", "-ac", 2, "-ar", 48000, "-c:a", "pcm_s16le", audio_clip)
            with wave.open(str(audio_clip), "rb") as track:
                if track.getnframes() / track.getframerate() < data["duration"] - 0.1:
                    raise ValueError("Tệp nhạc quá ngắn so với mốc đoạn đã chọn.")
            # Mux into a sibling file so a failed audio export leaves the prior copy intact.
            staged = output_dir / f".{folder.name}-audio.mp4"
            try:
                mux_args = ["-i", render_target, "-i", audio_clip, "-map", "0:v:0", "-map", "1:a:0",
                            "-c:v", "copy"]
                if fade_audio:
                    fade_len = min(1.0, max(0.05, data["duration"] / 2 - 0.01))
                    fade_out_start = max(0.0, data["duration"] - fade_len)
                    mux_args.extend(["-af", f"afade=t=in:st=0:d={fade_len:.3f},afade=t=out:st={fade_out_start:.3f}:d={fade_len:.3f}"])
                mux_args.extend(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", staged])
                ffmpeg(*mux_args)
                staged.replace(target)
            finally:
                staged.unlink(missing_ok=True)
            with_audio = target
        except (OSError, ValueError, subprocess.CalledProcessError):
            audio_error = "Không ghép được nhạc. Kiểm tra tệp là bản thu đầy đủ, đúng phiên bản."
    if export_mode == "audio_only" and with_audio is None and render_target.is_file():
        render_target.replace(output)
    if save_srt and data["cues"]:
        srt_blocks = []
        for index, cue in enumerate(data["cues"], 1):
            trans_text = cue["translation"].strip()
            if files["original"] is not None:
                orig_text = cue["original"].strip()
                text = f"{orig_text}\n{trans_text}" if orig_text != trans_text else trans_text
            else:
                text = trans_text
            srt_blocks.append(f"{index}\n{stamp(cue['start'])} --> {stamp(cue['end'])}\n{text}")
        output.with_suffix(".srt").write_text("\n\n".join(srt_blocks), encoding="utf-8")
    where = output.with_suffix(".txt")
    recording_note = (f"Nguồn bản thu: https://www.youtube.com/watch?v={recording_id}\n"
                      if recording_id and with_audio else "")
    first_cue = data["cues"][0] if data["cues"] else None
    captions_note = (f"Câu hát đầu: {first_cue['original']}\n"
                     f"Câu đầu hiện tại: {first_cue['start']:.3f} giây trong clip\n"
                     if first_cue else "")
    where.write_text(f"{data['title']} — {data['artist']}\nNguồn mốc lời: {data['source']}\n"
                     f"{recording_note}"
                     f"Đoạn bản thu: {data['start']:.3f}–{data.get('end', data['start'] + data['duration']):.3f} giây\n"
                     f"{captions_note}", encoding="utf-8")
    return output, where, with_audio, audio_error


def suggested_range(lines, duration):
    phrases = [normalized(line["text"]) for line in lines]
    times = [line["time"] for line in lines] + [duration or (lines[-1]["time"] + 3 if lines else 30)]
    starts = {}
    candidates = []
    for index, phrase in enumerate(phrases):
        if not phrase:
            continue
        for previous in starts.get(phrase, []):
            count = 1
            while (index + count < len(phrases) and previous + count < index
                   and phrases[previous + count] == phrases[index + count]
                   and times[index + count + 1] - times[index] <= 48):
                count += 1
            length = times[index + count] - times[index]
            if count >= 4 and 10 <= length <= 48:
                candidates.append((index + count < len(lines), count, -abs(length - 28),
                                   -index, times[index + count]))
        starts.setdefault(phrase, []).append(index)
    if candidates:
        _, _, _, negative_index, end = max(candidates)
        return times[-negative_index], end, True

    start = next((line["time"] for line in lines if line["text"] and line["time"] <= 20), 0)
    boundaries = [time for time in times if start + 15 <= time <= start + 45]
    end = min(boundaries, key=lambda time: abs(time - start - 30)) if boundaries else min(start + 30, times[-1])
    return (start if end - start >= 1 else 0), end, False


def preview_segment(request):
    title, artist = localized_track(request)
    video_id = request.get("youtubeId")
    recording_url = request.get("recordingUrl")
    if recording_url:
        recording_url = soundcloud_recording_url(recording_url)
    duration = float(request.get("duration") or 0)
    if duration <= 0 and video_id and re.fullmatch(r"[A-Za-z0-9_-]{11}", str(video_id)):
        info = fast_ytdlp_search(f"https://www.youtube.com/watch?v={video_id}", flat=False, timeout=7)
        if isinstance(info, dict) and isinstance(info.get("duration"), (int, float)) and info["duration"] > 0:
            duration = float(info["duration"])
    title, artist, duration, lines, source = fetch_lrclib_lines(
        title, artist, duration, video_id, match_duration=bool(recording_url), allow_slow_credit=False)
    if video_id:
        title = clean_recording_title(title, artist)
        lines = [line for line in lines if line["time"] < duration]
        if not any(line["text"] for line in lines):
            lines = []
    if recording_url:
        lines = [line for line in lines if line["time"] < duration]
    start, end, suggested = suggested_range(lines, duration)
    vietnamese_lines = sum(bool(re.search(r"[ăđơưạ-ỹ]", line["text"], re.I)) for line in lines)
    original_vietnamese = vietnamese_lines >= 2
    return {"title": title, "artist": artist, "start": start, "end": end,
            "duration": duration, "suggested": suggested, "lines": lines, "youtubeId": video_id,
            "recordingUrl": recording_url,
            "originalVietnamese": original_vietnamese, "lyricsLookupVersion": 3,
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


MAX_AUDIO_FILE_BYTES = 250 * 1024 * 1024


def probe_audio(request):
    audio = request.get("audio")
    audio_path = Path(audio) if audio else None
    if not audio_path or not audio_path.is_file():
        raise ValueError("Không tìm thấy tệp nhạc.")
    if audio_path.stat().st_size > MAX_AUDIO_FILE_BYTES:
        raise ValueError("Tệp nhạc vượt quá giới hạn 250 MB.")
    ffprobe = FFMPEG.with_name("ffprobe.exe")
    executable = str(ffprobe if ffprobe.is_file() else (shutil.which("ffprobe") or "ffprobe"))
    result = subprocess.run(
        [executable, "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", str(audio_path)],
        capture_output=True, text=True, timeout=20, check=True,
    )
    duration = float(result.stdout.strip())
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


def resolve_spotify_request_recording(request, folder, cached):
    """Resolve a Spotify draft that has metadata but no selected recording."""
    source_url = request.get("sourceUrl") or request.get("lookupUrl")
    match = re.fullmatch(r"https://open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?track/([A-Za-z0-9]{22})/?", str(source_url or ""))
    if not match:
        return None
    try:
        tracks = spotify_tracks(source_url, track_id=match[1])
    except (OSError, HTTPException, ValueError, KeyError):
        oembed = spotify_oembed_track(source_url)
        tracks = [oembed] if oembed else []
    if not tracks:
        title = str(request.get("title") or request.get("trackName") or "").strip()
        artist = str(request.get("artist") or request.get("artistName") or "").strip()
        duration = request.get("duration")
        if not title or not artist or not isinstance(duration, (int, float)) or duration <= 0:
            return None
        tracks = [{"title": title, "artist": artist, "duration": float(duration), "sourceUrl": source_url}]

    def collect(source, lookup):
        try:
            return lookup()
        except (OSError, KeyError, TypeError, HTTPException, subprocess.TimeoutExpired, ValueError):
            return []

    candidates = spotify_link_candidates(tracks[0], collect)
    expected = tracks[0]["duration"]
    for candidate in candidates[:3]:
        try:
            with TemporaryDirectory(dir=folder) as temp:
                if candidate.get("audioSource") == "soundcloud":
                    audio = download_soundcloud_recording(candidate["url"], Path(temp), timeout=24)
                elif candidate.get("audioSource") == "youtube" and re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate.get("youtubeId") or ""):
                    audio = download_youtube_recording(candidate["youtubeId"], Path(temp), timeout=24)
                else:
                    continue
                if abs(probe_audio({"audio": audio})["duration"] - expected) > 10:
                    continue
                audio.replace(cached)
                request.update({"recordingUrl": candidate.get("url") if candidate.get("audioSource") == "soundcloud" else "", "youtubeId": candidate.get("youtubeId") or "", "recordingResolved": True})
                return candidate
        except (OSError, KeyError, ValueError, subprocess.SubprocessError):
            continue
    title = tracks[0]["title"]
    artist = tracks[0]["artist"]
    try:
        audio, key = find_recording(title, artist, request.get("end") or 1, folder, expected,
                                    allow_music_video=True)
        candidate = resolved_recording_track(key, audio, title, artist, source_url)
        audio.replace(cached)
        request.update(youtubeId=candidate["youtubeId"],
                       recordingUrl=candidate["url"] if candidate["audioSource"] == "soundcloud" else None)
        return candidate
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return None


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


def export_cover(request):
    title = str(request.get("title") or "").strip()
    artist = str(request.get("artist") or "").strip()
    theme = request.get("theme") or "classic"
    background_image = request.get("backgroundImage") or None
    image = backdrop(title, artist, theme=theme, background_image=background_image)
    output_dir = ROOT.parent / "Video Tiktok"
    output_dir.mkdir(exist_ok=True)
    raw_name = Path(str(request.get("outputName") or "")).name
    safe_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", raw_name).strip(" .")
    if not safe_name:
        base = f"{title} - {artist}" if artist else title
        safe_title = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", base).strip(" .")[:100] or "Tiktok"
        safe_name = f"{safe_title} - Bia.png"
    elif not safe_name.lower().endswith(".png"):
        safe_name = f"{safe_name}.png"
    target = output_dir / safe_name
    image.save(target, format="PNG")
    return {"path": str(target)}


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


def resolved_recording_track(key, audio, title, artist, spotify_url=None):
    soundcloud = key.startswith("https://")
    video_id = None if soundcloud else key
    url = key if soundcloud else f"https://www.youtube.com/watch?v={key}"
    source = "soundcloud" if soundcloud else "youtube"
    return {"source": "spotify" if spotify_url else source, "audioSource": source,
            "sourceUrl": spotify_url or url, "youtubeId": video_id, "url": url, "title": title,
            "artist": artist, "duration": probe_audio({"audio": audio})["duration"]}


def preview_audio(request, filename="preview.wav"):
    start, end = recording_range(request)
    speed = playback_speed(request)
    folder = Path(request["folder"])
    audio = request["audio"]
    options = []
    if not audio:
        cached = folder / "recording"
        if not cached.is_file():
            video_id = request.get("youtubeId")
            recording_url = request.get("recordingUrl")
            key = video_id or recording_url
            if video_id and not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
                raise ValueError("Mã video YouTube không hợp lệ.")
            if not video_id and recording_url:
                key = soundcloud_recording_url(recording_url)
            expected = request.get("duration") or None
            if key:
                try:
                    with TemporaryDirectory(dir=folder) as staging:
                        download = download_youtube_recording if video_id else download_soundcloud_recording
                        recording = download(key, Path(staging))
                        actual = probe_audio({"audio": recording})["duration"]
                        if actual + 0.2 < end:
                            raise ValueError("Thời lượng bản thu ngắn hơn đoạn đã chọn.")
                        recording.replace(cached)
                except (OSError, ValueError, subprocess.SubprocessError):
                    if not expected:
                        raise ValueError("Không tải được bản thu đã chọn. Thiếu thời lượng để kiểm tra bản thay thế.") from None
            if not cached.is_file() and not (
                    not key and resolve_spotify_request_recording(request, folder, cached)):
                recording, match = find_recording(request["title"], request["artist"], end, folder,
                                                   expected, skip=(key,) if key else ())
                recording.replace(cached)
                request["youtubeId"] = None if match.startswith("https://") else match
                request["recordingUrl"] = match if match.startswith("https://") else None
        audio = cached
        options = ["-protocol_whitelist", "file",
                   "-format_whitelist", "aac,flac,matroska,mov,mp3,ogg,wav"]
    actual_dur = probe_audio({"audio": audio})["duration"]
    req_start, req_end = float(request["start"]), float(request["end"])
    if req_start >= actual_dur - 0.5:
        raise ValueError("Mốc bắt đầu vượt quá thời lượng bản thu.")
    if req_end > actual_dur + 5.0:
        raise ValueError("Mốc kết thúc vượt quá thời lượng bản thu.")
    clip = folder / filename
    read_end = min(req_end, actual_dur)
    read_length = max(0.5, read_end - req_start)
    output_length = (req_end - req_start) / speed
    af_args = ["-af", f"atempo={speed:.3f}"] if abs(speed - 1.0) > 1e-6 else []
    # NO `apad` FFmpeg filter (100% compatible with CapCut stripped ffmpeg.exe)!
    ffmpeg(*options, "-ss", req_start, "-t", read_length, "-i", audio,
           *af_args,
           "-map", "0:a:0", "-ac", 2, "-ar", 48000, "-c:a", "pcm_s16le", clip)
    # Pure-Python 0.1ms PCM silence padding at EOF when clip end touches 100% of track duration
    with wave.open(str(clip), "rb") as wav_in:
        params = wav_in.getparams()
        frame_count = wav_in.getnframes()
        sr = wav_in.getframerate()
        expected_frames = int(round(output_length * sr))
        raw_pcm = wav_in.readframes(frame_count)
    if frame_count < expected_frames and (req_end >= actual_dur - 1.5 or (expected_frames - frame_count) / sr <= 1.5):
        missing_frames = expected_frames - frame_count
        pad_bytes = b"\x00" * (missing_frames * params.sampwidth * params.nchannels)
        with wave.open(str(clip), "wb") as wav_out:
            wav_out.setparams(params)
            wav_out.writeframes(raw_pcm + pad_bytes)
    with wave.open(str(clip), "rb") as wav:
        frame_count = wav.getnframes()
        if frame_count / wav.getframerate() < output_length - 0.25:
            raise ValueError("Bản thu ngắn hơn mốc kết thúc đã chọn.")
        peaks = []
        for index in range(100):
            count = (index + 1) * frame_count // 100 - index * frame_count // 100
            samples = array("h", wav.readframes(count))
            if sys.byteorder != "little":
                samples.byteswap()
            peaks.append(max(abs(min(samples, default=0)), abs(max(samples, default=0))) / 32768)
    return {"path": str(clip), "peaks": peaks}


def segment_cues(request, *, allow_empty=False):
    start, end = recording_range(request)
    speed = playback_speed(request)
    # Keep absolute LRC timestamps until the cut, including the line already active at its start.
    grouped = {}
    for line in request["lines"]:
        t = line["time"]
        text = line["text"].strip()
        if not text:
            grouped.setdefault(t, "")
        elif grouped.get(t):
            if text != grouped[t] and text not in grouped[t].split(" / "):
                grouped[t] = f"{grouped[t]} / {text}"
        else:
            grouped[t] = text
    lines = sorted(grouped.items())
    cues = []
    for index, (time, lyric) in enumerate(lines):
        next_time = lines[index + 1][0] if index + 1 < len(lines) else end
        first, last = max(time, start), min(next_time, end)
        first, last = round((first - start) / speed, 3), round((last - start) / speed, 3)
        if lyric and first < last:
            cues.append({"start": first, "end": last, "original": lyric, "time": time})
    if not cues and not allow_empty:
        raise ValueError("Đoạn đã chọn cần có lời kèm mốc để dựng phụ đề.")
    return cues


_DANGLING_EN_END_RE = re.compile(
    r"\b(?:i|you|we|he|she|they|i'll|you'll|we'll|i'm|you're|we're|to|of|in|on|at|for|with|by|from|that|which|who|be|still\s+be|am|is|are|was|were|will|would|can|could|should|the|a|an|my|your|our|his|her|and|or|but)$",
    re.I,
)


def _heal_broken_subtitle_rows(rows):
    healed = []
    i = 0
    while i < len(rows):
        cur = dict(rows[i])
        cur_text = " ".join(str(cur.get("text") or "").split())
        cur["text"] = cur_text
        if not cur_text:
            i += 1
            continue
        if i + 1 < len(rows):
            nxt = rows[i + 1]
            nxt_text = " ".join(str(nxt.get("text") or "").split())
            gap = float(nxt.get("start", 0)) - float(cur.get("end", 0))
            if (nxt_text and gap <= 0.6 and len(cur_text) + 1 + len(nxt_text) <= 84
                    and (_DANGLING_EN_END_RE.search(cur_text) or nxt_text[:1].islower())):
                cur["end"] = max(float(cur["end"]), float(nxt["end"]))
                cur["text"] = f"{cur_text} {nxt_text}"
                healed.append(cur)
                i += 2
                continue
        healed.append(cur)
        i += 1
    return healed


def youtube_subtitle_rows(video_id, folder, *, prefer_english=False):
    url = f"https://www.youtube.com/watch?v={video_id}"
    preferred = ("en", "vi", "zh") if prefer_english else ("vi", "en", "zh")
    try:
        import yt_dlp
        opts = {"quiet": True, "no_warnings": True, "skip_download": True, "noplaylist": True, "socket_timeout": 8}
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
        tracks = (info or {}).get("subtitles") or {}
        languages = [
            lang for lang, formats in tracks.items()
            if re.fullmatch(r"[A-Za-z]{2,3}(?:-[A-Za-z0-9_]{2,16})*", lang)
            and any(isinstance(f, dict) and f.get("ext") == "json3" and f.get("url") for f in formats)
        ]
        if languages:
            language = min(languages, key=lambda lang: next(
                (index for index, base in enumerate(preferred) if lang.split("-")[0] == base), len(preferred)))
            json3_url = next(f["url"] for f in tracks[language] if isinstance(f, dict) and f.get("ext") == "json3" and f.get("url"))
            req = Request(json3_url, headers={"User-Agent": "Mozilla/5.0"})
            with urlopen(req, timeout=8) as resp:
                payload = json.load(resp)
            raw_rows = [
                {"start": event["tStartMs"] / 1000,
                 "end": (event["tStartMs"] + event["dDurationMs"]) / 1000,
                 "text": "".join(part.get("utf8", "") for part in event.get("segs", []))}
                for event in payload.get("events", []) if "tStartMs" in event and "dDurationMs" in event
            ]
            return _heal_broken_subtitle_rows(raw_rows), language
        return [], ""
    except Exception:
        pass
    try:
        info = run_youtube("--no-playlist", "--dump-single-json", "--", url, timeout=14)
        if info.returncode:
            return [], ""
        tracks = json.loads(info.stdout).get("subtitles") or {}
        languages = [lang for lang, formats in tracks.items()
                     if re.fullmatch(r"[A-Za-z]{2,3}(?:-[A-Za-z0-9_]{2,16})*", lang)
                     and any(item.get("ext") == "json3" for item in formats)]
        if not languages:
            return [], ""
        language = min(languages, key=lambda lang: next(
            (index for index, base in enumerate(preferred) if lang.split("-")[0] == base), len(preferred)))
        result = run_youtube("--no-playlist", "--skip-download", "--write-subs", "--sub-format", "json3",
                             "--sub-langs", "^" + re.escape(language) + "$", "--output",
                             str(folder / "captions.%(ext)s"), "--", url, timeout=14)
        if result.returncode:
            return [], ""
        payload = json.loads((folder / f"captions.{language}.json3").read_text(encoding="utf-8"))
        raw_rows = [
            {"start": event["tStartMs"] / 1000,
             "end": (event["tStartMs"] + event["dDurationMs"]) / 1000,
             "text": "".join(part.get("utf8", "") for part in event.get("segs", []))}
            for event in payload.get("events", []) if "tStartMs" in event and "dDurationMs" in event
        ]
        return _heal_broken_subtitle_rows(raw_rows), language
    except (OSError, ValueError, TypeError, KeyError, subprocess.TimeoutExpired):
        return [], ""


def recognize_caption_rows(request, mode, folder):
    clip_duration = round(request["end"] - request["start"], 3)
    if clip_duration > 120:
        raise ValueError("Gemini chỉ nhận dạng từng đoạn tối đa 120 giây. Hãy chọn đoạn ngắn hơn hoặc dùng lời có mốc.")
    key = request.get("geminiKey")
    if not key:
        raise ValueError("Hãy lưu khóa API trong Cài đặt Gemini để nhận dạng phụ đề.")
    title = str(request.get("title") or "").strip()
    artist = str(request.get("artist") or "").strip()
    song_hint = (
        f" Ngữ cảnh tên bài tham khảo (chỉ dùng để viết đúng tên riêng/chính tả nếu nghe thấy, "
        f"tuyệt đối không tự bịa lời không có trong đoạn dài {clip_duration:.2f}s này): "
        f"{title}" + (f" - {artist}." if artist else ".")
        if title else ""
    )
    if mode == "audio":
        media = folder / "input.wav"
        cached_prev = request.get("cachedPreview") if playback_speed(request) == 1.0 else ""
        work_folder = Path(request["folder"]) if request.get("folder") else None
        full_rec = (work_folder / "recording") if work_folder else None
        local_audio = str(request.get("audio") or "").strip()
        stream_url = str(request.get("streamUrl") or "").strip()
        if cached_prev and Path(str(cached_prev)).is_file():
            ffmpeg("-i", cached_prev, "-ac", 1, "-ar", 16000, media)
        elif local_audio and Path(local_audio).is_file():
            ffmpeg("-ss", request["start"], "-t", clip_duration, "-i", local_audio, "-vn", "-ac", 1, "-ar", 16000, media)
        elif full_rec and full_rec.is_file():
            ffmpeg("-ss", request["start"], "-t", clip_duration, "-i", full_rec, "-vn", "-ac", 1, "-ar", 16000, media)
        elif stream_url.startswith(("https://", "http://")):
            try:
                ffmpeg("-reconnect", "1", "-reconnect_streamed", "1", "-ss", request["start"], "-t", clip_duration,
                       "-i", stream_url, "-vn", "-ac", 1, "-ar", 16000, media)
            except Exception:
                audio = preview_audio({**request, "playbackSpeed": 1.0}, folder / "recognition.wav")["path"]
                ffmpeg("-i", audio, "-ac", 1, "-ar", 16000, media)
        else:
            audio = preview_audio({**request, "playbackSpeed": 1.0}, folder / "recognition.wav")["path"]
            ffmpeg("-i", audio, "-ac", 1, "-ar", 16000, media)
        mime = "audio/wav"
        desc_lyrics = str(request.get("descriptionLyrics") or "").strip()
        desc_hint = f" Lời tham khảo từ mô tả bài hát (chỉ lấy các câu thực sự hát trong đoạn này): {desc_lyrics[:900]}" if desc_lyrics else ""
        instruction = (
            "Chép lại CHÍNH XÁC từng câu lời bài hát thực sự được ca sĩ hát trong đoạn nhạc này "
            "(đúng chính tả tiếng Việt/Anh, tuyệt đối không bịa câu không hát, bỏ qua đoạn nhạc dạo không lời)."
            + desc_hint
        )
    else:
        video = folder / "source.mp4"
        result = run_youtube("--no-playlist", "--max-filesize", "100M",
                             "--js-runtimes", "node", "--remote-components", "ejs:github",
                             "--format", "best[ext=mp4][height<=480]", "--output", str(video),
                             "--", f"https://www.youtube.com/watch?v={request['youtubeId']}", timeout=45)
        if result.returncode or not video.is_file():
            raise ValueError("Chưa tải được hình của video để đọc chữ. Bạn có thể thử nhận dạng từ nhạc.")
        media = folder / "input.mp4"
        try:
            ffmpeg("-ss", request["start"], "-i", video, "-t", clip_duration,
                   "-an", "-vf", "fps=2,scale=-2:360", "-pix_fmt", "yuv420p",
                   "-c:v", "h264_nvenc", "-preset", "fast", "-b:v", "500k", media)
        except subprocess.CalledProcessError:
            try:
                ffmpeg("-ss", request["start"], "-i", video, "-t", clip_duration,
                       "-an", "-vf", "fps=2,scale=-2:360", "-pix_fmt", "yuv420p",
                       "-c:v", "h264_mf", "-b:v", "500k", media)
            except subprocess.CalledProcessError:
                ffmpeg("-ss", request["start"], "-i", video, "-t", clip_duration,
                       "-an", "-vf", "fps=2,scale=-2:360", "-pix_fmt", "yuv420p",
                       "-c:v", "libx264", "-preset", "veryfast", "-b:v", "500k", media)
        mime = "video/mp4"
        instruction = "Đọc chữ phụ đề lời bài hát được chèn trong hình. Bỏ qua tiêu đề, logo và chữ trang trí."
    if media.stat().st_size > 14_000_000:
        raise ValueError("Đoạn quá lớn để nhận dạng. Hãy chọn đoạn ngắn hơn.")
    body = {
        "contents": [{"parts": [
            {"text": instruction + song_hint +
             f" Trả ngôn ngữ theo mã ISO và từng dòng gồm giây bắt đầu (start), kết thúc (end) "
             f"tính từ đầu clip trong khoảng [0, {clip_duration:.2f}], cùng lời gốc theo từng câu hát tự nhiên "
             f"(không tách vụn từng chữ, không gộp quá nhiều câu). Gộp chữ lặp qua nhiều khung hình. Không tự đoán câu thiếu."},
            {"inlineData": {"mimeType": mime, "data": b64encode(media.read_bytes()).decode("ascii")}},
        ]}],
        "generationConfig": {"temperature": 0.15, "responseMimeType": "application/json", "responseJsonSchema": {
            "type": "object", "required": ["language", "rows"], "properties": {
                "language": TEXT,
                "rows": {"type": "array", "items": {
                    "type": "object", "required": ["start", "end", "text"],
                    "properties": {"start": NUMBER, "end": NUMBER, "text": TEXT},
                }},
            },
        }},
    }
    output = gemini_json(key, body)
    if not isinstance(output, dict) or not isinstance(output.get("rows"), list):
        raise ValueError("Gemini trả phụ đề không đúng định dạng.")
    return output["rows"], str(output.get("language", ""))


class NoCaptionsError(ValueError):
    pass


def align_captions_action(request):
    from tiktok_align import call_gpu_daemon_or_local
    req = dict(request)
    if not req.get("allLines") and req.get("title"):
        try:
            _, _, _, lrc_lines, _ = fetch_lrclib_lines(
                str(req["title"]), str(req.get("artist") or ""), 0, None, match_duration=False, allow_slow_credit=False
            )
            if lrc_lines:
                req["allLines"] = lrc_lines
        except Exception:
            pass
    return call_gpu_daemon_or_local("align", req, FFMPEG)


def _inline_gpu_align_result(result, request):
    """Automatically snap caption timestamps to exact vocal onsets via the Warm RTX 4060 Daemon (~0.4s)."""
    lines = result.get("lines") or []
    if not any(str(l.get("text") or "").strip() for l in lines):
        return result
    work_folder = Path(request["folder"]) if request.get("folder") else None
    full_rec = (work_folder / "recording") if work_folder else None
    audio_path = str(request.get("audio") or "").strip()
    if (not audio_path or not Path(audio_path).is_file()) and full_rec and full_rec.is_file():
        audio_path = str(full_rec)
    stream_url = str(request.get("streamUrl") or "").strip()
    if not (audio_path and Path(audio_path).is_file()) and not stream_url.startswith(("https://", "http://")):
        return result
    try:
        from tiktok_align import call_gpu_daemon_or_local
        align_req = {
            "audio": audio_path,
            "streamUrl": stream_url,
            "start": float(request["start"]),
            "end": float(request["end"]),
            "duration": float(request.get("duration") or 0),
            "title": str(request.get("title") or ""),
            "artist": str(request.get("artist") or ""),
            "customLines": [{"id": idx + 1, "time": l["time"], "text": l["text"]} for idx, l in enumerate(lines)],
            "allLines": [],
            "forceTranscribe": False,
        }
        aligned = call_gpu_daemon_or_local("align", align_req, FFMPEG)
        if aligned and aligned.get("aligned") and isinstance(aligned.get("lines"), list) and aligned["lines"]:
            new_lines = [{"time": float(r["time"]), "text": str(r.get("text") or "")} for r in aligned["lines"]]
            new_lines.sort(key=lambda r: r["time"])
            return {
                **result,
                "lines": new_lines,
                "gpuAligned": True,
                "gpuOffset": float(aligned.get("offset") or 0.0),
                "gpuDevice": str(aligned.get("device") or ""),
            }
    except Exception:
        pass
    return result


def lrclib_subtitle_rows(request, *, match_duration=False):
    title = str(request.get("title") or "").strip()
    if not title:
        return [], ""
    artist = str(request.get("artist") or "").strip()
    duration = float(request.get("duration") or 0)
    video_id = request.get("youtubeId")
    _, _, resolved_duration, lines, source = fetch_lrclib_lines(
        title, artist, duration, video_id, match_duration=True)
    if not lines or not source:
        return [], ""
    end_limit = min(duration or resolved_duration or 86400, lines[-1]["time"] + 5)
    rows = []
    for index, line in enumerate(lines):
        next_time = lines[index + 1]["time"] if index + 1 < len(lines) else end_limit
        if line["text"] and line["time"] < next_time:
            rows.append({"start": line["time"], "end": next_time, "text": line["text"]})
    vietnamese_lines = sum(bool(re.search(r"[ăđơưạ-ỹ]", line["text"], re.I)) for line in lines)
    language = "vi" if vietnamese_lines >= 2 else ""
    return rows, language


def load_auto_captions(request, *, timed_only=False):
    start, end = recording_range(request, clamp=False)
    if request.get("recordingLines"):
        cues = segment_cues({**request, "lines": request["recordingLines"], "playbackSpeed": 1},
                            allow_empty=True)
        rows = [{"start": cue["start"] + start, "end": cue["end"] + start,
                 "text": cue["original"]} for cue in cues]
        if cues:
            result = caption_result(rows, start, end, "recording", request.get("recordingLanguage") or "")
            result["contextLines"] = nearby_lyrics(request["recordingLines"], start, end,
                                                   {cue["time"] for cue in cues})
            return result if timed_only else _inline_gpu_align_result(result, request)
    has_video = bool(request.get("youtubeId") and not request.get("audio"))
    if not request.get("audio") and request.get("title") and request.get("duration"):
        try:
            res_lrc = load_caption_segment(request, "lrclib", match_duration=True)
            return res_lrc if timed_only else _inline_gpu_align_result(res_lrc, request)
        except NoCaptionsError:
            pass
    if has_video:
        try:
            res_yt = load_caption_segment(request, "youtube")
            return res_yt if timed_only else _inline_gpu_align_result(res_yt, request)
        except NoCaptionsError:
            pass
    if timed_only:
        raise NoCaptionsError("Chưa tìm thấy lời có mốc đáng tin cậy cho bản thu này.")

    # Best-of-Both-Worlds cho nhac Viet / Indie / Remix khong co LRC:
    # Dung Gemini 2.5 Flash nghe chu chuan chinh ta 100% + Warm GPU Whisper bat moc giay chuan tung cau!
    desc_lyrics = fetch_youtube_description_lyrics(request.get("youtubeId")) if has_video else ""
    req_enriched = {**request, "descriptionLyrics": desc_lyrics} if desc_lyrics else request
    if request.get("geminiKey"):
        try:
            res_gem = load_caption_segment(req_enriched, "audio")
            return _inline_gpu_align_result(res_gem, req_enriched)
        except (NoCaptionsError, ValueError):
            pass

    try:
        return load_caption_segment(req_enriched, "whisper")
    except (ImportError, RuntimeError, NoCaptionsError, ValueError):
        if has_video and request.get("geminiKey"):
            return load_caption_segment(req_enriched, "video")
        raise NoCaptionsError("Chưa nhận được lời hát cho đoạn này. Hãy kiểm tra khóa Gemini hoặc dán lời thủ công.")


def load_caption_segment(request, mode, *, match_duration=False):
    start, end = recording_range(request, clamp=False)
    video_id = request.get("youtubeId") or ""
    if mode in ("youtube", "video") and not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        raise ValueError("Hãy chọn đúng video YouTube để lấy phụ đề hoặc đọc chữ trong hình.")
    with TemporaryDirectory() as temp:
        if mode == "youtube":
            rows, language = youtube_subtitle_rows(video_id, Path(temp))
            offset = 0
            if not rows:
                raise NoCaptionsError("Video chưa có phụ đề rời đọc được. Bạn có thể nhận dạng từ nhạc hoặc hình.")
        elif mode == "lrclib":
            rows, language = lrclib_subtitle_rows(request, match_duration=match_duration)
            offset = 0
            if not rows:
                raise NoCaptionsError("Chưa tìm thấy lời khớp mốc trên LRCLIB cho bài hát này.")
        elif mode == "whisper":
            from tiktok_align import call_gpu_daemon_or_local
            work_folder = Path(request["folder"]) if request.get("folder") else Path(temp)
            full_rec = work_folder / "recording"
            req_w = dict(request)
            if req_w.get("audio") and Path(str(req_w["audio"])).is_file():
                req_w.pop("cachedPreview", None)
            elif full_rec.is_file():
                req_w["audio"] = str(full_rec)
                req_w.pop("cachedPreview", None)
            elif str(req_w.get("streamUrl") or "").startswith(("https://", "http://")):
                req_w.pop("cachedPreview", None)
            elif not (req_w.get("cachedPreview") and Path(str(req_w["cachedPreview"])).is_file()):
                clip_out = preview_audio({**req_w, "playbackSpeed": 1.0}, Path(temp) / "recognition.wav")["path"]
                req_w["cachedPreview"] = clip_out
            plain = fetch_plain_lrclib_lyrics(req_w) or str(req_w.get("descriptionLyrics") or "")
            req_w["plainLyrics"] = plain
            w_out = call_gpu_daemon_or_local("whisper_rows", req_w, FFMPEG)
            rows, language = w_out.get("rows") or [], str(w_out.get("language") or "")
            offset = 0
            if not rows:
                raise NoCaptionsError("GPU Whisper chưa phát hiện được lời hát rõ trong đoạn này.")
        else:
            try:
                rows, language = recognize_caption_rows(request, mode, Path(temp))
            except subprocess.TimeoutExpired:
                raise ValueError("Tải video để đọc chữ quá thời gian. Hãy thử lại.") from None
            except subprocess.CalledProcessError:
                raise ValueError("Không chuẩn bị được đoạn âm thanh hoặc hình để nhận dạng.") from None
            offset = start
    result = caption_result(rows, start, end, mode, language, offset)
    if not result["lines"]:
        raise NoCaptionsError("Chưa nhận được phụ đề trong đoạn đã chọn. Hãy thử đoạn có lời hoặc nguồn khác.")
    if mode == "whisper":
        result["gpuAligned"] = True
    return result


def caption_result(rows, start, end, mode, language, offset=0):
    return {
        "lines": caption_lines(rows, start, end, offset),
        "contextLines": nearby_lyrics([
            {"time": row["start"], "text": row["text"]} for row in rows
            if row["end"] <= start or row["start"] >= end
        ], start, end, set()) if mode in ("youtube", "lrclib") else [],
        "originalVietnamese": language.lower().split("-")[0] == "vi",
        "captionSource": mode,
        "captionRange": [start, end],
        "language": language,
    }


def caption_lines(rows, start, end, offset=0):
    intervals = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        first, last, text = row.get("start"), row.get("end"), row.get("text")
        if (type(first) not in (int, float) or type(last) not in (int, float)
                or not 0 <= first < last <= 86400 or not isinstance(text, str) or not text.strip()):
            continue
        first, last = round(max(start, first + offset), 3), round(min(end, last + offset), 3)
        if first < last:
            text = simplified_lyrics(" ".join(text.split())[:1000])
            source_start = row["start"]
            if first not in intervals or source_start >= intervals[first][2]:
                intervals[first] = (last, text, source_start)
    starts = sorted(intervals)
    boundaries = {}
    for index, first in enumerate(starts):
        last, text, _ = intervals[first]
        boundaries[first] = text
        if index + 1 == len(starts) or last < starts[index + 1]:
            boundaries[last] = ""
    return [{"time": time, "text": text} for time, text in sorted(boundaries.items())]


def translate_segment(request):
    cues = segment_cues(request)
    if request.get("originalVietnamese"):
        return [{"time": cue["time"], "text": cue["original"]} for cue in cues]
    context = lyric_translation_context(request, cues)
    with TemporaryDirectory() as temp:
        if request.get("swapPronouns") is True:
            translations = {float(time): text for time, text in request.get("translations", {}).items()}
            locked = set(request.get("lockedTranslations", []))
            for cue in cues:
                cue["translation"] = translations.get(cue["time"], "")
                if not cue["translation"]:
                    locked.add(cue["time"])
            return swap_segment_pronouns(context, cues, locked, Path(temp), request.get("geminiKey", ""))
        return translate_cues(context, cues, request.get("translations", {}),
                              Path(temp), request.get("geminiKey", ""))


def export_segment(request):
    start, end = request["start"], request["end"]
    speed = playback_speed(request)
    duration = round((end - start) / speed, 3)
    video_id = request.get("youtubeId")
    export_mode = request.get("exportMode") or "both"
    if export_mode not in ("both", "audio_only", "silent_only"):
        export_mode = "both"
    cues = segment_cues(request, allow_empty=bool(
        (video_id or request.get("recordingUrl")) and not request["lines"]))
    clip = Path(preview_audio(request)["path"]) if export_mode != "silent_only" else None
    with TemporaryDirectory() as temp:
        folder = Path(temp)
        original_vietnamese = request.get("originalVietnamese", False)
        if original_vietnamese:
            for cue in cues:
                cue["translation"] = cue["original"]
        else:
            context = lyric_translation_context(request, cues)
            translate_cues(context, cues, request.get("translations", {}), folder,
                           request.get("geminiKey", ""))
        data = {"title": request["title"], "artist": request["artist"], "source": request["source"],
                "start": start, "end": end, "duration": duration, "error": "", "cues": cues,
                "originalVietnamese": original_vietnamese,
                "subtitleMode": request.get("subtitleMode") or "bilingual",
                "fontScale": request.get("fontScale") or "medium",
                "fontFamily": request.get("fontFamily"),
                "fontSize": request.get("fontSize"),
                "showSubtitleProgress": request.get("showSubtitleProgress") is not False,
                "firstCueProgressStart": (cues[0]["time"] - start) / speed if cues else None,
                "subtitlePosition": request.get("subtitlePosition") if request.get("subtitlePosition") in ("bottom", "middle", "high") else "bottom",
                "fadeAudio": True if request.get("fadeAudio") is None else bool(request.get("fadeAudio")),
                "exportMode": export_mode,
                "theme": request.get("theme") or "classic",
                "backgroundImage": request.get("backgroundImage") or "",
                "saveSrt": bool(request.get("saveSrt", False))}
        video, notes, with_audio, audio_error = create_video(
            data, folder, prepared_audio=clip,
            recording_id=request.get("youtubeId") if (clip and not request["audio"]) else None)
    return {"path": str(with_audio or video), "audio_error": audio_error,
            "reviewedTranslations": [], "reviewWarning": ""}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, help="Render structured song data already prepared by Codex.")
    parser.add_argument("--gui", action="store_true", help="Read song name from stdin and emit JSON events.")
    parser.add_argument("--search-only", action="store_true", help="Search tracks and emit JSON results.")
    parser.add_argument("--youtube-search", action="store_true")
    parser.add_argument("--music-search", action="store_true")
    parser.add_argument("--stdin", action="store_true", help="Read search input from stdin.")
    parser.add_argument("--preview-segment", action="store_true")
    parser.add_argument("--preview-audio", action="store_true")
    parser.add_argument("--resolve-recording", action="store_true")
    parser.add_argument("--preview-export", action="store_true")
    parser.add_argument("--preview-translate", action="store_true")
    parser.add_argument("--probe-audio", action="store_true")
    parser.add_argument("--export-cover", action="store_true")
    parser.add_argument("--stream-url", action="store_true")
    parser.add_argument("--align-captions", action="store_true")
    parser.add_argument("--preview-captions", choices=("auto", "timed", "youtube", "lrclib", "whisper", "audio", "video"))
    parser.add_argument("--audio", type=Path, help="Full recording, before trimming.")
    args = parser.parse_args()
    if args.preview_captions:
        request = json.load(sys.stdin)
        captions = (load_auto_captions(request, timed_only=args.preview_captions == "timed")
                    if args.preview_captions in ("auto", "timed")
                    else load_caption_segment(request, args.preview_captions))
        print(json.dumps(captions))
        return
    actions = {
        "preview_segment": preview_segment, "preview_audio": preview_audio,
        "resolve_recording": resolve_recording,
        "preview_export": export_segment, "preview_translate": translate_segment,
        "probe_audio": probe_audio, "export_cover": export_cover, "stream_url": stream_url_action, "align_captions": align_captions_action,
    }
    for flag, action in actions.items():
        if not getattr(args, flag):
            continue
        request = json.load(sys.stdin)
        print(json.dumps(action(request)))
        return
    if args.youtube_search:
        print(json.dumps(search_results(sys.stdin.read().strip(), youtube_only=True), ensure_ascii=False))
        return
    if args.music_search:
        query = sys.stdin.read().strip()
        if query.startswith("{"):
            query = json.loads(query).get("query")
        print(json.dumps(music_search(query)))
        return
    if args.search_only:
        query = sys.stdin.read().strip()
        print(json.dumps(search_results(query), ensure_ascii=False))
        return
    with TemporaryDirectory() as temp:
        folder = Path(temp)
        track = None
        if args.data:
            data = json.loads(args.data.read_text(encoding="utf-8"))
        else:
            song = (sys.stdin.readline() if args.gui else input("Nhập tên bài hát (thêm nghệ sĩ nếu biết): ")).strip()
            if not song:
                raise ValueError("Bạn chưa nhập tên bài hát.")
            if args.gui:
                print(json.dumps({"stage": "search"}), flush=True)
            tracks = find_tracks(song)
            if len(tracks) > 1:
                choices = "\n".join(f"{t['trackName']} - {t['artistName']}" for t in tracks)
                if args.gui:
                    print(json.dumps({"choices": choices}), flush=True)
                    return
                raise ValueError("Có nhiều bài trùng tên. Chọn một bản:\n" + choices)
            track = tracks[0] if tracks else None
            if track:
                song = f"{track['trackName']} - {track['artistName']}"
            data = codex_data(song, folder, track)
            if track and not data["error"]:
                if (normalized(data["artist"]) != normalized(track["artistName"])
                        or not (title_matches(data["title"], track["trackName"])
                                or title_matches(track["trackName"], data["title"]))):
                    raise ValueError(f"Kết quả trả về khác bài đã chọn: {song}. Hãy bấm Tạo video để thử lại.")
                data.update(title=track["trackName"], artist=track["artistName"],
                            source=f"https://lrclib.net/api/get/{track['id']}")
            if args.gui and not data["error"]:
                print(json.dumps({"preview": json.dumps({
                    "title": data["title"], "artist": data["artist"],
                    "start": data["start"], "duration": data["duration"],
                    "cues": data["cues"]}, ensure_ascii=False)}), flush=True)
                if sys.stdin.readline().strip().lower() != "yes":
                    return
        if args.gui and not data["error"]:
            print(json.dumps({"stage": "render"}), flush=True)
        audio_url = os.environ.get("VHS_AUDIO_URL", "")
        output, notes, with_audio, audio_error = create_video(
            data, folder, args.audio, audio_url, args.gui, auto_audio=not args.data, track=track,
        )
        if args.gui:
            print(json.dumps({"video": str(output), "notes": str(notes),
                              "with_audio": str(with_audio) if with_audio else None,
                              "audio_error": audio_error}), flush=True)
        else:
            print(f"Video: {output}\nMốc ghép nhạc: {notes}")
            if with_audio:
                print(f"Video có nhạc: {with_audio}")
            if audio_error:
                print(audio_error, file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except subprocess.TimeoutExpired:
        print("Codex chưa trả kết quả sau 5 phút. Hãy thử lại với tên bài và nghệ sĩ.", file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
