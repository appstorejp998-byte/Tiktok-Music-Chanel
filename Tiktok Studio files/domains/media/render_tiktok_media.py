from __future__ import annotations
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
from uuid import uuid4
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

def find_ffmpeg():
    env_override = (os.environ.get("TIKTOK_FFMPEG", "") or os.environ.get("VHS_FFMPEG", "")).strip()
    if env_override and Path(env_override).is_file():
        return Path(env_override)
    for bundled in (
        ROOT / "ffmpeg" / "ffmpeg.exe",
        ROOT / "ffmpeg.exe",
        ROOT.parent / "ffmpeg" / "ffmpeg.exe",
        ROOT.parent / "ffmpeg.exe",
    ):
        if bundled.is_file():
            return bundled
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return Path(system_ffmpeg)
    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        winget_dir = Path(local_app) / "Microsoft" / "WinGet" / "Packages"
        if winget_dir.is_dir():
            wg_bins = sorted(winget_dir.glob("*FFmpeg*/**/bin/ffmpeg.exe"), key=lambda p: p.stat().st_mtime, reverse=True)
            if wg_bins:
                return wg_bins[0]
    try:
        import imageio_ffmpeg
        io_ff = Path(imageio_ffmpeg.get_ffmpeg_exe())
        if io_ff.is_file():
            return io_ff
    except Exception:
        pass
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    if local_app_data:
        apps_dir = Path(local_app_data) / "CapCut" / "Apps"
        if apps_dir.is_dir():
            found = sorted(apps_dir.glob("*/ffmpeg.exe"), key=lambda p: p.stat().st_mtime, reverse=True)
            if found:
                return found[0]
        return apps_dir / "9.9.0.4252" / "ffmpeg.exe"
    return Path("ffmpeg")

def read_srt(path):
    def seconds(stamp):
        hours, minutes, rest = stamp.strip().replace(",", ".").split(":")
        return 3600 * int(hours) + 60 * int(minutes) + float(rest)

    content = path.read_text(encoding="utf-8-sig").strip()
    if not content:
        return []
    cues = []
    for block in re.split(r"\r?\n\s*\r?\n", content):
        if not block.strip():
            continue
        raw_lines = block.splitlines()
        if len(raw_lines) < 3 or " --> " not in raw_lines[1]:
            raise ValueError(f"Invalid subtitle cue in {path}: {block}")
        number, timing, *lines = raw_lines
        start, end = map(seconds, timing.split(" --> ", 1))
        if not number.strip().isdigit() or not lines or not all(line.strip() for line in lines) or not 0 <= start < end:
            raise ValueError(f"Invalid subtitle cue in {path}: {block}")
        cues.append((start, end, "\n".join(" ".join(line.split()) for line in lines)))
    return cues

def _split_long_token(token, face, width):
    if face.getlength(token) <= width:
        return [token]
    parts, current = [], ""
    for ch in token:
        if current and face.getlength(current + ch) > width:
            parts.append(current)
            current = ch
        else:
            current += ch
    if current:
        parts.append(current)
    return parts

def _truncate_line(line, face, width):
    if face.getlength(line) <= width:
        return line
    if face.getlength("...") > width:
        return ""
    trimmed = line
    while trimmed and face.getlength(trimmed + "...") > width:
        trimmed = trimmed[:-1]
    return trimmed.rstrip() + "..."

def apply_theme(image, theme_name="classic"):
    spec = THEMES.get(theme_name) or THEMES["classic"]
    if theme_name not in THEMES or theme_name == "classic":
        return image, spec
    if theme_name == "mono_tape":
        image = image.convert("L").convert("RGB")
    arr = np.asarray(image, dtype=np.float32) * np.array(spec["rgb"], dtype=np.float32)
    alpha = spec["tint_alpha"]
    if alpha > 0:
        arr = arr * (1.0 - alpha) + np.array(spec["tint"], dtype=np.float32) * alpha
    return Image.fromarray(np.clip(arr, 0, 255).astype("uint8")), spec

def backdrop(title, artist, theme="classic", background_image=None):
    custom_path = Path(background_image) if background_image else None
    if custom_path and custom_path.is_file():
        if custom_path.stat().st_size > MAX_BG_IMAGE_BYTES:
            raise ValueError("Ảnh nền quá lớn (tối đa 25 MB).")
        with Image.open(custom_path) as custom:
            if custom.width > MAX_BG_DIMENSION or custom.height > MAX_BG_DIMENSION:
                raise ValueError(f"Kích thước ảnh nền vượt quá giới hạn {MAX_BG_DIMENSION}px.")
            image = ImageOps.fit(custom.convert("RGB"), SIZE, method=Image.Resampling.LANCZOS)
        arr = np.asarray(image, dtype=np.float32)
        grad = np.zeros((SIZE[1], 1, 1), dtype=np.float32)
        grad[880:, 0, 0] = np.linspace(0.0, 0.62, SIZE[1] - 880)
        image = Image.fromarray(np.clip(arr * (1.0 - grad), 0, 255).astype("uint8"))
    else:
        board = Image.open(ROOT / "Mau giao dien TikTok - bo 3.jpg").convert("RGB")
        pixels = np.asarray(board.crop((918, 15, 1350, 783))).copy()
        weight = np.linspace(0, 1, 182)[:, None, None]
        top, bottom = pixels[488, 40:392].astype(float), pixels[671, 40:392].astype(float)
        pixels[489:671, 40:392] = (top[None] * (1 - weight) + bottom[None] * weight).astype("uint8")
        image = Image.fromarray(pixels).resize(SIZE, Image.Resampling.LANCZOS)
        image.paste(image.crop((0, ARTWORK_SHIFT, SIZE[0], SIZE[1])), (0, 0))
        bottom_edge = image.crop((0, SIZE[1] - 1, SIZE[0], SIZE[1]))
        image.paste(bottom_edge.resize((SIZE[0], ARTWORK_SHIFT)), (0, SIZE[1] - ARTWORK_SHIFT))
        artwork_size = tuple(round(side * ARTWORK_SCALE) for side in SIZE)
        artwork = np.asarray(image.resize(artwork_size, Image.Resampling.LANCZOS))
        left = (SIZE[0] - artwork_size[0]) // 2
        image = Image.fromarray(np.pad(artwork, ((0, SIZE[1] - artwork_size[1]), (left, SIZE[0] - artwork_size[0] - left), (0, 0)), mode="edge"))
    image, spec = apply_theme(image, theme)
    draw = ImageDraw.Draw(image)
    if title.strip():
        write_text(draw, title, 1035, 52, spec["title"], True)
    if artist.strip():
        write_text(draw, artist, 1140, 44, spec["artist"], True, max_lines=1)
    return image

def _build_ffmpeg_command(video_codec_args, audio, duration, staged):
    command = [
        str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", f"{SIZE[0]}x{SIZE[1]}",
        "-framerate", str(FPS), "-i", "-",
    ]
    if audio:
        command.extend(["-i", str(audio)])
    command.extend(["-map", "0:v:0"])
    if audio:
        command.extend(["-map", "1:a:0", "-c:a", "aac", "-b:a", "192k"])
    command.extend(["-t", str(duration), "-pix_fmt", "yuv420p", *video_codec_args, "-movflags", "+faststart", str(staged)])
    return command
