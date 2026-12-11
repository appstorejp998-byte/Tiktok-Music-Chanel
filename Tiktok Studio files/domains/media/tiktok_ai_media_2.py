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
                    pass
            if not cached.is_file() and not (
                    not key and resolve_spotify_request_recording(request, folder, cached)):
                if key and request.get("requireSelectedRecording"):
                    raise ValueError("Không tải được đúng bản thu đã căn phụ đề. Hãy mở lại bài và căn với bản thu mới.")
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
    if request.get("recordingOnly"):
        if req_end > actual_dur + 0.2:
            raise ValueError("Bản thu ngắn hơn đoạn đã chọn. Hãy chọn bản thu khác.")
        return {"path": str(audio), "duration": actual_dur,
                "youtubeId": request.get("youtubeId") or "",
                "recordingUrl": request.get("recordingUrl") or ""}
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

def _parse_json3_payload_rows(payload: dict, *, is_auto: bool = False, plain_lyrics: str = "") -> list[dict]:
    events = payload.get("events") or []
    if not is_auto:
        raw_rows = []
        for idx, event in enumerate(events):
            if "tStartMs" not in event or "dDurationMs" not in event:
                continue
            text = " ".join("".join(part.get("utf8", "") for part in event.get("segs", [])).split()).strip()
            if not text or _YT_NOISE_SEG_RE.match(text):
                continue
            s_sec = event["tStartMs"] / 1000.0
            e_sec = (event["tStartMs"] + event["dDurationMs"]) / 1000.0
            for nxt in events[idx + 1 : idx + 4]:
                if "tStartMs" in nxt and any((p.get("utf8") or "").strip() for p in nxt.get("segs", [])):
                    nxt_s = nxt["tStartMs"] / 1000.0
                    if nxt_s > s_sec + 0.15:
                        e_sec = min(e_sec, nxt_s)
                    break
            if e_sec > s_sec + 0.08:
                raw_rows.append({"start": round(s_sec, 3), "end": round(e_sec, 3), "text": text})
        return _heal_broken_subtitle_rows(raw_rows)

    from tiktok_align import _group_words_into_phrases, is_hallucinated_text, norm_token
    words = []
    for event in events:
        if "tStartMs" not in event or event.get("aAppend"):
            continue
        segs = event.get("segs")
        if not segs:
            continue
        base_ms = float(event["tStartMs"])
        ev_end_ms = base_ms + float(event.get("dDurationMs") or 1800)
        for s_idx, seg in enumerate(segs):
            raw_w = " ".join(str(seg.get("utf8") or "").splitlines()).strip()
            if not raw_w or _YT_NOISE_SEG_RE.match(raw_w):
                continue
            off_ms = float(seg.get("tOffsetMs") or 0)
            w_start = (base_ms + off_ms) / 1000.0
            nxt_off = None
            for nxt_seg in segs[s_idx + 1 :]:
                if "tOffsetMs" in nxt_seg and str(nxt_seg.get("utf8") or "").strip():
                    nxt_off = float(nxt_seg["tOffsetMs"])
                    break
            w_end = ((base_ms + nxt_off) / 1000.0) if nxt_off is not None else min(w_start + 0.42, ev_end_ms / 1000.0)
            for piece in raw_w.split():
                nw = norm_token(piece)
                if nw:
                    words.append({"start": round(w_start, 3), "end": round(max(w_start + 0.06, w_end), 3), "text": piece, "norm": nw})
    words.sort(key=lambda w: w["start"])
    dedup_words = []
    for w in words:
        if dedup_words and w["norm"] == dedup_words[-1]["norm"] and abs(w["start"] - dedup_words[-1]["start"]) < 0.18:
            continue
        dedup_words.append(w)
    plain_lines = [ln.strip() for ln in str(plain_lyrics or "").splitlines() if ln.strip() and not is_hallucinated_text(ln)]
    return _group_words_into_phrases(dedup_words, plain_lines=plain_lines or None)

def export_segment(request):
    start, end = request["start"], request["end"]
    speed = playback_speed(request)
    duration = round((end - start) / speed, 3)
    video_id = request.get("youtubeId")
    export_mode = request.get("exportMode") or "both"
    if export_mode not in ("both", "audio_only", "silent_only"):
        export_mode = "both"
    allow_empty = not request["lines"] and bool(
        request.get("allowEmptyCaptions") is True or video_id or request.get("recordingUrl")
    )
    cues = segment_cues(request, allow_empty=allow_empty)
    clip = Path(preview_audio({**request, "requireSelectedRecording": bool(cues)})["path"]) if export_mode != "silent_only" else None
    with TemporaryDirectory() as temp:
        folder = Path(temp)
        original_vietnamese = request.get("originalVietnamese", False)
        translation_review_warning = ""
        if original_vietnamese:
            for cue in cues:
                cue["translation"] = cue["original"]
        else:
            context = lyric_translation_context(request, cues)
            translated = translate_cues(context, cues, request.get("translations", {}), folder,
                                        request.get("geminiKey", ""))
            unresolved = sum(bool(item.get("untranslated")) for item in translated)
            used_fallback = any(item.get("fallback") for item in translated)
            if unresolved:
                translation_review_warning = f"{unresolved} câu chưa dịch được và cần bạn rà lại."
            elif used_fallback:
                translation_review_warning = "Đã dùng dịch vụ dự phòng. Bạn nên rà lại sắc thái lời bài hát."
        data = {"title": request["title"], "artist": request["artist"], "source": request["source"],
                "reportExportProgress": True,
                "start": start, "end": end, "duration": duration, "error": "", "cues": cues,
                "allowEmptyCaptions": allow_empty,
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
                "saveSrt": bool(request.get("saveSrt", False)), "outputBaseName": str(request.get("outputBaseName") or "").strip()}
        video, notes, with_audio, audio_error = create_video(
            data, folder, prepared_audio=clip,
            recording_id=request.get("youtubeId") if (clip and not request["audio"]) else None)
    return {"path": str(with_audio or video), "audioPath": str(with_audio) if with_audio else None,
            "silentPath": str(video) if video.is_file() else None, "notesPath": str(notes), "audio_error": audio_error,
            "reviewedTranslations": [], "reviewWarning": translation_review_warning}
