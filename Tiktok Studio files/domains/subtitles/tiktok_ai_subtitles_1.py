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

def is_vietnamese_text(text) -> bool:
    s = str(text or "").strip()
    if not s:
        return False
    if _VI_EXCLUSIVE_RE.search(s):
        return True
    if _VI_TONE_LATIN_RE.search(s) and _VI_COMMON_WORDS_RE.search(s):
        return True
    return False

def _extract_valid_gemini_key(raw_key: str) -> str:
    tokens = [t.strip() for t in re.split(r"[\s,;]+", str(raw_key or "")) if t.strip()]
    aiza = [t for t in tokens if t.startswith("AIza") and len(t) >= 24]
    return ",".join(aiza)

def _parse_lrc_synced_text(synced_text: str) -> list[dict]:
    out = []
    for raw_line in str(synced_text or "").splitlines():
        matches = list(_LRC_TAG_RE.finditer(raw_line))
        if not matches:
            continue
        lyric = _LRC_TAG_RE.sub("", raw_line).strip()
        for m in matches:
            mins = int(m.group(1))
            secs = int(m.group(2))
            frac_str = m.group(3) or "0"
            frac = int(frac_str) / (1000.0 if len(frac_str) == 3 else (100.0 if len(frac_str) == 2 else 10.0))
            out.append({"time": round(mins * 60 + secs + frac, 3), "text": simplified_lyrics(lyric)})
    out.sort(key=lambda r: r["time"])
    return out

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

def youtube_subtitle_rows(video_id, folder, *, prefer_english=False, allow_auto=False, plain_lyrics=""):
    url = f"https://www.youtube.com/watch?v={video_id}"
    preferred = ("en", "vi", "zh") if prefer_english else ("vi", "en", "zh")
    try:
        import yt_dlp
        opts = {"quiet": True, "no_warnings": True, "skip_download": True, "noplaylist": True, "socket_timeout": 8}
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False) or {}

        manual_tracks = info.get("subtitles") or {}
        manual_langs = [
            lang for lang, formats in manual_tracks.items()
            if lang != "live_chat"
            and re.fullmatch(r"[A-Za-z]{2,3}(?:-[A-Za-z0-9_]{2,16})*", lang)
            and any(isinstance(f, dict) and f.get("ext") == "json3" and f.get("url") for f in formats)
        ]
        if manual_langs:
            language = min(manual_langs, key=lambda lang: next(
                (index for index, base in enumerate(preferred) if lang.split("-")[0].lower() == base), len(preferred)))
            json3_url = next(f["url"] for f in manual_tracks[language] if isinstance(f, dict) and f.get("ext") == "json3" and f.get("url"))
            req = Request(json3_url, headers={"User-Agent": "Mozilla/5.0"})
            with urlopen(req, timeout=8) as resp:
                payload = json.load(resp)
            rows = _parse_json3_payload_rows(payload, is_auto=False)
            if rows:
                return rows, language

        if allow_auto:
            auto_tracks = info.get("automatic_captions") or {}
            auto_pref = ("vi-orig", "vi", "en-orig", "en") if not prefer_english else ("en-orig", "en", "vi-orig", "vi")
            chosen_auto = None
            for want in auto_pref:
                for lang, formats in auto_tracks.items():
                    l_low = lang.lower()
                    if (l_low == want or l_low.split("-")[0] == want) and any(
                        isinstance(f, dict) and f.get("ext") == "json3" and f.get("url") for f in formats
                    ):
                        chosen_auto = lang
                        break
                if chosen_auto:
                    break
            if chosen_auto:
                json3_url = next(f["url"] for f in auto_tracks[chosen_auto] if isinstance(f, dict) and f.get("ext") == "json3" and f.get("url"))
                req = Request(json3_url, headers={"User-Agent": "Mozilla/5.0"})
                with urlopen(req, timeout=8) as resp:
                    payload = json.load(resp)
                rows = _parse_json3_payload_rows(payload, is_auto=True, plain_lyrics=plain_lyrics)
                if rows:
                    return rows, chosen_auto.split("-")[0]
        return [], ""
    except Exception:
        return [], ""

def _find_mv_manual_vietnamese_rows(request: dict, folder: Path):
    title = clean_recording_title(str(request.get("title") or ""), str(request.get("artist") or ""))
    artist = str(request.get("artist") or "").split(",")[0].strip()
    if not title:
        return [], "", ""
    cur_vid = str(request.get("youtubeId") or "").strip()
    expected_dur = float(request.get("duration") or 0)

    cand_vids = []
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", cur_vid):
        cand_vids.append((cur_vid, expected_dur))

    for q in (f"{title} {artist} official lyrics", f"{title} {artist} official mv"):
        data = fast_ytdlp_search(f"ytsearch5:{q}", flat=True, timeout=5)
        for ent in ((data or {}).get("entries") or [])[:4]:
            if not isinstance(ent, dict):
                continue
            vid = str(ent.get("id") or "")
            if not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid) or any(v == vid for v, _ in cand_vids):
                continue
            ent_title = str(ent.get("title") or "")
            if similarity(ent_title, title) < 0.48 and normalized(title) not in normalized(ent_title):
                continue
            cand_vids.append((vid, float(ent.get("duration") or 0)))
        if len(cand_vids) >= 5:
            break

    desc_fallback = ""
    auto_fallback_rows = []
    for vid, ent_dur in cand_vids[:5]:
        dur_close = (expected_dur <= 0 or ent_dur <= 0 or abs(ent_dur - expected_dur) <= 18.0 or vid == cur_vid)
        if dur_close:
            rows, lang = youtube_subtitle_rows(vid, folder, prefer_english=False, allow_auto=False)
            if rows and (lang.lower().startswith("vi") or any(is_vietnamese_text(r.get("text", "")) for r in rows[:8])):
                return rows, "vi", ""
            if not auto_fallback_rows:
                a_rows, a_lang = youtube_subtitle_rows(vid, folder, prefer_english=False, allow_auto=True)
                if a_rows and (a_lang.lower().startswith("vi") or any(is_vietnamese_text(r.get("text", "")) for r in a_rows[:8])):
                    auto_fallback_rows = a_rows
        if not desc_fallback:
            try:
                desc_fallback = fetch_youtube_description_lyrics(vid) or ""
            except Exception:
                pass
    if auto_fallback_rows:
        return auto_fallback_rows, "vi", desc_fallback
    return [], "", desc_fallback

def recognize_caption_rows(request, mode, folder):
    clip_duration = round(request["end"] - request["start"], 3)
    if clip_duration > 120:
        raise ValueError("Gemini chỉ nhận dạng từng đoạn tối đa 120 giây. Hãy chọn đoạn ngắn hơn hoặc dùng lời có mốc.")
    key = _extract_valid_gemini_key(request.get("geminiKey", ""))
    if not key:
        raise ValueError("Hãy lưu mã kết nối AI trong Cài đặt Gemini để nhận dạng phụ đề.")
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
        local_audio = str(request.get("audio") or request.get("cachedAudio") or "").strip()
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
                             *(("--js-runtimes", "node", "--remote-components", "ejs:github") if shutil.which("node") else ()),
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
        fb_lines, fb_src, _ = _search_lrclib_fallback(title, artist, duration)
        if fb_lines and fb_src:
            lines, source = fb_lines, fb_src
    if not lines or not source:
        return [], ""
    end_limit = min(duration or resolved_duration or 86400, lines[-1]["time"] + 5)
    rows = []
    for index, line in enumerate(lines):
        next_time = lines[index + 1]["time"] if index + 1 < len(lines) else end_limit
        if line["text"] and line["time"] < next_time:
            rows.append({"start": line["time"], "end": next_time, "text": line["text"]})
    vietnamese_lines = sum(is_vietnamese_text(line["text"]) for line in lines)
    language = "vi" if vietnamese_lines >= 1 else ""
    return rows, language
