# -*- coding: utf-8 -*-
"""
Modular Refactoring Script v13.1 (refactor_modularize_v13.py) for Tiktok Music:
- Uses `utf-8-sig` everywhere to strip Windows UTF-8 BOM (U+FEFF) cleanly before AST parsing.
- Splits the 3 monolithic files (~1,350 - 1,700 lines each) into clean, focused modules:
  1. renderer.jsx -> ui/shared.jsx, ui/SettingsDialog.jsx, ui/DiscoveryPanel.jsx,
     ui/RecordingTimeline.jsx + slim renderer.jsx
  2. main.cjs     -> lib/translator.cjs, lib/gpu_daemon.cjs + slim main.cjs
  3. tiktok_ai.py -> tiktok_common.py, tiktok_search.py, tiktok_translate.py + slim tiktok_ai.py
- Verifies Python AST scope/imports, Node.js syntax, and esbuild bundle, with auto-rollback on error.
"""

import ast
import builtins
from datetime import datetime
from pathlib import Path
import py_compile
import re
import shutil
import subprocess
import sys


def find_project_root() -> Path:
    for base in (Path.cwd(), Path(__file__).resolve().parent, Path(r"D:\Creation\Tiktok\Tiktok Music Chanel")):
        if (base / "Tiktok Studio files" / "tiktok_ai.py").is_file() and (base / "Tiktok Music App" / "main.cjs").is_file():
            return base
    raise FileNotFoundError("Khong tim thay thu muc du an Tiktok Music Chanel.")


def read_clean_utf8(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig").lstrip("\ufeff")


def count_lines(path: Path) -> int:
    return len(read_clean_utf8(path).splitlines()) if path.is_file() else 0


# ==============================================================================
# 1. SPLIT FRONTEND: renderer.jsx -> ui/*.jsx + slim renderer.jsx
# ==============================================================================
def split_renderer_jsx(app_dir: Path) -> list[Path]:
    jsx_path = app_dir / "renderer.jsx"
    ui_dir = app_dir / "ui"
    ui_dir.mkdir(parents=True, exist_ok=True)
    src = read_clean_utf8(jsx_path)

    s_settings = src.find("const LEGACY_GEMINI_MAP =")
    if s_settings < 0:
        s_settings = src.find("const geminiModels =")
    s_fallback = src.find("const fallbackTracks =")
    s_audio_ctx = src.find("let sharedAudioCtx = null;")
    s_status_hlp = src.find("function classifyStatusTone(")
    if s_status_hlp < 0:
        s_status_hlp = src.find("function SettingTip(")
    s_app = src.find("function App() {")

    if min(s_settings, s_fallback, s_audio_ctx, s_status_hlp, s_app) < 0:
        raise RuntimeError("Cau truc renderer.jsx khong khop moc tach module.")

    # A. ui/SettingsDialog.jsx
    settings_raw = src[s_settings:s_fallback].strip()
    settings_raw = re.sub(r"^function\s+Settings\b", "export function Settings", settings_raw, count=1, flags=re.M)
    settings_code = (
        "import React, { useEffect, useId, useMemo, useRef, useState } from 'react';\n\n"
        "const api = window.tiktok;\n\n"
        + settings_raw + "\n"
    )
    (ui_dir / "SettingsDialog.jsx").write_text(settings_code, encoding="utf-8")

    # B. ui/DiscoveryPanel.jsx & ui/shared.jsx
    mid_block = src[s_fallback:s_audio_ctx]
    d_start = mid_block.find("function DiscoveryPanel(")
    d_end = mid_block.find("function cleanSongTitle(")
    if d_start < 0 or d_end < 0:
        raise RuntimeError("Khong tim thay ranh gioi DiscoveryPanel trong renderer.jsx.")

    discovery_raw = mid_block[d_start:d_end].strip()
    discovery_raw = re.sub(r"^function\s+DiscoveryPanel\b", "export function DiscoveryPanel", discovery_raw, count=1, flags=re.M)
    discovery_code = (
        "import React from 'react';\n"
        "import { Cover, discoveryPreviewCount, platformLabels } from './shared.jsx';\n\n"
        + discovery_raw + "\n"
    )
    (ui_dir / "DiscoveryPanel.jsx").write_text(discovery_code, encoding="utf-8")

    shared_raw = (mid_block[:d_start].strip() + "\n\n" + mid_block[d_end:].strip() + "\n\n" + src[s_status_hlp:s_app].strip())
    exported_shared_names = []

    def _export_repl(match: re.Match) -> str:
        kw, name = match.group(1), match.group(2)
        exported_shared_names.append(name)
        return f"export {kw} {name}"

    shared_exported = re.sub(r"^(const|let|function)\s+([A-Za-z0-9_]+)\b", _export_repl, shared_raw, flags=re.M)
    shared_code = (
        "import React, { useEffect, useId, useMemo, useRef, useState } from 'react';\n\n"
        + shared_exported + "\n"
    )
    (ui_dir / "shared.jsx").write_text(shared_code, encoding="utf-8")

    # C. ui/RecordingTimeline.jsx
    timeline_raw = src[s_audio_ctx:s_status_hlp].strip()
    timeline_raw = re.sub(r"^function\s+NeonRibbonWaveCanvas\b", "export function NeonRibbonWaveCanvas", timeline_raw, count=1, flags=re.M)
    timeline_raw = re.sub(r"^function\s+RecordingTimeline\b", "export function RecordingTimeline", timeline_raw, count=1, flags=re.M)
    timeline_code = (
        "import React, { useEffect, useRef, useState } from 'react';\n"
        "import { formatFixedMark, formatTime, roundMark } from './shared.jsx';\n\n"
        "const api = window.tiktok;\n\n"
        + timeline_raw + "\n"
    )
    (ui_dir / "RecordingTimeline.jsx").write_text(timeline_code, encoding="utf-8")

    # D. Slimmed renderer.jsx
    shared_imports_str = ", ".join(sorted(dict.fromkeys(exported_shared_names)))
    slim_renderer = (
        "import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';\n"
        "import { createRoot } from 'react-dom/client';\n"
        f"import {{ {shared_imports_str} }} from './ui/shared.jsx';\n"
        "import { Settings } from './ui/SettingsDialog.jsx';\n"
        "import { DiscoveryPanel } from './ui/DiscoveryPanel.jsx';\n"
        "import { RecordingTimeline } from './ui/RecordingTimeline.jsx';\n\n"
        "const api = window.tiktok;\n\n"
        + src[s_app:].lstrip()
    )
    jsx_path.write_text(slim_renderer, encoding="utf-8")
    return [
        ui_dir / "shared.jsx",
        ui_dir / "SettingsDialog.jsx",
        ui_dir / "DiscoveryPanel.jsx",
        ui_dir / "RecordingTimeline.jsx",
        jsx_path,
    ]


# ==============================================================================
# 2. SPLIT ELECTRON MAIN: main.cjs -> lib/translator.cjs + lib/gpu_daemon.cjs
# ==============================================================================
def split_main_cjs(app_dir: Path) -> list[Path]:
    main_path = app_dir / "main.cjs"
    lib_dir = app_dir / "lib"
    lib_dir.mkdir(parents=True, exist_ok=True)
    src = read_clean_utf8(main_path)

    t_start = src.find("const geminiKeyFile =")
    t_end = src.find("const spotifyCredentialsFile =")
    if t_start < 0 or t_end < 0:
        raise RuntimeError("Khong tim thay ranh gioi Translator trong main.cjs.")

    translator_body = src[t_start:t_end].strip()
    translator_body = translator_body.replace("const activeSeg = segment;", "const activeSeg = getSegment();")
    translator_cjs = (
        "const { app, safeStorage } = require('electron');\n"
        "const { createHash, randomUUID } = require('node:crypto');\n"
        "const fs = require('node:fs');\n"
        "const path = require('node:path');\n\n"
        "function createTranslator({ handle, writeCacheFile, getSegment, processClip }) {\n"
        + translator_body
        + "\n\n  return {\n"
        "    readGeminiKey,\n"
        "    readGeminiModel,\n"
        "    prewarmGeminiLiveModels: typeof prewarmGeminiLiveModels === 'function' ? prewarmGeminiLiveModels : () => {},\n"
        "    nativeTranslateClip: typeof nativeTranslateClip === 'function'\n"
        "      ? nativeTranslateClip\n"
        "      : (start, end, swapPronouns, lyricOffset, customLines, captions) =>\n"
        "          processClip('preview-translate', start, end, {}, { swapPronouns, lyricOffset, customLines, captions })\n"
        "  };\n"
        "}\n\n"
        "module.exports = { createTranslator };\n"
    )
    translator_path = lib_dir / "translator.cjs"
    translator_path.write_text(translator_cjs, encoding="utf-8")

    src = (
        src[:t_start]
        + "const { readGeminiKey, readGeminiModel, prewarmGeminiLiveModels, nativeTranslateClip } = createTranslator({\n"
        + "  handle,\n"
        + "  writeCacheFile,\n"
        + "  getSegment: () => segment,\n"
        + "  processClip: (...args) => processClip(...args)\n"
        + "});\n\n"
        + src[t_end:]
    )

    g_start = src.find("let gpuDaemonProc = null;")
    g_end = src.find("handle('captions',")
    if g_start < 0 or g_end < 0:
        raise RuntimeError("Khong tim thay ranh gioi GPU Daemon trong main.cjs.")

    gpu_body = src[g_start:g_end].strip()
    gpu_cjs = (
        "const { spawn } = require('node:child_process');\n"
        "const fs = require('node:fs');\n"
        "const os = require('node:os');\n"
        "const path = require('node:path');\n\n"
        "function createGpuDaemon({ engine, engineEnvironment }) {\n"
        + gpu_body
        + "\n\n  function killGpuDaemon() {\n"
        "    try { gpuDaemonProc?.kill(); } catch {}\n"
        "  }\n\n"
        "  return { ensureGpuDaemon, callWarmGpuDaemon, isPoisonedHallucination, killGpuDaemon };\n"
        "}\n\n"
        "module.exports = { createGpuDaemon };\n"
    )
    gpu_path = lib_dir / "gpu_daemon.cjs"
    gpu_path.write_text(gpu_cjs, encoding="utf-8")

    src = (
        src[:g_start]
        + "const { ensureGpuDaemon, callWarmGpuDaemon, isPoisonedHallucination, killGpuDaemon } = createGpuDaemon({ engine, engineEnvironment });\n\n"
        + src[g_end:]
    )

    src = src.replace("try { gpuDaemonProc?.kill(); } catch {}", "killGpuDaemon();")

    sec_anchor = "const { MAX_AUDIO_BYTES,"
    if sec_anchor not in src:
        raise RuntimeError("Khong tim thay dong require security.cjs trong main.cjs.")
    src = src.replace(
        sec_anchor,
        "const { createTranslator } = require('./lib/translator.cjs');\n"
        "const { createGpuDaemon } = require('./lib/gpu_daemon.cjs');\n"
        + sec_anchor,
        1,
    )

    main_path.write_text(src, encoding="utf-8")
    return [translator_path, gpu_path, main_path]


# ==============================================================================
# 3. SPLIT PYTHON ENGINE: tiktok_ai.py -> common + search + translate + slim ai
# ==============================================================================
COMMON_NAMES = {
    "schema", "TEXT", "NUMBER", "stamp", "lookup", "_fast_lookup",
    "normalized", "title_matches", "similarity", "simplified_lyrics",
    "_REUP_TAG_RE", "_strip_noise_tags",
}

SEARCH_NAMES = {
    "youtube_recording_id", "run_youtube", "tracks_from_romanized_query",
    "parse_song_query", "find_tracks", "_extract_youtube_title_artist",
    "youtube_results", "search_variant", "search_results", "SOUNDCLOUD_FORMAT",
    "soundcloud_recording_url", "soundcloud_results", "_spotify_access_token",
    "spotify_tracks", "youtube_track", "released_audio_query",
    "spotify_recording_matches", "spotify_youtube_candidates",
    "spotify_soundcloud_candidates", "spotify_link_candidates",
    "_QUERY_NOISE_WORDS", "relevant_music_tracks", "_catalog_canonical_hints",
    "_itunes_canonical_hint", "music_search", "localized_track",
    "youtube_song_credit", "fetch_lrclib_lines", "fetch_plain_lrclib_lyrics",
    "fetch_youtube_description_lyrics",
}

TRANSLATE_NAMES = {
    "RESULT_SCHEMA", "prompt", "codex_data", "LYRIC_PRONOUNS",
    "LYRIC_TRANSLATION_GUIDE", "translation_payload", "_GEMINI_API_HOST",
    "_GTX_API_URL", "_MODEL_COOLDOWN_UNTIL", "_is_pure_vocal_or_symbol",
    "_gtx_translate_single_py", "_extract_keyed_batch", "_gemini_translate_batch",
    "gemini_translations", "DEFAULT_GEMINI_MODEL", "LEGACY_GEMINI_MODEL_MAP",
    "GEMINI_FALLBACK_MODELS", "_UNAVAILABLE_GEMINI_MODELS", "_prepare_gemini_body",
    "_call_gemini_http_bounded", "_extract_gemini_parsed_json", "gemini_json",
    "translate_cues", "clean_vietnamese_lyric", "nearby_lyrics",
    "lyric_translation_context", "swap_segment_pronouns", "valid_pronoun_swap",
}

SCOPE_NODES = (
    ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda,
    ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp,
)


def _node_defined_names(node: ast.stmt) -> list[str]:
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        return [node.name]
    if isinstance(node, ast.Assign):
        names = []
        for t in node.targets:
            if isinstance(t, ast.Name):
                names.append(t.id)
            elif isinstance(t, ast.Tuple):
                names.extend(elt.id for elt in t.elts if isinstance(elt, ast.Name))
        return names
    if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
        return [node.target.id]
    return []


def _slice_node_source(lines: list[str], node: ast.stmt) -> str:
    start_line = node.lineno
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and node.decorator_list:
        start_line = min(d.lineno for d in node.decorator_list)
    return "\n".join(lines[start_line - 1 : node.end_lineno])


def _verify_no_unbound_globals(py_code: str, filename: str) -> None:
    tree = ast.parse(py_code, filename=filename)
    top_defined = set(dir(builtins)) | {"__file__", "__name__", "__package__"}

    for node in tree.body:
        if isinstance(node, ast.Import):
            for alias in node.names:
                top_defined.add((alias.asname or alias.name).split(".")[0])
        elif isinstance(node, ast.ImportFrom):
            for alias in node.names:
                top_defined.add(alias.asname or alias.name)
        else:
            top_defined.update(_node_defined_names(node))

    def _collect_direct_stores(scope_node: ast.AST) -> set[str]:
        stores = set()
        if isinstance(scope_node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
            args = scope_node.args
            for a in (*args.posonlyargs, *args.args, *args.kwonlyargs):
                stores.add(a.arg)
            if args.vararg:
                stores.add(args.vararg.arg)
            if args.kwarg:
                stores.add(args.kwarg.arg)
        elif isinstance(scope_node, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            for gen in scope_node.generators:
                for sub in ast.walk(gen.target):
                    if isinstance(sub, ast.Name) and isinstance(sub.ctx, ast.Store):
                        stores.add(sub.id)

        def _scan(cur: ast.AST) -> None:
            for ch in ast.iter_child_nodes(cur):
                if isinstance(ch, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                    stores.add(ch.name)
                elif isinstance(ch, (ast.Lambda, ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
                    continue
                else:
                    if isinstance(ch, ast.Name) and isinstance(ch.ctx, ast.Store):
                        stores.add(ch.id)
                    elif isinstance(ch, ast.ExceptHandler) and ch.name:
                        stores.add(ch.name)
                    elif isinstance(ch, (ast.Import, ast.ImportFrom)):
                        for al in ch.names:
                            stores.add((al.asname or al.name).split(".")[0])
                    elif isinstance(ch, ast.NamedExpr) and isinstance(ch.target, ast.Name):
                        stores.add(ch.target.id)
                    _scan(ch)

        _scan(scope_node)
        return stores

    def _check_scope(scope_node: ast.AST, inherited: set[str]) -> None:
        cur_bound = inherited | _collect_direct_stores(scope_node)

        def _visit(cur: ast.AST) -> None:
            for ch in ast.iter_child_nodes(cur):
                if isinstance(ch, SCOPE_NODES):
                    _check_scope(ch, cur_bound)
                elif isinstance(ch, ast.ClassDef):
                    for item in ch.body:
                        if isinstance(item, SCOPE_NODES):
                            _check_scope(item, cur_bound)
                else:
                    if isinstance(ch, ast.Name) and isinstance(ch.ctx, ast.Load):
                        if ch.id not in cur_bound and ch.id not in top_defined:
                            raise RuntimeError(f"[{filename}] Phat hien bien/ham chua import: '{ch.id}' (dong {ch.lineno})")
                    _visit(ch)

        _visit(scope_node)

    for top_node in tree.body:
        if isinstance(top_node, SCOPE_NODES):
            _check_scope(top_node, set())
        elif isinstance(top_node, ast.ClassDef):
            for c_item in top_node.body:
                if isinstance(c_item, SCOPE_NODES):
                    _check_scope(c_item, set())


def split_tiktok_ai_py(studio_dir: Path) -> list[Path]:
    ai_path = studio_dir / "tiktok_ai.py"
    src = read_clean_utf8(ai_path)
    lines = src.splitlines()
    tree = ast.parse(src, filename="tiktok_ai.py")

    media_src = read_clean_utf8(studio_dir / "tiktok_media.py")
    media_tree = ast.parse(media_src, filename="tiktok_media.py")
    media_exports = sorted({
        n for stmt in media_tree.body for n in _node_defined_names(stmt)
        if not n.startswith("_")
    })

    common_chunks, common_exported = [], []
    search_chunks, search_exported = [], []
    trans_chunks, trans_exported = [], []
    ai_import_chunks, ai_body_chunks = [], []

    for node in tree.body:
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            ai_import_chunks.append(_slice_node_source(lines, node))
            continue
        defined = _node_defined_names(node)
        snippet = _slice_node_source(lines, node)
        if defined and set(defined) <= COMMON_NAMES:
            common_chunks.append(snippet)
            common_exported.extend(defined)
        elif defined and set(defined) <= SEARCH_NAMES:
            search_chunks.append(snippet)
            search_exported.extend(defined)
        elif defined and set(defined) <= TRANSLATE_NAMES:
            trans_chunks.append(snippet)
            trans_exported.extend(defined)
        else:
            ai_body_chunks.append(snippet)

    common_exported = sorted(dict.fromkeys(common_exported))
    search_exported = sorted(dict.fromkeys(search_exported))
    trans_exported = sorted(dict.fromkeys(trans_exported))

    common_code = (
        "from ctypes import create_unicode_buffer, windll\n"
        "from difflib import SequenceMatcher\n"
        "import json\n"
        "import re\n"
        "import unicodedata\n"
        "from urllib.error import HTTPError, URLError\n"
        "from urllib.parse import urlencode\n"
        "from urllib.request import Request, urlopen\n\n\n"
        + "\n\n\n".join(common_chunks) + "\n"
    )

    media_import_line = f"from tiktok_media import ({', '.join(media_exports)})\n"
    common_import_line = f"from tiktok_common import ({', '.join(common_exported)})\n"
    search_code = (
        "from base64 import b64encode\n"
        "from collections import Counter\n"
        "from concurrent.futures import ThreadPoolExecutor\n"
        "from difflib import SequenceMatcher\n"
        "from http.client import HTTPException\n"
        "import json\n"
        "import os\n"
        "from pathlib import Path\n"
        "import re\n"
        "import subprocess\n"
        "import sys\n"
        "from urllib.error import HTTPError, URLError\n"
        "from urllib.parse import parse_qs, urlencode, urlsplit\n"
        "from urllib.request import Request, urlopen\n\n"
        + media_import_line
        + common_import_line + "\n\n"
        + "\n\n\n".join(search_chunks) + "\n"
    )

    ipv4_imp = "from tiktok_media import ipv4_urlopen\n" if "ipv4_urlopen" in media_exports else "ipv4_urlopen = urlopen\n"
    trans_code = (
        "import json\n"
        "import os\n"
        "from pathlib import Path\n"
        "import re\n"
        "import shutil\n"
        "import subprocess\n"
        "import sys\n"
        "import threading\n"
        "import time\n"
        "from urllib.error import HTTPError, URLError\n"
        "from urllib.parse import urlencode\n"
        "from urllib.request import Request, urlopen\n\n"
        "from PIL import Image, ImageDraw\n"
        "from render_tiktok import ROOT, write_text\n"
        + ipv4_imp
        + common_import_line + "\n\n"
        + "\n\n\n".join(trans_chunks) + "\n"
    )

    slim_ai_code = (
        "\n".join(ai_import_chunks) + "\n"
        + common_import_line
        + f"from tiktok_search import ({', '.join(search_exported)})\n"
        + f"from tiktok_translate import ({', '.join(trans_exported)})\n\n\n"
        + "\n\n\n".join(ai_body_chunks) + "\n"
    )

    _verify_no_unbound_globals(common_code, "tiktok_common.py")
    _verify_no_unbound_globals(search_code, "tiktok_search.py")
    _verify_no_unbound_globals(trans_code, "tiktok_translate.py")
    _verify_no_unbound_globals(slim_ai_code, "tiktok_ai.py")

    p_common = studio_dir / "tiktok_common.py"
    p_search = studio_dir / "tiktok_search.py"
    p_trans = studio_dir / "tiktok_translate.py"

    p_common.write_text(common_code, encoding="utf-8")
    p_search.write_text(search_code, encoding="utf-8")
    p_trans.write_text(trans_code, encoding="utf-8")
    ai_path.write_text(slim_ai_code, encoding="utf-8")

    return [p_common, p_search, p_trans, ai_path]


# ==============================================================================
# 4. BUILD & FULL VERIFICATION
# ==============================================================================
def rebuild_and_verify(root: Path, py_files: list[Path], js_files: list[Path]) -> None:
    studio = root / "Tiktok Studio files"
    app_dir = root / "Tiktok Music App"
    jsx_file = app_dir / "renderer.jsx"
    out_file = app_dir / "renderer.js"

    esbuild_candidates = [
        app_dir / "node_modules" / ".bin" / "esbuild.cmd",
        root / "node_modules" / ".bin" / "esbuild.cmd",
        app_dir / "node_modules" / "@esbuild" / "win32-x64" / "esbuild.exe",
    ]
    esbuild_bin = next((p for p in esbuild_candidates if p.is_file()), None)
    if esbuild_bin is not None:
        cmd = [str(esbuild_bin), str(jsx_file), "--bundle", "--minify", "--legal-comments=eof", f"--outfile={out_file}"]
    else:
        npx = shutil.which("npx.cmd") or shutil.which("npx")
        if not npx:
            raise RuntimeError("Khong tim thay esbuild hoac npx.")
        cmd = [npx, "--yes", "esbuild", str(jsx_file), "--bundle", "--minify", "--legal-comments=eof", f"--outfile={out_file}"]

    res = subprocess.run(cmd, cwd=str(app_dir), capture_output=True, text=True, timeout=60)
    if res.returncode != 0:
        raise RuntimeError(f"Bien dich esbuild that bai:\n{res.stderr or res.stdout}")
    print("  [OK] Esbuild bundle: renderer.jsx + ui/*.jsx -> renderer.js")

    for p in (*py_files, studio / "tiktok_media.py", studio / "tiktok_align.py", studio / "render_tiktok.py"):
        if p.is_file():
            py_compile.compile(str(p), doraise=True)
    smoke_py = (
        "import sys; sys.path.insert(0, r'" + str(studio) + "'); "
        "import tiktok_common, tiktok_search, tiktok_translate, tiktok_ai; "
        "assert callable(tiktok_ai.music_search) and callable(tiktok_ai.translate_segment) and callable(tiktok_ai.export_segment); "
        "assert tiktok_common.normalized('Đêm Nhạc!') == 'dem nhac'; "
        "print('  [OK] Python modules: tiktok_common + tiktok_search + tiktok_translate + tiktok_ai verified')"
    )
    sm = subprocess.run([sys.executable, "-c", smoke_py], capture_output=True, text=True, timeout=20)
    if sm.returncode != 0:
        raise RuntimeError(f"Python runtime import check that bai:\n{sm.stderr or sm.stdout}")
    print(sm.stdout.strip())

    node_bin = shutil.which("node")
    if node_bin:
        for jf in (*js_files, app_dir / "preload.cjs", out_file):
            chk = subprocess.run([node_bin, "--check", str(jf)], capture_output=True, text=True, timeout=20)
            if chk.returncode != 0:
                raise RuntimeError(f"Loi cu phap JS trong {jf.name}:\n{chk.stderr}")
        print("  [OK] Node syntax:    lib/translator.cjs + lib/gpu_daemon.cjs + main.cjs + renderer.js")


def main() -> None:
    root = find_project_root()
    studio = root / "Tiktok Studio files"
    app_dir = root / "Tiktok Music App"

    originals = {
        "main.cjs": app_dir / "main.cjs",
        "renderer.jsx": app_dir / "renderer.jsx",
        "renderer.js": app_dir / "renderer.js",
        "tiktok_ai.py": studio / "tiktok_ai.py",
    }

    existing_v13 = sorted([d for d in root.glob("_backup_modular_v13_*") if d.is_dir()])
    if existing_v13:
        bdir = existing_v13[0]
        for name, dst in originals.items():
            if (bdir / name).is_file():
                shutil.copy2(bdir / name, dst)
        print(f"[1/4] Da khoi phuc ban goc truoc khi tach tu: {bdir.name}")
    else:
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        bdir = root / f"_backup_modular_v13_{stamp}"
        bdir.mkdir(parents=True, exist_ok=True)
        for name, src_p in originals.items():
            if src_p.is_file():
                shutil.copy2(src_p, bdir / name)
        print(f"[1/4] Da sao luu 4 tep lon vao: {bdir.name}")

    before_counts = {name: count_lines(p) for name, p in originals.items()}

    try:
        ui_files = split_renderer_jsx(app_dir)
        cjs_files = split_main_cjs(app_dir)
        py_files = split_tiktok_ai_py(studio)
        print("[2/4] Da tach thanh cong 9 module doc lap cho Giao dien, Electron va Python")

        print("[3/4] Dang bien dich & kiem tra lien ket toan he thong...")
        rebuild_and_verify(root, py_files, cjs_files)

        print("\n[4/4] Thong ke so dong code TRUOC va SAU khi tach module:")
        print(f"  - renderer.jsx : {before_counts['renderer.jsx']:4d} dong  -->  {count_lines(originals['renderer.jsx']):4d} dong (+ 4 tep trong ui/)")
        for f in ui_files[:-1]:
            print(f"      + ui/{f.name:<22}: {count_lines(f):4d} dong")
        print(f"  - main.cjs     : {before_counts['main.cjs']:4d} dong  -->  {count_lines(originals['main.cjs']):4d} dong (+ 2 tep trong lib/)")
        for f in cjs_files[:-1]:
            print(f"      + lib/{f.name:<21}: {count_lines(f):4d} dong")
        print(f"  - tiktok_ai.py : {before_counts['tiktok_ai.py']:4d} dong  -->  {count_lines(originals['tiktok_ai.py']):4d} dong (+ 3 tep Python)")
        for f in py_files[:-1]:
            print(f"      + {f.name:<25}: {count_lines(f):4d} dong")

        print("\n=== HOAN TAT TACH MODULE v13! Tu gio moi lan sua chi can cap nhat 1 file nho ~60-500 dong! ===")
    except Exception as exc:
        print(f"\n[!] Phat hien loi, dang khoi phuc tu dong tu {bdir.name}...")
        for name, dst in originals.items():
            if (bdir / name).is_file():
                shutil.copy2(bdir / name, dst)
        raise exc


if __name__ == "__main__":
    main()