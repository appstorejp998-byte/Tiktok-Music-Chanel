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

def _parse_duration_text(text):
    raw = str(text or "").strip()
    if not raw or not re.fullmatch(r"\d{1,2}:\d{2}(?::\d{2})?", raw):
        return 0
    parts = [int(p) for p in raw.split(":")]
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    return parts[0] * 3600 + parts[1] * 60 + parts[2]

def _runs_text(node):
    if not isinstance(node, dict):
        return ""
    if isinstance(node.get("simpleText"), str):
        return node["simpleText"].strip()
    runs = node.get("runs")
    if isinstance(runs, list):
        return "".join(str(r.get("text") or "") for r in runs if isinstance(r, dict)).strip()
    return ""
