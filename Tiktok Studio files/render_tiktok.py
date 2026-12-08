# -*- coding: utf-8 -*-
# === MODULAR_FACADE_V25 ===
from __future__ import annotations
import sys as _sys
from pathlib import Path as _Path
if str(_Path(__file__).resolve().parent) not in _sys.path: _sys.path.insert(0, str(_Path(__file__).resolve().parent))
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
from uuid import uuid4
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

_DOMAIN_MODS = []
from domains.media import render_tiktok_media as _render_tiktok_media
_DOMAIN_MODS.append(_render_tiktok_media)
from domains.render import render_tiktok_render as _render_tiktok_render
_DOMAIN_MODS.append(_render_tiktok_render)
for _m in _DOMAIN_MODS:
    globals().update({k: v for k, v in vars(_m).items() if not k.startswith('_') or k.startswith('_') and callable(v) and not k.startswith('__')})
def _sync_domains():
    _g = {k: v for k, v in globals().items() if not k.startswith('__')}
    for _m in _DOMAIN_MODS: vars(_m).update(_g)
_sync_domains()

Image.MAX_IMAGE_PIXELS = 40_000_000

_sync_domains()
MAX_BG_IMAGE_BYTES = 25 * 1024 * 1024

_sync_domains()
MAX_BG_DIMENSION = 8192

_sync_domains()
ROOT = Path(__file__).resolve().parent

_sync_domains()
FFMPEG = find_ffmpeg()

_sync_domains()
SIZE = (1080, 1920)

_sync_domains()
FPS = 30

_sync_domains()
TEXT_WIDTH = 780

_sync_domains()
ARTWORK_SHIFT = 145

_sync_domains()
ARTWORK_SCALE = 0.93

_sync_domains()
CAPTION_POSITIONS = {"bottom": .60, "middle": .37, "high": .27}

_sync_domains()
POSTER_SCALE = SIZE[0] / 380

_sync_domains()
FONT_SCALES = {"small": 0.85, "medium": 1.0, "large": 1.18}

_sync_domains()
FONT_FAMILIES = {
    "default": ("segoeui.ttf", "segoeuib.ttf"),
    "arial": ("arial.ttf", "arialbd.ttf"),
    "times_new_roman": ("times.ttf", "timesbd.ttf"),
    "tahoma": ("tahoma.ttf", "tahomabd.ttf"),
    "calibri": ("calibri.ttf", "calibrib.ttf"),
    "cambria": ("cambria.ttc", "cambriab.ttf"),
    "verdana": ("verdana.ttf", "verdanab.ttf"),
}

_sync_domains()
MIN_FONT_SIZE, MAX_FONT_SIZE = 32, 96

_sync_domains()
THEMES = {
    "classic": {"rgb": (1.0, 1.0, 1.0), "tint": (0, 0, 0), "tint_alpha": 0.0, "title": "#ffdec1", "artist": "#ead0e0"},
    "retro_purple": {"rgb": (1.02, 0.82, 1.16), "tint": (58, 22, 92), "tint_alpha": 0.22, "title": "#f5d0fe", "artist": "#d8b4fe"},
    "midnight_neon": {"rgb": (0.78, 0.95, 1.15), "tint": (10, 25, 58), "tint_alpha": 0.28, "title": "#bae6fd", "artist": "#7dd3fc"},
    "warm_tape": {"rgb": (1.12, 0.96, 0.78), "tint": (72, 38, 12), "tint_alpha": 0.18, "title": "#fde68a", "artist": "#fcd34d"},
    "ocean_blue": {"rgb": (0.48, 0.95, 1.24), "tint": (2, 46, 67), "tint_alpha": 0.32, "title": "#ccfbf1", "artist": "#99f6e4"},
    "rose_dusk": {"rgb": (1.16, 0.73, 0.89), "tint": (100, 37, 56), "tint_alpha": 0.24, "title": "#ffe4e6", "artist": "#fecdd3"},
    "mono_tape": {"rgb": (0.9, 0.9, 0.9), "tint": (24, 24, 24), "tint_alpha": 0.12, "title": "#fafafa", "artist": "#dedede"},
}

_sync_domains()
_sync_domains()



# === NLE_RENDER_HOOK_V43 ===
try:
    import sys as _nle_s
    from pathlib import Path as _NleP
    _nr = _NleP(__file__).resolve().parent
    if str(_nr) not in _nle_s.path: _nle_s.path.insert(0, str(_nr))
    from domains.render.nle_dark_backdrop import install_nle_ffmpeg_render_hook as _inst_nle43
    _inst_nle43()
except Exception:
    pass
# === END_NLE_RENDER_HOOK_V43 ===

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Render the Tiktok template with two synced SRT files.")
    parser.add_argument("title")
    parser.add_argument("artist")
    parser.add_argument("original", type=Path)
    parser.add_argument("translation", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--duration", type=float, required=True)
    parser.add_argument("--audio", type=Path)
    parser.add_argument("--preview", type=float)
    parser.add_argument("--font-scale", choices=tuple(FONT_SCALES), default="medium")
    parser.add_argument("--font-family", choices=tuple(FONT_FAMILIES), default="default")
    parser.add_argument("--font-size", type=int, choices=range(MIN_FONT_SIZE, MAX_FONT_SIZE + 1))
    parser.add_argument("--subtitle-position", choices=tuple(CAPTION_POSITIONS), default="bottom")
    parser.add_argument("--no-subtitle-progress", dest="show_subtitle_progress", action="store_false")
    parser.add_argument("--theme", choices=tuple(THEMES), default="classic")
    parser.add_argument("--background-image", type=Path, default=None)
    render(parser.parse_args())

