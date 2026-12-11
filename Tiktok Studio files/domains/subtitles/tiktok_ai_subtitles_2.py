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

def _resolve_quick_youtube_id_for_captions(request: dict) -> str:
    cur = str(request.get("youtubeId") or "").strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", cur):
        return cur
    title = clean_recording_title(str(request.get("title") or ""), str(request.get("artist") or ""))
    artist = str(request.get("artist") or "").split(",")[0].strip()
    if not title:
        return ""
    exp_dur = float(request.get("duration") or 0) or None
    data = fast_ytdlp_search(f"ytsearch6:{title} {artist} official audio", flat=True, timeout=5)
    entries = [e for e in ((data or {}).get("entries") or []) if isinstance(e, dict)]
    matched = recording_matches(entries, title, artist, 1, exp_dur, allow_music_video=True)
    if matched:
        return matched[0]
    for ent in entries:
        vid = str(ent.get("id") or "")
        if re.fullmatch(r"[A-Za-z0-9_-]{11}", vid) and normalized(title) in normalized(str(ent.get("title") or "")):
            return vid
    return ""

def _align_plain_lyrics_fallback(plain_text: str, start: float, end: float, request: dict, is_vi: bool) -> dict | None:
    raw_lines = [ln.strip() for ln in str(plain_text or "").splitlines() if ln.strip() and len(ln.strip()) >= 2]
    if len(raw_lines) < 2:
        return None
    dur = float(request.get("duration") or 0) or max(end + 15.0, 120.0)
    # Uoc luong moc ban dau cua cac cau hat tren toan bai, sau do loc doan [start, end] va can DSP giong hat that
    total_n = len(raw_lines)
    active_span = max(20.0, dur * 0.86)
    lead_in = min(8.0, dur * 0.06)
    step_t = active_span / max(1, total_n)
    seeded = [{"time": round(lead_in + i * step_t, 2), "text": txt} for i, txt in enumerate(raw_lines)]
    in_window = [r for r in seeded if start - 2.0 <= r["time"] <= end - 0.4]
    if not in_window:
        # Neu cua so ngan, lay nhom cau tuong ung theo ty le vi tri [start/dur .. end/dur]
        i0 = max(0, min(total_n - 1, int((start / max(1.0, dur)) * total_n)))
        i1 = max(i0 + 2, min(total_n, int(((end / max(1.0, dur)) * total_n) + 2)))
        slice_txt = raw_lines[i0:i1]
        w_step = max(1.2, (end - start - 0.6) / max(1, len(slice_txt)))
        in_window = [{"time": round(start + 0.25 + k * w_step, 2), "text": t} for k, t in enumerate(slice_txt) if start + 0.25 + k * w_step < end - 0.3]
    if not in_window:
        return None

    # Neu da co tep nhac cuc bo, dung vocal_sync_engine DSP can chinh xac vao nhip hat!
    work_folder = Path(request["folder"]) if request.get("folder") else None
    cand_audio = ""
    for ap in (
        request.get("audio"),
        request.get("cachedAudio"),
        str(work_folder / "timeline.wav") if work_folder else "",
        str(work_folder / "recording") if work_folder else "",
    ):
        if ap and Path(str(ap)).is_file():
            cand_audio = str(ap)
            break
    if cand_audio:
        try:
            from domains.align.vocal_sync_engine import align_lines_pure_vocal_dsp
            aligned = align_lines_pure_vocal_dsp(cand_audio, in_window, start, end)
            if isinstance(aligned, list) and aligned:
                in_window = aligned
        except Exception:
            pass

    rows = []
    for i, r in enumerate(in_window):
        t0 = max(start, float(r.get("time") or start))
        t1 = float(in_window[i + 1]["time"]) if i + 1 < len(in_window) else min(end, t0 + 3.5)
        if t1 > t0 + 0.15:
            rows.append({"start": round(t0, 3), "end": round(min(end, t1), 3), "text": r["text"]})
    if not rows:
        return None
    return caption_result(rows, start, end, "lrclib", "vi" if is_vi else "", fallback_vi=is_vi)

def load_auto_captions(request, *, timed_only=False):
    start, end = recording_range(request, clamp=False)
    is_vi_hint = (
        bool(request.get("originalVietnamese"))
        or is_vietnamese_text(request.get("title", ""))
        or is_vietnamese_text(request.get("artist", ""))
    )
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
            return result

    is_local_source = request.get("source") == "local" or (bool(request.get("audio")) and not request.get("youtubeId"))
    resolved_vid = str(request.get("youtubeId") or "").strip()
    if not is_local_source and not re.fullmatch(r"[A-Za-z0-9_-]{11}", resolved_vid) and request.get("title"):
        resolved_vid = _resolve_quick_youtube_id_for_captions(request)
        if resolved_vid:
            request = {**request, "youtubeId": resolved_vid}
    has_video = bool(resolved_vid and not is_local_source)
    timed_lookup_complete = bool(request.get("timedLookupComplete"))
    lrclib_lookup_complete = bool(request.get("lrclibLookupComplete"))

    if not timed_lookup_complete and not lrclib_lookup_complete and not is_local_source and request.get("title"):
        try:
            res_lrc = load_caption_segment(request, "lrclib", match_duration=True)
            if res_lrc and res_lrc.get("lines"):
                return res_lrc
        except NoCaptionsError:
            pass

    if not timed_lookup_complete and has_video:
        try:
            res_yt = load_caption_segment(request, "youtube")
            if res_yt and res_yt.get("lines"):
                return res_yt
        except NoCaptionsError:
            pass

    extra_mv_desc = ""
    if not timed_lookup_complete and not is_local_source and request.get("title") and is_vi_hint:
        with TemporaryDirectory() as mv_tmp:
            mv_rows, mv_lang, extra_mv_desc = _find_mv_manual_vietnamese_rows(request, Path(mv_tmp))
            if mv_rows:
                res_mv = caption_result(mv_rows, start, end, "youtube", mv_lang or ("vi" if is_vi_hint else ""))
                if res_mv["lines"]:
                    return res_mv

    if timed_only:
        raise NoCaptionsError("Chưa tìm thấy lời có mốc đáng tin cậy cho bản thu này.")

    lrc_plain = request.get("lrclibPlainLyrics") or ""
    _fb_l = []
    if not lrclib_lookup_complete:
        _fb_l, _, lrc_plain = _search_lrclib_fallback(
            str(request.get("title") or ""), str(request.get("artist") or ""), float(request.get("duration") or 0)
        )
    if _fb_l:
        end_lim = float(request.get("duration") or 0) or (_fb_l[-1]["time"] + 5.0)
        fb_rows = [
            {"start": _fb_l[i]["time"], "end": (_fb_l[i + 1]["time"] if i + 1 < len(_fb_l) else end_lim), "text": _fb_l[i]["text"]}
            for i in range(len(_fb_l)) if _fb_l[i].get("text")
        ]
        res_fb = caption_result(fb_rows, start, end, "lrclib", "vi" if is_vi_hint else "", fallback_vi=is_vi_hint)
        if res_fb.get("lines"):
            return _inline_gpu_align_result(res_fb, request)

    desc_lyrics = (
        lrc_plain
        or (fetch_youtube_description_lyrics(resolved_vid) if has_video else "")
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
            if res_auto_yt and res_auto_yt.get("lines"):
                return res_auto_yt
        except (NoCaptionsError, ValueError):
            pass

    if not request.get("skipAudioRecognition"):
        try:
            res_w = load_caption_segment(req_enriched, "whisper")
            if res_w and res_w.get("lines"):
                return res_w
        except (ImportError, RuntimeError, TimeoutError, NoCaptionsError, ValueError, subprocess.SubprocessError):
            pass

    if valid_gem_key:
        if not request.get("skipAudioRecognition"):
            try:
                res_gem = load_caption_segment(req_enriched, "audio")
                if res_gem and res_gem.get("lines"):
                    return _inline_gpu_align_result(res_gem, req_enriched)
            except (NoCaptionsError, ValueError):
                pass
        if has_video:
            try:
                res_vid = load_caption_segment(req_enriched, "video")
                if res_vid and res_vid.get("lines"):
                    return res_vid
            except (NoCaptionsError, ValueError):
                pass

    if desc_lyrics:
        dsp_res = _align_plain_lyrics_fallback(desc_lyrics, start, end, req_enriched, is_vi_hint)
        if dsp_res and dsp_res.get("lines"):
            return dsp_res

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
            plain = str(req_w.get("descriptionLyrics") or "")
            if not plain and not req_w.get("lrclibLookupComplete"):
                plain = fetch_plain_lrclib_lyrics(req_w)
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
            text = re.sub(r"\[\s*(?:ca hát|đang hát|âm nhạc|nhạc|singing|music|applause|tiếng vỗ tay)\s*\]", " ", text, flags=re.I)
            text = simplified_lyrics(" ".join(text.split())[:1000])
            if not text:
                continue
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
