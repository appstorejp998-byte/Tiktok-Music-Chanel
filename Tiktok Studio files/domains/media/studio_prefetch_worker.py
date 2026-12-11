# -*- coding: utf-8 -*-
"""Idle Single-Track Background Pre-fetcher (Studio Audio + Synced Lyrics + Vocal Onset Lock)."""
from __future__ import annotations

import argparse
import hashlib
from datetime import datetime
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve()
STUDIO_ROOT = HERE.parents[2]
if str(STUDIO_ROOT) not in sys.path:
    sys.path.insert(0, str(STUDIO_ROOT))

from domains.media.studio_track_lock import (
    lookup_canonical_track_info,
    make_track_key,
    rank_studio_audio_candidates,
    register_cached_audio,
    resolve_turbo_cache_root,
)
from domains.align.bounded_chorus_lock import apply_bounded_lrc_window, snap_chorus_boundaries_to_phrases


def _prepare_segment_captions(audio, title, artist, start, end, duration):
    cache = os.environ.get("TIKTOK_RECORDING_CAPTION_CACHE")
    if not cache or end - start < 1:
        return 0
    try:
        with Path(audio).open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        output = Path(cache) / digest / f"{round(start * 1000)}-{round(end * 1000)}.json"
        if output.is_file():
            return len(json.loads(output.read_text("utf-8")).get("lines", []))
        from tiktok_ai import load_caption_segment
        result = load_caption_segment({
            "audio": str(audio), "title": title, "artist": artist, "start": start, "end": end,
            "duration": duration,
        }, "whisper")
        if not any(row.get("text", "").strip() for row in result["lines"]):
            return 0
        output.parent.mkdir(parents=True, exist_ok=True)
        temporary = output.with_suffix(f".{os.getpid()}.tmp")
        temporary.write_text(json.dumps(result, ensure_ascii=False), "utf-8")
        temporary.replace(output)
        return len(result["lines"])
    except (OSError, ValueError, RuntimeError, ImportError, subprocess.SubprocessError):
        return 0


def _find_ytdlp_bin() -> str | None:
    app_dir = STUDIO_ROOT.parent / "Tiktok Music App"
    for cand in (
        os.environ.get("YTDLP_BINARY", ""),
        str(STUDIO_ROOT / "yt-dlp.exe"),
        str(app_dir / "yt-dlp" / "yt-dlp.exe"),
        str(app_dir / "runtime" / "yt-dlp" / "yt-dlp.exe"),
        str(app_dir / "runtime" / "python" / "Scripts" / "yt-dlp.exe"),
        shutil.which("yt-dlp") or "",
    ):
        if cand and os.path.isfile(cand):
            return cand
    return None


def _update_ready_index(cache_root: Path, key: str, entry: dict) -> None:
    idx_p = cache_root / "prefetch-ready-index.json"
    data = {"updatedAt": datetime.now().isoformat(), "tracks": {}}
    if idx_p.is_file():
        try:
            loaded = json.loads(idx_p.read_text("utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("tracks"), dict):
                data = loaded
        except Exception:
            pass
    data["updatedAt"] = datetime.now().isoformat()
    data["tracks"][key] = entry
    tmp_p = cache_root / "prefetch-ready-index.tmp"
    tmp_p.write_text(json.dumps(data, ensure_ascii=False, indent=2), "utf-8")
    os.replace(tmp_p, idx_p)


def _download_studio_audio(query: str, title: str, artist: str, canonical_dur: float | None, track_dir: Path) -> tuple[Path | None, str, float]:
    """Searches top 5 candidates, applies Studio Duration Lock (+/-1.8s), downloads best studio audio."""
    track_dir.mkdir(parents=True, exist_ok=True)
    # 1. Try Python `yt_dlp` library first
    try:
        import yt_dlp
        ydl_search_opts = {"quiet": True, "no_warnings": True, "extract_flat": False, "noplaylist": True, "socket_timeout": 10}
        with yt_dlp.YoutubeDL(ydl_search_opts) as ydl:
            info = ydl.extract_info(f"ytsearch5:{query}", download=False)
        entries = rank_studio_audio_candidates((info or {}).get("entries") or [], title=title, artist=artist, canonical_dur=canonical_dur, raw_query=query)
        if entries:
            best = entries[0]
            vid = str(best.get("id") or "")
            dur = float(best.get("duration") or canonical_dur or 0.0)
            url = str(best.get("webpage_url") or (f"https://www.youtube.com/watch?v={vid}" if vid else ""))
            out_tmpl = str(track_dir / "audio.%(ext)s")
            dl_opts = {
                "quiet": True,
                "no_warnings": True,
                "noplaylist": True,
                "format": "bestaudio[ext=m4a]/bestaudio/best",
                "outtmpl": out_tmpl,
                "socket_timeout": 12,
            }
            with yt_dlp.YoutubeDL(dl_opts) as ydl_dl:
                ydl_dl.download([url])
            found = next((p for p in track_dir.glob("audio.*") if p.suffix.lower() not in (".part", ".ytdl", ".json") and p.stat().st_size > 20000), None)
            if found:
                register_cached_audio(vid, found, query_str=query, info_dict={"entries": entries})
                return found, vid, dur
    except ImportError:
        pass
    except Exception:
        pass

    # 2. Fallback to `yt-dlp.exe` binary
    ytdlp_bin = _find_ytdlp_bin()
    if not ytdlp_bin:
        return None, "", 0.0
    try:
        r_j = subprocess.run(
            [ytdlp_bin, "--no-playlist", "--no-warnings", "-J", f"ytsearch5:{query}"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=22,
        )
        if r_j.returncode != 0 or not r_j.stdout.strip():
            return None, "", 0.0
        info = json.loads(r_j.stdout)
        entries = rank_studio_audio_candidates(info.get("entries") or [], title=title, artist=artist, canonical_dur=canonical_dur, raw_query=query)
        if not entries:
            return None, "", 0.0
        best = entries[0]
        vid = str(best.get("id") or "")
        dur = float(best.get("duration") or canonical_dur or 0.0)
        url = str(best.get("webpage_url") or f"https://www.youtube.com/watch?v={vid}")
        out_tmpl = str(track_dir / "audio.%(ext)s")
        subprocess.run(
            [ytdlp_bin, "--no-playlist", "--no-warnings", "-f", "bestaudio[ext=m4a]/bestaudio/best", "-o", out_tmpl, url],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=40,
        )
        found = next((p for p in track_dir.glob("audio.*") if p.suffix.lower() not in (".part", ".ytdl", ".json") and p.stat().st_size > 20000), None)
        if found:
            register_cached_audio(vid, found, query_str=query, info_dict={"entries": entries})
            return found, vid, dur
    except Exception:
        pass
    return None, "", 0.0


def prefetch_single_track(title: str, artist: str = "") -> dict:
    cache_root = resolve_turbo_cache_root()
    key = make_track_key(title, artist)
    track_dir = cache_root / key
    bundle_p = track_dir / "ready_bundle.json"

    if bundle_p.is_file():
        try:
            b = json.loads(bundle_p.read_text("utf-8"))
            ap = Path(b.get("audioPath", ""))
            if ap.is_file() and ap.stat().st_size > 20000:
                if b.get("vid"):
                    register_cached_audio(b["vid"], ap)
                if not b.get("lines") and b.get("duration") and b.get("recommendedEnd"):
                    _prepare_segment_captions(ap, title, artist, b.get("recommendedStart", 0),
                                              b["recommendedEnd"], b["duration"])
                _update_ready_index(cache_root, key, {"title": title, "artist": artist, "audioPath": str(ap), "readyAt": b.get("readyAt", "")})
                return {"ok": True, "cached": True, "key": key, "audioPath": str(ap), "cacheDir": str(cache_root)}
        except Exception:
            pass

    canon = lookup_canonical_track_info(title, artist) or {}
    canon_dur = canon.get("duration")
    synced_lines = list(canon.get("syncedLines") or [])

    q_str = f"{title} {artist} Official Audio".strip()
    audio_p, vid, real_dur = _download_studio_audio(q_str, title, artist, canon_dur, track_dir)
    if not audio_p:
        return {"ok": False, "key": key, "error": "Khong tai duoc nguon am thanh chuan cho bai nay"}

    # Pre-align synced lyrics to true 250Hz-3600Hz vocal attacks within bounded +/-0.65s window!
    aligned_lines = synced_lines
    if synced_lines:
        try:
            from domains.align.vocal_sync_engine import align_lines_pure_vocal_dsp
            raw_aligned = align_lines_pure_vocal_dsp(str(audio_p), synced_lines)
            aligned_lines = apply_bounded_lrc_window(synced_lines, raw_aligned, max_drift=0.65)
        except Exception:
            aligned_lines = synced_lines

    eff_dur = real_dur or float(canon_dur or 180.0)
    rec_s = round(max(0.0, min(eff_dur * 0.25, 45.0)), 2)
    rec_e = round(min(eff_dur, rec_s + 28.0), 2)
    if aligned_lines:
        rec_s, rec_e = snap_chorus_boundaries_to_phrases(aligned_lines, rec_s, rec_e, eff_dur)

    now_iso = datetime.now().isoformat()
    bundle = {
        "key": key,
        "title": title,
        "artist": artist,
        "vid": vid,
        "duration": eff_dur,
        "audioPath": str(audio_p),
        "recommendedStart": rec_s,
        "recommendedEnd": rec_e,
        "lines": aligned_lines,
        "plainLyrics": canon.get("plainLyrics", ""),
        "readyAt": now_iso,
    }
    bundle_p.write_text(json.dumps(bundle, ensure_ascii=False, indent=2), "utf-8")
    if not aligned_lines:
        _prepare_segment_captions(audio_p, title, artist, rec_s, rec_e, eff_dur)
    _update_ready_index(cache_root, key, {"title": title, "artist": artist, "vid": vid, "audioPath": str(audio_p), "linesCount": len(aligned_lines), "readyAt": now_iso})
    return {"ok": True, "cached": False, "key": key, "audioPath": str(audio_p), "linesCount": len(aligned_lines), "cacheDir": str(cache_root)}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--title", required=True)
    ap.add_argument("--artist", default="")
    args = ap.parse_args()
    res = prefetch_single_track(args.title, args.artist)
    print(json.dumps(res, ensure_ascii=False), flush=True)
    return 0 if res.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
