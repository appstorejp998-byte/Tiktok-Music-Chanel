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

def extract_vocal_wav(ffmpeg_bin: Path | str, source_media: str, start: float, length: float, dest_wav: Path) -> None:
    """Extract clean 16kHz mono PCM WAV with strict 12s network timeout so remote streams NEVER hang."""
    is_remote = str(source_media).startswith(("ht" + "tps://", "ht" + "tp://"))
    net_args = [
        "-user_agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "2",
        "-rw_timeout", "7000000",
    ] if is_remote else []
    proc_timeout = 12 if is_remote else 18
    base_cmd = [
        str(ffmpeg_bin), "-nostdin", "-v", "error", "-y",
        *net_args,
        "-ss", f"{max(0.0, start):.3f}",
        "-t", f"{max(0.5, length):.3f}",
        "-i", str(source_media),
        "-vn",
    ]
    try:
        subprocess.run(
            [*base_cmd, "-af", "highpass=f=75", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dest_wav)],
            check=True, timeout=proc_timeout, capture_output=True,
        )
    except subprocess.CalledProcessError:
        subprocess.run(
            [*base_cmd, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(dest_wav)],
            check=True, timeout=proc_timeout, capture_output=True,
        )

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
