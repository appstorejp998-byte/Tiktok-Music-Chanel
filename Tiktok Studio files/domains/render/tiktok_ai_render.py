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
    _custom_base = re.sub(r'\s*-\s*Tiktok\s*Music\s*$', "", str(data.get("outputBaseName") or "").strip(), flags=re.I).strip()
    _raw_label = _custom_base if _custom_base else f"{data['title']} - {data['artist']}"
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", _raw_label).strip(" .")[:100] or "Tiktok Music"
    output_dir = Path(os.environ["TIKTOK_OUTPUT_DIR"]) if os.environ.get("TIKTOK_OUTPUT_DIR") else (ROOT.parent / "Video Tiktok")
    output_dir.mkdir(parents=True, exist_ok=True)
    index = 1
    while True:
        suffix = "" if index == 1 else f" ({index})"
        output = output_dir / f"{name}{suffix} - Tiktok.mp4"
        reservation = output.with_suffix(".lock")
        try:
            reservation.touch(exist_ok=False)
        except FileExistsError:
            index += 1
            continue

        try:
            related = (output, output.with_name(f"{output.stem} - co nhac.mp4"),
                       output.with_suffix(".txt"), output.with_suffix(".srt"))
            if not any(os.path.lexists(file) for file in related):
                return _render_video_files(data, folder, output, audio, audio_url, gui, auto_audio,
                                           track, prepared_audio, recording_id)
        finally:
            reservation.unlink(missing_ok=True)
        index += 1


def _render_video_files(data, folder, output, audio, audio_url, gui, auto_audio,
                        track, prepared_audio, recording_id):
    output_dir = output.parent
    _validate_render_data(data)
    if data["error"]:
        raise ValueError(data["error"])
    if not 0.5 <= data["duration"] or not (data["cues"] or prepared_audio or data.get("allowEmptyCaptions")):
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

    render_target = folder / "silent.mp4" if export_mode == "audio_only" else output
    render(SimpleNamespace(**files, title=data["title"], artist=data["artist"],
                           duration=data["duration"], audio=None, output=render_target, preview=None,
                           font_scale=font_scale, font_family=data.get("fontFamily"),
                           font_size=data.get("fontSize"), subtitle_position=subtitle_position,
                           show_subtitle_progress=data.get("showSubtitleProgress") is not False,
                           report_export_progress=data.get("reportExportProgress", False),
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
        if data.get("reportExportProgress"):
            print('EXPORT_PROGRESS {"percent": 94, "stage": "mux"}', flush=True)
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
                try:
                    from domains.render.nle_dark_backdrop import load_nle_export_prefs as _lp
                    _mux_ab = str(_lp().get("audioBitrate") or "320k")
                except Exception:
                    _mux_ab = "320k"
                mux_args.extend(["-c:a", "aac", "-b:a", _mux_ab, "-movflags", "+faststart", staged])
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

def export_cover(request):
    title = str(request.get("title") or "").strip()
    artist = str(request.get("artist") or "").strip()
    theme = request.get("theme") or "classic"
    background_image = request.get("backgroundImage") or None
    image = backdrop(title, artist, theme=theme, background_image=background_image)
    output_dir = Path(os.environ["TIKTOK_OUTPUT_DIR"]) if os.environ.get("TIKTOK_OUTPUT_DIR") else (ROOT.parent / "Video Tiktok")
    output_dir.mkdir(parents=True, exist_ok=True)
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
