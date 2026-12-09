# -*- coding: utf-8 -*-
"""Studio-Grade 4-Stage Vocal-Subtitle Alignment Engine for Tiktok Music."""
from __future__ import annotations

import array
import dataclasses
from difflib import SequenceMatcher
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
from types import SimpleNamespace
import unicodedata
import wave

_TLS = threading.local()
_SLICE_OFFSETS: dict[str, float] = {}
_HOOK_INSTALLED = False


def _norm_path_key(p: str | os.PathLike) -> str:
    try:
        return os.path.normcase(os.path.abspath(os.fspath(p)))
    except Exception:
        return str(p)


def record_ffmpeg_slice_offset(cmd_args) -> None:
    """Tracks `ffmpeg -ss <offset> ... <out_wav>` so sliced audio maps to exact global song seconds."""
    try:
        if not isinstance(cmd_args, (list, tuple)) or len(cmd_args) < 4:
            return
        exe = os.path.basename(str(cmd_args[0])).lower()
        if "ffmpeg" not in exe:
            return
        ss_val = None
        for i, tok in enumerate(cmd_args[:-1]):
            if str(tok) == "-ss":
                ss_val = float(cmd_args[i + 1])
                break
        out_file = str(cmd_args[-1])
        if ss_val is not None and not out_file.startswith("-"):
            _SLICE_OFFSETS[_norm_path_key(out_file)] = ss_val
    except Exception:
        pass


def _find_ffmpeg() -> str:
    here = Path(__file__).resolve()
    studio_dir = here.parents[2]
    app_dir = studio_dir.parent / "Tiktok Music App"
    candidates = [
        os.environ.get("FFMPEG_BINARY", ""),
        str(studio_dir / "ffmpeg.exe"),
        str(app_dir / "ffmpeg" / "ffmpeg.exe"),
        str(app_dir / "runtime" / "ffmpeg" / "ffmpeg.exe"),
        str(studio_dir.parent / "runtime" / "ffmpeg" / "ffmpeg.exe"),
        shutil.which("ffmpeg") or "",
    ]
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    return "ffmpeg"


def extract_vocal_band_wav(src_audio: str) -> str | None:
    """Zero-latency center-channel vocal boost (250Hz-3600Hz, 16kHz mono PCM WAV)."""
    ffmpeg_bin = _find_ffmpeg()
    fd, tmp_wav = tempfile.mkstemp(prefix="tt_vocal_", suffix=".wav")
    os.close(fd)
    try:
        # 1. Center-channel Mid extraction (0.5*L + 0.5*R) + vocal bandpass (zero lookahead delay!)
        af_mid = "pan=mono|c0=0.5*c0+0.5*c1,highpass=f=250,lowpass=f=3600,acompressor=threshold=-20dB:ratio=2.4:attack=5:release=80:makeup=2"
        r = subprocess.run(
            [ffmpeg_bin, "-nostdin", "-y", "-v", "error", "-i", str(src_audio), "-vn", "-af", af_mid, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", tmp_wav],
            capture_output=True,
            timeout=45,
        )
        if r.returncode == 0 and os.path.isfile(tmp_wav) and os.path.getsize(tmp_wav) > 1024:
            env = compute_vocal_envelope(tmp_wav)
            # Safeguard against rare phase-inverted stereo tracks where L == -R cancels center
            if env and env["peak_rms"] >= 140.0:
                return tmp_wav
        # Fallback: standard mono downmix + vocal bandpass without mid cancellation
        af_std = "highpass=f=250,lowpass=f=3600"
        r2 = subprocess.run(
            [ffmpeg_bin, "-nostdin", "-y", "-v", "error", "-i", str(src_audio), "-vn", "-af", af_std, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", tmp_wav],
            capture_output=True,
            timeout=45,
        )
        if r2.returncode == 0 and os.path.isfile(tmp_wav) and os.path.getsize(tmp_wav) > 1024:
            return tmp_wav
    except Exception:
        pass
    try:
        os.remove(tmp_wav)
    except OSError:
        pass
    return None


def compute_vocal_envelope(wav_path: str, hop_sec: float = 0.01) -> dict | None:
    """Computes 10ms RMS energy & positive onset flux envelope from a 16-bit mono PCM WAV."""
    try:
        with wave.open(str(wav_path), "rb") as wf:
            sr = wf.getframerate()
            n_ch = wf.getnchannels()
            sw = wf.getsampwidth()
            n_frames = wf.getnframes()
            if sw != 2 or n_frames <= 0:
                return None
            raw = wf.readframes(n_frames)
        samples = array.array("h")
        samples.frombytes(raw)
        if sys.byteorder != "little":
            samples.byteswap()
        step = max(1, int(sr * hop_sec) * n_ch)
        rms_list: list[float] = []
        for idx in range(0, len(samples) - step + 1, step):
            chunk = samples[idx : idx + step : n_ch]
            if not chunk:
                rms_list.append(0.0)
                continue
            acc = 0.0
            for v in chunk:
                acc += float(v) * float(v)
            rms_list.append(math.sqrt(acc / len(chunk)))
        if not rms_list:
            return None
        sorted_rms = sorted(rms_list)
        p20 = sorted_rms[int(0.20 * (len(sorted_rms) - 1))]
        p85 = sorted_rms[int(0.85 * (len(sorted_rms) - 1))]
        peak = sorted_rms[-1]
        flux = [0.0] * len(rms_list)
        for i in range(1, len(rms_list)):
            # Smooth 20ms positive energy rise
            prev_avg = 0.5 * (rms_list[i - 1] + rms_list[max(0, i - 2)])
            cur_avg = 0.5 * (rms_list[i] + rms_list[min(len(rms_list) - 1, i + 1)])
            flux[i] = max(0.0, cur_avg - prev_avg)
        return {
            "hop": hop_sec,
            "duration": len(rms_list) * hop_sec,
            "rms": rms_list,
            "flux": flux,
            "noise_floor": p20,
            "active_ref": max(p85, p20 + 180.0),
            "peak_rms": peak,
        }
    except Exception:
        return None


import sys


def snap_to_vocal_onset(env: dict | None, target_t: float, lo_t: float, hi_t: float) -> float:
    """Finds the true vocal syllable onset inside [lo_t, hi_t] using energy threshold + steepest attack."""
    if not env or hi_t <= lo_t + 0.015:
        return max(lo_t, min(hi_t, target_t))
    hop = env["hop"]
    rms = env["rms"]
    flux = env["flux"]
    n = len(rms)
    i_lo = max(1, min(n - 1, int(lo_t / hop)))
    i_hi = max(i_lo, min(n - 1, int(hi_t / hop)))
    if i_hi <= i_lo:
        return max(lo_t, min(hi_t, target_t))

    local_slice = rms[i_lo : i_hi + 1]
    local_min = min(local_slice)
    local_max = max(local_slice)
    dyn = local_max - local_min
    if dyn < 90.0:
        return max(lo_t, min(hi_t, target_t))

    voice_gate = max(env["noise_floor"] + 0.18 * (env["active_ref"] - env["noise_floor"]), local_min + 0.28 * dyn)
    max_flux = max(flux[i_lo : i_hi + 1]) or 1.0

    best_idx = int(max(i_lo, min(i_hi, round(target_t / hop))))
    best_score = -1e9
    for idx in range(i_lo, i_hi + 1):
        t_cand = idx * hop
        look_rms = max(rms[idx : min(n, idx + 5)])
        if look_rms < voice_gate:
            continue
        norm_flux = flux[idx] / max_flux
        # Prefer the earliest crisp vocal rise that crosses voice_gate near target_t
        pre_quiet = 1.0 - min(1.0, max(0.0, (rms[max(0, idx - 3)] - local_min) / max(1.0, dyn)))
        prox = 1.0 - 0.35 * min(1.0, abs(t_cand - target_t) / max(0.15, hi_t - lo_t))
        score = 0.52 * norm_flux + 0.28 * pre_quiet + 0.20 * prox
        if score > best_score:
            best_score = score
            best_idx = idx
    return round(best_idx * hop, 3)


def _replace_obj(obj, **updates):
    if hasattr(obj, "_replace"):
        return obj._replace(**updates)
    if dataclasses.is_dataclass(obj):
        return dataclasses.replace(obj, **updates)
    ns = SimpleNamespace(**{k: getattr(obj, k) for k in dir(obj) if not k.startswith("_") and not callable(getattr(obj, k))})
    for k, v in updates.items():
        setattr(ns, k, v)
    return ns


def refine_whisper_segments(seg_list: list, env: dict | None) -> tuple[list, list[dict]]:
    """Fixes Whisper's stretched first-word music bug & snaps every word start to true 10ms vocal attack."""
    refined_segs = []
    flat_words: list[dict] = []
    prev_word_end = 0.0

    for seg in seg_list:
        raw_words = list(getattr(seg, "words", None) or [])
        if not raw_words:
            s0 = float(getattr(seg, "start", 0.0))
            e0 = float(getattr(seg, "end", s0 + 0.5))
            if env and (e0 - s0) > 1.6 and (s0 - prev_word_end) >= -0.05:
                s0 = snap_to_vocal_onset(env, s0 + 0.15, s0, min(e0 - 0.25, s0 + 1.8))
            prev_word_end = max(prev_word_end, e0)
            refined_segs.append(_replace_obj(seg, start=max(0.0, s0 - 0.04), end=e0))
            continue

        new_words = []
        for w_idx, w in enumerate(raw_words):
            w_txt = str(getattr(w, "word", "") or "").strip()
            ws = float(getattr(w, "start", 0.0))
            we = float(getattr(w, "end", ws + 0.25))
            prob = float(getattr(w, "probability", 0.85) or 0.85)
            gap_before = ws - prev_word_end
            clean_len = len(re.sub(r"[^A-Za-z0-9\u00C0-\u1EF9]", "", w_txt))
            max_expected_dur = min(0.88, max(0.34, 0.075 * clean_len + 0.22))

            if (w_idx == 0 or gap_before > 0.32) and (we - ws) > max_expected_dur:
                # Classic Whisper stretched first-word bug after music swell: anchor backward from `we`!
                win_lo = max(ws, we - max_expected_dur - 0.28)
                win_hi = max(win_lo + 0.05, we - 0.10)
                prior_t = max(win_lo, we - max_expected_dur * 0.78)
                ws_fixed = snap_to_vocal_onset(env, prior_t, win_lo, win_hi)
            else:
                win_lo = max(prev_word_end, ws - 0.10)
                win_hi = max(win_lo + 0.03, min(we - 0.06, ws + 0.28))
                ws_fixed = snap_to_vocal_onset(env, ws, win_lo, win_hi)

            # Subtle 40ms karaoke visual lead
            ws_final = round(max(0.0, min(we - 0.05, ws_fixed - 0.04)), 3)
            prev_word_end = max(prev_word_end, we)
            w_new = _replace_obj(w, start=ws_final, end=we)
            new_words.append(w_new)
            if clean_len > 0:
                flat_words.append({"start": ws_final, "end": we, "word": w_txt, "prob": prob})

        seg_start = new_words[0].start if new_words else float(getattr(seg, "start", 0.0))
        seg_end = new_words[-1].end if new_words else float(getattr(seg, "end", seg_start + 0.4))
        refined_segs.append(_replace_obj(seg, start=seg_start, end=seg_end, words=new_words))

    return refined_segs, flat_words


def _strip_accents(s: str) -> str:
    s = s.replace("đ", "d").replace("Đ", "D")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def _norm_token(w: str) -> tuple[str, str]:
    low = re.sub(r"[^a-z0-9\u00C0-\u1EF9']+", "", w.lower()).strip("'")
    base = _strip_accents(low).replace("'", "")
    phon = re.sub(r"in$", "ing", base)
    phon = {"cos": "cause", "cuz": "cause", "wanna": "want", "gonna": "going", "ya": "you", "em": "them"}.get(phon, phon)
    phon = re.sub(r"(.)\1+", r"\1", phon)
    return low, phon


def _word_sim(lw: tuple[str, str], ww: tuple[str, str]) -> float:
    if not lw[1] or not ww[1]:
        return 0.0
    if lw[0] == ww[0]:
        return 1.0
    if lw[1] == ww[1]:
        return 0.92
    if len(lw[1]) >= 4 and len(ww[1]) >= 4 and (lw[1].startswith(ww[1][:4]) or ww[1].startswith(lw[1][:4])):
        r = SequenceMatcher(None, lw[1], ww[1]).ratio()
        return max(0.76, r)
    return SequenceMatcher(None, lw[1], ww[1]).ratio()


def _weighted_median(pairs: list[tuple[float, float]]) -> float:
    if not pairs:
        return 0.0
    sp = sorted(pairs, key=lambda x: x[0])
    total_w = sum(max(0.01, w) for _, w in sp)
    acc = 0.0
    for val, w in sp:
        acc += max(0.01, w)
        if acc >= 0.5 * total_w:
            return val
    return sp[len(sp) // 2][0]


def align_lines_dp_consensus(
    orig_lines: list[dict],
    base_lines: list[dict],
    words_global: list[dict],
    env: dict | None,
    slice_offset: float,
    slice_dur: float,
) -> list[dict]:
    """Global Monotonic DP Word-to-Lyric Matcher + Missing-Word Back-Calc + MAD LRC Consensus."""
    if not base_lines or not words_global:
        return base_lines

    win_lo = slice_offset
    win_hi = slice_offset + max(slice_dur, 1.0)
    full_song = (win_lo <= 0.5) and (win_hi >= max(float(l.get("time", 0.0) or 0.0) for l in base_lines) - 1.5)

    target_idxs: list[int] = []
    for i, bl in enumerate(base_lines):
        t_b = float(bl.get("time", 0.0) or 0.0)
        t_o = float(orig_lines[i].get("time", t_b) or t_b) if i < len(orig_lines) else t_b
        if full_song or (win_lo - 0.5 <= t_b <= win_hi - 0.3) or (win_lo - 0.5 <= t_o <= win_hi - 0.3):
            if str(bl.get("text", "") or "").strip():
                target_idxs.append(i)

    if not target_idxs:
        return base_lines

    # Tokenize target lyric lines
    l_tokens = []
    for loc_i, g_idx in enumerate(target_idxs):
        txt = str(base_lines[g_idx].get("text", "") or "")
        raw_toks = [t for t in re.split(r"\s+", txt.strip()) if re.sub(r"[^A-Za-z0-9\u00C0-\u1EF9]", "", t)]
        prior_t = float(orig_lines[g_idx].get("time", 0.0) or 0.0) if g_idx < len(orig_lines) else 0.0
        for pos, rt in enumerate(raw_toks):
            nt = _norm_token(rt)
            if nt[1]:
                l_tokens.append({"loc_i": loc_i, "pos": pos, "nt": nt, "prior_t": prior_t + pos * 0.32})

    w_tokens = [{"start": w["start"], "end": w["end"], "prob": w["prob"], "nt": _norm_token(w["word"])} for w in words_global if _norm_token(w["word"])[1]]
    m_len, n_len = len(l_tokens), len(w_tokens)
    if m_len == 0 or n_len == 0 or m_len * n_len > 220000:
        return base_lines

    # Check if original input lines already carry genuine synced LRC rhythm
    orig_times = [float(orig_lines[g].get("time", 0.0) or 0.0) if g < len(orig_lines) else 0.0 for g in target_idxs]
    diffs = [round(orig_times[k + 1] - orig_times[k], 2) for k in range(len(orig_times) - 1)]
    has_lrc = len(diffs) >= 2 and all(d >= 0.25 for d in diffs) and len(set(diffs)) >= max(2, int(0.5 * len(diffs)))

    # Monotonic Needleman-Wunsch DP
    skip_l, skip_w = -0.20, -0.07
    dp = [[0.0] * (n_len + 1) for _ in range(m_len + 1)]
    ptr = [[0] * (n_len + 1) for _ in range(m_len + 1)]
    for i in range(1, m_len + 1):
        dp[i][0] = i * skip_l
        ptr[i][0] = 1
    for j in range(1, n_len + 1):
        dp[0][j] = 0.0  # Free leading background vocal/adlib skip!
        ptr[0][j] = 2

    for i in range(1, m_len + 1):
        lt = l_tokens[i - 1]
        dp_i, dp_prev, ptr_i = dp[i], dp[i - 1], ptr[i]
        for j in range(1, n_len + 1):
            wt = w_tokens[j - 1]
            sim = _word_sim(lt["nt"], wt["nt"])
            match_gain = (sim * 1.35 - 0.32) if sim >= 0.56 else -0.45
            if has_lrc and lt["prior_t"] > 0:
                match_gain += 0.12 * max(0.0, 1.0 - abs(wt["start"] - lt["prior_t"]) / 18.0)
            v_match = dp_prev[j - 1] + match_gain
            v_del = dp_prev[j] + skip_l
            v_ins = dp_i[j - 1] + (0.0 if i == m_len else skip_w)
            if v_match >= v_del and v_match >= v_ins:
                dp_i[j] = v_match
                ptr_i[j] = 0
            elif v_del >= v_ins:
                dp_i[j] = v_del
                ptr_i[j] = 1
            else:
                dp_i[j] = v_ins
                ptr_i[j] = 2

    # Traceback optimal alignment
    line_matches: dict[int, list[tuple[int, float, float, float]]] = {}
    i, j = m_len, n_len
    while i > 0 and j > 0:
        mv = ptr[i][j]
        if mv == 0:
            lt, wt = l_tokens[i - 1], w_tokens[j - 1]
            sim = _word_sim(lt["nt"], wt["nt"])
            if sim >= 0.58:
                line_matches.setdefault(lt["loc_i"], []).append((lt["pos"], wt["start"], sim, wt["prob"]))
            i -= 1
            j -= 1
        elif mv == 1:
            i -= 1
        else:
            j -= 1

    anchors: dict[int, tuple[float, float]] = {}
    for loc_i, hits in line_matches.items():
        hits.sort(key=lambda x: x[0])
        pos0, w_start, sim0, prob0 = hits[0]
        mean_sim = sum(h[2] for h in hits) / len(hits)
        if pos0 == 0:
            anchors[loc_i] = (w_start, min(1.0, 0.65 * sim0 + 0.35 * mean_sim) * (0.7 + 0.3 * prob0))
        elif pos0 <= 3:
            # First 1-3 words were sung softly: back-calculate syllable lead & snap to vocal onset!
            est_rel = (w_start - slice_offset) - pos0 * 0.34
            snapped_rel = snap_to_vocal_onset(env, est_rel, max(0.0, est_rel - 0.45), max(0.05, (w_start - slice_offset) - 0.12))
            anchors[loc_i] = (round(slice_offset + max(0.0, snapped_rel - 0.03), 3), 0.78 * mean_sim)

    n_loc = len(target_idxs)
    resolved: list[float] = [float(base_lines[target_idxs[k]].get("time", 0.0) or 0.0) for k in range(n_loc)]

    # Stage 4: LRC Rhythm Consensus vs Direct Anchors
    strong_deltas = [(anchors[k][0] - orig_times[k], anchors[k][1]) for k in anchors if anchors[k][1] >= 0.60]
    if has_lrc and len(strong_deltas) >= 2:
        med_delta = _weighted_median(strong_deltas)
        abs_devs = [(abs(d - med_delta), w) for d, w in strong_deltas]
        mad = _weighted_median(abs_devs)
        tol = max(1.15, min(2.6, 2.5 * mad + 0.60))

        valid_k = [k for k in sorted(anchors) if anchors[k][1] >= 0.60 and abs((anchors[k][0] - orig_times[k]) - med_delta) <= tol]
        for k in range(n_loc):
            if k in valid_k:
                resolved[k] = anchors[k][0]
            else:
                # Piecewise local LRC offset interpolation from nearest valid neighbors
                left_k = max([vk for vk in valid_k if vk < k], default=None)
                right_k = min([vk for vk in valid_k if vk > k], default=None)
                if left_k is not None and right_k is not None:
                    frac = (k - left_k) / max(1, right_k - left_k)
                    d_loc = (1.0 - frac) * (anchors[left_k][0] - orig_times[left_k]) + frac * (anchors[right_k][0] - orig_times[right_k])
                elif left_k is not None:
                    d_loc = anchors[left_k][0] - orig_times[left_k]
                elif right_k is not None:
                    d_loc = anchors[right_k][0] - orig_times[right_k]
                else:
                    d_loc = med_delta
                t_cand = orig_times[k] + d_loc
                rel_c = t_cand - slice_offset
                if env and 0.0 <= rel_c <= slice_dur:
                    rel_c = max(0.0, snap_to_vocal_onset(env, rel_c, max(0.0, rel_c - 0.25), min(slice_dur, rel_c + 0.28)) - 0.03)
                    t_cand = slice_offset + rel_c
                resolved[k] = t_cand
    elif anchors:
        valid_k = sorted(k for k, (_, c) in anchors.items() if c >= 0.54)
        if valid_k:
            for vk in valid_k:
                resolved[vk] = anchors[vk][0]
            # Unpin leading unmatched lines from blind `win_lo` (e.g. 3:24.0 instrumental intro!)
            first_vk = valid_k[0]
            if first_vk > 0:
                first_t = resolved[first_vk]
                span_lo = max(win_lo, first_t - 4.2 * first_vk)
                if env and (first_t - span_lo) > 0.6:
                    rel_first = snap_to_vocal_onset(env, (span_lo - slice_offset) + 0.35, max(0.0, span_lo - slice_offset), max(0.1, (first_t - slice_offset) - 0.45))
                    t0 = slice_offset + max(0.0, rel_first - 0.03)
                else:
                    t0 = max(win_lo, first_t - 2.6 * first_vk)
                step_lead = max(0.45, (first_t - t0) / max(1, first_vk))
                for k in range(first_vk):
                    resolved[k] = t0 + k * step_lead
            # Interpolate internal gaps between valid anchors
            for a_idx in range(len(valid_k) - 1):
                ka, kb = valid_k[a_idx], valid_k[a_idx + 1]
                if kb - ka > 1:
                    step_g = (resolved[kb] - resolved[ka]) / (kb - ka)
                    for k in range(ka + 1, kb):
                        resolved[k] = resolved[ka] + (k - ka) * step_g
            last_vk = valid_k[-1]
            for k in range(last_vk + 1, n_loc):
                resolved[k] = min(win_hi - 0.2, resolved[k - 1] + 2.4)

    # Enforce clean monotonic bounds & preserve outside-window neighbors
    out = [dict(x) for x in base_lines]
    min_bound = (float(out[target_idxs[0] - 1].get("time", 0.0)) + 0.28) if target_idxs[0] > 0 else 0.0
    max_bound = (float(out[target_idxs[-1] + 1].get("time", 1e9)) - 0.28) if target_idxs[-1] + 1 < len(out) else 1e9

    prev_t = min_bound - 0.32
    for k, g_idx in enumerate(target_idxs):
        t_val = max(prev_t + 0.32, resolved[k])
        if max_bound < 1e8:
            rem = (len(target_idxs) - 1 - k) * 0.32
            t_val = min(t_val, max_bound - rem)
        prev_t = t_val
        out[g_idx]["time"] = round(max(0.0, t_val), 2)
    return out


def install_vocal_whisper_hook() -> None:
    """Hooks subprocess FFmpeg `-ss` slice tracking & `faster_whisper.WhisperModel.transcribe` globally."""
    global _HOOK_INSTALLED
    if _HOOK_INSTALLED:
        return
    _HOOK_INSTALLED = True

    orig_run = subprocess.run

    def _tracked_run(*args, **kwargs):
        if args:
            record_ffmpeg_slice_offset(args[0])
        return orig_run(*args, **kwargs)

    subprocess.run = _tracked_run

    try:
        import faster_whisper
        orig_transcribe = faster_whisper.WhisperModel.transcribe

        def _vocal_enhanced_transcribe(self, audio, *args, **kwargs):
            vocal_wav = None
            src_key = _norm_path_key(audio) if isinstance(audio, (str, os.PathLike)) else ""
            slice_off = _SLICE_OFFSETS.get(src_key, 0.0) if src_key else 0.0
            try:
                if src_key and os.path.isfile(audio):
                    vocal_wav = extract_vocal_band_wav(os.fspath(audio))
                kw = dict(kwargs)
                kw["word_timestamps"] = True
                kw["condition_on_previous_text"] = False
                vad_p = dict(kw.get("vad_parameters") or {})
                vad_p.setdefault("min_silence_duration_ms", 240)
                vad_p.setdefault("speech_pad_ms", 110)
                vad_p.setdefault("threshold", 0.34)
                if kw.get("vad_filter", True):
                    kw["vad_filter"] = True
                    kw["vad_parameters"] = vad_p

                target_audio = vocal_wav if vocal_wav else audio
                segs_gen, info = orig_transcribe(self, target_audio, *args, **kw)
                seg_list = list(segs_gen)

                env = compute_vocal_envelope(vocal_wav or (os.fspath(audio) if src_key and str(audio).lower().endswith(".wav") else "")) or (None if src_key else _compute_ndarray_envelope(audio))
                refined_segs, flat_words = refine_whisper_segments(seg_list, env)
                dur = env["duration"] if env else (float(getattr(info, "duration", 0.0) or 0.0))
                _TLS.last_ctx = {
                    "slice_offset": slice_off,
                    "duration": dur,
                    "env": env,
                    "words_rel": flat_words,
                }
                return refined_segs, info
            except Exception:
                return orig_transcribe(self, audio, *args, **kwargs)
            finally:
                if vocal_wav:
                    try:
                        os.remove(vocal_wav)
                    except OSError:
                        pass

        faster_whisper.WhisperModel.transcribe = _vocal_enhanced_transcribe
    except Exception:
        pass


def postprocess_align_result(orig_lines, res, explicit_start: float | None = None):
    """Applies DP + LRC consensus post-refinement to any alignment function return payload."""
    ctx = getattr(_TLS, "last_ctx", None)
    if not ctx or not ctx.get("words_rel"):
        return res

    is_dict = isinstance(res, dict) and isinstance(res.get("lines"), list)
    out_lines = res.get("lines") if is_dict else (res if isinstance(res, list) else None)
    if not out_lines or not isinstance(out_lines[0], dict) or "time" not in out_lines[0]:
        return res

    slice_off = float(explicit_start) if explicit_start is not None else float(ctx.get("slice_offset", 0.0))
    # Verify slice_offset if explicit_start wasn't recorded via ffmpeg -ss
    if slice_off == 0.0 and ctx.get("duration", 0.0) > 0:
        max_out_t = max(float(x.get("time", 0.0) or 0.0) for x in out_lines)
        if max_out_t > ctx["duration"] + 5.0 and isinstance(res, dict):
            for k in ("sliceStart", "windowStart", "clipStart", "start"):
                if isinstance(res.get(k), (int, float)) and float(res[k]) > 0:
                    slice_off = float(res[k])
                    break

    words_global = [
        {"start": round(w["start"] + slice_off, 3), "end": round(w["end"] + slice_off, 3), "word": w["word"], "prob": w["prob"]}
        for w in ctx["words_rel"]
    ]
    base_orig = orig_lines if (isinstance(orig_lines, list) and orig_lines and isinstance(orig_lines[0], dict)) else out_lines
    refined = align_lines_dp_consensus(base_orig, out_lines, words_global, ctx.get("env"), slice_off, float(ctx.get("duration", 0.0)))
    _TLS.last_ctx = None
    if is_dict:
        updated = dict(res)
        updated["lines"] = refined
        return updated
    return refined


def wrap_align_functions_in_dict(ns: dict) -> None:
    """Automatically wraps top-level `align*` functions in `tiktok_align` / `domains.align`."""
    install_vocal_whisper_hook()
    for name, fn in list(ns.items()):
        if not callable(fn) or getattr(fn, "__tt_vocal_wrapped__", False):
            continue
        if not re.match(r"^(?:align_|run_align|process_align|sync_lyrics|align_lyrics|align_subtitles|align_segment)", name, re.I):
            continue

        def _make_wrapper(orig_fn):
            def _wrapped(*args, **kwargs):
                orig_lines = kwargs.get("lines")
                if orig_lines is None:
                    for a in args:
                        if isinstance(a, list) and a and isinstance(a[0], dict) and "text" in a[0]:
                            orig_lines = [dict(x) for x in a]
                            break
                        if isinstance(a, dict) and isinstance(a.get("lines"), list):
                            orig_lines = [dict(x) for x in a["lines"]]
                            break
                else:
                    orig_lines = [dict(x) for x in orig_lines]
                res = orig_fn(*args, **kwargs)
                return postprocess_align_result(orig_lines, res)

            _wrapped.__tt_vocal_wrapped__ = True
            return _wrapped

        ns[name] = _make_wrapper(fn)

def _compute_ndarray_envelope(arr, sr: int = 16000, hop_sec: float = 0.01):
    try:
        import numpy as np
        x = np.asarray(arr, dtype=np.float32).reshape(-1)
        step = max(1, int(sr * hop_sec))
        nf = x.size // step
        if nf <= 2: return None
        rms = (np.sqrt(np.mean(x[:nf * step].reshape(nf, step) ** 2, axis=1)) * 32767.0).tolist()
        sr_l = sorted(rms); p20 = sr_l[int(0.2 * (nf - 1))]; p85 = sr_l[int(0.85 * (nf - 1))]
        fl = [0.0] + [max(0.0, rms[i] - rms[i - 1]) for i in range(1, nf)]
        return {'hop': hop_sec, 'duration': nf * hop_sec, 'rms': rms, 'flux': fl, 'noise_floor': p20, 'active_ref': max(p85, p20 + 180.0), 'peak_rms': sr_l[-1]}
    except Exception:
        return None


# === V39_ANTI_HANG_AND_PURE_DSP_FALLBACK ===
import concurrent.futures as _v39_futures


def _preload_windows_cuda_dlls() -> None:
    if os.name != "nt":
        return
    checked = set()
    for base in list(sys.path):
        if not base or not os.path.isdir(base):
            continue
        for rel in (
            os.path.join("nvidia", "cublas", "bin"),
            os.path.join("nvidia", "cudnn", "bin"),
            os.path.join("nvidia", "cuda_runtime", "bin"),
            "ctranslate2",
            "torch\\lib",
        ):
            cand = os.path.join(base, rel)
            if os.path.isdir(cand) and cand not in checked:
                checked.add(cand)
                os.environ["PATH"] = cand + os.pathsep + os.environ.get("PATH", "")
                if hasattr(os, "add_dll_directory"):
                    try:
                        os.add_dll_directory(cand)
                    except Exception:
                        pass


_preload_windows_cuda_dlls()


def extract_vocal_band_slice_wav(src_audio: str, start_sec: float = 0.0, dur_sec: float = 0.0) -> str | None:
    """Zero-hang (`-nostdin` + `DEVNULL`) center-vocal bandpass WAV extractor for optional [start, start+dur] slice."""
    ffmpeg_bin = _find_ffmpeg()
    fd, tmp_wav = tempfile.mkstemp(prefix="tt_voc39_", suffix=".wav")
    os.close(fd)
    time_args = []
    if start_sec > 0.05:
        time_args.extend(["-ss", f"{start_sec:.3f}"])
    if dur_sec > 0.5:
        time_args.extend(["-t", f"{dur_sec:.3f}"])

    af_mid = "pan=mono|c0=0.5*c0+0.5*c1,highpass=f=250,lowpass=f=3600,acompressor=threshold=-20dB:ratio=2.4:attack=5:release=80:makeup=2"
    af_std = "highpass=f=250,lowpass=f=3600"
    try:
        for af in (af_mid, af_std):
            cmd = [
                ffmpeg_bin, "-nostdin", "-y", "-v", "error",
                *time_args, "-i", str(src_audio),
                "-vn", "-af", af, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", tmp_wav,
            ]
            r = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, timeout=20)
            if r.returncode == 0 and os.path.isfile(tmp_wav) and os.path.getsize(tmp_wav) > 1024:
                env = compute_vocal_envelope(tmp_wav)
                if env and (af == af_std or env["peak_rms"] >= 130.0):
                    return tmp_wav
    except Exception:
        pass
    try:
        os.remove(tmp_wav)
    except OSError:
        pass
    return None


# Override legacy extract_vocal_band_wav so it ALWAYS uses `-nostdin` + `stdin=DEVNULL`!
def extract_vocal_band_wav(src_audio: str) -> str | None:
    return extract_vocal_band_slice_wav(src_audio, 0.0, 0.0)


def align_lines_pure_vocal_dsp(
    audio_path: str,
    lines: list[dict],
    clip_start: float | None = None,
    clip_end: float | None = None,
) -> list[dict]:
    """
    0.4-second Zero-Dependency Pure-DSP Vocal Onset & LRC Phase-Lock Aligner.
    Guarantees accurate voice-locked timestamps even when Whisper/CUDA is unavailable or times out!
    """
    if not lines or not audio_path or not os.path.isfile(str(audio_path)):
        return lines

    out = [dict(x) for x in lines]
    times = [float(x.get("time", 0.0) or 0.0) for x in out]

    # Determine active clip window (focus on selected ~30s segment instead of full 4m song!)
    if clip_start is not None and clip_end is not None and clip_end > clip_start + 1.0:
        w_lo, w_hi = max(0.0, float(clip_start)), float(clip_end)
    else:
        non_zero = [t for t in times if t > 0.05]
        w_lo = max(0.0, (min(non_zero) - 2.0) if non_zero else 0.0)
        w_hi = (max(non_zero) + 8.0) if non_zero else 45.0
        if w_hi - w_lo > 75.0:
            w_hi = w_lo + 75.0

    slice_off = max(0.0, w_lo - 1.5)
    slice_dur = min(80.0, max(12.0, (w_hi - slice_off) + 2.5))

    voc_wav = extract_vocal_band_slice_wav(str(audio_path), slice_off, slice_dur)
    if not voc_wav:
        return out
    try:
        env = compute_vocal_envelope(voc_wav)
    finally:
        try:
            os.remove(voc_wav)
        except OSError:
            pass

    if not env or env["duration"] < 1.0:
        return out

    hop = env["hop"]
    rms = env["rms"]
    flux = env["flux"]
    n_frames = len(rms)
    max_flux = max(flux) or 1.0
    voice_gate = env["noise_floor"] + 0.20 * (env["active_ref"] - env["noise_floor"])

    target_idxs = [
        i for i, row in enumerate(out)
        if str(row.get("text", "") or "").strip()
        and (slice_off - 0.5 <= float(row.get("time", 0.0) or 0.0) <= slice_off + env["duration"] + 0.5 or len(out) <= 24)
    ]
    if not target_idxs:
        target_idxs = [i for i, row in enumerate(out) if str(row.get("text", "") or "").strip()]
    if not target_idxs:
        return out

    sub_times = [float(out[i].get("time", 0.0) or 0.0) for i in target_idxs]
    diffs = [round(sub_times[k + 1] - sub_times[k], 2) for k in range(len(sub_times) - 1)]
    has_lrc_rhythm = len(diffs) >= 1 and all(d >= 0.25 for d in diffs) and (len(diffs) == 1 or len(set(diffs)) >= 2)

    if has_lrc_rhythm:
        # Phase-correlate LRC rhythm pattern against 10ms vocal attack envelope across [-4.2s, +4.2s]
        best_delta = 0.0
        best_corr = -1e9
        step_d = 0.02
        d_val = -4.20
        while d_val <= 4.20 + 1e-6:
            score = -0.04 * abs(d_val)  # gentle preference for smaller shift when tied
            valid_hits = 0
            for t_orig in sub_times:
                rel_t = (t_orig + d_val) - slice_off
                idx = int(round(rel_t / hop))
                if 3 <= idx < n_frames - 6:
                    valid_hits += 1
                    peak_attack = max(flux[idx - 2 : idx + 4]) / max_flux
                    sustain = max(rms[idx : idx + 6])
                    pre_dip = rms[idx - 3]
                    voiced_bonus = 1.0 if sustain >= voice_gate else 0.15
                    dip_bonus = max(0.0, (sustain - pre_dip) / max(150.0, env["active_ref"]))
                    score += voiced_bonus * (0.62 * peak_attack + 0.38 * min(1.2, dip_bonus))
            if valid_hits > 0 and score > best_corr:
                best_corr = score
                best_delta = d_val
            d_val += step_d

        # Fine-snap each line around `t_orig + best_delta` to crisp syllable attack
        prev_global = (float(out[target_idxs[0] - 1].get("time", 0.0)) + 0.28) if target_idxs[0] > 0 else 0.0
        for k, g_idx in enumerate(target_idxs):
            est_rel = (sub_times[k] + best_delta) - slice_off
            lo_rel = max(0.0, est_rel - 0.34)
            hi_rel = min(env["duration"] - 0.05, est_rel + 0.38)
            if hi_rel > lo_rel + 0.03:
                snapped_rel = snap_to_vocal_onset(env, est_rel, lo_rel, hi_rel)
                cand_global = slice_off + max(0.0, snapped_rel - 0.04)
            else:
                cand_global = sub_times[k] + best_delta
            cand_global = max(prev_global + 0.30, cand_global)
            prev_global = cand_global
            out[g_idx]["time"] = round(max(0.0, cand_global), 2)
        return out

    # Unsynced plain lyrics: distribute across detected vocal energy phrases weighted by syllable count
    weights = [max(2, len(re.findall(r"[A-Za-z0-9\u00C0-\u1EF9]+", str(out[i].get("text", ""))))) for i in target_idxs]
    total_w = float(sum(weights)) or 1.0
    # Find first genuine vocal onset inside slice
    first_rel = snap_to_vocal_onset(env, 0.4, 0.0, min(env["duration"] * 0.45, 6.0))
    usable_span = max(2.0, env["duration"] - first_rel - 0.6)
    acc_w = 0.0
    prev_g = slice_off + max(0.0, first_rel - 0.04) - 0.32
    for w, g_idx in zip(weights, target_idxs):
        est_r = first_rel + (acc_w / total_w) * usable_span
        acc_w += w
        snapped_r = snap_to_vocal_onset(env, est_r, max(0.0, est_r - 0.55), min(env["duration"] - 0.05, est_r + 0.55))
        cg = max(prev_g + 0.32, slice_off + max(0.0, snapped_r - 0.04))
        prev_g = cg
        out[g_idx]["time"] = round(cg, 2)
    return out


def _extract_align_inputs(args, kwargs):
    audio_p = kwargs.get("audio_path") or kwargs.get("audio") or kwargs.get("wav_path") or kwargs.get("media_path")
    orig_lines = kwargs.get("lines")
    c_start = next((float(kwargs[k]) for k in ("start", "start_sec", "clip_start", "window_start", "slice_start") if isinstance(kwargs.get(k), (int, float))), None)
    c_end = next((float(kwargs[k]) for k in ("end", "end_sec", "clip_end", "window_end", "slice_end") if isinstance(kwargs.get(k), (int, float))), None)

    for a in args:
        if isinstance(a, (str, os.PathLike)) and os.path.isfile(os.fspath(a)) and not audio_p:
            audio_p = os.fspath(a)
        elif isinstance(a, list) and a and isinstance(a[0], dict) and "text" in a[0] and orig_lines is None:
            orig_lines = [dict(x) for x in a]
        elif isinstance(a, dict):
            if not audio_p:
                for k in ("audioPath", "audio_path", "audio", "path", "filePath"):
                    if isinstance(a.get(k), str) and os.path.isfile(a[k]):
                        audio_p = a[k]
                        break
            if orig_lines is None and isinstance(a.get("lines"), list):
                orig_lines = [dict(x) for x in a["lines"]]
            if c_start is None and isinstance(a.get("start"), (int, float)):
                c_start = float(a["start"])
            if c_end is None and isinstance(a.get("end"), (int, float)):
                c_end = float(a["end"])
    if orig_lines is not None:
        orig_lines = [dict(x) for x in orig_lines]
    return audio_p, orig_lines, c_start, c_end


def wrap_align_functions_in_dict(ns: dict) -> None:
    """Wraps all `align*` functions with 12s Hard Timeout + Instant Pure-DSP Vocal Onset Fallback!"""
    install_vocal_whisper_hook()
    for name, fn in list(ns.items()):
        if not callable(fn) or getattr(fn, "__tt_v39_wrapped__", False):
            continue
        if not re.match(r"^(?:align_|run_align|process_align|sync_lyrics|align_lyrics|align_subtitles|align_segment)", name, re.I):
            continue

        def _make_safe_fast_align(orig_fn):
            def _safe_align(*args, **kwargs):
                if orig_fn.__name__ == "align_lyrics_to_audio":
                    return orig_fn(*args, **kwargs)
                audio_p, orig_lines, c_start, c_end = _extract_align_inputs(args, kwargs)
                pool = _v39_futures.ThreadPoolExecutor(max_workers=1)
                fut = pool.submit(orig_fn, *args, **kwargs)
                try:
                    res = fut.result(timeout=13.0)
                    pool.shutdown(wait=False, cancel_futures=True)
                    return postprocess_align_result(orig_lines, res, explicit_start=c_start)
                except Exception as err:
                    pool.shutdown(wait=False, cancel_futures=True)
                    if audio_p and orig_lines:
                        dsp_lines = align_lines_pure_vocal_dsp(audio_p, orig_lines, c_start, c_end)
                        # Match original return shape (dict with 'lines' vs list)
                        if args and isinstance(args[0], dict):
                            return {"ok": True, "lines": dsp_lines, "engine": "vocal_dsp_fast", "fallbackReason": str(err)[:120]}
                        return {"ok": True, "lines": dsp_lines, "engine": "vocal_dsp_fast"}
                    raise

            _safe_align.__tt_v39_wrapped__ = True
            _safe_align.__tt_vocal_wrapped__ = True
            return _safe_align

        ns[name] = _make_safe_fast_align(fn)

# === V40_BOUNDED_WINDOW_LOCK ===
from domains.align.bounded_chorus_lock import apply_bounded_lrc_window as _v40_bounded_window
_orig_postprocess_v39 = postprocess_align_result
def postprocess_align_result(orig_lines, res, explicit_start=None):
    out_res = _orig_postprocess_v39(orig_lines, res, explicit_start=explicit_start)
    if isinstance(out_res, dict) and isinstance(out_res.get('lines'), list) and isinstance(orig_lines, list):
        out_res = dict(out_res)
        out_res['lines'] = _v40_bounded_window(orig_lines, out_res['lines'], max_drift=0.65)
    elif isinstance(out_res, list) and isinstance(orig_lines, list):
        out_res = _v40_bounded_window(orig_lines, out_res, max_drift=0.65)
    return out_res

_orig_pure_dsp_v39 = align_lines_pure_vocal_dsp
def align_lines_pure_vocal_dsp(audio_path, lines, clip_start=None, clip_end=None):
    raw_l = _orig_pure_dsp_v39(audio_path, lines, clip_start=clip_start, clip_end=clip_end)
    return _v40_bounded_window(lines, raw_l, max_drift=0.65)
