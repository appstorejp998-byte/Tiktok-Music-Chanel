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

def font(size, bold=False, chinese=False, family="default"):
    windir = os.environ.get("WINDIR")
    if windir:
        fonts = Path(windir) / "Fonts"
        if chinese:
            face = fonts / ("msyhbd.ttc" if bold else "msyh.ttc")
            if face.is_file():
                return ImageFont.truetype(str(face), size)
        name = FONT_FAMILIES.get(family, FONT_FAMILIES["default"])[bold]
        face = fonts / name
        if not face.is_file():
            face = fonts / FONT_FAMILIES["default"][bold]
        if face.is_file():
            return ImageFont.truetype(str(face), size)
    return ImageFont.load_default()

def poster_lines(text, face, width, max_lines=None):
    lines = []
    for paragraph in text.splitlines():
        p_lines = []
        line = ""
        words = paragraph.split()
        for word in words:
            for piece in _split_long_token(word, face, width):
                candidate = f"{line} {piece}" if line else piece
                if line and face.getlength(candidate) > width:
                    p_lines.append(line)
                    line = piece
                else:
                    line = candidate
        if line:
            p_lines.append(line)
        # Can deu do dai 2 dong khi 1 cau tu ngat xuong 2 hang (tranh don sat mep phai & rot 1 chu le)
        if len(p_lines) == 2 and len(words) >= 3:
            valid = []
            for i in range(1, len(words)):
                l1, l2 = " ".join(words[:i]), " ".join(words[i:])
                w1, w2 = face.getlength(l1), face.getlength(l2)
                if w1 <= width and w2 <= width:
                    valid.append((max(w1, w2), abs(w1 - w2), [l1, l2]))
            if valid:
                p_lines = min(valid)[2]
        lines.extend(p_lines)
    if max_lines is not None and len(lines) > max_lines:
        clipped = lines[:max_lines]
        clipped[-1] = _truncate_line(clipped[-1] + " " + lines[max_lines], face, width)
        return clipped
    return lines

def write_text(draw, text, y, size, color, bold=False, max_lines=2, *, family="default"):
    words = text.split()
    chinese = bool(re.search(r"[\u3400-\u9fff\u3040-\u30ff]", text))
    for points in range(size, 19, -2):
        face = font(points, bold, chinese, family)
        lines = text.splitlines()
        if max_lines == 2 and any(face.getlength(line) > TEXT_WIDTH for line in lines):
            if len(words) > 1:
                splits = [(" ".join(words[:i]), " ".join(words[i:])) for i in range(1, len(words))]
                lines = min(splits, key=lambda pair: max(map(face.getlength, pair)))
            else:
                lines = poster_lines(text, face, TEXT_WIDTH)
        if 0 < len(lines) <= max_lines and all(face.getlength(line) <= TEXT_WIDTH for line in lines):
            for i, line in enumerate(lines):
                draw.text((SIZE[0] // 2, y + i * (points + 12)), line, font=face, fill=color, anchor="mm")
            return
    face = font(20, bold, chinese, family)
    for i, line in enumerate(poster_lines(text, face, TEXT_WIDTH, max_lines=max_lines)):
        draw.text((SIZE[0] // 2, y + i * 32), line, font=face, fill=color, anchor="mm")

def poster_text(layer, blocks, shadow):
    mask = Image.new("L", layer.size)
    draw = ImageDraw.Draw(mask)
    for lines, face, color, y, height in blocks:
        for index, line in enumerate(lines):
            draw.text((layer.width / 2, y + (index + .5) * height), line, font=face, fill=255, anchor="mm")
    offset = Image.new("L", layer.size)
    offset.paste(mask, (0, shadow))
    shade = Image.new("RGBA", layer.size)
    shade.putalpha(offset.filter(ImageFilter.GaussianBlur(shadow * 2)))
    layer.alpha_composite(shade)
    draw = ImageDraw.Draw(layer)
    for lines, face, color, y, height in blocks:
        for index, line in enumerate(lines):
            draw.text((layer.width / 2, y + (index + .5) * height), line, font=face, fill=color, anchor="mm")

def _run_ffmpeg_encode(command, frame_bytes_iter):
    with subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.PIPE) as encoder:
        broken_pipe = False
        try:
            for raw in frame_bytes_iter():
                encoder.stdin.write(raw)
        except BrokenPipeError:
            broken_pipe = True
        finally:
            try:
                if encoder.stdin and not encoder.stdin.closed:
                    encoder.stdin.close()
            except BrokenPipeError:
                broken_pipe = True
        stderr_text = encoder.stderr.read().decode("utf-8", errors="replace").strip() if encoder.stderr else ""
        returncode = encoder.wait()
        if returncode != 0 or broken_pipe:
            return False, stderr_text or f"FFmpeg exited with code {returncode}"
    return True, ""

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
    orig_size, trans_size = max(20, round(46 * scale)), max(20, round(61 * scale))
    if type(font_size) is int and MIN_FONT_SIZE <= font_size <= MAX_FONT_SIZE:
        orig_size, trans_size = round(font_size * 46 / 61), font_size
    spec = THEMES.get(theme) or THEMES["classic"]

    base = backdrop("", "", theme=theme, background_image=background_image)
    scanlines = ImageDraw.Draw(base, "RGBA")
    for row in range(round(SIZE[1] / POSTER_SCALE / 4)):
        y = round((row * 4 + 3) * POSTER_SCALE)
        scanlines.rectangle((0, y, SIZE[0] - 1, round(y + POSTER_SCALE) - 1), fill=(255, 255, 255, 8))

    inset = round(SIZE[0] * .13)
    width = SIZE[0] - 2 * inset
    meta = Image.new("RGBA", (width, 200))
    title_face = font(round(15 * POSTER_SCALE), True, bool(re.search(r"[\u3400-\u9fff\u3040-\u30ff]", args.title)))
    artist_face = font(round(13 * POSTER_SCALE), chinese=bool(re.search(r"[\u3400-\u9fff\u3040-\u30ff]", args.artist)))
    title_lines = poster_lines(args.title, title_face, width, max_lines=2)
    artist_lines = poster_lines(args.artist, artist_face, width, max_lines=1)
    title_height = 15 * POSTER_SCALE * 1.1
    poster_text(meta, [
        (title_lines, title_face, spec["title"], 8, title_height),
        (artist_lines, artist_face, spec["artist"],
         8 + len(title_lines) * title_height + 3 * POSTER_SCALE, 13 * POSTER_SCALE * 1.45),
    ], round(POSTER_SCALE))
    base.paste(meta, (inset, round(SIZE[1] * .53) - 8), meta)

    progress = getattr(args, "show_subtitle_progress", True)
    padding_x, padding_y = round(8 * POSTER_SCALE), round(6 * POSTER_SCALE)
    bar_width, bar_height = width - 2 * padding_x, round(2.5 * POSTER_SCALE)
    c0, c1 = np.array([56, 189, 248], dtype=np.float32), np.array([253, 186, 116], dtype=np.float32)
    bar_row = np.round(c0 + (c1 - c0) * np.linspace(0.0, 1.0, bar_width, dtype=np.float32)[:, None]).astype(np.uint8)
    bar = Image.fromarray(np.broadcast_to(bar_row[None, :, :], (bar_height, bar_width, 3)).copy())

    caption_layers = []
    for index, second in enumerate(vietnamese):
        blocks, y = [], padding_y
        texts = [(second[2], trans_size, "#fff1df", True)]
        if english:
            texts.insert(0, (english[index][2], orig_size, "#ead0e0", False))
        for value, size, color, bold in texts:
            face = font(size, bold, bool(re.search(r"[\u3400-\u9fff\u3040-\u30ff]", value)), font_family)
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
        composed = base.copy()
        composed.paste(caption, (inset, caption_top), caption)
        composed_arr = np.asarray(composed, dtype=np.uint8)
        caption_layers.append((start, end, progress_start, composed, composed_arr, None if progress else composed_arr.tobytes(), bar_y))

    def frame_at(time):
        for start, end, progress_start, composed, _arr, _raw, bar_y in caption_layers:
            if start <= time < end:
                frame = composed.copy()
                span = max(0, min(bar_width, round(bar_width * (time - progress_start) / max(1e-6, end - progress_start)))) if progress else 0
                if span:
                    frame.paste(bar.resize((span, bar_height)), ((SIZE[0] - span) // 2, caption_top + bar_y))
                return frame
        return base.copy()

    if args.preview is not None:
        frame_at(args.preview).resize((270, 480), Image.Resampling.LANCZOS).save(args.output, format="PNG")
        return

    try:
        from domains.render.nle_dark_backdrop import load_nle_export_prefs as _load_nle_prefs
        _nle_prefs = _load_nle_prefs()
    except Exception:
        _nle_prefs = {}
    _eff_fps = 60 if int(_nle_prefs.get("fps") or FPS) >= 50 else 30
    _pref_fmt = str(_nle_prefs.get("format") or "mp4_h264_aac")
    _pref_res = str(_nle_prefs.get("resolution") or "1080x1920")
    _pref_ab = str(_nle_prefs.get("audioBitrate") or "320k")

    base_arr = np.ascontiguousarray(np.asarray(base, dtype=np.uint8))
    base_view = memoryview(base_arr)
    total_frames = max(1, round(args.duration * _eff_fps))
    last_reported = -1

    def iter_frame_bytes():
        nonlocal last_reported
        cue_idx, num_cues = 0, len(caption_layers)
        work_arr = np.empty((SIZE[1], SIZE[0], 3), dtype=np.uint8) if progress else None
        work_view = memoryview(work_arr) if progress else None
        active_cue_idx, last_span = -1, -1
        for frame_index in range(total_frames):
            if getattr(args, "report_export_progress", False):
                processed = frame_index * 90 // total_frames
                if processed != last_reported:
                    last_reported = processed
                    print(f'EXPORT_PROGRESS {{"percent": {processed}, "stage": "render"}}', flush=True)
            time = frame_index / _eff_fps
            while cue_idx < num_cues and caption_layers[cue_idx][1] <= time:
                cue_idx += 1
            if cue_idx < num_cues and caption_layers[cue_idx][0] <= time < caption_layers[cue_idx][1]:
                start, end, progress_start, _img, composed_arr, _composed_bytes, bar_y = caption_layers[cue_idx]
                if not progress:
                    yield memoryview(composed_arr)
                    continue
                span = max(0, min(bar_width, round(bar_width * (time - progress_start) / max(1e-6, end - progress_start))))
                if cue_idx != active_cue_idx or span < last_span:
                    np.copyto(work_arr, composed_arr)
                    active_cue_idx = cue_idx
                    last_span = 0
                if span > last_span:
                    top, bottom = caption_top + bar_y, min(SIZE[1], caption_top + bar_y + bar_height)
                    if top < bottom:
                        left = (SIZE[0] - span) // 2
                        grad = c0.astype(np.uint8)[None, :] if span == 1 else np.round(c0 + (c1 - c0) * np.linspace(0.0, 1.0, span, dtype=np.float32)[:, None]).astype(np.uint8)
                        work_arr[top:bottom, left:left + span] = grad
                    last_span = span
                yield work_view
            else:
                yield base_view

    args.output = args.output.resolve()
    staged = args.output.with_name(f".{uuid4().hex}.mp4")
    all_codecs = [
        ["-c:v", "h264_nvenc", "-preset", "p4", "-tune", "hq", "-rc", "vbr", "-cq", "20", "-b:v", "8M", "-maxrate", "12M", "-bufsize", "16M"],
        ["-c:v", "h264_nvenc", "-preset", "fast", "-b:v", "8M"],
        ["-c:v", "h264_mf", "-b:v", "8M"],
        ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-maxrate", "8M", "-bufsize", "16M"],
    ]
    if _pref_fmt == "mp4_h264_aac":
        codec_attempts = [c for c in all_codecs if "libx264" in c] + [c for c in all_codecs if "libx264" not in c]
    else:
        preferred = getattr(render, "_cached_codec", None)
        codec_attempts = ([preferred] + [c for c in all_codecs if c != preferred]) if preferred else all_codecs

    def _customize_ff_cmd(cmd_list):
        out_cmd = list(cmd_list)
        for idx_c in range(len(out_cmd) - 1):
            if out_cmd[idx_c] == "-framerate":
                out_cmd[idx_c + 1] = str(_eff_fps)
            elif out_cmd[idx_c] == "-b:a":
                out_cmd[idx_c + 1] = _pref_ab
        if _pref_res == "1440x2560" and "-pix_fmt" in out_cmd:
            px_i = out_cmd.index("-pix_fmt")
            out_cmd[px_i:px_i] = ["-vf", "scale=1440:2560:flags=lanczos"]
        return out_cmd

    try:
        last_error = ""
        for codec_args in codec_attempts:
            staged.unlink(missing_ok=True)
            ok, err = _run_ffmpeg_encode(_customize_ff_cmd(_build_ffmpeg_command(codec_args, args.audio, args.duration, staged)), iter_frame_bytes)
            if ok:
                if _pref_fmt != "mp4_h264_aac":
                    render._cached_codec = codec_args
                staged.replace(args.output)
                return
            last_error = err
        raise RuntimeError(f"FFmpeg could not encode the Tiktok clip: {last_error}")
    finally:
        staged.unlink(missing_ok=True)
