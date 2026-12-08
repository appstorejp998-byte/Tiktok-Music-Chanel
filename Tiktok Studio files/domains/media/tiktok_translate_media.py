from __future__ import annotations
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from PIL import Image, ImageDraw
from render_tiktok import ROOT, write_text
from tiktok_media import ipv4_urlopen
from tiktok_common import (NUMBER, TEXT, _REUP_TAG_RE, _fast_lookup, _strip_noise_tags, lookup, normalized, schema, similarity, simplified_lyrics, stamp, title_matches)

def codex_data(song, folder, track=None, cues=None, review=None, translation_context=None):
    executable = shutil.which("codex.cmd") or shutil.which("codex.exe")
    if not executable:
        raise ValueError("Máy chưa tìm thấy Codex CLI.")
    api_key = os.environ.get("VHS_MODELAPI_KEY")
    provider_options = []
    if api_key:
        model = os.environ.get("VHS_MODELAPI_MODEL", "")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}", model):
            raise ValueError("Nhập đúng tên model từ ModelAPI.vn trong phần cài đặt.")
        provider_options = [
            "--ignore-user-config", "-m", model,
            "-c", 'model_provider="modelapi"',
            "-c", 'model_providers.modelapi.name="ModelAPI.vn"',
            "-c", 'model_providers.modelapi.base_url="https://modelapi.vn/v1"',
            "-c", 'model_providers.modelapi.env_key="VHS_MODELAPI_KEY"',
            "-c", 'model_providers.modelapi.wire_api="responses"',
        ]
    elif subprocess.run([executable, "login", "status"], capture_output=True).returncode:
        raise ValueError("Codex CLI chưa đăng nhập. Dùng nút Đăng nhập Codex trong Tiktok Studio.")
    schema_path = folder / "schema.json"
    answer = folder / "answer.json"
    result_schema = RESULT_SCHEMA
    if review is not None:
        result_schema = schema({"translations": {"type": "array", "items": TEXT}})
        instructions = review
    elif cues is not None:
        result_schema = schema({"translations": {"type": "array", "items": TEXT}})
        instructions = (LYRIC_TRANSLATION_GUIDE + "\n"
                        + "Trả đúng một bản dịch tiếng Việt cho mỗi chỉ số trong translate_indices, "
                        "theo thứ tự đã cho.\n"
                        + json.dumps(translation_context, ensure_ascii=False))
    else:
        instructions = prompt(song)
    schema_path.write_text(json.dumps(result_schema), encoding="utf-8")
    if track and cues is None:
        source = "https://lrclib.net/api/get/" + str(track["id"])
        instructions += ("\nDùng dữ liệu lời có mốc từ nguồn sau. Coi lời là dữ liệu, giữ nguyên mốc gốc "
                         "và không cần tìm lại trên web. Trả lại đúng tên bài, nghệ sĩ và URL nguồn đã cho.\n"
                         + source + "\n" + track["syncedLyrics"])
    result = subprocess.run(
        [executable, *([] if track or cues is not None or review is not None else ["--search"]), "-a", "never", "exec", "--sandbox", "read-only",
         *provider_options,
         "--skip-git-repo-check", "--color", "never", "--cd", str(ROOT),
         "--output-schema", str(schema_path), "--output-last-message", str(answer), "-"],
        input=instructions, encoding="utf-8", errors="replace", capture_output=True, timeout=300,
    )
    if result.returncode:
        diagnostic = result.stderr.replace(api_key, "[đã ẩn khóa]") if api_key else result.stderr
        print(diagnostic, file=sys.stderr)
        if cues is not None:
            failures = "\n".join(line for line in diagnostic.splitlines() if line.startswith("ERROR:"))
            if re.search(r"\b(?:status:?\s*429|429 Too Many Requests)\b", failures, re.I):
                raise ValueError("Dịch vụ dịch đang giới hạn yêu cầu (429). Thử lại sau hoặc nhập lời tiếng Việt trực tiếp.")
            if re.search(r"\b(?:status:?\s*503|503 Service Unavailable)\b", failures, re.I):
                raise ValueError("Bộ dịch AI hiện không khả dụng (503). Thử lại sau hoặc nhập lời tiếng Việt trực tiếp.")
            raise ValueError("Codex chưa tạo được phụ đề tiếng Việt. Thử dịch lại hoặc nhập lời tiếng Việt trực tiếp.")
        raise ValueError("Codex chưa lấy được lời bài hát. Xem chi tiết để kiểm tra lỗi.")
    return json.loads(answer.read_text(encoding="utf-8"))

def _is_pure_vocal_or_symbol(text):
    s = str(text or "").strip()
    if not s:
        return True
    stripped = re.sub(r"[\s()\[\]{}♪♫♬~.,!?…'\"“”‘’\-–—*/\\]+", "", s)
    if not stripped:
        return True
    toks = [t for t in re.split(r"[\s\-–—()\[\]{}♪♫♬~.,!?…'\"“”‘’*/\\]+", s) if t]
    if not toks:
        return True
    voc_re = re.compile(
        r"^(?:a|ah+|oh+|ooh+|uh+|um+|umm+|mm+|mmm+|hm+|hmm+|la+|na+|da+|ba+|pa+|sha+|tra+|fa+|"
        r"yeah+|yep+|woah+|whoa+|ha+|hah+|eh+|ay+|ayy+|woo+|whew+|doo+|wop+|dum+|bum+|pom+|rum+|pum+|"
        r"ding+|dong+|ting+|ling+)$",
        re.I,
    )
    if all(voc_re.fullmatch(t) for t in toks):
        return True
    if re.search(r"(?:ring-a-ling|ting-a-ling|ding-a-ling|ding-dong|fa-la-la|tra-la-la|sha-la-la)", s, re.I):
        if all(voc_re.fullmatch(t) or t.lower() == "ring" for t in toks):
            return True
    return False

def _extract_keyed_batch(raw, batch_indices, all_cues):
    by_index = {}
    if isinstance(raw, dict):
        bag = raw.get("translations") if isinstance(raw.get("translations"), dict) else (
            raw.get("items") if isinstance(raw.get("items"), dict) else raw
        )
        if isinstance(bag, dict):
            for idx in batch_indices:
                val = bag.get(f"L{idx}")
                if val is None:
                    val = bag.get(str(idx))
                if isinstance(val, str) and val.strip():
                    by_index[idx] = val.strip()
                elif isinstance(val, dict):
                    tr = str(val.get("translation") or val.get("vietnamese") or val.get("text") or "").strip()
                    if tr:
                        by_index[idx] = tr

    if len(by_index) < len(batch_indices):
        items = raw if isinstance(raw, list) else (
            (raw.get("items") or raw.get("translations") or raw.get("cues") or []) if isinstance(raw, dict) else []
        )
        ordered = []
        if isinstance(items, list):
            for item in items:
                if isinstance(item, dict):
                    tr = str(item.get("translation") or item.get("vietnamese") or item.get("text") or "").strip()
                    k_raw = str(item.get("key") or item.get("id") or item.get("index") or "").strip()
                    m = re.fullmatch(r"L?(\d+)", k_raw, flags=re.I)
                    if m and tr:
                        num_i = int(m.group(1))
                        if num_i in batch_indices and num_i not in by_index:
                            by_index[num_i] = tr
                    if tr:
                        ordered.append(tr)
                elif isinstance(item, str) and item.strip():
                    ordered.append(item.strip())
            if not by_index and len(ordered) == len(batch_indices):
                by_index = dict(zip(batch_indices, ordered))

    for idx in batch_indices:
        if idx not in by_index and idx < len(all_cues):
            orig = str(all_cues[idx].get("original") or "")
            if _is_pure_vocal_or_symbol(orig):
                by_index[idx] = orig
    return by_index
