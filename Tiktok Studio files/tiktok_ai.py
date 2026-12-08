# -*- coding: utf-8 -*-
# === MODULAR_FACADE_V25 ===
from __future__ import annotations
import sys as _sys
from pathlib import Path as _Path
if str(_Path(__file__).resolve().parent) not in _sys.path: _sys.path.insert(0, str(_Path(__file__).resolve().parent))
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

_DOMAIN_MODS = []
from domains.media import tiktok_ai_media_1 as _tiktok_ai_media_1
_DOMAIN_MODS.append(_tiktok_ai_media_1)
from domains.media import tiktok_ai_media_2 as _tiktok_ai_media_2
_DOMAIN_MODS.append(_tiktok_ai_media_2)
from domains.media import tiktok_ai_media_3 as _tiktok_ai_media_3
_DOMAIN_MODS.append(_tiktok_ai_media_3)
from domains.render import tiktok_ai_render as _tiktok_ai_render
_DOMAIN_MODS.append(_tiktok_ai_render)
from domains.discovery import tiktok_ai_discovery as _tiktok_ai_discovery
_DOMAIN_MODS.append(_tiktok_ai_discovery)
from domains.subtitles import tiktok_ai_subtitles_1 as _tiktok_ai_subtitles_1
_DOMAIN_MODS.append(_tiktok_ai_subtitles_1)
from domains.subtitles import tiktok_ai_subtitles_2 as _tiktok_ai_subtitles_2
_DOMAIN_MODS.append(_tiktok_ai_subtitles_2)
from domains.align import tiktok_ai_align as _tiktok_ai_align
_DOMAIN_MODS.append(_tiktok_ai_align)
for _m in _DOMAIN_MODS:
    globals().update({k: v for k, v in vars(_m).items() if not k.startswith('_') or k.startswith('_') and callable(v) and not k.startswith('__')})
def _sync_domains():
    _g = {k: v for k, v in globals().items() if not k.startswith('__')}
    for _m in _DOMAIN_MODS: vars(_m).update(_g)
_sync_domains()

class RecordingRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        address = urlsplit(newurl)
        if address.scheme not in ("http", "https") or not _public_hostname(address.hostname):
            raise ValueError("Link chuyển hướng đến địa chỉ không được hỗ trợ.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)

_sync_domains()
_VI_EXCLUSIVE_RE = re.compile(
    r"[ăđơưảãạằẳẵắặầẩẫấậẻẽẹềểễếệỉĩịỏõọồổỗốộờởỡớợủũụừửữứựỳỷỹỵ]",
    re.I,
)

_sync_domains()
_VI_TONE_LATIN_RE = re.compile(r"[àáâêôòóùúìíý]", re.I)

_sync_domains()
_VI_COMMON_WORDS_RE = re.compile(
    r"\b(?:anh|em|tình|yêu|không|buông|tìm|đêm|ngày|mùa|đông|xuân|thu|hạ|"
    r"nắng|mưa|gió|mây|trời|đời|lòng|tim|nhớ|thương|buồn|vui|khóc|cười|"
    r"mãi|xa|gần|bên|cùng|cho|của|với|những|một|người|ta|mình|nhau|sầu|mộng)\b",
    re.I,
)

_sync_domains()
_LRC_TAG_RE = re.compile(r"\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]")

_sync_domains()
_YT_NOISE_SEG_RE = re.compile(
    r"^(?:\[\s*(?:âm\s*nhạc|nhạc|music|applause|vỗ\s*tay|tiếng\s*vỗ\s*tay|instrumental)\s*\]|[♪♫♬]+)$",
    re.I,
)

_sync_domains()
MAX_AUDIO_FILE_BYTES = 250 * 1024 * 1024

_sync_domains()
_DANGLING_EN_END_RE = re.compile(
    r"\b(?:i|you|we|he|she|they|i'll|you'll|we'll|i'm|you're|we're|to|of|in|on|at|for|with|by|from|that|which|who|be|still\s+be|am|is|are|was|were|will|would|can|could|should|the|a|an|my|your|our|his|her|and|or|but)$",
    re.I,
)

_sync_domains()
class NoCaptionsError(ValueError):
    pass

_sync_domains()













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


# === STUDIO_TURBO_LOCK_V40 ===
try:
    import sys as _st40_s
    from pathlib import Path as _St40P
    _r40 = next((p for p in (_St40P(__file__).resolve().parent, *_St40P(__file__).resolve().parents) if (p / 'domains' / 'media' / 'studio_track_lock.py').is_file()), None)
    if _r40 and str(_r40) not in _st40_s.path: _st40_s.path.insert(0, str(_r40))
    from domains.media.studio_track_lock import install_studio_media_hooks as _inst_m40
    _inst_m40()
except Exception:
    pass
# === END_STUDIO_TURBO_LOCK_V40 ===

_sync_domains()
if __name__ == "__main__":
    try:
        main()
    except subprocess.TimeoutExpired:
        print("Codex chưa trả kết quả sau 5 phút. Hãy thử lại với tên bài và nghệ sĩ.", file=sys.stderr)
        sys.exit(1)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)

