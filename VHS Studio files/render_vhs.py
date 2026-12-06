import argparse
import os
from pathlib import Path
import re
import subprocess
from uuid import uuid4

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent
FFMPEG = Path(os.environ["LOCALAPPDATA"]) / "CapCut/Apps/9.9.0.4252/ffmpeg.exe"
SIZE = (1080, 1920)
FPS = 30
TEXT_WIDTH = 780
ARTWORK_SHIFT = 145
ARTWORK_SCALE = 0.93
CAPTION_POSITIONS = {"bottom": .62, "middle": .37, "high": .27}
POSTER_SCALE = SIZE[0] / 380
FONT_SCALES = {"small": 0.85, "medium": 1.0, "large": 1.18}
FONT_FAMILIES = {
    "default": ("segoeui.ttf", "segoeuib.ttf"),
    "arial": ("arial.ttf", "arialbd.ttf"),
    "times_new_roman": ("times.ttf", "timesbd.ttf"),
    "tahoma": ("tahoma.ttf", "tahomabd.ttf"),
    "calibri": ("calibri.ttf", "calibrib.ttf"),
    "cambria": ("cambria.ttc", "cambriab.ttf"),
    "verdana": ("verdana.ttf", "verdanab.ttf"),
}
MIN_FONT_SIZE, MAX_FONT_SIZE = 32, 96
THEMES = {
    "classic": {
        "rgb": (1.0, 1.0, 1.0),
        "tint": (0, 0, 0),
        "tint_alpha": 0.0,
        "title": "#ffdec1",
        "artist": "#ead0e0",
    },
    "retro_purple": {
        "rgb": (1.02, 0.82, 1.16),
        "tint": (58, 22, 92),
        "tint_alpha": 0.22,
        "title": "#f5d0fe",
        "artist": "#d8b4fe",
    },
    "midnight_neon": {
        "rgb": (0.78, 0.95, 1.15),
        "tint": (10, 25, 58),
        "tint_alpha": 0.28,
        "title": "#bae6fd",
        "artist": "#7dd3fc",
    },
    "warm_tape": {
        "rgb": (1.12, 0.96, 0.78),
        "tint": (72, 38, 12),
        "tint_alpha": 0.18,
        "title": "#fde68a",
        "artist": "#fcd34d",
    },
    "ocean_blue": {
        "rgb": (0.48, 0.95, 1.24),
        "tint": (2, 46, 67),
        "tint_alpha": 0.32,
        "title": "#ccfbf1",
        "artist": "#99f6e4",
    },
    "rose_dusk": {
        "rgb": (1.16, 0.73, 0.89),
        "tint": (100, 37, 56),
        "tint_alpha": 0.24,
        "title": "#ffe4e6",
        "artist": "#fecdd3",
    },
    "mono_tape": {
        "rgb": (0.9, 0.9, 0.9),
        "tint": (24, 24, 24),
        "tint_alpha": 0.12,
        "title": "#fafafa",
        "artist": "#dedede",
    },
}


def read_srt(path):
    def seconds(stamp):
        hours, minutes, rest = stamp.replace(",", ".").split(":")
        return 3600 * int(hours) + 60 * int(minutes) + float(rest)

    cues = []
    for block in re.split(r"\n\s*\n", path.read_text(encoding="utf-8-sig").strip()):
        number, timing, *lines = block.splitlines()
        start, end = map(seconds, timing.split(" --> "))
        if not number.isdigit() or not lines or not all(line.strip() for line in lines) or not 0 <= start < end:
            raise ValueError(f"Invalid subtitle cue in {path}: {block}")
        cues.append((start, end, "\n".join(" ".join(line.split()) for line in lines)))
    return cues


def font(size, bold=False, chinese=False, family="default"):
    fonts = Path(os.environ["WINDIR"]) / "Fonts"
    if chinese:
        face = fonts / ("msyhbd.ttc" if bold else "msyh.ttc")
        if face.is_file():
            return ImageFont.truetype(str(face), size)
    name = FONT_FAMILIES.get(family, FONT_FAMILIES["default"])[bold]
    face = fonts / name
    if not face.is_file():
        face = fonts / FONT_FAMILIES["default"][bold]
    return ImageFont.truetype(str(face), size)


def write_text(draw, text, y, size, color, bold=False, max_lines=2, *, family="default"):
    words = text.split()
    chinese = bool(re.search(r"[\u3400-\u9fff]", text))
    for points in range(size, 19, -2):
        face = font(points, bold, chinese, family)
        lines = text.splitlines()
        if max_lines == 2 and any(face.getlength(line) > TEXT_WIDTH for line in lines):
            splits = [
                (" ".join(words[:index]), " ".join(words[index:]))
                for index in range(1, len(words))
            ]
            if splits:
                lines = min(splits, key=lambda pair: max(map(face.getlength, pair)))
        if 0 < len(lines) <= max_lines and all(face.getlength(line) <= TEXT_WIDTH for line in lines):
            for i, line in enumerate(lines):
                draw.text((SIZE[0] // 2, y + i * (points + 12)), line, font=face, fill=color, anchor="mm")
            return
    raise ValueError(f"Text is too long for the VHS layout: {text}")


def apply_theme(image, theme_name="classic"):
    spec = THEMES.get(theme_name) or THEMES["classic"]
    if theme_name not in THEMES or theme_name == "classic":
        return image, spec
    if theme_name == "mono_tape":
        image = image.convert("L").convert("RGB")
    arr = np.asarray(image, dtype=np.float32)
    arr = arr * np.array(spec["rgb"], dtype=np.float32)
    alpha = spec["tint_alpha"]
    if alpha > 0:
        tint = np.array(spec["tint"], dtype=np.float32)
        arr = arr * (1.0 - alpha) + tint * alpha
    arr = np.clip(arr, 0, 255).astype("uint8")
    return Image.fromarray(arr), spec


def backdrop(title, artist, theme="classic", background_image=None):
    custom_path = Path(background_image) if background_image else None
    if custom_path and custom_path.is_file():
        with Image.open(custom_path) as custom:
            image = ImageOps.fit(custom.convert("RGB"), SIZE, method=Image.Resampling.LANCZOS)
        # Darken the lower half slightly so title, artist, and captions stay readable.
        arr = np.asarray(image, dtype=np.float32)
        grad = np.zeros((SIZE[1], 1, 1), dtype=np.float32)
        grad[880:, 0, 0] = np.linspace(0.0, 0.62, SIZE[1] - 880)
        arr = arr * (1.0 - grad)
        image = Image.fromarray(np.clip(arr, 0, 255).astype("uint8"))
    else:
        board = Image.open(ROOT / "Mau giao dien TikTok - bo 3.jpg").convert("RGB")
        pixels = np.asarray(board.crop((918, 15, 1350, 783))).copy()
        # Restore the background behind the sample title, artist, and captions.
        weight = np.linspace(0, 1, 182)[:, None, None]
        top = pixels[488, 40:392].astype(float)
        bottom = pixels[671, 40:392].astype(float)
        pixels[489:671, 40:392] = (top[None] * (1 - weight) + bottom[None] * weight).astype("uint8")
        image = Image.fromarray(pixels).resize(SIZE, Image.Resampling.LANCZOS)
        image.paste(image.crop((0, ARTWORK_SHIFT, SIZE[0], SIZE[1])), (0, 0))
        bottom_edge = image.crop((0, SIZE[1] - 1, SIZE[0], SIZE[1]))
        image.paste(bottom_edge.resize((SIZE[0], ARTWORK_SHIFT)), (0, SIZE[1] - ARTWORK_SHIFT))
        artwork_size = tuple(round(side * ARTWORK_SCALE) for side in SIZE)
        artwork = np.asarray(image.resize(artwork_size, Image.Resampling.LANCZOS))
        left = (SIZE[0] - artwork_size[0]) // 2
        image = Image.fromarray(np.pad(artwork, (
            (0, SIZE[1] - artwork_size[1]),
            (left, SIZE[0] - artwork_size[0] - left),
            (0, 0),
        ), mode="edge"))
    image, spec = apply_theme(image, theme)
    draw = ImageDraw.Draw(image)
    if title.strip():
        write_text(draw, title, 1035, 52, spec["title"], True)
    if artist.strip():
        write_text(draw, artist, 1140, 44, spec["artist"], True, max_lines=1)
    return image


def poster_lines(text, face, width):
    lines = []
    for paragraph in text.splitlines():
        line = ""
        for word in paragraph.split():
            candidate = f"{line} {word}" if line else word
            if line and face.getlength(candidate) > width:
                lines.append(line)
                line = word
            else:
                line = candidate
        if line:
            lines.append(line)
    return lines


def poster_text(layer, blocks, shadow):
    mask = Image.new("L", layer.size)
    draw = ImageDraw.Draw(mask)
    for lines, face, color, y, height in blocks:
        for index, line in enumerate(lines):
            draw.text((layer.width / 2, y + (index + .5) * height), line,
                      font=face, fill=255, anchor="mm")
    offset = Image.new("L", layer.size)
    offset.paste(mask, (0, shadow))
    shade = Image.new("RGBA", layer.size)
    shade.putalpha(offset.filter(ImageFilter.GaussianBlur(shadow * 2)))
    layer.alpha_composite(shade)
    draw = ImageDraw.Draw(layer)
    for lines, face, color, y, height in blocks:
        for index, line in enumerate(lines):
            draw.text((layer.width / 2, y + (index + .5) * height), line,
                      font=face, fill=color, anchor="mm")


def render(args):
    english = read_srt(args.original) if args.original else []
    vietnamese = read_srt(args.translation) if args.translation else []
    timings = [(start, end) for start, end, _ in vietnamese]
    if args.original and timings != [(start, end) for start, end, _ in english]:
        raise ValueError("Both SRT files must have matching timestamps.")
    if any(a[1] > b[0] for a, b in zip(timings, timings[1:])) or (timings and timings[-1][1] > args.duration):
        raise ValueError("Subtitle cues must be ordered, non-overlapping, and within the clip.")

    theme = getattr(args, "theme", "classic") or "classic"
    background_image = getattr(args, "background_image", None)
    font_scale_name = getattr(args, "font_scale", "medium") or "medium"
    font_family = getattr(args, "font_family", "default") or "default"
    font_size = getattr(args, "font_size", None)
    subtitle_position = getattr(args, "subtitle_position", "bottom") or "bottom"
    caption_top = round(SIZE[1] * CAPTION_POSITIONS.get(subtitle_position, .62))
    scale = FONT_SCALES.get(font_scale_name, 1.0)
    orig_size = max(20, round(46 * scale))
    trans_size = max(20, round(61 * scale))
    if type(font_size) is int and MIN_FONT_SIZE <= font_size <= MAX_FONT_SIZE:
        orig_size = round(font_size * 46 / 61)
        trans_size = font_size
    spec = THEMES.get(theme) or THEMES["classic"]

    base = backdrop("", "", theme=theme, background_image=background_image)
    scanlines = ImageDraw.Draw(base, "RGBA")
    for row in range(round(SIZE[1] / POSTER_SCALE / 4)):
        y = round((row * 4 + 3) * POSTER_SCALE)
        scanlines.rectangle((0, y, SIZE[0] - 1, round(y + POSTER_SCALE) - 1), fill=(255, 255, 255, 8))

    inset = round(SIZE[0] * .05)
    width = SIZE[0] - 2 * inset
    meta = Image.new("RGBA", (width, 200))
    title_face = font(round(15 * POSTER_SCALE), True, bool(re.search(r"[\u3400-\u9fff]", args.title)))
    artist_face = font(round(13 * POSTER_SCALE), chinese=bool(re.search(r"[\u3400-\u9fff]", args.artist)))
    title_lines = poster_lines(args.title, title_face, width)[:2]
    title_height = 15 * POSTER_SCALE * 1.1
    poster_text(meta, [
        (title_lines, title_face, spec["title"], 8, title_height),
        (poster_lines(args.artist, artist_face, width)[:1], artist_face, spec["artist"],
         8 + len(title_lines) * title_height + 3 * POSTER_SCALE, 13 * POSTER_SCALE * 1.45),
    ], round(POSTER_SCALE))
    base.paste(meta, (inset, round(SIZE[1] * .53) - 8), meta)

    progress = getattr(args, "show_subtitle_progress", True)
    padding_x = round(8 * POSTER_SCALE)
    padding_y = round(6 * POSTER_SCALE)
    bar_width = width - 2 * padding_x
    bar_height = round(2.5 * POSTER_SCALE)
    bar = Image.new("RGB", (bar_width, bar_height))
    bar_draw = ImageDraw.Draw(bar)
    for x in range(bar_width):
        fraction = x / (bar_width - 1)
        color = tuple(round(a + (b - a) * fraction) for a, b in zip((56, 189, 248), (253, 186, 116)))
        bar_draw.line((x, 0, x, bar_height - 1), fill=color)
    caption_layers = []
    for index, second in enumerate(vietnamese):
        blocks = []
        y = padding_y
        texts = [(second[2], trans_size, "#fff1df", True)]
        if english:
            texts.insert(0, (english[index][2], orig_size, "#ead0e0", False))
        for value, size, color, bold in texts:
            face = font(size, bold, bool(re.search(r"[\u3400-\u9fff]", value)), font_family)
            lines = poster_lines(value, face, bar_width)
            height = size * 1.45
            blocks.append((lines, face, color, y, height))
            y += len(lines) * height + 5 * POSTER_SCALE
        y -= 5 * POSTER_SCALE
        bar_y = round(y + 6 * POSTER_SCALE)
        panel_height = bar_y + bar_height if progress else round(y)
        caption = Image.new("RGBA", (width, panel_height + padding_y))
        ImageDraw.Draw(caption).rounded_rectangle((0, 0, width - 1, caption.height - 1),
                                                  round(10 * POSTER_SCALE), fill=(10, 8, 18, 115))
        poster_text(caption, blocks, round(2 * POSTER_SCALE))
        start, end = second[:2]
        cue_origin = getattr(args, "first_cue_progress_start", None) if index == 0 else None
        progress_start = min(cue_origin, start) if cue_origin is not None else start
        caption_layers.append((start, end, progress_start, caption, bar_y))

    def frame_at(time):
        frame = base.copy()
        for start, end, progress_start, caption, bar_y in caption_layers:
            if start <= time < end:
                frame.paste(caption, (inset, caption_top), caption)
                span = round(bar_width * (time - progress_start) / (end - progress_start)) if progress else 0
                if span:
                    frame.paste(bar.resize((span, bar_height)), ((SIZE[0] - span) // 2, caption_top + bar_y))
                break
        return frame

    if args.preview is not None:
        frame_at(args.preview).resize((270, 480), Image.Resampling.LANCZOS).save(args.output, format="PNG")
        return

    args.output = args.output.resolve()
    # Create the staged file beside the output so it inherits the workspace permissions.
    staged = args.output.with_name(f".{uuid4().hex}.mp4")
    try:
        command = [str(FFMPEG), "-hide_banner", "-loglevel", "error",
                   "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", "1080x1920",
                   "-framerate", str(FPS), "-i", "-"]
        if args.audio:
            command.extend(["-i", str(args.audio)])
        command.extend(["-map", "0:v:0"])
        if args.audio:
            command.extend(["-map", "1:a:0", "-c:a", "aac", "-b:a", "192k"])
        command.extend(["-t", str(args.duration), "-pix_fmt", "yuv420p", "-c:v", "h264_mf",
                        "-b:v", "8M", "-movflags", "+faststart", str(staged)])
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
            for index in range(round(args.duration * FPS)):
                encoder.stdin.write(frame_at(index / FPS).tobytes())
            encoder.stdin.close()
            if encoder.wait():
                raise RuntimeError("FFmpeg could not encode the VHS clip.")
        staged.replace(args.output)
    finally:
        staged.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Render the VHS template with two synced SRT files.")
    parser.add_argument("title")
    parser.add_argument("artist")
    parser.add_argument("original", type=Path)
    parser.add_argument("translation", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--duration", type=float, required=True)
    parser.add_argument("--audio", type=Path, help="Optional audio already cut to the same starting point.")
    parser.add_argument("--preview", type=float, help="Save a PNG at this time instead of rendering video.")
    parser.add_argument("--font-scale", choices=tuple(FONT_SCALES), default="medium")
    parser.add_argument("--font-family", choices=tuple(FONT_FAMILIES), default="default")
    parser.add_argument("--font-size", type=int, choices=range(MIN_FONT_SIZE, MAX_FONT_SIZE + 1),
                        metavar=f"{MIN_FONT_SIZE}–{MAX_FONT_SIZE}")
    parser.add_argument("--subtitle-position", choices=tuple(CAPTION_POSITIONS), default="bottom")
    parser.add_argument("--no-subtitle-progress", dest="show_subtitle_progress", action="store_false")
    parser.add_argument("--theme", choices=tuple(THEMES), default="classic")
    parser.add_argument("--background-image", type=Path, default=None)
    render(parser.parse_args())
