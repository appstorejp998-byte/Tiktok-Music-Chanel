from __future__ import annotations
import argparse
from bisect import bisect_right
from difflib import SequenceMatcher
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import site
from statistics import median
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


def _retime_selected_lines(source_lines, anchors, start, end):
    ordered = sorted(source_lines, key=lambda item: float(item["time"]))
    original = [float(item["time"]) for item in ordered]
    adjusted = original.copy()
    direct = {(anchor.original, anchor.lyric): anchor for anchor in anchors}
    anchor_times = [anchor.original for anchor in anchors]
    pinned_times = [time for time, item in zip(original, ordered) if item.get("timingPinned")]
    groups = {}
    owner_by_row = {}
    owner = None
    delta = 0.0

    for index, (time, item) in enumerate(zip(original, ordered)):
        lyric = norm_token(item.get("text", ""))
        if lyric:
            owner, delta = None, 0.0
        if item.get("timingPinned") or not start <= time < end:
            continue
        if lyric:
            owner = index
            anchor = direct.get((time, lyric))
            if anchor:
                delta = anchor.offset
            else:
                right_index = bisect_right(anchor_times, time)
                if 0 < right_index < len(anchors):
                    left, right = anchors[right_index - 1:right_index + 1]
                    distance = right.original - left.original
                    if 0 < distance <= 25 and not any(left.original < t < right.original for t in pinned_times):
                        fraction = (time - left.original) / distance
                        delta = left.offset + fraction * (right.offset - left.offset)
        if owner is not None:
            # An empty row ends the preceding lyric. Move it with that lyric.
            adjusted[index] = max(0.0, round(time + delta, 3))
            if adjusted[index] != time:
                groups.setdefault(owner, []).append(index)
                owner_by_row[index] = owner

    # Reject only proposed groups which would cross a neighboring cue or a manual pin.
    while groups:
        conflicts = set()
        for index, (left, right) in enumerate(zip(adjusted, adjusted[1:])):
            if left > right or (left == right and original[index] < original[index + 1]):
                conflicts.update(owner_by_row[i] for i in (index, index + 1) if i in owner_by_row)
        if not conflicts:
            break
        for owner in conflicts:
            for index in groups.pop(owner):
                adjusted[index] = original[index]
                del owner_by_row[index]

    changes = [adjusted[index] - time for index, (time, item) in enumerate(zip(original, ordered))
               if item.get("text", "").strip() and adjusted[index] != time]
    return [{**item, "time": adjusted[index]} for index, item in enumerate(ordered)], changes


def _enough_alignment_evidence(anchors):
    offsets = [anchor.offset for anchor in anchors]
    required = 3 if offsets and (max(abs(offset) for offset in offsets) > 2.6 or max(offsets) - min(offsets) > 0.7) else 2
    return len(anchors) >= required and len({anchor.lyric for anchor in anchors}) >= 2


def align_lyrics_to_audio(request: dict, ffmpeg_bin: Path | str) -> dict:
    audio_str = str(request.get("audio") or "").strip()
    stream_url = str(request.get("streamUrl") or "").strip()
    source_media = ""
    if audio_str and Path(audio_str).is_file():
        source_media = audio_str
    elif stream_url.startswith(("https://", "http://")):
        source_media = stream_url
    if not source_media:
        raise ValueError("Chưa có nguồn âm thanh để căn khớp giọng hát.")

    start = float(request["start"])
    end = float(request["end"])
    duration = float(request.get("duration") or 0)
    title = str(request.get("title") or "").strip()
    artist = str(request.get("artist") or "").strip()
    manual_request = bool(request.get("forceTranscribe"))

    # Strip any poisoned hallucinated lines from earlier versions automatically!
    custom_lines = [
        dict(x) for x in (request.get("customLines") or [])
        if isinstance(x, dict) and not (str(x.get("text") or "").strip() and is_hallucinated_text(str(x.get("text"))))
    ]
    all_lines = [
        dict(x) for x in (request.get("allLines") or [])
        if isinstance(x, dict) and not (str(x.get("text") or "").strip() and is_hallucinated_text(str(x.get("text"))))
    ]

    has_custom_lyrics = any(str(line.get("text") or "").strip() for line in custom_lines)
    force_transcribe = manual_request and not has_custom_lyrics
    ref_pool = [line for line in (custom_lines if has_custom_lyrics else all_lines) if str(line.get("text") or "").strip()]
    selected_refs = [line for line in ref_pool
                     if start <= float(line.get("time", 0)) < end and not line.get("timingPinned")]
    nearby_texts = [
        str(l["text"]).strip()
        for l in ref_pool
        if (start - 35.0) <= float(l.get("time", 0)) <= (end + 35.0)
    ][:16]
    hint = ". ".join(filter(None, [f"{title} - {artist}".strip(" -"), " / ".join(nearby_texts)]))

    # STAGE 1 (FAST ~0.35s on warm RTX 4060): Scan tight window [start - 2.5, end + 2.5]
    fast_pad = 2.5
    win_start = max(0.0, start - fast_pad)
    win_end = min(duration if duration > end else (end + fast_pad), end + fast_pad)
    need_high_acc = force_transcribe or not ref_pool
    segments, words, lang, device_label = transcribe_vocal_window(
        ffmpeg_bin, source_media, win_start, win_end, hint, high_accuracy_text=need_high_acc
    )

    anchors = _match_anchors(selected_refs, segments, words, win_start, win_end, max_delta=6.0) if selected_refs and words else []
    strong_match = _enough_alignment_evidence(anchors)

    # STAGE 2 (MV Intro Fallback): Only if all_lines exist and tight window didn't match (e.g. +16s MV intro)
    if not strong_match and selected_refs and not force_transcribe:
        wide_pad = 18.0
        w_s = max(0.0, start - wide_pad)
        w_e = min(duration if duration > end else (end + wide_pad), end + wide_pad)
        if w_e - w_s > 76.0:
            mid = (start + end) / 2.0
            w_s = max(0.0, mid - 38.0)
            w_e = min(duration if duration > end else (mid + 38.0), mid + 38.0)
        segments, words, lang, device_label = transcribe_vocal_window(
            ffmpeg_bin, source_media, w_s, w_e, hint, high_accuracy_text=False
        )
        anchors = _match_anchors(selected_refs, segments, words, w_s, w_e, max_delta=32.0) if words else []
        strong_match = _enough_alignment_evidence(anchors)

    if not words:
        return {"aligned": False, "reason": "Đoạn nhạc này chưa phát hiện tiếng hát rõ để căn mốc.", "device": device_label}

    if strong_match and ref_pool and not force_transcribe:
        source_lines = custom_lines if has_custom_lyrics else all_lines
        updated, changes = _retime_selected_lines(source_lines, anchors, start, end)
        if not changes and any(abs(anchor.offset) >= 0.04 for anchor in anchors):
            return {"aligned": False, "reason": "Mốc đề xuất xung đột với các câu liền kề.", "device": device_label}
        return {
            "aligned": True,
            "reselected": not has_custom_lyrics,
            "alignmentMode": "per-line" if changes and max(changes) - min(changes) > 0.12 else "offset",
            "offset": round(median(changes), 3) if changes else 0.0,
            "matchedCount": len(anchors),
            "adjustedCount": len(changes),
            "device": device_label,
            "lines": updated,
        }

    if force_transcribe or not any(str(l.get("text") or "").strip() for l in custom_lines):
        clip_words = [w for w in words if start - 0.15 <= w["start"] < end]
        plain_lines = [str(l.get("text") or "") for l in ref_pool if str(l.get("text") or "").strip()]
        phrases = _group_words_into_phrases(clip_words, plain_lines=plain_lines)
        if phrases:
            built = []
            for idx, ph in enumerate(phrases):
                built.append({
                    "time": round(max(start, ph["start"]), 3),
                    "text": ph["text"],
                    "translation": "",
                    "manualTranslation": False,
                })
                if idx + 1 == len(phrases) or ph["end"] < phrases[idx + 1]["start"] - 0.35:
                    built.append({
                        "time": round(min(end, ph["end"]), 3),
                        "text": "",
                        "translation": "",
                        "manualTranslation": False,
                    })
            built.sort(key=lambda r: r["time"])
            return {
                "aligned": True,
                "reselected": True,
                "transcribed": True,
                "offset": 0.0,
                "matchedCount": len(phrases),
                "device": device_label,
                "originalVietnamese": lang == "vi",
                "lines": built,
            }

    return {
        "aligned": False,
        "reason": "Giữ nguyên mốc hiện tại (chưa đủ điểm neo khớp giọng rõ hơn).",
        "device": device_label,
    }

def whisper_caption_rows(request: dict, ffmpeg_bin: Path | str, plain_lyrics: str = "") -> tuple[list[dict], str]:
    start = float(request["start"])
    end = float(request["end"])
    cached_prev = str(request.get("cachedPreview") or "").strip()
    audio_str = str(request.get("audio") or "").strip()
    stream_url = str(request.get("streamUrl") or "").strip()

    if cached_prev and Path(cached_prev).is_file():
        source_media = cached_prev
        is_trimmed_clip = True
    elif audio_str and Path(audio_str).is_file():
        source_media = audio_str
        is_trimmed_clip = Path(audio_str).name in ("recognition.wav", "preview.wav")
    elif stream_url.startswith(("https://", "http://")):
        source_media = stream_url
        is_trimmed_clip = False
    else:
        raise ValueError("Chưa có âm thanh để chép lời.")

    win_start = 0.0 if is_trimmed_clip else start
    win_end = (end - start) if is_trimmed_clip else end

    title = str(request.get("title") or "").strip()
    artist = str(request.get("artist") or "").strip()
    plain_lines = [line.strip() for line in (plain_lyrics or "").splitlines() if line.strip() and not is_hallucinated_text(line)]
    hint = ". ".join(filter(None, [f"{title} - {artist}".strip(" -"), " / ".join(plain_lines[:16])]))

    _segs, words, lang, _dev = transcribe_vocal_window(
        ffmpeg_bin, source_media, win_start, win_end, hint, high_accuracy_text=True
    )
    phrases = _group_words_into_phrases(words, plain_lines=plain_lines)
    shift = start if is_trimmed_clip else 0.0
    rows = [
        {
            "start": round(ph["start"] + shift, 3),
            "end": round(ph["end"] + shift, 3),
            "text": ph["text"],
        }
        for ph in phrases
        if ph["end"] > ph["start"]
    ]
    return rows, lang

def call_gpu_daemon_or_local(action: str, payload: dict, ffmpeg_bin: Path | str = ""):
    """Hit the warm GPU daemon on 127.0.0.1 (~0.25s); spawn it if absent and run locally."""
    resolved_ff = _resolve_ffmpeg_bin(ffmpeg_bin)
    try:
        if DAEMON_INFO_FILE.is_file():
            info = json.loads(DAEMON_INFO_FILE.read_text(encoding="utf-8"))
            port = int(info.get("port") or 0)
            token = str(info.get("token") or "")
            if 1024 <= port <= 65535 and token:
                body = json.dumps({"action": action, "payload": payload, "ffmpeg": resolved_ff}).encode("utf-8")
                req = Request(
                    f"{_LOCAL_HTTP_PREFIX}{port}/run",
                    data=body,
                    headers={"Content-Type": "application/json", "X-Tiktok-Token": token},
                )
                with urlopen(req, timeout=15) as resp:
                    out = json.load(resp)
                if out.get("ok"):
                    return out["result"]
    except Exception:
        pass

    if action == "whisper_rows":
        worker = Path(__file__).resolve().parents[2] / "tiktok_align.py"
        if not worker.is_file():
            worker = Path(__file__).resolve()
        result = subprocess.run(
            [sys.executable, str(worker), "--whisper-rows-worker", "--ffmpeg", resolved_ff],
            input=json.dumps(payload), capture_output=True, encoding="utf-8", timeout=80,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.returncode != 0:
            raise RuntimeError("Bộ nhận dạng lời dự phòng gặp lỗi khi đọc bản thu hoặc nạp mô hình.")
        return json.loads(result.stdout)

    try:
        creationflags = 0x08000000 if os.name == "nt" else 0
        subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), "--daemon", "--ffmpeg", resolved_ff],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=creationflags,
        )
    except Exception:
        pass

    if action == "align":
        return align_lyrics_to_audio(payload, resolved_ff)
    raise ValueError(f"Unknown action: {action}")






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
