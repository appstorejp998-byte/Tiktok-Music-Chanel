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
    """Snap caption timestamps via Warm GPU ONLY when local audio is already ready (zero remote stream stalls)."""
    lines = result.get("lines") or []
    if not any(str(l.get("text") or "").strip() for l in lines):
        return result
    work_folder = Path(request["folder"]) if request.get("folder") else None
    tl_wav = (work_folder / "timeline.wav") if work_folder else None
    full_rec = (work_folder / "recording") if work_folder else None
    audio_path = str(request.get("audio") or request.get("cachedAudio") or "").strip()
    if (not audio_path or not Path(audio_path).is_file()) and tl_wav and tl_wav.is_file():
        audio_path = str(tl_wav)
    elif (not audio_path or not Path(audio_path).is_file()) and full_rec and full_rec.is_file():
        audio_path = str(full_rec)
    if not (audio_path and Path(audio_path).is_file()):
        return result
    try:
        from tiktok_align import DAEMON_INFO_FILE, call_gpu_daemon_or_local
        if not DAEMON_INFO_FILE.is_file():
            return result
        align_req = {
            "audio": audio_path,
            "streamUrl": "",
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






# === VOCAL_SYNC_ENGINE_V35 ===
try:
    import sys as _vs_s
    from pathlib import Path as _VsP
    _sr = next((p for p in (_VsP(__file__).resolve().parent, *_VsP(__file__).resolve().parents) if (p / 'domains' / 'align' / 'vocal_sync_engine.py').is_file()), None)
    if _sr and str(_sr) not in _vs_s.path: _vs_s.path.insert(0, str(_sr))
    from domains.align.vocal_sync_engine import install_vocal_whisper_hook as _vh, wrap_align_functions_in_dict as _vw
    _vh(); _vw(globals())
    if '_sync_domains' in globals() and callable(globals()['_sync_domains']): globals()['_sync_domains']()
except Exception:
    pass
# === END_VOCAL_SYNC_ENGINE_V35 ===
