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

def _register_nvidia_cuda_dlls() -> None:
    if os.name != "nt":
        return
    roots = []
    for getter in (lambda: site.getsitepackages(), lambda: [site.getusersitepackages()]):
        try:
            roots.extend(getter())
        except Exception:
            pass
    roots.extend(sys.path)
    seen = set()
    extra_paths = []
    for base in roots:
        if not base:
            continue
        nv_root = Path(base) / "nvidia"
        if not nv_root.is_dir():
            continue
        for bin_dir in nv_root.glob("*/bin"):
            resolved = str(bin_dir.resolve())
            if resolved.lower() in seen:
                continue
            seen.add(resolved.lower())
            extra_paths.append(resolved)
            if hasattr(os, "add_dll_directory"):
                try:
                    os.add_dll_directory(resolved)
                except OSError:
                    pass
    if extra_paths:
        os.environ["PATH"] = os.pathsep.join(extra_paths) + os.pathsep + os.environ.get("PATH", "")

def _find_locally_cached_whisper_models(cache_root: Path) -> list[str]:
    found = []
    if not cache_root.is_dir():
        return found
    for sub in cache_root.iterdir():
        if not sub.is_dir():
            continue
        if any(sub.rglob("model.bin")):
            low = sub.name.lower()
            for name in ("turbo", "large-v3-turbo", "medium", "small", "base"):
                if low.endswith("--" + name) or low == name or f"-{name}" in low:
                    if name not in found:
                        found.append(name)
    return found

def transcribe_vocal_window(
    ffmpeg_bin: Path | str,
    source_media: str,
    win_start: float,
    win_end: float,
    hint_text: str = "",
    high_accuracy_text: bool = False,
):
    model, device_label = get_whisper_model()
    length = max(1.0, win_end - win_start)
    forced_lang = "vi" if (re.search(r"[ăđơưảãạằẳẵắặầẩẫấậẻẽẹềểễếệỉĩịỏõọồổỗốộờởỡớợủũụừửữứựỳỷỹỵ]", hint_text, re.I) or (re.search(r"[àáâêôòóùúìíý]", hint_text, re.I) and re.search(r"\b(?:anh|em|tình|yêu|không|buông|tìm|đêm|ngày|mùa|người|nhớ|thương|buồn|tim|đời|trời|mưa|nắng)\b", hint_text, re.I))) else None

    # Check in-RAM Daemon Transcript Cache (instant <1ms on clip resize or repeat range!)
    media_id = ""
    is_local_file = not str(source_media).startswith(("ht" + "tp://", "ht" + "tps://"))
    if is_local_file:
        try:
            mp = Path(source_media).resolve()
            # Normalize cache identity across `recording` and `timeline.wav` inside the same preview folder!
            st_size = mp.stat().st_size
            folder_tag = str(mp.parent) if mp.name in ("timeline.wav", "recording") else f"{mp}:{st_size}"
            media_id = folder_tag
        except Exception:
            media_id = ""

    if media_id:
        exact_key = (media_id, round(win_start, 1), round(win_end, 1), bool(high_accuracy_text), forced_lang or "")
        if exact_key in _WINDOW_TRANSCRIPT_CACHE:
            c_segs, c_words, c_lang = _WINDOW_TRANSCRIPT_CACHE[exact_key]
            return c_segs, c_words, c_lang, device_label
        # Sub-window hit: if a wider window on the same track was already transcribed, slice words in 0.5ms!
        if not high_accuracy_text:
            for (c_mid, c_ws, c_we, _c_ha, c_fl), (c_segs, c_words, c_lang) in list(_WINDOW_TRANSCRIPT_CACHE.items()):
                if c_mid == media_id and c_fl == (forced_lang or "") and c_ws <= win_start + 0.35 and c_we >= win_end - 0.35:
                    sub_words = [w for w in c_words if win_start - 0.1 <= w["start"] <= win_end + 0.25]
                    sub_segs = [s for s in c_segs if s["end"] >= win_start and s["start"] <= win_end]
                    return sub_segs, sub_words, c_lang, device_label

    # Fast Path: slice local WAV (`timeline.wav`) directly in NumPy (~2ms), fallback to FFmpeg for webm/m4a/mp3/http
    raw_audio = _try_slice_local_pcm_wav_16k(source_media, win_start, length)
    if raw_audio is None:
        resolved_ff = _resolve_ffmpeg_bin(ffmpeg_bin)
        with TemporaryDirectory() as tmp:
            wav_path = Path(tmp) / "vocal_16k.wav"
            extract_vocal_wav(resolved_ff, source_media, win_start, length, wav_path)
            raw_audio = load_wav_16k_float32(wav_path)

    if raw_audio.size < 1600 or float(np.max(np.abs(raw_audio))) < 0.004:
        return [], [], "", device_label

    voiced_audio, chunk_map = extract_voiced_chunks(raw_audio, 16000)
    if voiced_audio.size < 1600 or not chunk_map:
        return [], [], "", device_label

    if not _INFER_LOCK.acquire(timeout=14.0):
        raise TimeoutError('GPU đang bận xử lý đoạn khác.')
    try:
        segments_gen, info = model.transcribe(
            voiced_audio,
            language=forced_lang,
            beam_size=5 if high_accuracy_text else 1,
            best_of=3 if high_accuracy_text else 1,
            temperature=0.0,
            word_timestamps=True,
            vad_filter=False,
            condition_on_previous_text=False,
            no_speech_threshold=0.82,
            log_prob_threshold=-1.35,
            compression_ratio_threshold=2.15,
            hallucination_silence_threshold=0.8,
            initial_prompt=(hint_text[:480] if hint_text else None),
        )
        raw_segments = list(segments_gen)
    finally:
        _INFER_LOCK.release()

    segments = []
    words = []
    min_word_prob = 0.10 if high_accuracy_text else 0.07
    for seg in raw_segments:
        if getattr(seg, "no_speech_prob", 0.0) > 0.88:
            continue
        if getattr(seg, "compression_ratio", 1.0) > 2.2:
            continue
        seg_text = (seg.text or "").strip()
        if not seg_text or is_hallucinated_text(seg_text):
            continue

        seg_words = []
        for w in (seg.words or []):
            wt = (w.word or "").strip()
            if not wt:
                continue
            if getattr(w, "probability", 1.0) < min_word_prob:
                continue
            ws = round(win_start + remap_concat_time(float(w.start), chunk_map), 3)
            we = round(win_start + remap_concat_time(float(w.end), chunk_map), 3)
            nw = norm_token(wt)
            if not nw:
                continue
            item = {"start": ws, "end": max(ws + 0.04, we), "text": wt, "norm": nw}
            seg_words.append(item)

        if not seg_words:
            continue
        joined_seg = " ".join(x["text"] for x in seg_words)
        if is_hallucinated_text(joined_seg):
            continue

        words.extend(seg_words)
        segments.append({
            "start": seg_words[0]["start"],
            "end": max(seg_words[0]["start"] + 0.1, seg_words[-1]["end"]),
            "text": joined_seg,
            "norm": norm_token(joined_seg),
            "words": seg_words,
        })

    lang = forced_lang or (getattr(info, "language", "") or "").lower()
    if media_id and words:
        if len(_WINDOW_TRANSCRIPT_CACHE) >= 32:
            _WINDOW_TRANSCRIPT_CACHE.pop(next(iter(_WINDOW_TRANSCRIPT_CACHE)), None)
        _WINDOW_TRANSCRIPT_CACHE[(media_id, round(win_start, 1), round(win_end, 1), bool(high_accuracy_text), forced_lang or "")] = (segments, words, lang)
    return segments, words, lang, device_label

def _match_anchors(ref_pool: list[dict], segments: list[dict], words: list[dict], win_start: float, win_end: float, max_delta: float = 32.0):
    anchors: list[tuple[float, float]] = []
    candidate_refs = [
        l for l in ref_pool
        if (win_start - max_delta) <= float(l.get("time", 0)) <= (win_end + max_delta)
    ]
    is_cjk_song = any(bool(re.search(r"[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]", str(l.get("text", "")))) for l in candidate_refs[:8])

    for ref in candidate_refs:
        r_time = float(ref.get("time", 0))
        r_text = str(ref.get("text") or "").strip()
        r_norm = norm_token(r_text)
        r_toks = r_norm.split()
        if len(r_norm) < 4:
            continue

        best_sim = 0.0
        best_delta = None
        for seg in segments:
            s_norm = seg["norm"]
            if not s_norm:
                continue
            cmp_a = r_norm.replace(" ", "") if is_cjk_song else r_norm
            cmp_b = s_norm.replace(" ", "") if is_cjk_song else s_norm
            sim = SequenceMatcher(None, cmp_a, cmp_b).ratio()
            if sim > best_sim and abs(seg["start"] - r_time) <= max_delta:
                best_sim = sim
                best_delta = seg["start"] - r_time

        if not is_cjk_song and len(r_toks) >= 2 and len(words) >= len(r_toks):
            w_len = len(r_toks)
            for idx in range(0, len(words) - w_len + 1):
                w_start = words[idx]["start"]
                if abs(w_start - r_time) > max_delta:
                    continue
                span_norm = " ".join(words[j]["norm"] for j in range(idx, idx + w_len))
                sim = SequenceMatcher(None, r_norm, span_norm).ratio()
                if sim > best_sim:
                    best_sim = sim
                    best_delta = w_start - r_time

        if best_delta is not None and best_sim >= 0.62:
            weight = best_sim * min(2.2, max(0.8, len(r_norm) / 14.0))
            anchors.append((best_delta, weight))
    return anchors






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
