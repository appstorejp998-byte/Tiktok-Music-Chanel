# -*- coding: utf-8 -*-
"""Generates 1080x1920 Atmospheric Dark Forest/Candle Bokeh Stage & Hooks FFmpeg 60FPS/320k Prefs."""
from __future__ import annotations

import json
import math
from pathlib import Path
import struct
import zlib


def _make_png_bytes(width: int, height: int, rgb_rows: list[bytes]) -> bytes:
    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw = b"".join(b"\x00" + row for row in rgb_rows)
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(raw, 6)) + _chunk(b"IEND", b"")


def ensure_dark_stage_backdrop(out_png: Path) -> Path:
    """Creates a moody dark forest twilight + warm golden bokeh 9:16 stage PNG (zero external dependencies)."""
    if out_png.is_file() and out_png.stat().st_size > 15000:
        return out_png
    out_png.parent.mkdir(parents=True, exist_ok=True)

    # Render at crisp 360x640 (upscales smoothly with natural bokeh blur in canvas & FFmpeg)
    w, h = 360, 640
    bokeh_lights = [
        (82, 438, 26, (255, 188, 92), 0.72),
        (82, 438, 9, (255, 244, 214), 0.95),
        (168, 456, 30, (255, 170, 74), 0.65),
        (168, 456, 10, (255, 240, 205), 0.92),
        (264, 444, 24, (255, 182, 88), 0.70),
        (264, 444, 8, (255, 242, 210), 0.94),
        (124, 412, 38, (245, 152, 62), 0.28),
        (225, 405, 42, (245, 158, 66), 0.25),
        (180, 180, 145, (38, 72, 82), 0.26),
    ]
    tree_x = [26, 64, 112, 154, 208, 252, 302, 338]

    rows: list[bytes] = []
    for y in range(h):
        ny = y / h
        row = bytearray(w * 3)
        # Deep nocturnal pine-slate vertical gradient
        if ny < 0.68:
            t = ny / 0.68
            br = int(10 + 12 * t)
            bg = int(18 + 20 * t)
            bb = int(24 + 22 * t)
        else:
            t = (ny - 0.68) / 0.32
            br = int(22 + 16 * (1 - t))
            bg = int(24 - 10 * t)
            bb = int(22 - 10 * t)

        for x in range(w):
            nx = x / w
            r, g, b = float(br), float(bg), float(bb)

            # Subtle misty forest vertical trunks silhouette in upper two-thirds
            if ny < 0.74:
                mist = max(0.0, 1.0 - abs(nx - 0.5) * 1.55) * (1.0 - abs(ny - 0.34) * 1.4)
                r += 11.0 * max(0.0, mist)
                g += 20.0 * max(0.0, mist)
                b += 23.0 * max(0.0, mist)
                for tx in tree_x:
                    dist_t = abs(x - tx)
                    if dist_t < 7:
                        shade = 0.52 + 0.48 * (dist_t / 7.0)
                        r *= shade
                        g *= shade
                        b *= shade

            # Warm candle glow & soft circular bokeh highlights
            for lx, ly, rad, (lr, lg, lb), alpha in bokeh_lights:
                dx = x - lx
                dy = y - ly
                d2 = dx * dx + dy * dy
                r2 = rad * rad
                if d2 < r2:
                    wgt = ((1.0 - math.sqrt(d2) / rad) ** 1.85) * alpha
                    r = r + (lr - r) * wgt
                    g = g + (lg - g) * wgt
                    b = b + (lb - b) * wgt

            # Subtle NLE dark vignette around frame edges so white/gray lyrics achieve 15:1 contrast
            vig = ((nx - 0.5) ** 2) * 1.35 + ((ny - 0.5) ** 2) * 1.15
            v_mul = max(0.32, 1.0 - vig * 0.88)
            idx = x * 3
            row[idx] = max(0, min(255, int(r * v_mul)))
            row[idx + 1] = max(0, min(255, int(g * v_mul)))
            row[idx + 2] = max(0, min(255, int(b * v_mul)))
        rows.append(bytes(row))

    out_png.write_bytes(_make_png_bytes(w, h, rows))
    return out_png


def load_nle_export_prefs(studio_dir: Path | None = None) -> dict:
    defaults = {"format": "mp4_h264_aac", "fps": 60, "resolution": "1080x1920", "audioBitrate": "320k", "phraseSnap": "-0.25s / +0.40s", "studioLock": True}
    cands = [(studio_dir or Path(__file__).resolve().parents[2]) / "nle-export-prefs.json"]
    appdata = __import__("os").environ.get("APPDATA", "")
    if appdata:
        cands.insert(0, Path(appdata) / "vhs-glass" / "nle-export-prefs.json")
        cands.append(Path(appdata) / "tiktok-music" / "nle-export-prefs.json")
    for p in cands:
        if p.is_file():
            try:
                return {**defaults, **json.loads(p.read_text("utf-8"))}
            except Exception:
                pass
    return defaults


def install_nle_ffmpeg_render_hook() -> None:
    return None
    import subprocess as _sp
    orig_run = _sp.run
    if getattr(orig_run, "_tt_nle_v43_hooked", False):
        return

    def _nle_ffmpeg_run(*args, **kwargs):
        cmd = args[0] if args else kwargs.get("args")
        if isinstance(cmd, list) and len(cmd) >= 4 and "ffmpeg" in str(cmd[0]).lower():
            # Only touch MP4 video render commands (never touch 16kHz wav audio extraction!)
            if any(str(tok).lower().endswith(".mp4") for tok in cmd[-3:]):
                prefs = load_nle_export_prefs()
                new_cmd = list(cmd)
                fps_str = str(int(prefs.get("fps") or 60))
                ab_str = str(prefs.get("audioBitrate") or "320k")
                for i in range(len(new_cmd) - 1):
                    if new_cmd[i] in ("-r", "-framerate") and str(new_cmd[i + 1]).isdigit():
                        new_cmd[i + 1] = fps_str
                    elif new_cmd[i] in ("-b:a", "-ab"):
                        new_cmd[i + 1] = ab_str
                if args:
                    args = (new_cmd, *args[1:])
                else:
                    kwargs["args"] = new_cmd
        return orig_run(*args, **kwargs)

    _nle_ffmpeg_run._tt_nle_v43_hooked = True
    _sp.run = _nle_ffmpeg_run
