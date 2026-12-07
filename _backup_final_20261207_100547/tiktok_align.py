# Tiktok Studio - Hybrid GPU Acoustic Alignment Engine (Python 3.15 Ready, Zero PyAV / Zero ONNX dependency)
from __future__ import annotations

from difflib import SequenceMatcher
import importlib.util
import os
from pathlib import Path
import re
import site
import subprocess
import sys
from tempfile import TemporaryDirectory
import types
import unicodedata
import wave

import numpy as np


def _register_nvidia_cuda_dlls() -> None:
    """Auto-register pip-installed NVIDIA cuBLAS/cuDNN DLL folders on Windows so CTranslate2 finds CUDA 12."""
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


def _ensure_av_stub_if_missing() -> None:
    """
    Python 3.15 does not have prebuilt PyAV ('av') wheels yet.
    Since we decode 16kHz PCM WAV via ffmpeg.exe + stdlib wave into a float32 numpy array,
    faster_whisper never calls av.open(); a lightweight stub lets faster_whisper.audio import cleanly.
    """
    if "av" in sys.modules:
        return
    if importlib.util.find_spec("av") is not None:
        return

    class _AvStub(types.ModuleType):
        def __getattr__(self, name: str):
            sub = _AvStub(f"{self.__name__}.{name}")
            setattr(self, name, sub)
            return sub

        def __call__(self, *_args, **_kwargs):
            return self

    stub = _AvStub("av")
    sys.modules["av"] = stub


_register_nvidia_cuda_dlls()
_ensure_av_stub_if_missing()

_HAS_ONNXRUNTIME = importlib.util.find_spec("onnxruntime") is not None
_MODEL_CACHE = None
_DEVICE_LABEL = "cpu"

_DANGLING_TAIL = {
    "i", "you", "we", "he", "she", "they", "i'm", "i'll", "i've", "i'd", "you're", "you'll", "we're", "we'll",
    "to", "of", "in", "on", "at", "for", "with", "by", "from", "into", "about", "that", "which", "who",
    "be", "am", "is", "are", "was", "were", "been", "will", "would", "can", "could", "should", "do", "does", "did",
    "have", "has", "had", "the", "a", "an", "my", "your", "our", "his", "her", "their", "and", "or", "but",
    "o", "tai", "vao", "den", "cho", "cua", "voi", "de", "ma", "rang", "la", "se", "dang", "da", "van", "khong",
}


def norm_token(text: str) -> str:
    s = unicodedata.normalize("NFKD", str(text or "").casefold().replace("đ", "d"))
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return re.sub(r"[^\w]+", " ", s).strip()


def norm_words(text: str) -> list[str]:
    s = norm_token(text)
    return s.split() if s else []


def model_cache_dir() -> Path:
    base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / ".cache"))
    target = base / "Tiktok Studio" / "whisper-models"
    target.mkdir(parents=True, exist_ok=True)
    return target


def get_whisper_model():
    global _MODEL_CACHE, _DEVICE_LABEL
    if _MODEL_CACHE is not None:
        return _MODEL_CACHE, _DEVICE_LABEL

    _ensure_av_stub_if_missing()
    from faster_whisper import WhisperModel

    preferred_model = (os.environ.get("TIKTOK_WHISPER_MODEL") or "").strip()
    model_candidates = [m for m in (preferred_model, "turbo", "large-v3-turbo", "small") if m]
    device_specs = [
        ("cuda", "float16", "RTX CUDA fp16"),
        ("cuda", "int8_float16", "RTX CUDA int8"),
        ("cpu", "int8", "CPU int8"),
    ]
    download_root = str(model_cache_dir())
    last_err = None
    for dev, comp, label in device_specs:
        for m_name in dict.fromkeys(model_candidates):
            try:
                model = WhisperModel(m_name, device=dev, compute_type=comp, download_root=download_root)
                _MODEL_CACHE = model
                _DEVICE_LABEL = f"{label} ({m_name})"
                return _MODEL_CACHE, _DEVICE_LABEL
            except Exception as exc:
                last_err = exc
                err_msg = str(exc).lower()
                if dev == "cuda" and any(k in err_msg for k in ("cuda", "cublas", "cudnn", "driver", "device")):
                    if comp == "int8_float16":
                        break
                continue
    raise RuntimeError(f"Không khởi tạo được faster-whisper: {last_err}")


def extract_vocal_wav(ffmpeg_bin: Path | str, audio_path: Path | str, start: float, length: float, dest_wav: Path) -> None:
    """Extract 16kHz mono 16-bit PCM WAV with Tier-3 vocal isolation band-pass & FFT denoise."""
    base_cmd = [str(ffmpeg_bin), "-v", "error", "-y", "-ss", f"{max(0.0, start):.3f}", "-t", f"{max(0.5, length):.3f}", "-i", str(audio_path)]
    vocal_filter = "highpass=f=135,lowpass=f=4200,afftdn=nf=-20"
    try:
        subprocess.run(
            [*base_cmd, "-vn", "-af", vocal_filter, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dest_wav)],
            check=True, timeout=45, capture_output=True
        )
        if dest_wav.is_file() and dest_wav.stat().st_size > 1024:
            return
    except Exception:
        pass
    subprocess.run(
        [*base_cmd, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dest_wav)],
        check=True, timeout=45, capture_output=True
    )


def load_wav_16k_float32(wav_path: Path) -> np.ndarray:
    """Load 16kHz mono pcm_s16le WAV directly into float32 numpy array [-1.0, 1.0] without PyAV."""
    with wave.open(str(wav_path), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
        audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        if wf.getnchannels() > 1:
            audio = audio.reshape(-1, wf.getnchannels()).mean(axis=1)
        return audio


def transcribe_vocal_window(ffmpeg_bin: Path | str, audio_path: Path | str, win_start: float, win_end: float, hint_text: str = ""):
    model, device_label = get_whisper_model()
    length = max(1.0, win_end - win_start)
    with TemporaryDirectory() as tmp:
        wav_path = Path(tmp) / "vocal_16k.wav"
        extract_vocal_wav(ffmpeg_bin, audio_path, win_start, length, wav_path)
        audio_np = load_wav_16k_float32(wav_path)
        if audio_np.size < 1600 or float(np.max(np.abs(audio_np))) < 0.003:
            return [], [], "", device_label

        transcribe_kwargs = {
            "beam_size": 2,
            "best_of": 2,
            "word_timestamps": True,
            "condition_on_previous_text": False,
            "no_speech_threshold": 0.55,
            "log_prob_threshold": -1.0,
            "compression_ratio_threshold": 2.4,
            "initial_prompt": (hint_text[:550] if hint_text else None),
        }
        if _HAS_ONNXRUNTIME:
            transcribe_kwargs["vad_filter"] = True
            transcribe_kwargs["vad_parameters"] = {"min_silence_duration_ms": 240, "speech_pad_ms": 120}
        else:
            transcribe_kwargs["vad_filter"] = False

        segments_gen, info = model.transcribe(audio_np, **transcribe_kwargs)
        segments = []
        words = []
        for seg in segments_gen:
            if getattr(seg, "no_speech_prob", 0.0) > 0.72:
                continue
            seg_text = (seg.text or "").strip()
            if not seg_text:
                continue
            s_abs = round(win_start + float(seg.start), 3)
            e_abs = round(win_start + float(seg.end), 3)
            seg_words = []
            for w in (seg.words or []):
                wt = (w.word or "").strip()
                if not wt:
                    continue
                if getattr(w, "probability", 1.0) < 0.12:
                    continue
                ws = round(win_start + float(w.start), 3)
                we = round(win_start + float(w.end), 3)
                nw = norm_token(wt)
                item = {"start": ws, "end": max(ws + 0.04, we), "text": wt, "norm": nw}
                words.append(item)
                seg_words.append(item)
            if seg_words:
                segments.append({
                    "start": s_abs,
                    "end": max(s_abs + 0.1, e_abs),
                    "text": seg_text,
                    "norm": norm_token(seg_text),
                    "words": seg_words,
                })
        lang = (getattr(info, "language", "") or "").lower()
        return segments, words, lang, device_label


def _cluster_median_offset(anchors: list[tuple[float, float]]) -> tuple[float, int]:
    if not anchors:
        return 0.0, 0
    best_cluster = []
    best_score = -1.0
    best_abs = 1e9
    for center_d, _ in anchors:
        cluster = [(d, w) for d, w in anchors if abs(d - center_d) <= 0.55]
        score = sum(w for _, w in cluster)
        avg_abs = abs(sum(d for d, _ in cluster) / len(cluster))
        if score > best_score + 1e-6 or (abs(score - best_score) <= 1e-6 and avg_abs < best_abs):
            best_score = score
            best_cluster = cluster
            best_abs = avg_abs
    best_cluster.sort(key=lambda item: item[0])
    total_w = sum(w for _, w in best_cluster)
    acc = 0.0
    chosen = best_cluster[len(best_cluster) // 2][0]
    for d, w in best_cluster:
        acc += w
        if acc >= total_w / 2:
            chosen = d
            break
    return round(chosen, 3), len(best_cluster)


def _find_line_onset_in_words(line_text: str, expected_time: float, words: list[dict], search_radius: float = 1.35) -> float | None:
    target_tokens = norm_words(line_text)
    if not target_tokens or not words:
        return None
    head_len = min(4, len(target_tokens))
    head_str = " ".join(target_tokens[:head_len])
    is_cjk = bool(re.search(r"[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]", line_text))

    best_time = None
    best_score = 0.0
    for idx, w in enumerate(words):
        dt = abs(w["start"] - expected_time)
        if dt > search_radius:
            continue
        win_tokens = [words[j]["norm"] for j in range(idx, min(len(words), idx + head_len + 1)) if words[j]["norm"]]
        if not win_tokens:
            continue
        cand_str = "".join(win_tokens)[:len(head_str) + 2] if is_cjk else " ".join(win_tokens[:head_len])
        ref_cmp = head_str.replace(" ", "") if is_cjk else head_str
        sim = SequenceMatcher(None, ref_cmp, cand_str).ratio()
        score = sim - (dt / search_radius) * 0.14
        if sim >= 0.64 and score > best_score:
            best_score = score
            best_time = max(0.0, round(w["start"] - 0.035, 3))
    return best_time


def _group_words_into_phrases(words: list[dict], plain_lines: list[str] | None = None) -> list[dict]:
    if not words:
        return []
    phrases = []
    cur = []

    def flush():
        if not cur:
            return
        text = " ".join(item["text"] for item in cur)
        text = re.sub(r"\s+([,.;:?!])", r"\1", text).strip()
        if text:
            phrases.append({"start": cur[0]["start"], "end": max(cur[0]["start"] + 0.25, cur[-1]["end"]), "text": text})
        cur.clear()

    for w in words:
        if cur:
            gap = w["start"] - cur[-1]["end"]
            cur_len = sum(len(x["text"]) + 1 for x in cur)
            prev_raw = cur[-1]["text"].rstrip()
            prev_norm = cur[-1]["norm"]
            ends_punct = prev_raw.endswith((".", "?", "!", ",", ";"))
            is_dangling = prev_norm in _DANGLING_TAIL
            if gap >= 0.45 or (ends_punct and cur_len >= 20) or (cur_len >= 44 and not is_dangling) or cur_len >= 62:
                flush()
        cur.append(w)
    flush()

    if plain_lines:
        clean_plain = [" ".join(line.split()).strip() for line in plain_lines if line and line.strip()]
        used_idx = -1
        for row in phrases:
            r_norm = norm_token(row["text"])
            if len(r_norm) < 4:
                continue
            best_j = -1
            best_sim = 0.0
            for j in range(max(0, used_idx), min(len(clean_plain), (used_idx + 12) if used_idx >= 0 else len(clean_plain))):
                p_norm = norm_token(clean_plain[j])
                if not p_norm:
                    continue
                sim = SequenceMatcher(None, r_norm, p_norm).ratio()
                if sim > best_sim:
                    best_sim = sim
                    best_j = j
            if best_j >= 0 and best_sim >= 0.76:
                row["text"] = clean_plain[best_j]
                used_idx = best_j

    return phrases


def align_lyrics_to_audio(request: dict, ffmpeg_bin: Path | str) -> dict:
    audio_path = Path(str(request.get("audio") or ""))
    if not audio_path.is_file():
        raise ValueError("Chưa có tệp âm thanh để căn khớp giọng hát.")

    start = float(request["start"])
    end = float(request["end"])
    duration = float(request.get("duration") or 0)
    title = str(request.get("title") or "").strip()
    artist = str(request.get("artist") or "").strip()
    force_transcribe = bool(request.get("forceTranscribe"))
    custom_lines = [dict(x) for x in (request.get("customLines") or []) if isinstance(x, dict)]
    all_lines = [dict(x) for x in (request.get("allLines") or []) if isinstance(x, dict)]

    pad = 18.0 if all_lines else 4.0
    win_start = max(0.0, start - pad)
    win_end = min(duration if duration > end else (end + pad), end + pad)
    if win_end - win_start > 78.0:
        mid = (start + end) / 2.0
        win_start = max(0.0, mid - 39.0)
        win_end = min(duration if duration > end else (mid + 39.0), mid + 39.0)

    ref_pool = [l for l in (all_lines or custom_lines) if str(l.get("text") or "").strip()]
    nearby_texts = [
        str(l["text"]).strip()
        for l in ref_pool
        if (start - 35.0) <= float(l.get("time", 0)) <= (end + 35.0)
    ][:18]
    hint = ". ".join(filter(None, [f"{title} - {artist}".strip(" -"), " / ".join(nearby_texts)]))

    segments, words, lang, device_label = transcribe_vocal_window(ffmpeg_bin, audio_path, win_start, win_end, hint)
    if not words:
        return {"aligned": False, "reason": "Đoạn nhạc này không phát hiện tiếng hát rõ để căn mốc.", "device": device_label}

    anchors: list[tuple[float, float]] = []
    candidate_refs = [
        l for l in ref_pool
        if (win_start - 26.0) <= float(l.get("time", 0)) <= (win_end + 26.0)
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
            if sim > best_sim and abs((seg["start"] - r_time)) <= 32.0:
                best_sim = sim
                best_delta = seg["start"] - r_time

        if not is_cjk_song and len(r_toks) >= 3 and len(words) >= len(r_toks):
            w_len = len(r_toks)
            for idx in range(0, len(words) - w_len + 1):
                w_start = words[idx]["start"]
                if abs(w_start - r_time) > 32.0:
                    continue
                span_norm = " ".join(words[j]["norm"] for j in range(idx, idx + w_len))
                sim = SequenceMatcher(None, r_norm, span_norm).ratio()
                if sim > best_sim:
                    best_sim = sim
                    best_delta = w_start - r_time

        if best_delta is not None and best_sim >= 0.66:
            weight = best_sim * min(2.2, max(0.8, len(r_norm) / 14.0))
            anchors.append((best_delta, weight))

    global_offset, match_count = _cluster_median_offset(anchors)
    strong_match = match_count >= 2 or (match_count == 1 and anchors and anchors[0][1] >= 1.15)

    if strong_match and ref_pool:
        if abs(global_offset) <= 2.4 and any(str(l.get("text") or "").strip() for l in custom_lines):
            updated = []
            prev_t = -1.0
            for item in custom_lines:
                txt = str(item.get("text") or "").strip()
                raw_t = float(item.get("time", 0))
                shifted_t = max(0.0, round(raw_t + global_offset, 3))
                if txt and start - 1.5 <= shifted_t <= end + 1.5:
                    snapped = _find_line_onset_in_words(txt, shifted_t, words, search_radius=1.35)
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

        source_lines = all_lines if all_lines else custom_lines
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
                "time": shifted_t,
                "text": txt,
                "translation": tr,
                "manualTranslation": manual_tr,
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
    audio_path = Path(str(request.get("cachedPreview") or request.get("audio") or ""))
    is_trimmed_clip = bool(request.get("cachedPreview")) or audio_path.name in ("recognition.wav", "preview.wav")
    win_start = 0.0 if is_trimmed_clip else start
    win_end = (end - start) if is_trimmed_clip else end

    title = str(request.get("title") or "").strip()
    artist = str(request.get("artist") or "").strip()
    plain_lines = [line.strip() for line in (plain_lyrics or "").splitlines() if line.strip()]
    hint = ". ".join(filter(None, [f"{title} - {artist}".strip(" -"), " / ".join(plain_lines[:16])]))

    _segs, words, lang, _dev = transcribe_vocal_window(ffmpeg_bin, audio_path, win_start, win_end, hint)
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
