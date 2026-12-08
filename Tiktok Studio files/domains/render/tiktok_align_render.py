from __future__ import annotations
import argparse
from difflib import SequenceMatcher
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import site
import subprocess
import sys
from tempfile import TemporaryDirectory, gettempdir
import threading
import time
import types
import unicodedata
from urllib.request import Request, urlopen
import wave
import numpy as np

def is_hallucinated_text(text: str) -> bool:
    norm = norm_token(text)
    if not norm:
        return True
    if _HALLUCINATION_PATTERNS.search(norm):
        return True
    toks = norm.split()
    if len(toks) >= 6 and len(set(toks)) <= 2:
        return True
    return False
