# -*- coding: utf-8 -*-
# === MODULAR_FACADE_V25 ===
from __future__ import annotations
import sys as _sys
from pathlib import Path as _Path
if str(_Path(__file__).resolve().parent) not in _sys.path: _sys.path.insert(0, str(_Path(__file__).resolve().parent))
import shutil
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
from pathlib import Path
import re
import socket
import ssl
import unicodedata
from urllib.parse import quote, urlencode
from urllib.request import HTTPSHandler, Request, build_opener

_DOMAIN_MODS = []
from domains.media import tiktok_media_media as _tiktok_media_media
_DOMAIN_MODS.append(_tiktok_media_media)
from domains.render import tiktok_media_render as _tiktok_media_render
_DOMAIN_MODS.append(_tiktok_media_render)
from domains.discovery import tiktok_media_discovery as _tiktok_media_discovery
_DOMAIN_MODS.append(_tiktok_media_discovery)
from domains.subtitles import tiktok_media_subtitles as _tiktok_media_subtitles
_DOMAIN_MODS.append(_tiktok_media_subtitles)
for _m in _DOMAIN_MODS:
    globals().update({k: v for k, v in vars(_m).items() if not k.startswith('_') or k.startswith('_') and callable(v) and not k.startswith('__')})
def _sync_domains():
    _g = {k: v for k, v in globals().items() if not k.startswith('__')}
    for _m in _DOMAIN_MODS: vars(_m).update(_g)
_sync_domains()

_SUFFIX_RE = re.compile(
    r"\s*(?:[\[(]|\s[|–—-]\s)(?:official\s+)?"
    r"(audio|lyrics?(?:\s+video)?|vietsub|visualizer|music\s+video|mv|video|hd|4k|hq|remastered)[\])]?\s*$",
    flags=re.I,
)

_sync_domains()
_OFFICIAL_MV_RE = re.compile(r"\bofficial\s+(?:music\s+video|mv)\s*[\])]?$", flags=re.I)

_sync_domains()
_UNWANTED_VARIANTS = (
    "cover", "karaoke", "instrumental", "live", "remix", "slowed", "sped up",
    "speed up", "nightcore", "1 hour", "8d", "reaction", "tutorial", "piano",
    "guitar", "acoustic", "mashup", "parody", "chipmunk",
)

_sync_domains()
class _NullLogger:
    def debug(self, msg): pass
    def info(self, msg): pass
    def warning(self, msg): pass
    def error(self, msg): pass

_sync_domains()
class _IPv4HTTPSConnection(http.client.HTTPSConnection):
    def connect(self):
        last_err = None
        for family in (socket.AF_INET, socket.AF_UNSPEC):
            try:
                infos = socket.getaddrinfo(self.host, self.port or 443, family, socket.SOCK_STREAM)
            except OSError as err:
                last_err = err
                continue
            for af, socktype, proto, _canon, sa in infos:
                sock = None
                try:
                    sock = socket.socket(af, socktype, proto)
                    if self.timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
                        sock.settimeout(self.timeout)
                    sock.connect(sa)
                    server_hostname = self.host if ssl.HAS_SNI else None
                    self.sock = self._context.wrap_socket(sock, server_hostname=server_hostname)
                    return
                except OSError as err:
                    last_err = err
                    if sock is not None:
                        try:
                            sock.close()
                        except OSError:
                            pass
        if last_err:
            raise last_err
        raise OSError(f"Cannot connect to {self.host}")

_sync_domains()
class _IPv4HTTPSHandler(HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_IPv4HTTPSConnection, req, context=self._context)

_sync_domains()
_IPV4_OPENER = build_opener(_IPv4HTTPSHandler())

_sync_domains()


# === STUDIO_TURBO_LOCK_V40 ===
try:
    import sys as _st40_s
    from pathlib import Path as _St40P
    _r40 = next((p for p in (_St40P(__file__).resolve().parent, *_St40P(__file__).resolve().parents) if (p / 'domains' / 'media' / 'studio_track_lock.py').is_file()), None)
    if _r40 and str(_r40) not in _st40_s.path: _st40_s.path.insert(0, str(_r40))
    from domains.media.studio_track_lock import install_studio_media_hooks as _inst_m40
    _inst_m40()
except Exception:
    pass
# === END_STUDIO_TURBO_LOCK_V40 ===
