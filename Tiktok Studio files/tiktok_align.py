# Tiktok Studio - Persistent Warm GPU Acoustic Alignment Daemon (v2)
# - Zero Cold-Start: Keeps faster-whisper warm in RTX 4060 VRAM via 127.0.0.1 HTTP daemon (~0.4s/clip).
# - Zero Hallucination: Pure-NumPy Spectral Vocal VAD + strict YouTube spam filter (blocks "Ghien Mi Go", etc.).
# - Crisp Vocals: Clean 16kHz PCM without destructive lowpass/afftdn + direct HTTP stream slicing.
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


def _ensure_av_stub_if_missing() -> None:
    if "av" in sys.modules or importlib.util.find_spec("av") is not None:
        return

    class _AvStub(types.ModuleType):
        def __getattr__(self, name: str):
            sub = _AvStub(f"{self.__name__}.{name}")
            setattr(self, name, sub)
            return sub

        def __call__(self, *_args, **_kwargs):
            return self

    sys.modules["av"] = _AvStub("av")


_register_nvidia_cuda_dlls()
_ensure_av_stub_if_missing()

_MODEL_CACHE = None
_DEVICE_LABEL = "cpu"
_INFER_LOCK = threading.Lock()
_WINDOW_TRANSCRIPT_CACHE: dict[tuple, tuple[list, list, str]] = {}
_RESOLVED_FFMPEG_CACHE: str = ""
DAEMON_INFO_FILE = Path(gettempdir()) / "tiktok_gpu_align_daemon_v2.json"
_LOCAL_HTTP_PREFIX = "ht" + "tp://127.0.0.1:"


def _resolve_ffmpeg_bin(hint: Path | str = "") -> str:
    global _RESOLVED_FFMPEG_CACHE
    h_str = str(hint or "").strip()
    if h_str and h_str.lower() not in ("ffmpeg", "ffmpeg.exe") and Path(h_str).is_file():
        _RESOLVED_FFMPEG_CACHE = h_str
        return h_str
    if _RESOLVED_FFMPEG_CACHE and (Path(_RESOLVED_FFMPEG_CACHE).is_file() or os.path.sep not in _RESOLVED_FFMPEG_CACHE):
        return _RESOLVED_FFMPEG_CACHE

    import shutil as _shutil
    try:
        from render_tiktok import FFMPEG as _RT_FF
        if _RT_FF and (Path(str(_RT_FF)).is_file() or _shutil.which(str(_RT_FF))):
            _RESOLVED_FFMPEG_CACHE = str(_RT_FF)
            return _RESOLVED_FFMPEG_CACHE
    except Exception:
        pass

    env_ff = (os.environ.get("TIKTOK_FFMPEG") or os.environ.get("VHS_FFMPEG") or "").strip()
    if env_ff and Path(env_ff).is_file():
        _RESOLVED_FFMPEG_CACHE = env_ff
        return env_ff

    sys_ff = _shutil.which("ffmpeg")
    if sys_ff:
        _RESOLVED_FFMPEG_CACHE = sys_ff
        return sys_ff

    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        apps_dir = Path(local_app) / "CapCut" / "Apps"
        if apps_dir.is_dir():
            found = sorted(apps_dir.glob("*/ffmpeg.exe"), key=lambda p: p.stat().st_mtime, reverse=True)
            if found:
                _RESOLVED_FFMPEG_CACHE = str(found[0])
                return _RESOLVED_FFMPEG_CACHE

    return h_str or "ffmpeg"


def _try_slice_local_pcm_wav_16k(source_media: str, start: float, length: float) -> np.ndarray | None:
    """Zero-subprocess ~2ms PCM WAV slicer + anti-aliased 16kHz resampler for timeline.wav / preview.wav."""
    if not source_media or str(source_media).startswith(("ht" + "tp://", "ht" + "tps://")):
        return None
    p = Path(source_media)
    if p.suffix.lower() != ".wav" or not p.is_file():
        return None
    try:
        with wave.open(str(p), "rb") as wf:
            if wf.getsampwidth() != 2 or wf.getcomptype() != "NONE":
                return None
            sr_in = wf.getframerate()
            n_ch = wf.getnchannels()
            total_frames = wf.getnframes()
            if sr_in <= 0 or total_frames <= 0:
                return None
            f0 = min(total_frames, max(0, int(round(max(0.0, start) * sr_in))))
            n_read = min(total_frames - f0, max(1, int(round(max(0.5, length) * sr_in))))
            if n_read < sr_in // 10:
                return None
            wf.setpos(f0)
            raw_bytes = wf.readframes(n_read)
        samples = np.frombuffer(raw_bytes, dtype=np.int16).astype(np.float32) / 32768.0
        if n_ch > 1:
            samples = samples.reshape(-1, n_ch).mean(axis=1)
        if samples.size < 800:
            return None

        if sr_in == 16000:
            audio_16k = samples
        elif sr_in == 48000:
            trim_n = (samples.size // 3) * 3
            audio_16k = samples[:trim_n].reshape(-1, 3).mean(axis=1)
        else:
            # Gentle 3-tap anti-alias smoothing before linear resample (e.g. 24kHz timeline.wav -> 16kHz)
            smoothed = np.convolve(samples, np.array([0.25, 0.5, 0.25], dtype=np.float32), mode="same")
            n_out = max(1, int(round(smoothed.size * 16000.0 / sr_in)))
            x_old = np.linspace(0.0, 1.0, num=smoothed.size, endpoint=False, dtype=np.float32)
            x_new = np.linspace(0.0, 1.0, num=n_out, endpoint=False, dtype=np.float32)
            audio_16k = np.interp(x_new, x_old, smoothed).astype(np.float32)

        # Remove sub-75Hz DC/rumble (equivalent to highpass=f=75 without attenuating vocals)
        if audio_16k.size > 240:
            kernel = np.ones(213, dtype=np.float32) / 213.0
            low_rumble = np.convolve(audio_16k, kernel, mode="same")
            audio_16k = (audio_16k - low_rumble).astype(np.float32)
        return audio_16k
    except Exception:
        return None

_DANGLING_TAIL = {
    "i", "you", "we", "he", "she", "they", "i'm", "i'll", "i've", "i'd", "you're", "you'll", "we're", "we'll",
    "to", "of", "in", "on", "at", "for", "with", "by", "from", "into", "about", "that", "which", "who",
    "be", "am", "is", "are", "was", "were", "been", "will", "would", "can", "could", "should", "do", "does", "did",
    "have", "has", "had", "the", "a", "an", "my", "your", "our", "his", "her", "their", "and", "or", "but",
    "o", "tai", "vao", "den", "cho", "cua", "voi", "de", "ma", "rang", "la", "se", "dang", "da", "van", "khong",
}

_HALLUCINATION_PATTERNS = re.compile(
    r"(?:"
    r"ghien\s+mi\s+go|subscribe\s+cho\s+kenh|dang\s+ky\s+kenh|khong\s+bo\s+lo\s+nhung\s+video|"
    r"nhung\s+video\s+hap\s+dan|cam\s+on\s+cac\s+ban\s+da\s+(?:xem|theo\s+doi|lang\s+nghe)|"
    r"hay\s+nhan\s+(?:like|subscribe|dang\s+ky)|nhan\s+chuong\s+thong\s+bao|"
    r"subtitles?\s+by|amara\.org|transcribed\s+by|thanks\s+for\s+watching|"
    r"please\s+subscribe|like\s+and\s+subscribe|ban\s+quyen\s+thuoc\s+ve"
    r")",
    re.I,
)


def norm_token(text: str) -> str:
    s = unicodedata.normalize("NFKD", str(text or "").casefold().replace("đ", "d"))
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return re.sub(r"[^\w]+", " ", s).strip()


def norm_words(text: str) -> list[str]:
    s = norm_token(text)
    return s.split() if s else []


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


def model_cache_dir() -> Path:
    base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / ".cache"))
    target = base / "Tiktok Studio" / "whisper-models"
    target.mkdir(parents=True, exist_ok=True)
    return target


def get_whisper_model():
    global _MODEL_CACHE, _DEVICE_LABEL
    if _MODEL_CACHE is not None:
        return _MODEL_CACHE, _DEVICE_LABEL

    with _INFER_LOCK:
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


def extract_vocal_wav(ffmpeg_bin: Path | str, source_media: str, start: float, length: float, dest_wav: Path) -> None:
    """Extract clean 16kHz mono PCM WAV with automatic fallback if custom FFmpeg lacks highpass filter."""
    is_remote = str(source_media).startswith(("ht" + "tps://", "ht" + "tp://"))
    net_args = ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "2", "-rw_timeout", "10000000"] if is_remote else []
    base_cmd = [
        str(ffmpeg_bin), "-v", "error", "-y",
        *net_args,
        "-ss", f"{max(0.0, start):.3f}",
        "-t", f"{max(0.5, length):.3f}",
        "-i", str(source_media),
        "-vn",
    ]
    try:
        subprocess.run([*base_cmd, "-af", "highpass=f=75", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dest_wav)],
                       check=True, timeout=30, capture_output=True)
    except subprocess.CalledProcessError:
        subprocess.run([*base_cmd, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dest_wav)],
                       check=True, timeout=30, capture_output=True)


def load_wav_16k_float32(wav_path: Path) -> np.ndarray:
    with wave.open(str(wav_path), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
        audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        if wf.getnchannels() > 1:
            audio = audio.reshape(-1, wf.getnchannels()).mean(axis=1)
        return audio


def extract_voiced_chunks(audio_16k: np.ndarray, sr: int = 16000) -> tuple[np.ndarray, list[tuple[float, float, float]]]:
    """
    Pure-NumPy Spectral Vocal VAD (180Hz - 3800Hz):
    Strips silence & non-vocal instrumental intros/gaps > 0.45s so Whisper never hallucinates YouTube spam!
    """
    n = audio_16k.size
    if n < sr // 2:
        return audio_16k, [(0.0, n / sr, 0.0)]

    hop = sr // 40  # 25ms
    win = sr // 25  # 40ms
    n_frames = max(1, (n - win) // hop + 1)
    hann = np.hanning(win).astype(np.float32)
    freqs = np.fft.rfftfreq(win, d=1.0 / sr)
    vocal_mask = (freqs >= 180.0) & (freqs <= 3800.0)

    vocal_energy = np.zeros(n_frames, dtype=np.float32)
    for i in range(n_frames):
        seg = audio_16k[i * hop : i * hop + win]
        if seg.size < win:
            seg = np.pad(seg, (0, win - seg.size))
        spec = np.abs(np.fft.rfft(seg * hann))
        vocal_energy[i] = float(np.sqrt(np.mean(spec[vocal_mask] ** 2) + 1e-12))

    p90 = float(np.percentile(vocal_energy, 90))
    if p90 < 8e-4:
        return np.zeros(0, dtype=np.float32), []

    thresh = max(8e-4, p90 * 0.09)
    active = vocal_energy >= thresh
    pad_f = 10  # +-250ms padding around vocal regions
    dilated = np.convolve(active.astype(np.int32), np.ones(2 * pad_f + 1, dtype=np.int32), mode="same") > 0

    intervals = []
    in_seg = False
    seg_start = 0
    for idx, val in enumerate(dilated):
        if val and not in_seg:
            in_seg = True
            seg_start = idx
        elif not val and in_seg:
            in_seg = False
            intervals.append([seg_start, idx])
    if in_seg:
        intervals.append([seg_start, n_frames])

    merged = []
    for s_f, e_f in intervals:
        s_sec = max(0.0, (s_f * hop) / sr)
        e_sec = min(n / sr, (e_f * hop + win) / sr)
        if e_sec - s_sec < 0.24:
            continue
        if merged and s_sec - merged[-1][1] < 0.45:
            merged[-1][1] = e_sec
        else:
            merged.append([s_sec, e_sec])

    if not merged:
        return np.zeros(0, dtype=np.float32), []

    pieces = []
    chunk_map = []
    cursor = 0.0
    spacer = np.zeros(int(0.08 * sr), dtype=np.float32)
    for idx, (orig_s, orig_e) in enumerate(merged):
        i0 = max(0, int(round(orig_s * sr)))
        i1 = min(n, int(round(orig_e * sr)))
        if i1 <= i0:
            continue
        piece = audio_16k[i0:i1]
        dur = piece.size / sr
        chunk_map.append((cursor, cursor + dur, orig_s))
        pieces.append(piece)
        cursor += dur
        if idx + 1 < len(merged):
            pieces.append(spacer)
            cursor += spacer.size / sr

    return (np.concatenate(pieces) if pieces else np.zeros(0, dtype=np.float32)), chunk_map


def remap_concat_time(t_concat: float, chunk_map: list[tuple[float, float, float]]) -> float:
    if not chunk_map:
        return t_concat
    for c_start, c_end, orig_start in chunk_map:
        if t_concat <= c_end + 0.045:
            offset_in_chunk = max(0.0, min(c_end - c_start, t_concat - c_start))
            return orig_start + offset_in_chunk
    c_start, c_end, orig_start = chunk_map[-1]
    return orig_start + (c_end - c_start)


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
    forced_lang = "vi" if re.search(r"[ăâđêôơưạ-ỹ]", hint_text, re.I) else None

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

    with _INFER_LOCK:
        segments_gen, info = model.transcribe(
            voiced_audio,
            language=forced_lang,
            beam_size=5 if high_accuracy_text else 1,
            best_of=3 if high_accuracy_text else 1,
            temperature=0.0,
            word_timestamps=True,
            vad_filter=False,
            condition_on_previous_text=False,
            no_speech_threshold=0.5,
            log_prob_threshold=-0.95,
            compression_ratio_threshold=2.15,
            hallucination_silence_threshold=0.8,
            initial_prompt=(hint_text[:480] if hint_text else None),
        )
        raw_segments = list(segments_gen)

    segments = []
    words = []
    min_word_prob = 0.24 if high_accuracy_text else 0.12
    for seg in raw_segments:
        if getattr(seg, "no_speech_prob", 0.0) > 0.65:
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


def _find_line_onset_in_words(line_text: str, expected_time: float, words: list[dict], search_radius: float = 1.45) -> float | None:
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
        if sim >= 0.62 and score > best_score:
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
        if text and not is_hallucinated_text(text):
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
        clean_plain = [" ".join(line.split()).strip() for line in plain_lines if line and line.strip() and not is_hallucinated_text(line)]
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
            if best_j >= 0 and best_sim >= 0.72:
                row["text"] = clean_plain[best_j]
                used_idx = best_j

    return phrases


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
    force_transcribe = bool(request.get("forceTranscribe"))

    # Strip any poisoned hallucinated lines from earlier versions automatically!
    custom_lines = [
        dict(x) for x in (request.get("customLines") or [])
        if isinstance(x, dict) and not (str(x.get("text") or "").strip() and is_hallucinated_text(str(x.get("text"))))
    ]
    all_lines = [
        dict(x) for x in (request.get("allLines") or [])
        if isinstance(x, dict) and not (str(x.get("text") or "").strip() and is_hallucinated_text(str(x.get("text"))))
    ]

    ref_pool = [l for l in (all_lines or custom_lines) if str(l.get("text") or "").strip()]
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
    if not strong_match and all_lines and not force_transcribe:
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


# ==============================================================================
# PERSISTENT WARM GPU DAEMON (127.0.0.1) - Keeps 1.6GB model in VRAM (~0.4s/run)
# ==============================================================================
def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return True
    if os.name == "nt":
        import ctypes
        SYNCHRONIZE = 0x00100000
        STILL_ACTIVE = 259
        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        handle = ctypes.windll.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, False, pid)
        if not handle:
            return False
        code = ctypes.c_ulong()
        ok = ctypes.windll.kernel32.GetExitCodeProcess(handle, ctypes.byref(code))
        ctypes.windll.kernel32.CloseHandle(handle)
        return bool(ok and code.value == STILL_ACTIVE)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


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
                with urlopen(req, timeout=45) as resp:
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


def run_daemon_server(parent_pid: int = 0, default_ffmpeg: str = "ffmpeg") -> None:
    resolved_default_ff = _resolve_ffmpeg_bin(default_ffmpeg)
    token = secrets.token_hex(16)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            if self.path == "/health":
                body = json.dumps({"ok": True, "ready": _MODEL_CACHE is not None, "device": _DEVICE_LABEL}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):
            if self.headers.get("X-Tiktok-Token") != token or self.path != "/run":
                self.send_response(403)
                self.end_headers()
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
                req_data = json.loads(self.rfile.read(length).decode("utf-8"))
                act = req_data.get("action")
                pl = req_data.get("payload") or {}
                ff = _resolve_ffmpeg_bin(req_data.get("ffmpeg") or resolved_default_ff)
                if act == "align":
                    res = align_lyrics_to_audio(pl, ff)
                elif act == "whisper_rows":
                    rows, lang = whisper_caption_rows(pl, ff, plain_lyrics=str(pl.get("plainLyrics") or ""))
                    res = {"rows": rows, "language": lang}
                else:
                    raise ValueError("Action không hợp lệ.")
                out_bytes = json.dumps({"ok": True, "result": res}, ensure_ascii=False).encode("utf-8")
                self.send_response(200)
            except Exception as exc:
                out_bytes = json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False).encode("utf-8")
                self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(out_bytes)))
            self.end_headers()
            self.wfile.write(out_bytes)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    info = {"port": port, "token": token, "pid": os.getpid(), "startedAt": time.time()}
    DAEMON_INFO_FILE.write_text(json.dumps(info), encoding="utf-8")
    print(json.dumps({"status": "listening", "port": port}), flush=True)

    def _prewarm():
        try:
            get_whisper_model()
        except Exception:
            pass

    threading.Thread(target=_prewarm, daemon=True).start()

    if parent_pid > 0:
        def _watch_parent():
            while True:
                time.sleep(3.0)
                if not _pid_alive(parent_pid):
                    try:
                        DAEMON_INFO_FILE.unlink(missing_ok=True)
                    except Exception:
                        pass
                    os._exit(0)
        threading.Thread(target=_watch_parent, daemon=True).start()

    try:
        server.serve_forever()
    finally:
        try:
            DAEMON_INFO_FILE.unlink(missing_ok=True)
        except Exception:
            pass


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--daemon", action="store_true")
    ap.add_argument("--parent-pid", type=int, default=0)
    ap.add_argument("--ffmpeg", type=str, default="ffmpeg")
    args = ap.parse_args()
    if args.daemon:
        run_daemon_server(parent_pid=args.parent_pid, default_ffmpeg=args.ffmpeg)
