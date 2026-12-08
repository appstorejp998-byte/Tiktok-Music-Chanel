# -*- coding: utf-8 -*-
# === MODULAR_FACADE_V25 ===
from __future__ import annotations
import sys as _sys
from pathlib import Path as _Path
if str(_Path(__file__).resolve().parent) not in _sys.path: _sys.path.insert(0, str(_Path(__file__).resolve().parent))
from base64 import b64encode
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen
from tiktok_media import (clean_recording_title, deezer_metadata_hint, download_soundcloud_recording, download_youtube_recording, fast_youtube_innertube_search, fast_ytdlp_search, ipv4_urlopen, recording_matches, spotify_oembed_track)
from tiktok_common import (NUMBER, TEXT, _REUP_TAG_RE, _fast_lookup, _strip_noise_tags, lookup, normalized, schema, similarity, simplified_lyrics, stamp, title_matches)

_DOMAIN_MODS = []
from domains.media import tiktok_search_media_1 as _tiktok_search_media_1
_DOMAIN_MODS.append(_tiktok_search_media_1)
from domains.media import tiktok_search_media_2 as _tiktok_search_media_2
_DOMAIN_MODS.append(_tiktok_search_media_2)
from domains.discovery import tiktok_search_discovery as _tiktok_search_discovery
_DOMAIN_MODS.append(_tiktok_search_discovery)
from domains.subtitles import tiktok_search_subtitles as _tiktok_search_subtitles
_DOMAIN_MODS.append(_tiktok_search_subtitles)
for _m in _DOMAIN_MODS:
    globals().update({k: v for k, v in vars(_m).items() if not k.startswith('_') or k.startswith('_') and callable(v) and not k.startswith('__')})
def _sync_domains():
    _g = {k: v for k, v in globals().items() if not k.startswith('__')}
    for _m in _DOMAIN_MODS: vars(_m).update(_g)
_sync_domains()

SOUNDCLOUD_FORMAT = "bestaudio[format_id!*=preview]"

_sync_domains()
_QUERY_NOISE_WORDS = {
    "official", "audio", "video", "mv", "music", "lyric", "lyrics", "vietsub", "viet", "sub",
    "karaoke", "visualizer", "hd", "4k", "hq", "full", "ost",
}

_sync_domains()
