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

    anchors = _match_anchors(ref_pool, segments, words, win_start, win_end, max_delta=6.0) if ref_pool and words else []
    global_offset, match_count = _cluster_median_offset(anchors)
    strong_match = match_count >= 2 or (match_count == 1 and anchors and anchors[0][1] >= 1.1)

    # STAGE 2 (MV Intro Fallback): Only if all_lines exist and tight window didn't match (e.g. +16s MV intro)
    if not strong_match and ref_pool and not force_transcribe:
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
        anchors = _match_anchors(ref_pool, segments, words, w_s, w_e, max_delta=32.0) if words else []
        global_offset, match_count = _cluster_median_offset(anchors)
        strong_match = match_count >= 2 or (match_count == 1 and anchors and anchors[0][1] >= 1.15)

    if not words:
        return {"aligned": False, "reason": "Đoạn nhạc này chưa phát hiện tiếng hát rõ để căn mốc.", "device": device_label}

    if strong_match and ref_pool and not force_transcribe:
        if abs(global_offset) <= 2.6 and any(str(l.get("text") or "").strip() for l in custom_lines):
            updated = []
            prev_t = -1.0
            for item in custom_lines:
                txt = str(item.get("text") or "").strip()
                raw_t = float(item.get("time", 0))
                shifted_t = max(0.0, round(raw_t + global_offset, 3))
                if txt and start - 1.5 <= shifted_t <= end + 1.5:
                    snapped = _find_line_onset_in_words(txt, shifted_t, words, search_radius=1.5)
                    if snapped is not None:
                        shifted_t = snapped
                if prev_t >= 0 and shifted_t < prev_t + 0.08:
                    shifted_t = round(prev_t + (0.22 if txt else 0.05), 3)
                prev_t = shifted_t
                updated.append({**item, "time": shifted_t})
            return {
                "aligned": True,
                "reselected": False,
                "offset": global_offset,
                "matchedCount": match_count,
                "device": device_label,
                "lines": updated,
            }

        source_lines = custom_lines if has_custom_lyrics else all_lines
        existing_trans = {
            norm_token(str(item.get("text") or "")): (item.get("translation") or "", bool(item.get("manualTranslation")))
            for item in custom_lines
            if str(item.get("text") or "").strip() and str(item.get("translation") or "").strip()
        }
        shifted_all = []
        prev_t = -1.0
        for item in source_lines:
            txt = str(item.get("text") or "").strip()
            shifted_t = max(0.0, round(float(item.get("time", 0)) + global_offset, 3))
            if txt and start - 1.5 <= shifted_t <= end + 1.5:
                snapped = _find_line_onset_in_words(txt, shifted_t, words, search_radius=1.5)
                if snapped is not None:
                    shifted_t = snapped
            if prev_t >= 0 and shifted_t < prev_t + 0.08:
                shifted_t = round(prev_t + (0.22 if txt else 0.05), 3)
            prev_t = shifted_t
            tr, manual_tr = existing_trans.get(norm_token(txt), ("", False))
            shifted_all.append({
                **item,
                "time": shifted_t,
                "text": txt,
                "translation": item.get("translation") or tr,
                "manualTranslation": bool(item.get("manualTranslation") or manual_tr),
            })

        in_clip = [
            row for idx, row in enumerate(shifted_all)
            if row["time"] < end and (shifted_all[idx + 1]["time"] if idx + 1 < len(shifted_all) else float("inf")) > start
        ]
        if any(r["text"] for r in in_clip):
            return {
                "aligned": True,
                "reselected": True,
                "offset": global_offset,
                "matchedCount": match_count,
                "device": device_label,
                "lines": shifted_all,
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
    elif action == "whisper_rows":
        rows, lang = whisper_caption_rows(payload, resolved_ff, plain_lyrics=str(payload.get("plainLyrics") or ""))
        return {"rows": rows, "language": lang}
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
