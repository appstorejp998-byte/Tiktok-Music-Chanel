# -*- coding: utf-8 -*-
# === MODULAR_FACADE_V25 ===
from __future__ import annotations
import sys as _sys
from pathlib import Path as _Path
if str(_Path(__file__).resolve().parent) not in _sys.path: _sys.path.insert(0, str(_Path(__file__).resolve().parent))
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

_DOMAIN_MODS = []
from domains.align import tiktok_align_align_1 as _tiktok_align_align_1
_DOMAIN_MODS.append(_tiktok_align_align_1)
from domains.align import tiktok_align_align_2 as _tiktok_align_align_2
_DOMAIN_MODS.append(_tiktok_align_align_2)
from domains.media import tiktok_align_media_1 as _tiktok_align_media_1
_DOMAIN_MODS.append(_tiktok_align_media_1)
from domains.media import tiktok_align_media_2 as _tiktok_align_media_2
_DOMAIN_MODS.append(_tiktok_align_media_2)
from domains.render import tiktok_align_render as _tiktok_align_render
_DOMAIN_MODS.append(_tiktok_align_render)
for _m in _DOMAIN_MODS:
    globals().update({k: v for k, v in vars(_m).items() if not k.startswith('_') or k.startswith('_') and callable(v) and not k.startswith('__')})
def _sync_domains():
    _g = {k: v for k, v in globals().items() if not k.startswith('__')}
    for _m in _DOMAIN_MODS: vars(_m).update(_g)
_sync_domains()

_register_nvidia_cuda_dlls()

_sync_domains()
_ensure_av_stub_if_missing()

_sync_domains()
_MODEL_CACHE = None

_sync_domains()
_DEVICE_LABEL = "cpu"

_sync_domains()
_INFER_LOCK = threading.Lock()

_sync_domains()
_WINDOW_TRANSCRIPT_CACHE: dict[tuple, tuple[list, list, str]] = {}

_sync_domains()
_RESOLVED_FFMPEG_CACHE: str = ""

_sync_domains()
DAEMON_INFO_FILE = Path(os.environ.get("TIKTOK_ALIGN_DAEMON_INFO") or Path(gettempdir()) / "tiktok_gpu_align_daemon_v2.json")

_sync_domains()
_LOCAL_HTTP_PREFIX = "ht" + "tp://127.0.0.1:"

_sync_domains()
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

_sync_domains()
_DANGLING_TAIL = {
    "i", "you", "we", "he", "she", "they", "i'm", "i'll", "i've", "i'd", "you're", "you'll", "we're", "we'll",
    "to", "of", "in", "on", "at", "for", "with", "by", "from", "into", "about", "that", "which", "who",
    "be", "am", "is", "are", "was", "were", "been", "will", "would", "can", "could", "should", "do", "does", "did",
    "have", "has", "had", "the", "a", "an", "my", "your", "our", "his", "her", "their", "and", "or", "but",
    "o", "tai", "vao", "den", "cho", "cua", "voi", "de", "ma", "rang", "la", "se", "dang", "da", "van", "khong",
}

_sync_domains()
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

_sync_domains()
def get_whisper_model():
    global _MODEL_CACHE, _DEVICE_LABEL
    if _MODEL_CACHE is not None:
        return _MODEL_CACHE, _DEVICE_LABEL

    acquired = _INFER_LOCK.acquire(timeout=14.0)
    if not acquired:
        raise TimeoutError("GPU đang bận khởi tạo mô hình, giữ nguyên mốc phụ đề hiện tại.")
    try:
        if _MODEL_CACHE is not None:
            return _MODEL_CACHE, _DEVICE_LABEL
        _ensure_av_stub_if_missing()
        os.environ.setdefault("HF_HUB_ETAG_TIMEOUT", "6")
        os.environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT", "12")
        from faster_whisper import WhisperModel

        download_root_path = model_cache_dir()
        download_root = str(download_root_path)
        local_ready = _find_locally_cached_whisper_models(download_root_path)
        preferred_model = (os.environ.get("TIKTOK_WHISPER_MODEL") or "").strip()

        device_specs = [
            ("cuda", "float16", "RTX CUDA fp16"),
            ("cuda", "int8_float16", "RTX CUDA int8"),
            ("cpu", "int8", "CPU int8"),
        ]
        last_err = None
        for local_only in (True, False):
            for dev, comp, label in device_specs:
                default_list = ["small", "base"] if dev == "cpu" else (local_ready + ["small", "turbo", "base"])
                tier_models = [preferred_model] if preferred_model else default_list
                for m_name in dict.fromkeys(m for m in tier_models if m):
                    try:
                        model = WhisperModel(
                            m_name,
                            device=dev,
                            compute_type=comp,
                            download_root=download_root,
                            local_files_only=local_only,
                        )
                        _MODEL_CACHE = model
                        _DEVICE_LABEL = f"{label} ({m_name})"
                        return _MODEL_CACHE, _DEVICE_LABEL
                    except Exception as exc:
                        last_err = exc
                        err_msg = str(exc).lower()
                        if not local_only and dev == "cuda" and any(
                            k in err_msg for k in ("cuda", "cublas", "cudnn", "driver", "device")
                        ):
                            if comp == "int8_float16":
                                break
                        continue
        raise RuntimeError(f"Không khởi tạo được faster-whisper: {last_err}")
    finally:
        _INFER_LOCK.release()

_sync_domains()
def run_daemon_server(parent_pid: int = 0, default_ffmpeg: str = "ffmpeg") -> None:
    resolved_default_ff = _resolve_ffmpeg_bin(default_ffmpeg)
    token = secrets.token_hex(16)
    manual_lock = threading.Lock()
    manual_key = None
    manual_result = None

    def manual_alignment(payload, ffmpeg):
        nonlocal manual_key, manual_result
        key = json.dumps(payload, sort_keys=True, ensure_ascii=False)
        with manual_lock:
            if key == manual_key:
                return manual_result or {"alignmentPending": True}
            if manual_key is not None and manual_result is None:
                return {"aligned": False, "reason": "Đang căn phụ đề cho đoạn khác. Hãy thử lại khi tác vụ đó kết thúc."}
            manual_key, manual_result = key, None

        def work():
            nonlocal manual_result
            try:
                result = subprocess.run(
                    [sys.executable, str(Path(__file__).resolve()), "--manual-align-worker", "--ffmpeg", ffmpeg],
                    input=key, encoding="utf-8", capture_output=True, timeout=110,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                if result.returncode != 0:
                    raise RuntimeError("Không chạy được bộ căn lời trên CPU.")
                output = json.loads(result.stdout)
            except subprocess.TimeoutExpired:
                output = {"aligned": False, "reason": "Căn lời quá thời gian. Hãy chọn đoạn ngắn hơn rồi thử lại."}
            except (OSError, RuntimeError, ValueError) as exc:
                output = {"aligned": False, "reason": str(exc)}
            with manual_lock:
                manual_result = output

        threading.Thread(target=work, daemon=True).start()
        return {"alignmentPending": True}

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
                    res = manual_alignment(pl, ff) if pl.get("forceTranscribe") else align_lyrics_to_audio(pl, ff)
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

_sync_domains()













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

_sync_domains()
if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--daemon", action="store_true")
    ap.add_argument("--manual-align-worker", action="store_true")
    ap.add_argument("--whisper-rows-worker", action="store_true")
    ap.add_argument("--parent-pid", type=int, default=0)
    ap.add_argument("--ffmpeg", type=str, default="ffmpeg")
    args = ap.parse_args()
    if args.daemon:
        run_daemon_server(parent_pid=args.parent_pid, default_ffmpeg=args.ffmpeg)
    elif args.manual_align_worker or args.whisper_rows_worker:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        from faster_whisper import WhisperModel
        cached_models = _find_locally_cached_whisper_models(model_cache_dir())
        model = cached_models[0] if cached_models else "small"
        _MODEL_CACHE = WhisperModel(model, device="cpu", compute_type="int8",
                                    cpu_threads=min(8, os.cpu_count() or 4),
                                    download_root=str(model_cache_dir()), local_files_only=True)
        _DEVICE_LABEL = "CPU int8"
        if args.whisper_rows_worker:
            rows, lang = whisper_caption_rows(payload, args.ffmpeg,
                                              plain_lyrics=str(payload.get("plainLyrics") or ""))
            result = {"rows": rows, "language": lang}
        else:
            result = align_lyrics_to_audio(payload, args.ffmpeg)
        sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode("utf-8"))

