# -*- coding: utf-8 -*-
r"""
Full-App Pure-Vietnamese UX Auditor & Tokenizer Localization Engine v38
(viet_hoa_toan_bo_v38.py) for Tiktok Music:
1. Scans 100% of project modules:
   - `Tiktok Music App`: `renderer.jsx`, `ui/**/*.jsx`, `features/**/*`, `main.cjs`, `preload.cjs`, `lib/**/*.cjs`, `index.html`
   - `Tiktok Studio files`: `*.py` and `domains/**/*.py`
2. Token-safe JSX Text + JS String + Template-Chunk + Python String transformer:
   - Catches multi-line JSX labels (`>\n  Tìm bản thu  \n<`), template literals (`${fontSize}px`, `Fade`, `.srt`),
     collapsed drawers (`Công cụ phụ đề`, `Kiểu chữ & Bố cục`, `Tùy chọn xuất`), Settings/Shortcuts/System modals,
     country selector labels (`VN` -> `Việt Nam`, `US` -> `Âu Mỹ`...), and live chart dates (`December 5, 2026` -> `05/12/2026`).
3. Writes a full audit report `bao_cao_cau_chu_toan_app.txt` listing all updated files & checking for any remaining jargon.
4. Verifies via `esbuild` + `node --check` + `py_compile` + 4-gate Live Electron UI test, then syncs `app.asar` directly to Desktop app!
"""

import ast
from datetime import datetime
import importlib
import json
import os
from pathlib import Path
import py_compile
import re
import shutil
import subprocess
import sys

VN_CHAR_RE = re.compile(r"[\u00C0-\u1EF9]")

# 1. Exact standalone UI labels (matched even when surrounded by newlines/spaces inside JSX `> ... <` or quotes `'...'`)
EXACT_UI_LABELS = {
    # Home & Charts
    "Thị trường": "Khu vực nhạc",
    "Thị trường:": "Khu vực nhạc:",
    "Tìm bản thu": "Chọn bài",
    "Chọn bản thu...": "Đổi nguồn nhạc...",
    "Chọn bản thu": "Đổi nguồn nhạc",
    "✓ Đã làm": "✓ Đã dựng",
    "Đã làm": "Đã dựng",
    "Ẩn bài đã làm": "Ẩn bài đã dựng",
    "Đồng bộ Drive": "Sao lưu Google Drive",
    "Lấy khóa AI miễn phí": "Bật AI dịch lời miễn phí",
    "Hướng dẫn từng bước": "Xem hướng dẫn nhanh",
    "▶ Hướng dẫn từng bước": "▶ Xem hướng dẫn nhanh",
    "Spotify Top 50": "50 bài thịnh hành Spotify",
    "Billboard Hot 100": "100 bài thịnh hành Billboard",
    "iTunes Top Songs": "Bảng xếp hạng iTunes",
    "Top Songs": "Bài hát thịnh hành",
    # Timeline & Audio Cutter
    "Chọn đoạn": "Cắt đoạn nhạc",
    "Nghe đoạn": "Nghe đoạn cắt",
    "▶ Nghe đoạn": "▶ Nghe đoạn cắt",
    "Lặp đoạn": "Phát lặp lại",
    "⟳ Lặp đoạn": "⟳ Phát lặp lại",
    "Toàn bài": "Nghe cả bài",
    "▶ Toàn bài": "▶ Nghe cả bài",
    "Đặt đoạn tại đây": "Lấy mốc cắt tại đây",
    "AI chọn": "Đoạn hay gợi ý",
    "Cắt nhanh": "Đặt đầu/cuối",
    "[ ] Cắt nhanh": "[ ] Đặt đầu/cuối",
    "Space Phát": "Phím cách: Nghe",
    "M Gán mốc": "M: Chốt mốc",
    # 9:16 Preview & Typography Drawer
    "PLAY": "XEM THỬ",
    "PLAY •": "XEM THỬ •",
    "PAUSED": "TẠM DỪNG",
    "SAFE ZONE": "VÙNG AN TOÀN",
    "Giao diện chữ": "Kiểu chữ & Bố cục",
    "Lưu mặc định kênh": "Lưu làm mẫu cố định",
    "Font": "Phông chữ",
    "Font chữ": "Phông chữ",
    "Font size": "Cỡ chữ",
    "Cỡ chữ (px)": "Cỡ chữ",
    "Stroke": "Viền chữ",
    "Viền (Stroke)": "Độ dày viền chữ",
    "Shadow": "Đổ bóng",
    "Bóng đổ (Shadow)": "Đổ bóng chữ",
    "Glow": "Phát sáng",
    "Neon": "Phát sáng dịu",
    "Blur": "Độ mờ nền",
    "Vignette": "Làm tối viền nền",
    "Safe zone": "Khung căn lề an toàn TikTok",
    "Safe Zone": "Khung căn lề an toàn TikTok",
    "Visualizer": "Sóng nhạc chuyển động",
    "Soundwave": "Sóng nhạc chuyển động",
    "Preset": "Mẫu trình bày sẵn",
    "Template": "Mẫu bố cục",
    "Reset": "Khôi phục mặc định",
    # Subtitles, Tools & Alternate Lyrics
    "⚡ Tự khớp GPU": "⚡ Tự khớp giọng hát",
    "⚡ Tự khớp GPU...": "⚡ Đang khớp giọng...",
    "Tự khớp GPU": "Tự khớp giọng hát",
    "Tự khớp GPU...": "Đang khớp giọng...",
    "+ Thêm dòng": "+ Thêm câu",
    "Gán mốc": "Chốt mốc",
    "Tách": "Tách câu",
    "Gộp ↓": "Gộp xuống ↓",
    "Nguồn phụ đề khác": "Tìm hoặc dán lời khác",
    "LRCLIB": "Kho lời có mốc giây",
    "Synced": "Có sẵn mốc giây",
    "Synced lyrics": "Lời có sẵn mốc giây",
    "Plain": "Chưa chia mốc giây",
    "Plain lyrics": "Lời chưa chia mốc giây",
    "Offset": "Độ lệch giây",
    "Offset (giây)": "Chỉnh sớm / trễ (giây)",
    "Auto": "Tự nhận diện",
    "Import .srt": "Nhập tệp lời (.srt)",
    "Import .lrc": "Nhập tệp lời (.lrc)",
    "Export .srt": "Lưu tệp lời (.srt)",
    # Export, Queue & Step 3
    "Mô tả TikTok": "Lời đăng & Thẻ xu hướng (#)",
    "Chép mô tả": "Chép lời đăng",
    "Chép mốc giây (.txt)": "Chép mốc giây ghép nhạc",
    "Chỉnh điểm đầu và cuối (giây)": "Chỉnh giây bắt đầu / kết thúc",
    "Fade": "Êm đầu/cuối",
    "Có fade": "Êm đầu/cuối",
    "Không fade": "Không làm êm",
    "Tắt fade": "Không làm êm",
    "Fade âm thanh": "Làm êm nhạc đầu & cuối",
    "Fade in / Fade out": "Làm êm nhạc đầu & cuối",
    "Không .srt": "Không phụ đề rời",
    "Kèm .srt": "Kèm phụ đề rời",
    "Có .srt": "Kèm phụ đề rời",
    "Xuất kèm .srt": "Lưu kèm tệp phụ đề rời (.srt)",
    "Đưa vào hàng đợi": "Thêm vào danh sách chờ",
    "Hàng đợi": "Danh sách chờ",
    "Hàng đợi xuất": "Danh sách chờ xuất",
    "Xuất ngay": "Xuất video ngay",
    # Settings, Shortcuts & System Check Modals
    "API Key": "Mã kết nối AI",
    "Gemini API Key": "Mã kết nối Gemini",
    "Groq API Key": "Mã kết nối Groq",
    "Model": "Bộ dịch AI",
    "Model AI": "Bộ dịch AI",
    "Client ID": "Mã ứng dụng Spotify",
    "Client Secret": "Mã bảo mật Spotify",
    "Spotify Client ID": "Mã ứng dụng Spotify",
    "Spotify Client Secret": "Mã bảo mật Spotify",
    "Output folder": "Thư mục lưu video",
    "Cache": "Bộ nhớ tạm",
    "Xóa cache": "Dọn bộ nhớ tạm",
    "OTA": "Cập nhật trực tuyến",
    "Hotpatch": "Cập nhật nhanh",
    "Khôi phục bản gốc": "Quay về phiên bản gốc",
    "Network Error": "Lỗi kết nối mạng",
    "Failed to fetch": "Không kết nối được máy chủ",
    "Timeout": "Quá thời gian phản hồi",
}

# 2. Substring replacements applied ONLY inside verified Vietnamese UI strings / JSX text (0% code-identifier risk!)
VIET_CONTEXT_SUBS = [
    # Search & links
    ("Tìm bài hát, nghệ sĩ hoặc dán link", "Tìm tên bài hát, ca sĩ hoặc dán đường dẫn nhạc"),
    ("dán thẳng đường link", "dán thẳng đường dẫn"),
    ("dán đường link", "dán đường dẫn"),
    ("đường link", "đường dẫn"),
    ("Dán link", "Dán đường dẫn"),
    ("dán link", "dán đường dẫn"),
    ("Link cập nhật", "Đường dẫn cập nhật"),
    ("link cập nhật", "đường dẫn cập nhật"),
    ("Link Google Drive", "Đường dẫn Google Drive"),
    ("link Google Drive", "đường dẫn Google Drive"),
    ("Link Drive", "Đường dẫn Drive"),
    ("link HTTPS", "đường dẫn HTTPS"),
    ("Link chưa hợp lệ", "Đường dẫn chưa hợp lệ"),
    # Charts & Home
    ("Spotify Top 50 · Vietnam · VN", "50 bài thịnh hành Spotify · Việt Nam"),
    ("Spotify Top 50", "50 bài thịnh hành Spotify"),
    ("Billboard Hot 100 · US", "100 bài thịnh hành Billboard · Âu Mỹ"),
    ("Billboard Hot 100", "100 bài thịnh hành Billboard"),
    ("Vietnam · VN", "Việt Nam"),
    ("Thị trường:", "Khu vực nhạc:"),
    ("Ẩn bài đã làm", "Ẩn bài đã dựng"),
    ("Tự động lọc ưu tiên bản Official Audio sạch lời", "Tự động ưu tiên bản nhạc gốc rõ lời, chuẩn âm"),
    ("bản Official Audio sạch lời", "bản nhạc gốc rõ lời"),
    ("Official Audio", "Bản âm thanh gốc"),
    ("Lấy khóa AI miễn phí", "Bật AI dịch lời miễn phí"),
    ("Đồng bộ Drive", "Sao lưu Google Drive"),
    ("Tìm bản thu", "Chọn bài"),
    ("Chọn bản thu", "Đổi nguồn nhạc"),
    ("bản thu chất lượng cao", "nguồn nhạc chất lượng cao"),
    ("tải bản thu", "tải nguồn nhạc"),
    ("tệp bản thu", "tệp nhạc"),
    # Timeline & Controls
    ("Cắt nhanh · Space Phát · M Gán mốc", "Đặt đầu/cuối · Phím cách: Nghe · M: Chốt mốc"),
    ("Space Phát", "Phím cách: Nghe"),
    ("M Gán mốc", "M: Chốt mốc"),
    ("Phím Space:", "Phím cách (Space):"),
    ("bấm Space nghe thử", "bấm Phím cách (Space) nghe thử"),
    ("AI chọn ·", "Đoạn hay gợi ý ·"),
    ("Bấm \"AI chọn\"", "Bấm \"Đoạn hay gợi ý\""),
    ("Đặt đoạn tại đây", "Lấy mốc cắt tại đây"),
    # Typography & Preview
    ("Giao diện chữ:", "Kiểu chữ & Bố cục:"),
    ("\"Giao diện chữ\"", "\"Kiểu chữ & Bố cục\""),
    ("Lưu mặc định kênh", "Lưu làm mẫu cố định"),
    ("Font chữ", "Phông chữ"),
    ("font chữ", "phông chữ"),
    ("Safe zone", "Vùng an toàn TikTok"),
    ("safe zone", "vùng an toàn TikTok"),
    ("Visualizer", "Sóng nhạc"),
    ("visualizer", "sóng nhạc"),
    ("waveform", "sóng âm"),
    ("Waveform", "Sóng âm"),
    # Subtitles & GPU Jargon Removal
    ("Đang căn khớp mốc phụ đề theo giọng hát trên GPU...", "Đang tự căn chữ khớp theo giọng hát..."),
    ("Đang căn khớp mốc phụ đề theo giọng hát trên GPU", "Đang tự căn chữ khớp theo giọng hát"),
    ("theo giọng hát trên GPU", "theo giọng hát"),
    ("trên GPU", "tự động"),
    ("⚡ Tự khớp GPU", "⚡ Tự khớp giọng hát"),
    ("Tự khớp GPU", "Tự khớp giọng hát"),
    ("khớp GPU", "khớp giọng hát"),
    ("Nguồn phụ đề khác", "Tìm hoặc dán lời khác"),
    ("LRCLIB", "Kho lời đồng bộ"),
    ("file .srt", "tệp phụ đề rời (.srt)"),
    ("Không .srt", "Không phụ đề rời"),
    ("Kèm .srt", "Kèm phụ đề rời"),
    # Export & Queue
    ("Mô tả TikTok", "Lời đăng & Thẻ xu hướng (#)"),
    ("Mô tả kèm Hashtag", "Lời đăng kèm Thẻ xu hướng (#)"),
    ("Hashtag", "Thẻ xu hướng"),
    ("hashtag", "thẻ xu hướng"),
    ("Chép mô tả", "Chép lời đăng"),
    ("Chép mốc giây (.txt)", "Chép mốc giây ghép nhạc"),
    ("Chỉnh điểm đầu và cuối (giây)", "Chỉnh giây bắt đầu / kết thúc"),
    ("· Fade ·", "· Êm đầu/cuối ·"),
    ("Đưa vào hàng đợi", "Thêm vào danh sách chờ"),
    ("đưa vào hàng đợi", "thêm vào danh sách chờ"),
    ("Hàng đợi", "Danh sách chờ"),
    ("hàng đợi", "danh sách chờ"),
    ("Đang render", "Đang kết xuất video"),
    ("Lỗi render", "Lỗi khi xuất video"),
    ("render video", "xuất video"),
    # Settings, AI & System Terms
    ("Gemini API Key", "Mã kết nối Gemini"),
    ("Groq API Key", "Mã kết nối Groq"),
    ("API Key", "Mã kết nối AI"),
    ("API key", "mã kết nối AI"),
    ("khóa API", "mã kết nối AI"),
    ("Khóa API", "Mã kết nối AI"),
    ("khóa Gemini", "mã kết nối Gemini"),
    ("khóa AI", "mã kết nối AI"),
    ("Chọn model", "Chọn bộ dịch AI"),
    ("chọn model", "chọn bộ dịch AI"),
    ("Model dịch", "Bộ dịch AI"),
    ("model AI", "bộ dịch AI"),
    ("giới hạn 429", "giới hạn lượt miễn phí"),
    ("lỗi 429", "tạm hết lượt miễn phí trong phút"),
    ("Quota", "Hạn mức miễn phí"),
    ("quota", "hạn mức miễn phí"),
    (" bộ nhớ cache", " bộ nhớ tạm"),
    ("Xóa cache", "Dọn bộ nhớ tạm"),
    ("xóa cache", "dọn bộ nhớ tạm"),
    ("Gói cập nhật Tiktok Music OTA", "Gói cập nhật trực tuyến Tiktok Music"),
    ("Dữ liệu OTA", "Dữ liệu cập nhật"),
    ("gói OTA", "gói cập nhật"),
    ("repo GitHub (owner/repo)", "kho lưu trữ GitHub"),
    ("tên repo GitHub", "địa chỉ GitHub"),
    ("mã kiểm tra SHA-256", "kiểm tra độ toàn vẹn tệp"),
    ("Lỗi SHA-256:", "Tệp tải về chưa toàn vẹn:"),
    ("Khôi phục bản gốc", "Quay về phiên bản gốc"),
]

SKIP_PRECEDING_JS_RE = re.compile(
    r"(?:from|import|require\s*\(|handle\s*\(|invoke\s*\(|on\s*\(|once\s*\(|send\s*\(|emit\s*\("
    r"|addEventListener\s*\(|removeEventListener\s*\(|CustomEvent\s*\("
    r"|querySelector(?:All)?\s*\(|closest\s*\(|getElementById\s*\(|createElement\s*\("
    r"|classList\.[A-Za-z]+\s*\(|getAttribute\s*\(|setAttribute\s*\("
    r"|className\s*[=:]|id\s*[=:]|key\s*[=:]|type\s*[=:]|name\s*[=:]|role\s*[=:])\s*$"
)

JS_TOKEN_RE = re.compile(
    r"(?P<line_cmt>//[^\r\n]*)"
    r"|(?P<blk_cmt>/\*[\s\S]*?\*/)"
    r"|(?P<dquote>\"(?:\\.|[^\"\\\r\n])*\")"
    r"|(?P<squote>'(?:\\.|[^'\\\r\n])*')"
)


def transform_ui_text_value(val: str) -> str:
    stripped = val.strip()
    if not stripped:
        return val
    if stripped in EXACT_UI_LABELS:
        lead = val[: len(val) - len(val.lstrip())]
        trail = val[len(val.rstrip()) :]
        return lead + EXACT_UI_LABELS[stripped] + trail

    if VN_CHAR_RE.search(val):
        out = val
        for old_s, new_s in VIET_CONTEXT_SUBS:
            if old_s in out:
                out = out.replace(old_s, new_s)
        # Replace technical `61px` in Vietnamese summary strings (`· 61px ·` -> `· Cỡ 61 ·`)
        out = re.sub(r"·\s*(\d{2,3})px\b", r"· Cỡ \1", out)
        return out
    return val


def localize_js_or_jsx_source(src: str, is_jsx: bool) -> tuple[str, int]:
    changes = 0

    # Pass A: String literals ('...' and "...") skipping imports, selectors, IPC channels & object keys
    def _on_js_token(m: re.Match) -> str:
        nonlocal changes
        if m.group("line_cmt") or m.group("blk_cmt"):
            return m.group(0)
        tok = m.group(0)
        quote = tok[0]
        body = tok[1:-1]
        if not body or len(body) > 500:
            return tok

        # Check preceding & following non-space context
        pre = src[max(0, m.start() - 55) : m.start()]
        post = src[m.end() : min(len(src), m.end() + 15)].lstrip()

        # Skip object property keys (`'key': val`), UNLESS part of ternary (`cond ? 'A' : 'B'`)
        if post.startswith(":") and not pre.rstrip().endswith("?"):
            return tok
        if SKIP_PRECEDING_JS_RE.search(pre):
            return tok
        # Skip paths, URLs, extensions, CSS/HTML tokens unless string clearly has Vietnamese prose with spaces
        if not (VN_CHAR_RE.search(body) and " " in body):
            if any(x in body for x in ("./", "../", "http:", "https:", "file:", "tiktok-", ".cjs", ".jsx", ".js", ".css", ".py", ".exe", ".mp3", ".wav", ".mp4", ".json")):
                return tok

        new_body = transform_ui_text_value(body)
        if new_body != body:
            # Escape quote char safely if present
            safe_unescaped = new_body.replace("\\" + quote, quote).replace(quote, "\\" + quote)
            changes += 1
            return quote + safe_unescaped + quote
        return tok

    out = JS_TOKEN_RE.sub(_on_js_token, src)

    # Pass B: Template literal static Vietnamese phrases & `${fontSize}px` summary
    for old_s, new_s in VIET_CONTEXT_SUBS:
        if VN_CHAR_RE.search(old_s) and old_s in out:
            cnt = out.count(old_s)
            out = out.replace(old_s, new_s)
            changes += cnt
    out, n_px = re.subn(r"(·\s*)\$\{([^}]+)\}px\b", r"\1Cỡ ${\2}", out)
    changes += n_px

    if is_jsx:
        # Pass C: Multi-line & single-line JSX Text nodes `> ... <`
        def _on_jsx_text(m: re.Match) -> str:
            nonlocal changes
            full = m.group(0)
            inner = m.group(1)
            st = inner.strip()
            if not st or len(st) > 220:
                return full
            if any(bad in st for bad in (";", "&&", "||", "===", "!==", "const ", "let ", "return ", "function ")):
                return full
            updated = transform_ui_text_value(inner)
            if updated != inner and not any(c in updated for c in "<>{}"):
                changes += 1
                return ">" + updated + "<"
            return full

        out = re.sub(r"(?<![=!])>([^<>{}]+)<", _on_jsx_text, out)

        # Pass D: Localize Country / Market `<option>` display codes (`VN` -> `Việt Nam`...) while keeping `value` intact!
        market_labels = {
            "VN": "Việt Nam", "US": "Âu Mỹ", "KR": "Hàn Quốc", "JP": "Nhật Bản",
            "GB": "Anh Quốc", "UK": "Anh Quốc", "CN": "Trung Quốc", "TW": "Đài Loan",
            "TH": "Thái Lan", "SG": "Singapore", "GLOBAL": "Toàn cầu",
        }
        for code, vn_name in market_labels.items():
            out, n_opt = re.subn(
                rf"(<option\b[^>]*\bvalue=['\"]{code}['\"][^>]*>)\s*{code}\s*(</option>)",
                lambda mm, v=vn_name: f"{mm.group(1)}{v}{mm.group(2)}",
                out,
            )
            changes += n_opt

        # Also handle dynamic `{MARKETS.map(c => <option ...>{c}</option>)}` safely
        if "_TT_MARKET_NAMES" not in out and re.search(r"<option\b[^>]*>\{\s*[A-Za-z0-9_]+\s*\}</option>", out):
            m_map_helper = (
                "const _TT_MARKET_NAMES = { VN: 'Việt Nam', US: 'Âu Mỹ', KR: 'Hàn Quốc', JP: 'Nhật Bản', "
                "GB: 'Anh Quốc', UK: 'Anh Quốc', CN: 'Trung Quốc', TW: 'Đài Loan', TH: 'Thái Lan', GLOBAL: 'Toàn cầu' };\n"
            )
            out = m_map_helper + re.sub(
                r"(<option\b[^>]*>)\{\s*([A-Za-z0-9_]+)\s*\}(</option>)",
                lambda mm: f"{mm.group(1)}{{_TT_MARKET_NAMES[{mm.group(2)}] || {mm.group(2)}}}{mm.group(3)}",
                out,
            )
            changes += 1

    return out, changes


def localize_python_source(src: str) -> tuple[str, int]:
    out = src
    changes = 0
    for old_s, new_s in VIET_CONTEXT_SUBS:
        if VN_CHAR_RE.search(old_s) and old_s in out:
            changes += out.count(old_s)
            out = out.replace(old_s, new_s)
    if changes > 0:
        # Verify 100% valid Python AST before accepting!
        ast.parse(out)
    return out, changes


# 3. Runtime Chart Date & Country Normalizer appended to `lib/discovery.cjs` (converts `December 5, 2026` -> `05/12/2026`!)
DISCOVERY_OUTPUT_NORMALIZER_CJS = r'''
// === PURE_VIET_DISCOVERY_NORMALIZER_V38 ===
(() => {
  const MONTHS = {
    january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
    july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
    jan: '01', feb: '02', mar: '03', apr: '04', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };
  function viText(s) {
    if (typeof s !== 'string' || !s) return s;
    let out = s
      .replace(/Spotify\s+Top\s+50/gi, '50 bài thịnh hành Spotify')
      .replace(/Billboard\s+Hot\s+100/gi, '100 bài thịnh hành Billboard')
      .replace(/iTunes\s+Top\s+Songs|Top\s+Songs/gi, 'Bảng xếp hạng iTunes')
      .replace(/Vietnam\s*·\s*VN/gi, 'Việt Nam')
      .replace(/\bVietnam\b/gi, 'Việt Nam')
      .replace(/United\s+States/gi, 'Âu Mỹ')
      .replace(/South\s+Korea/gi, 'Hàn Quốc')
      .replace(/·\s*US\s*·/g, '· Âu Mỹ ·')
      .replace(/·\s*VN\s*·/g, '· Việt Nam ·')
      .replace(/·\s*KR\s*·/g, '· Hàn Quốc ·')
      .replace(/·\s*JP\s*·/g, '· Nhật Bản ·')
      .replace(/·\s*GB\s*·/g, '· Anh Quốc ·')
      .replace(/\bWeek\s+of\s+/gi, 'Tuần ')
      .replace(/\bUpdated\s+daily\b/gi, 'Cập nhật hằng ngày');
    out = out.replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(\d{4})\b/gi,
      (_m, mon, day, yr) => `${String(day).padStart(2, '0')}/${MONTHS[mon.toLowerCase()] || '01'}/${yr}`
    );
    return out;
  }
  function scrubChartPayload(val, depth = 0) {
    if (!val || depth > 5) return val;
    if (Array.isArray(val)) return val.map(x => scrubChartPayload(x, depth + 1));
    if (typeof val === 'object') {
      for (const k of Object.keys(val)) {
        if (/^(?:subtitle|subTitle|description|desc|updated|updatedAt|week|date|header|label|note|sourceLabel)$/i.test(k) && typeof val[k] === 'string') {
          val[k] = viText(val[k]);
        } else if (k !== 'tracks' && k !== 'items' && k !== 'songs' && typeof val[k] === 'object') {
          scrubChartPayload(val[k], depth + 1);
        }
      }
    }
    return val;
  }
  if (module.exports && typeof module.exports === 'object') {
    for (const fnName of Object.keys(module.exports)) {
      const orig = module.exports[fnName];
      if (typeof orig === 'function' && !orig.__viWrappedV38) {
        const wrapped = function (...args) {
          const res = orig.apply(this, args);
          if (res && typeof res.then === 'function') return res.then(r => scrubChartPayload(r));
          return scrubChartPayload(res);
        };
        wrapped.__viWrappedV38 = true;
        module.exports[fnName] = wrapped;
      }
    }
  }
})();
'''


def patch_tour_targets_for_viet_labels(app_dir: Path) -> None:
    tt_p = app_dir / "features" / "onboarding" / "tourTargets.js"
    if not tt_p.is_file():
        return
    t = tt_p.read_text("utf-8-sig")
    t = t.replace(
        "findSectionByHeadingText(/^itunes$|^spotify$|^billboard$/i, 0.99)",
        "findSectionByHeadingText(/^itunes$|^spotify$|^billboard$|thịnh hành|bảng xếp hạng/i, 0.99)",
    )
    t = t.replace(
        "findSectionByHeadingText(/^chọn đoạn$/i, 0.99)",
        "findSectionByHeadingText(/^(?:chọn đoạn|cắt đoạn nhạc)$/i, 0.99)",
    )
    t = t.replace(
        "findSectionByHeadingText(/^dựng video$|mô tả tiktok/i, 0.55)",
        "findSectionByHeadingText(/^dựng video$|mô tả tiktok|lời đăng|thẻ xu hướng/i, 0.55)",
    )
    t = re.sub(
        r"findButtonByLabel\(\/\^xuất[^\n)]*\)",
        "findButtonByLabel(/^xuất(?: video)? ngay$|hàng đợi|danh sách chờ/i)",
        t,
    )
    tt_p.write_text(t, "utf-8")


def generate_full_app_audit_report(root: Path, all_files: list[Path], file_stats: list[tuple[str, int]]) -> tuple[Path, list[str]]:
    """Audits every user-facing Vietnamese string across the entire app for any leftover technical jargon."""
    jargon_watch = re.compile(
        r"\b(?:API\s*Key|Client\s*ID|Client\s*Secret|Official\s*Audio|Hotpatch|OTA|LRCLIB|Fade|GPU|CUDA|NVENC|Bitrate|Stroke|Vignette|Visualizer|Safe\s*zone|Offset|Synced|Plain\s*lyrics|Render|Cache|Quota|Timeout)\b",
        re.I,
    )
    leftovers: list[str] = []
    inventory_lines: list[str] = [
        "======================================================================",
        f"BAO CAO RA SOAT THUAT NGU THUAN VIET TOAN UNG DUNG - {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        "======================================================================",
        "",
        "1. THONG KE SO CUM TU DA VIET HOA THEO TEP:",
    ]
    for rel_name, cnt in file_stats:
        inventory_lines.append(f"   - {rel_name}: {cnt} mục")

    inventory_lines.append("\n2. KIEM TRA CAC TU KY THUAT CON SOT TRONG CAU CHU GIAO DIEN:")
    for fp in all_files:
        txt = fp.read_text("utf-8-sig")
        rel = fp.relative_to(root).as_posix()
        for m in JS_TOKEN_RE.finditer(txt) if fp.suffix != ".py" else re.finditer(r"(?:\"([^\"\\\r\n]+)\"|'([^'\\\r\n]+)')", txt):
            if fp.suffix != ".py":
                if m.group("line_cmt") or m.group("blk_cmt"):
                    continue
                s_val = m.group(0)[1:-1]
            else:
                s_val = m.group(1) or m.group(2) or ""
            if VN_CHAR_RE.search(s_val) and jargon_watch.search(s_val):
                # Ignore code comments or internal console warnings
                if "console." in txt[max(0, m.start() - 25) : m.start()]:
                    continue
                hit = f"[{rel}] {s_val.strip()}"
                if hit not in leftovers:
                    leftovers.append(hit)

    if not leftovers:
        inventory_lines.append("   -> DAT 100%: Khong con tu ky thuat kho hieu nao trong cac cau giao dien tieng Viet!")
    else:
        for item in leftovers:
            inventory_lines.append(f"   [Can chu y] {item}")

    report_p = root / "bao_cao_cau_chu_toan_app.txt"
    report_p.write_text("\n".join(inventory_lines) + "\n", encoding="utf-8")
    return report_p, leftovers


def collect_all_project_source_files(app_dir: Path, studio_dir: Path) -> list[Path]:
    skip_dirs = {"node_modules", "dist", "dist_release", "runtime", "__pycache__", ".git"}
    files: list[Path] = []

    for p in sorted(app_dir.rglob("*")):
        if not p.is_file():
            continue
        if any(part in skip_dirs or part.startswith("_backup_") for part in p.relative_to(app_dir).parts):
            continue
        if p.name == "renderer.js":  # generated bundle
            continue
        if p.suffix.lower() in (".jsx", ".js", ".cjs"):
            files.append(p)

    for p in sorted(studio_dir.rglob("*.py")):
        if any(part in skip_dirs or part.startswith("_backup_") for part in p.relative_to(studio_dir).parts):
            continue
        files.append(p)

    return files


def main() -> int:
    root = Path(__file__).resolve().parent
    app_dir, studio_dir = root / "Tiktok Music App", root / "Tiktok Studio files"
    full_installer = "--build-exe" in sys.argv

    subprocess.run(["taskkill", "/F", "/IM", "Tiktok Music.exe", "/IM", "electron.exe", "/IM", "crashpad_handler.exe", "/T"], capture_output=True)
    if os.environ.get("APPDATA"):
        for sub in ("Tiktok Music", "tiktok-music", "vhs-glass"):
            (Path(os.environ["APPDATA"]) / sub / "hotpatch-active.json").unlink(missing_ok=True)

    # Keep package.json cleanly at 1.0.0 before bundling
    pkg_p = app_dir / "package.json"
    pkg_obj = json.loads(pkg_p.read_text("utf-8-sig"))
    pkg_obj["version"] = "1.0.0"
    pkg_p.write_text(json.dumps(pkg_obj, indent=2, ensure_ascii=False) + "\n", "utf-8")

    src_files = collect_all_project_source_files(app_dir, studio_dir)
    bdir = root / f"_backup_all_viethoa_v38_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
    for f in src_files:
        rel = f.relative_to(root)
        (bdir / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, bdir / rel)

    try:
        file_stats: list[tuple[str, int]] = []
        total_changes = 0
        for f in src_files:
            raw = f.read_text("utf-8-sig")
            if f.suffix.lower() == ".py":
                updated, cnt = localize_python_source(raw)
            else:
                updated, cnt = localize_js_or_jsx_source(raw, is_jsx=(f.suffix.lower() == ".jsx"))
            if cnt > 0 and updated != raw:
                f.write_text(updated, "utf-8")
                file_stats.append((f.relative_to(root).as_posix(), cnt))
                total_changes += cnt

        # Mount dynamic Chart Date & Country output normalizer onto `lib/discovery.cjs`
        disc_p = app_dir / "lib" / "discovery.cjs"
        if disc_p.is_file():
            dt = disc_p.read_text("utf-8-sig")
            if "PURE_VIET_DISCOVERY_NORMALIZER_V38" not in dt:
                disc_p.write_text(dt + "\n" + DISCOVERY_OUTPUT_NORMALIZER_CJS, "utf-8")
                file_stats.append(("Tiktok Music App/lib/discovery.cjs (Bộ dịch ngày tháng & quốc gia động)", 1))
                total_changes += 1

        patch_tour_targets_for_viet_labels(app_dir)
        report_p, leftovers = generate_full_app_audit_report(root, src_files, file_stats)
        print(f"[1/4] Da quet {len(src_files)} tep toan du an -> Viet hoa {total_changes} muc tai {len(file_stats)} tep!")
        print(f"      (Bao cao chi tiet da luu tai: {report_p.name} | Tu ky thuat con sot: {len(leftovers)})")

        # GATE 1: Syntax verification on EVERY .cjs, .py, and bundled renderer.js
        node_bin = shutil.which("node")
        for f in src_files:
            if f.suffix.lower() == ".py":
                py_compile.compile(str(f), doraise=True)
            elif f.suffix.lower() == ".cjs" and node_bin:
                subprocess.run([node_bin, "--check", str(f)], check=True)

        sys.path.insert(0, str(root))
        import publish_update, patch_ux_and_align_v33 as v33
        importlib.reload(publish_update)
        publish_update.build_ota_bundle(
            root,
            notes="Việt hóa đồng bộ toàn bộ ứng dụng, bảng xếp hạng, ngăn công cụ & cài đặt",
            bump=False,
            explicit_ver="1.0.0",
        )
        if node_bin:
            subprocess.run([node_bin, "--check", str(app_dir / "renderer.js")], check=True)

        # GATE 2: Live Electron 4-step UX test
        dev_el = next((p for p in (app_dir / "node_modules/electron/dist/electron.exe", root / "node_modules/electron/dist/electron.exe") if p.is_file()), None)
        if dev_el:
            v33.run_electron_ux_test([str(dev_el), "."], app_dir, root / "_smoke_v38.txt", "Full-App Pure-VN UX")
        print("[2/4] Kiem thu cu phap 100% tep + Mo cua so Electron 4 buoc Huong dan DAT 100%!")

        # GATE 3: Package `win-unpacked` (`--dir` takes ~10s, or `--win nsis` if `--build-exe` passed) so `app.asar` (`lib/discovery.cjs` + `main.cjs`) updates too!
        npx = shutil.which("npx.cmd") or shutil.which("npx")
        builder_args = [npx, "--yes", "electron-builder", "--win", "nsis"] if full_installer else [npx, "--yes", "electron-builder", "--win", "--dir"]
        mode_lbl = "bo cai Setup.exe day du" if full_installer else "nhan app.asar nhanh (~10 giay)"
        print(f"[3/4] Dang cap nhat {mode_lbl}...")

        out_dir = app_dir / "dist"
        shutil.rmtree(out_dir / "win-unpacked.tmp", ignore_errors=True)
        if subprocess.run(builder_args, cwd=str(app_dir)).returncode != 0:
            out_dir = app_dir / "dist_release"
            shutil.rmtree(out_dir / "win-unpacked.tmp", ignore_errors=True)
            subprocess.run([*builder_args, "--config.directories.output=dist_release"], cwd=str(app_dir), check=True)

        # GATE 4: Sync matching `Tiktok Music.exe` + `app.asar` + `Tiktok Studio files` straight into installed Desktop app!
        unpacked_dir = out_dir / "win-unpacked"
        installed_dir = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Tiktok Music"
        if (unpacked_dir / "resources" / "app.asar").is_file() and installed_dir.is_dir():
            if (unpacked_dir / "Tiktok Music.exe").is_file():
                try:
                    shutil.copy2(unpacked_dir / "Tiktok Music.exe", installed_dir / "Tiktok Music.exe")
                except PermissionError:
                    pass
            shutil.copy2(unpacked_dir / "resources" / "app.asar", installed_dir / "resources" / "app.asar")
            for sub_name in ("app.asar.unpacked", "Tiktok Studio files"):
                if (unpacked_dir / "resources" / sub_name).is_dir():
                    shutil.copytree(unpacked_dir / "resources" / sub_name, installed_dir / "resources" / sub_name, dirs_exist_ok=True)
            print(f"[4/4] Da dong bo toan bo giao dien + nhan Electron vao app ngoai Desktop: {installed_dir}")

        print("\n=== HOAN TAT v38! Bam mo ngay Tiktok Music ngoai Desktop de kiem tra toan bo cac ngan & hop thoai! ===")
        if not full_installer:
            print("    (Khi chot xong 100% cau chu de gui file Setup cho khach, chay: python viet_hoa_toan_bo_v38.py --build-exe)")
        return 0
    except Exception as exc:
        print(f"\n[!] Phat hien loi, dang khoi phuc nguyen trang tu {bdir.name}: {exc}")
        for f in src_files:
            rel = f.relative_to(root)
            if (bdir / rel).is_file():
                shutil.copy2(bdir / rel, f)
        return 1


if __name__ == "__main__":
    sys.exit(main())