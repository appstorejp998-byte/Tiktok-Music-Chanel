# -*- coding: utf-8 -*-
"""Studio Track Duration Lock (+/-1.8s) + Multi-PC Google Drive Turbo Cache."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import unicodedata
import urllib.parse
import urllib.request

_CUSTOM_VER_RE = re.compile(
    r"\b(?:remix|rmx|speed\s*up|sped\s*up|slowed|reverb|lofi|lo-fi|cover|live|acoustic|karaoke|instrumental|beat|mashup|nightcore|dj|bootleg|edit)\b",
    re.I,
)
_MV_PENALTY_RE = re.compile(
    r"\b(?:official\s+music\s+video|official\s+video|music\s+video|m/v|\bmv\b|live\s+at|live\s+performance|concert|teaser|trailer|reaction|behind\s+the\s+scenes|1\s*hour|loop)\b",
    re.I,
)
_STUDIO_BOOST_RE = re.compile(
    r"(?:-\s*topic\b|official\s+audio|official\s+lyric|lyric\s+video|audio\b|provided\s+to\s+youtube\s+by)",
    re.I,
)
_LRC_LINE_RE = re.compile(r"\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)")
_YT_ID_RE = re.compile(r"(?:v=|youtu\.be/|shorts/|embed/)([A-Za-z0-9_-]{11})")
_HOOKED = False


def resolve_turbo_cache_root() -> Path:
    env_dir = os.environ.get("TIKTOK_TURBO_CACHE", "").strip()
    if env_dir:
        p = Path(env_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p

    # Prefer multi-PC Google Drive sync folder `H:\My Drive\Tiktok Music - Doan nhac`
    for drv in ("H", "G", "I", "D", "E"):
        gd = Path(f"{drv}:/My Drive")
        if gd.is_dir():
            target = gd / "Tiktok Music - Doan nhac" / "Kho_Nhac_Trend_San_Sang"
            try:
                target.mkdir(parents=True, exist_ok=True)
                return target
            except OSError:
                pass

    local_base = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Tiktok Music" / "Kho_Nhac_Trend_San_Sang"
    local_base.mkdir(parents=True, exist_ok=True)
    return local_base


def norm_slug(text: str) -> str:
    s = str(text or "").replace("đ", "d").replace("Đ", "D").lower()
    s = "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")
    s = re.sub(r"\([^)]*(?:feat|ft|official|audio|video|mv|lyrics)[^)]*\)", " ", s)
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")
    return s[:48] or "track"


def make_track_key(title: str, artist: str = "") -> str:
    t_slug = norm_slug(title)
    a_slug = norm_slug(artist) if artist else "any"
    raw = f"{t_slug}__{a_slug}"
    digest = hashlib.sha1(raw.encode("utf-8")).hexdigest()[:8]
    return f"{t_slug[:28]}_{a_slug[:18]}_{digest}"


def is_custom_version_query(raw_query: str, title: str = "") -> bool:
    combined = f"{raw_query or ''} {title or ''}".strip()
    if "http://" in combined or "https://" in combined:
        return True
    return bool(_CUSTOM_VER_RE.search(combined))


def parse_synced_lrc(lrc_text: str) -> list[dict]:
    lines: list[dict] = []
    for raw_ln in str(lrc_text or "").splitlines():
        m = _LRC_LINE_RE.match(raw_ln.strip())
        if not m:
            continue
        mm, ss, frac, txt = int(m.group(1)), int(m.group(2)), m.group(3) or "0", m.group(4).strip()
        if not txt:
            continue
        f_val = int(frac) / (1000.0 if len(frac) == 3 else (100.0 if len(frac) == 2 else 10.0))
        lines.append({"time": round(mm * 60.0 + ss + f_val, 2), "text": txt})
    lines.sort(key=lambda x: x["time"])
    return lines


def _http_get_json(url: str, timeout: float = 3.5):
    req = urllib.request.Request(url, headers={"User-Agent": "TiktokMusicDesktop/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def lookup_canonical_track_info(title: str, artist: str = "") -> dict | None:
    """Fetches canonical studio duration + synced LRC lyrics (cached on Drive for instant 1ms reuse)."""
    clean_t = str(title or "").strip()
    clean_a = str(artist or "").strip()
    if not clean_t or "http://" in clean_t or "https://" in clean_t:
        return None

    cache_root = resolve_turbo_cache_root()
    meta_dir = cache_root / "_canonical_meta"
    meta_dir.mkdir(parents=True, exist_ok=True)
    cache_file = meta_dir / f"{make_track_key(clean_t, clean_a)}.json"
    if cache_file.is_file():
        try:
            return json.loads(cache_file.read_text("utf-8"))
        except Exception:
            pass

    result = {"title": clean_t, "artist": clean_a, "duration": None, "syncedLines": [], "plainLyrics": ""}

    # 1. Query LRCLIB (gives BOTH studio duration AND exact synced lyrics!)
    try:
        q_params = urllib.parse.urlencode({"q": f"{clean_t} {clean_a}".strip()})
        hits = _http_get_json(f"https://lrclib.net/api/search?{q_params}", timeout=1.8)
        if isinstance(hits, list) and hits:
            # Prefer hit with syncedLyrics & matching artist
            a_norm = norm_slug(clean_a)
            best = None
            best_sc = -1e9
            for h in hits[:8]:
                sc = 0.0
                if h.get("syncedLyrics"):
                    sc += 40.0
                elif h.get("plainLyrics"):
                    sc += 12.0
                if a_norm and a_norm != "any" and a_norm[:10] in norm_slug(h.get("artistName", "")):
                    sc += 25.0
                if norm_slug(clean_t)[:12] in norm_slug(h.get("trackName", "")):
                    sc += 20.0
                if sc > best_sc:
                    best_sc = sc
                    best = h
            if best:
                dur = float(best.get("duration") or 0.0)
                if 35.0 <= dur <= 900.0:
                    result["duration"] = round(dur, 2)
                if best.get("syncedLyrics"):
                    result["syncedLines"] = parse_synced_lrc(best["syncedLyrics"])
                result["plainLyrics"] = str(best.get("plainLyrics") or "").strip()
    except Exception:
        pass

    # 2. Query iTunes Search API if canonical studio duration is still missing
    if not result["duration"]:
        try:
            term = urllib.parse.urlencode({"term": f"{clean_t} {clean_a}".strip(), "entity": "song", "limit": "5"})
            it = _http_get_json(f"https://itunes.apple.com/search?{term}", timeout=1.8)
            for item in (it.get("results") or [])[:5]:
                ms = float(item.get("trackTimeMillis") or 0.0)
                if 35000.0 <= ms <= 900000.0:
                    result["duration"] = round(ms / 1000.0, 2)
                    break
        except Exception:
            pass

    if result["duration"] or result["syncedLines"] or result["plainLyrics"]:
        try:
            cache_file.write_text(json.dumps(result, ensure_ascii=False), "utf-8")
        except OSError:
            pass
        return result
    return None


def score_studio_audio_candidate(cand: dict, title: str = "", artist: str = "", canonical_dur: float | None = None, raw_query: str = "") -> float:
    """Scores audio search candidates to lock onto the exact studio master (+/-1.8s, Topic/Official Audio)."""
    if not isinstance(cand, dict):
        return -999.0
    c_title = str(cand.get("title") or "")
    c_chan = str(cand.get("uploader") or cand.get("channel") or cand.get("artist") or "")
    c_desc = str(cand.get("description") or "")[:240]
    c_dur = float(cand.get("duration") or 0.0)
    custom_mode = is_custom_version_query(raw_query, title)

    score = 0.0
    if not custom_mode:
        if _STUDIO_BOOST_RE.search(c_chan) or _STUDIO_BOOST_RE.search(c_title) or _STUDIO_BOOST_RE.search(c_desc):
            score += 48.0
        if "- topic" in c_chan.lower():
            score += 22.0
        if _MV_PENALTY_RE.search(c_title):
            score -= 55.0
        if _CUSTOM_VER_RE.search(c_title):
            score -= 45.0

        if canonical_dur and canonical_dur > 30.0 and c_dur > 0:
            diff = abs(c_dur - canonical_dur)
            if diff <= 1.8:
                score += 65.0 - diff * 8.0
            elif diff <= 3.5:
                score += 28.0
            elif diff > 7.5:
                score -= min(85.0, diff * 5.0)
    else:
        # User explicitly asked for Remix / Speed Up / Cover / Live -> respect exact title match!
        for kw in _CUSTOM_VER_RE.findall(f"{raw_query} {title}"):
            if kw.lower() in c_title.lower():
                score += 35.0

    if artist and norm_slug(artist)[:10] in norm_slug(f"{c_title} {c_chan}"):
        score += 20.0
    if c_dur > 0 and (c_dur < 35.0 or c_dur > 660.0):
        score -= 80.0
    return score


def rank_studio_audio_candidates(entries: list, title: str = "", artist: str = "", canonical_dur: float | None = None, raw_query: str = "") -> list:
    if not isinstance(entries, list) or len(entries) <= 1:
        return entries
    try:
        from domains.render.nle_dark_backdrop import load_nle_export_prefs as _lp_lock
        if _lp_lock().get("studioLock") is False:
            return entries
    except Exception:
        pass
    valid = [e for e in entries if isinstance(e, dict)]
    if len(valid) <= 1:
        return entries
    if canonical_dur is None and title and not is_custom_version_query(raw_query, title):
        info = lookup_canonical_track_info(title, artist)
        if info and info.get("duration"):
            canonical_dur = float(info["duration"])
    indexed = list(enumerate(entries))
    indexed.sort(
        key=lambda pair: (
            -score_studio_audio_candidate(pair[1], title=title, artist=artist, canonical_dur=canonical_dur, raw_query=raw_query),
            pair[0],
        )
    )
    return [item for _, item in indexed]


def lookup_cached_audio_by_vid(url_or_id: str) -> Path | None:
    s = str(url_or_id or "").strip()
    vid = s if re.fullmatch(r"[A-Za-z0-9_-]{11}", s) else None
    if not vid:
        m = _YT_ID_RE.search(s)
        vid = m.group(1) if m else None
    if not vid:
        return None
    ptr = resolve_turbo_cache_root() / "_by_vid" / f"{vid}.json"
    if not ptr.is_file():
        return None
    try:
        data = json.loads(ptr.read_text("utf-8"))
        ap = Path(data.get("audioPath", ""))
        return ap if ap.is_file() and ap.stat().st_size > 20000 else None
    except Exception:
        return None


def register_cached_audio(vid: str, audio_path: Path, query_str: str = "", info_dict: dict | None = None) -> None:
    try:
        root = resolve_turbo_cache_root()
        if vid and audio_path.is_file():
            vdir = root / "_by_vid"
            vdir.mkdir(parents=True, exist_ok=True)
            (vdir / f"{vid}.json").write_text(json.dumps({"vid": vid, "audioPath": str(audio_path)}, ensure_ascii=False), "utf-8")
        if query_str and info_dict:
            qdir = root / "_by_query"
            qdir.mkdir(parents=True, exist_ok=True)
            qkey = norm_slug(query_str) + "_" + hashlib.sha1(query_str.lower().encode("utf-8")).hexdigest()[:8]
            (qdir / f"{qkey}.json").write_text(json.dumps(info_dict, ensure_ascii=False), "utf-8")
    except Exception:
        pass


def install_studio_media_hooks() -> None:
    """Hooks Python `yt_dlp` & subprocess `yt-dlp` for Studio Duration Lock + Instant Drive Audio Cache."""
    global _HOOKED
    if _HOOKED:
        return
    _HOOKED = True

    # 1. Hook `yt_dlp.YoutubeDL.extract_info` if yt_dlp module is installed
    try:
        import yt_dlp
        orig_extract = yt_dlp.YoutubeDL.extract_info

        def _locked_extract_info(self, url, download=True, *args, **kwargs):
            u_str = str(url or "")
            if u_str.startswith("ytsearch"):
                raw_q = u_str.split(":", 1)[1].strip() if ":" in u_str else u_str
                res = orig_extract(self, url, download=download, *args, **kwargs)
                if isinstance(res, dict) and isinstance(res.get("entries"), list):
                    res = dict(res)
                    res["entries"] = rank_studio_audio_candidates(res["entries"], title=raw_q, raw_query=raw_q)
                return res
            return orig_extract(self, url, download=download, *args, **kwargs)

        yt_dlp.YoutubeDL.extract_info = _locked_extract_info
    except Exception:
        pass

    # 2. Hook subprocess `yt-dlp` JSON search ranking & instant local Drive audio copy on download
    orig_run = subprocess.run
    if not getattr(orig_run, "_tt_v40_media_hooked", False):
        def _media_aware_run(*args, **kwargs):
            cmd = args[0] if args else kwargs.get("args")
            if isinstance(cmd, (list, tuple)) and len(cmd) >= 2:
                exe_low = os.path.basename(str(cmd[0])).lower()
                is_ytdlp = exe_low.startswith("yt-dlp") or (len(cmd) >= 4 and str(cmd[1]) == "-m" and str(cmd[2]) == "yt_dlp")
                if is_ytdlp:
                    # Case A: Instant local Drive cache copy when downloading a prefetched YouTube video ID!
                    if "-o" in cmd and not any(fl in cmd for fl in ("-J", "--dump-json", "--dump-single-json")):
                        try:
                            o_idx = list(cmd).index("-o")
                            out_tmpl = str(cmd[o_idx + 1])
                            url_arg = str(cmd[-1])
                            cached_audio = lookup_cached_audio_by_vid(url_arg)
                            if cached_audio and "%(" not in out_tmpl:
                                dst_p = Path(out_tmpl)
                                dst_p.parent.mkdir(parents=True, exist_ok=True)
                                if dst_p.suffix.lower() == cached_audio.suffix.lower() or not dst_p.suffix:
                                    shutil.copy2(cached_audio, dst_p)
                                    return subprocess.CompletedProcess(cmd, 0, stdout="" if kwargs.get("text") else b"", stderr="" if kwargs.get("text") else b"")
                        except Exception:
                            pass

                    # Case B: Re-rank `ytsearch` JSON output using Studio Duration Lock (+/-1.8s)!
                    res = orig_run(*args, **kwargs)
                    if res.returncode == 0 and res.stdout and any(str(x).startswith("ytsearch") for x in cmd):
                        try:
                            is_bytes = isinstance(res.stdout, (bytes, bytearray))
                            txt = res.stdout.decode("utf-8", errors="replace") if is_bytes else str(res.stdout)
                            q_arg = next((str(x).split(":", 1)[1] for x in cmd if str(x).startswith("ytsearch") and ":" in str(x)), "")
                            if txt.lstrip().startswith("{"):
                                obj = json.loads(txt)
                                if isinstance(obj.get("entries"), list):
                                    obj["entries"] = rank_studio_audio_candidates(obj["entries"], title=q_arg, raw_query=q_arg)
                                    new_out = json.dumps(obj, ensure_ascii=False)
                                    return subprocess.CompletedProcess(res.args, res.returncode, new_out.encode("utf-8") if is_bytes else new_out, res.stderr)
                        except Exception:
                            pass
                    return res
            return orig_run(*args, **kwargs)

        _media_aware_run._tt_v40_media_hooked = True
        subprocess.run = _media_aware_run
