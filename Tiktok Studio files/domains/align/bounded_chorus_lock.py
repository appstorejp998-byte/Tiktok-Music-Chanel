# -*- coding: utf-8 -*-
"""Bounded-Window Vocal Sync (+/-0.65s anchor lock) + Phrase-Boundary Chorus Auto-Snap."""
from __future__ import annotations

import re


def _weighted_median_simple(vals: list[float]) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    mid = len(s) // 2
    if len(s) % 2 == 1:
        return s[mid]
    return 0.5 * (s[mid - 1] + s[mid])


def has_genuine_synced_rhythm(lines: list[dict]) -> bool:
    if not isinstance(lines, list) or len(lines) < 3:
        return False
    times = [float(x.get("time", 0.0) or 0.0) for x in lines if isinstance(x, dict) and str(x.get("text", "")).strip()]
    if len(times) < 3:
        return False
    diffs = [round(times[i + 1] - times[i], 2) for i in range(len(times) - 1)]
    return all(d >= 0.22 for d in diffs) and len(set(diffs)) >= max(2, int(0.45 * len(diffs)))


def apply_bounded_lrc_window(
    orig_lines: list[dict] | None,
    aligned_lines: list[dict],
    max_drift: float = 0.65,
    env: dict | None = None,
    slice_offset: float = 0.0,
) -> list[dict]:
    """
    Locks per-line Whisper/DSP adjustments inside a strict +/-0.65s window around the
    global vocal phase offset when synced LRC rhythm exists (prevents 3-5s EDM bass jumps!),
    while leaving unsynced plain lyrics 100% unrestricted.
    """
    if not orig_lines or not aligned_lines or len(orig_lines) != len(aligned_lines):
        return aligned_lines
    if not has_genuine_synced_rhythm(orig_lines):
        return aligned_lines

    deltas: list[float] = []
    for o_row, a_row in zip(orig_lines, aligned_lines):
        if not str(a_row.get("text", "")).strip():
            continue
        t_o = float(o_row.get("time", 0.0) or 0.0)
        t_a = float(a_row.get("time", 0.0) or 0.0)
        d = t_a - t_o
        if -5.5 <= d <= 5.5:
            deltas.append(d)

    if len(deltas) < 2:
        return aligned_lines

    global_phase = max(-4.8, min(4.8, _weighted_median_simple(deltas)))

    snap_fn = None
    if env:
        try:
            from domains.align.vocal_sync_engine import snap_to_vocal_onset
            snap_fn = snap_to_vocal_onset
        except Exception:
            snap_fn = None

    out = [dict(r) for r in aligned_lines]
    prev_t = -1.0
    for idx, (o_row, a_row) in enumerate(zip(orig_lines, out)):
        t_o = float(o_row.get("time", 0.0) or 0.0)
        t_a = float(a_row.get("time", 0.0) or 0.0)
        expected_t = max(0.0, t_o + global_phase)

        if abs(t_a - expected_t) <= max_drift:
            cand_t = t_a
        else:
            # Line jumped out of rhythm on heavy instrumental -> pull back into +/-0.45s onset window!
            cand_t = expected_t
            if snap_fn and env:
                rel_e = expected_t - slice_offset
                if 0.0 <= rel_e <= env.get("duration", 0.0):
                    snapped_r = snap_fn(
                        env,
                        rel_e,
                        max(0.0, rel_e - 0.42),
                        min(env["duration"] - 0.04, rel_e + 0.42),
                    )
                    cand_t = slice_offset + max(0.0, snapped_r - 0.04)

        if prev_t >= 0.0:
            cand_t = max(prev_t + 0.28, cand_t)
        prev_t = cand_t
        a_row["time"] = round(max(0.0, cand_t), 2)
    return out


def snap_chorus_boundaries_to_phrases(
    lines: list[dict],
    start_sec: float,
    end_sec: float,
    audio_dur: float = 0.0,
) -> tuple[float, float]:
    """
    Adjusts chorus cut [start_sec, end_sec] to clean phrase boundaries:
    - Starts 0.25s BEFORE the opening syllable of the first chorus line.
    - Ends 0.40s AFTER the closing syllable of the last chorus line finishes singing.
    """
    if not isinstance(lines, list) or not lines or end_sec <= start_sec + 3.0:
        return round(start_sec, 2), round(end_sec, 2)

    valid = sorted(
        [x for x in lines if isinstance(x, dict) and str(x.get("text", "")).strip()],
        key=lambda r: float(r.get("time", 0.0) or 0.0),
    )
    if not valid:
        return round(start_sec, 2), round(end_sec, 2)

    new_start = float(start_sec)
    new_end = float(end_sec)

    # 1. Snap start_sec to -0.25s before the first line near start_sec
    near_first = [r for r in valid if start_sec - 0.65 <= float(r["time"]) <= start_sec + 2.1]
    if near_first:
        first_t = float(near_first[0]["time"])
        new_start = max(0.0, first_t - 0.25)

    # 2. Snap end_sec to +0.40s after the last active line inside [new_start, end_sec] finishes
    in_clip = [(idx, r) for idx, r in enumerate(valid) if new_start <= float(r["time"]) <= end_sec - 0.45]
    if in_clip:
        last_idx, last_row = in_clip[-1]
        last_t = float(last_row["time"])
        words_n = max(2, len(re.findall(r"[A-Za-z0-9\u00C0-\u1EF9]+", str(last_row.get("text", "")))))
        est_sing_dur = min(4.0, max(1.35, words_n * 0.33))
        phrase_tail = last_t + est_sing_dur + 0.40

        if last_idx + 1 < len(valid):
            next_line_t = float(valid[last_idx + 1]["time"])
            # Never bleed into the first syllable of the next line!
            phrase_tail = min(phrase_tail, max(last_t + 0.9, next_line_t - 0.14))

        if abs(phrase_tail - new_end) <= 2.8 and (phrase_tail - new_start) >= 10.0:
            new_end = phrase_tail

    if audio_dur and audio_dur > 5.0:
        new_end = min(float(audio_dur), new_end)
    if new_end <= new_start + 5.0:
        return round(start_sec, 2), round(end_sec, 2)
    return round(new_start, 2), round(new_end, 2)
