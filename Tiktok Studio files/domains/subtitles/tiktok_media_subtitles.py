from __future__ import annotations
import shutil
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
from pathlib import Path
import re
import socket
import ssl
import unicodedata
from urllib.parse import quote, urlencode
from urllib.request import HTTPSHandler, Request, build_opener

def clean_recording_title(title, artist=""):
    cleaned = str(title or "").strip()
    while True:
        updated = _SUFFIX_RE.sub("", cleaned).strip()
        if updated == cleaned:
            break
        cleaned = updated
    cleaned = re.sub(r"\s*\|\s*official\s+mv\s*$", "", cleaned, flags=re.I).strip()
    if artist and " - " in cleaned:
        left, right = cleaned.split(" - ", 1)
        artist_norm = _norm(artist)
        primary_norm = _norm(artist.partition(",")[0])
        left_norm = _norm(left)
        if left_norm and left_norm in (artist_norm, primary_norm):
            cleaned = right.strip()
    return cleaned or str(title or "").strip()
