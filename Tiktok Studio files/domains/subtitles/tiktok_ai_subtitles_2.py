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

def load_auto_captions(request, *, timed_only=False):
    start, end = recording_range(request, clamp=False)
    is_vi_hint = bool(request.get("originalVietnamese")) or is_vietnamese_text(request.get("title", ""))
    if request.get("recordingLines"):
        cues = segment_cues({**request, "lines": request["recordingLines"], "playbackSpeed": 1},
                            allow_empty=True)
        rows = [{"start": cue["start"] + start, "end": cue["end"] + start,
                 "text": cue["original"]} for cue in cues]
        if cues:
            rec_lang = request.get("recordingLanguage") or ("vi" if sum(is_vietnamese_text(c["original"]) for c in cues) >= 1 else "")
            result = caption_result(rows, start, end, "recording", rec_lang)
            result["contextLines"] = nearby_lyrics(request["recordingLines"], start, end,
                                                   {cue["time"] for cue in cues})
            return result if timed_only else _inline_gpu_align_result(result, request)

    is_local_source = request.get("source") == "local" or (bool(request.get("audio")) and not request.get("youtubeId"))
    has_video = bool(request.get("youtubeId") and not is_local_source)

    if not is_local_source and request.get("title"):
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

    extra_mv_desc = ""
    if is_vi_hint and not is_local_source and request.get("title"):
        with TemporaryDirectory() as mv_tmp:
            mv_rows, mv_lang, extra_mv_desc = _find_mv_manual_vietnamese_rows(request, Path(mv_tmp))
            if mv_rows:
                res_mv = caption_result(mv_rows, start, end, "youtube", mv_lang)
                if res_mv["lines"]:
                    return res_mv if timed_only else _inline_gpu_align_result(res_mv, request)

    if timed_only:
        raise NoCaptionsError("Chưa tìm thấy lời có mốc đáng tin cậy cho bản thu này.")

    _fb_l, _fb_s, lrc_plain = _search_lrclib_fallback(
        str(request.get("title") or ""), str(request.get("artist") or ""), float(request.get("duration") or 0)
    )
    desc_lyrics = (
        lrc_plain
        or (fetch_youtube_description_lyrics(request.get("youtubeId")) if has_video else "")
        or extra_mv_desc
    )
    valid_gem_key = _extract_valid_gemini_key(request.get("geminiKey", ""))
    req_enriched = {
        **request,
        "geminiKey": valid_gem_key,
        **({"descriptionLyrics": desc_lyrics} if desc_lyrics else {}),
        **({"originalVietnamese": True} if is_vi_hint else {}),
    }

    if has_video:
        try:
            res_auto_yt = load_caption_segment(req_enriched, "youtube_auto")
            return _inline_gpu_align_result(res_auto_yt, req_enriched)
        except (NoCaptionsError, ValueError):
            pass

    try:
        return load_caption_segment(req_enriched, "whisper")
    except (ImportError, RuntimeError, TimeoutError, NoCaptionsError, ValueError):
        pass

    if valid_gem_key:
        try:
            res_gem = load_caption_segment(req_enriched, "audio")
            return _inline_gpu_align_result(res_gem, req_enriched)
        except (NoCaptionsError, ValueError):
            pass
        if has_video:
            try:
                return load_caption_segment(req_enriched, "video")
            except (NoCaptionsError, ValueError):
                pass

    return {
        "lines": [],
        "contextLines": [],
        "originalVietnamese": is_vi_hint,
        "captionSource": "auto",
        "captionRange": [start, end],
        "language": "vi" if is_vi_hint else "",
    }

def load_caption_segment(request, mode, *, match_duration=False):
    start, end = recording_range(request, clamp=False)
    video_id = request.get("youtubeId") or ""
    if mode in ("youtube", "youtube_auto", "video") and not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        raise ValueError("Hãy chọn đúng video YouTube để lấy phụ đề hoặc đọc chữ trong hình.")
    is_vi_hint = bool(request.get("originalVietnamese")) or is_vietnamese_text(request.get("title", ""))
    with TemporaryDirectory() as temp:
        if mode in ("youtube", "youtube_auto"):
            plain = str(request.get("descriptionLyrics") or "")
            rows, language = youtube_subtitle_rows(
                video_id, Path(temp),
                prefer_english=False,
                allow_auto=(mode == "youtube_auto"),
                plain_lyrics=plain,
            )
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
            tl_wav = work_folder / "timeline.wav"
            cached_local = str(request.get("cachedAudio") or "").strip()
            req_w = dict(request)
            if req_w.get("audio") and Path(str(req_w["audio"])).is_file():
                req_w.pop("cachedPreview", None)
            elif cached_local and Path(cached_local).is_file():
                req_w["audio"] = cached_local
                req_w.pop("cachedPreview", None)
            elif tl_wav.is_file():
                req_w["audio"] = str(tl_wav)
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
            if is_vi_hint and not is_vietnamese_text(plain):
                plain = "\n".join(filter(None, [str(req_w.get("title") or "").strip(), plain])).strip()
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
    out_mode = "youtube" if mode == "youtube_auto" else mode
    result = caption_result(rows, start, end, out_mode, language, offset, fallback_vi=is_vi_hint)
    if not result["lines"]:
        raise NoCaptionsError("Chưa nhận được phụ đề trong đoạn đã chọn. Hãy thử đoạn có lời hoặc nguồn khác.")
    if mode == "whisper":
        result["gpuAligned"] = True
    return result

def caption_result(rows, start, end, mode, language, offset=0, *, fallback_vi=False):
    lines = caption_lines(rows, start, end, offset)
    lang_code = str(language or "").strip().lower().split("-")[0].split("_")[0]
    non_empty = [l["text"] for l in lines if l.get("text", "").strip()]
    vi_line_hits = sum(is_vietnamese_text(t) for t in non_empty)
    is_vi = (
        lang_code in ("vi", "vie", "vietnamese")
        or (non_empty and vi_line_hits >= max(1, len(non_empty) // 3))
        or (not non_empty and fallback_vi)
    )
    return {
        "lines": lines,
        "contextLines": nearby_lyrics([
            {"time": row["start"], "text": row["text"]} for row in rows
            if row["end"] <= start or row["start"] >= end
        ], start, end, set()) if mode in ("youtube", "lrclib") else [],
        "originalVietnamese": is_vi,
        "captionSource": mode,
        "captionRange": [start, end],
        "language": "vi" if is_vi else language,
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
