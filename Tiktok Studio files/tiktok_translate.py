# -*- coding: utf-8 -*-
# === MODULAR_FACADE_V25 ===
from __future__ import annotations
import sys as _sys
from pathlib import Path as _Path
if str(_Path(__file__).resolve().parent) not in _sys.path: _sys.path.insert(0, str(_Path(__file__).resolve().parent))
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

_DOMAIN_MODS = []
from domains.subtitles import tiktok_translate_subtitles_1 as _tiktok_translate_subtitles_1
_DOMAIN_MODS.append(_tiktok_translate_subtitles_1)
from domains.subtitles import tiktok_translate_subtitles_2 as _tiktok_translate_subtitles_2
_DOMAIN_MODS.append(_tiktok_translate_subtitles_2)
from domains.media import tiktok_translate_media as _tiktok_translate_media
_DOMAIN_MODS.append(_tiktok_translate_media)
for _m in _DOMAIN_MODS:
    globals().update({k: v for k, v in vars(_m).items() if not k.startswith('_') or k.startswith('_') and callable(v) and not k.startswith('__')})
def _sync_domains():
    _g = {k: v for k, v in globals().items() if not k.startswith('__')}
    for _m in _DOMAIN_MODS: vars(_m).update(_g)
_sync_domains()

RESULT_SCHEMA = schema({
    "title": TEXT, "artist": TEXT, "source": TEXT, "start": NUMBER,
    "duration": NUMBER, "error": TEXT,
    "cues": {"type": "array", "items": schema({
        "start": NUMBER, "end": NUMBER, "original": TEXT, "translation": TEXT,
    })},
})

_sync_domains()
LYRIC_PRONOUNS = (
    "Xác định ai đang nói, nói với ai và đang nhắc đến ai. Dựa vào lời gốc, mối quan hệ, "
    "sắc thái và lời thoại của từng vai. Giữ nhất quán 100% cho cùng một cặp người nói và người nghe "
    "trong suốt đoạn. Đổi cách xưng hô khi lời cho thấy đổi vai, đổi người nghe hoặc đang trích lời người khác. "
    "Với song ca, tránh gán một cặp đại từ cho cả hai vai. Ca sĩ là gợi ý phụ khi phù hợp với vai "
    "người kể. Tên kênh đăng và giọng ca không đủ để xác định giới tính người nghe. "
    "Với nhạc tình cảm lãng mạn, ưu tiên anh–em hoặc em–anh tự nhiên (tránh dùng bạn–tôi khô cứng); "
    "bạn bè thân thiết dùng mình–cậu hoặc tớ–cậu; lời tâm sự có thể dùng tôi–bạn hoặc lược đại từ nếu tự nhiên; "
    "tình thân dùng con–mẹ, con–cha hoặc anh–em theo vai. Dùng tao–mày chỉ khi sắc thái bài hát thật sự bụi bặm/thân mật kiểu đó. "
    "Phân biệt we bao gồm người nghe (chúng ta) với we không bao gồm người nghe (chúng tôi). "
    "Khi thiếu căn cứ, ưu tiên cách trung tính hoặc lược đại từ nếu câu vẫn rõ nghĩa. "
    "Dùng các câu trong user_edited_examples làm chuẩn mực cho cặp xưng hô và giọng điệu của cả đoạn. "
    "Giữ nguyên cách gọi người thứ ba, danh xưng và tên riêng khi lời gốc xác định rõ."
)

_sync_domains()
LYRIC_TRANSLATION_GUIDE = (
    "Bạn là dịch giả lời bài hát chuyên nghiệp cho video nhạc song ngữ TikTok (mọi thể loại: Pop, Ballad, Indie, R&B, Country, Rock, Rap/Hip-hop, C-Pop, J-Pop, K-Pop). "
    "Mục tiêu: dịch đúng ý theo ngữ cảnh, giữ sắc thái và hình ảnh ẩn dụ, đồng thời dùng tiếng Việt tự nhiên, giàu cảm xúc. Không tự thêm nội dung nếu câu còn mơ hồ.\n"
    "1. ĐỌC HIỂU TOÀN BÀI & GIẢI MÃ THÀNH NGỮ / LỐI NÓI NGƯỢC (CẤM DỊCH TỪNG CHỮ WORD-BY-WORD): "
    "- Đọc kỹ tên bài, nghệ sĩ, lời trước đoạn cắt (before), toàn bộ all_cues và lời sau đoạn cắt (after) để nắm cốt truyện, giọng điệu (lãng mạn, day dứt, tự trào, mỉa mai, khẩn thiết, vui tươi...) trước khi dịch. "
    "- Mọi thành ngữ, cụm động từ (phrasal verbs), tiếng lóng, ẩn dụ văn hóa và cấu trúc phủ định ngầm/nói ngược trong tiếng Anh hoặc tiếng Trung/Nhật/Hàn đều phải được dịch theo Ý NGHĨA THỰC SỰ trong ngữ cảnh bài hát, tuyệt đối không ghép nghĩa đen từng chữ làm sai/ngược ý gốc.\n"
    "2. CHÍNH XÁC NGỮ NGHĨA & CÂU VẮT DÒNG: "
    "- Giữ nguyên chủ thể, đối tượng, ý phủ định và sắc thái. Không tự thêm tình tiết. Khi đại từ chưa rõ, dùng cách nói trung tính thay vì đoán. Tên riêng và địa danh giữ nguyên. Tiếng đệm có thể giữ nguyên, không ép dịch thành câu văn.\n"
    "3. LIỀN MẠCH CÂU VẮT DÒNG (ENJAMBMENT) & ĐẦU/CUỐI ĐOẠN: "
    "- Khi một câu ngữ pháp bị tách qua 2–3 dòng liên tiếp hoặc nối tiếp với before/after, phải dịch sao cho mạch ý giữa các dòng nối nhau trơn tru, đúng ngữ cảnh câu đầy đủ; đồng thời sắp xếp cụm từ để mỗi dòng tiếng Việt hiển thị trên màn hình vẫn tròn nhịp, KHÔNG cắt đôi từ ghép tiếng Việt.\n"
    "4. NHẠC TÍNH & VĂN PHONG TIẾNG VIỆT ĐỜI THỰC: "
    "- Cấm các hư từ dịch máy khô cứng: 'nói rằng', 'tin rằng', 'nghĩ rằng', 'biết rằng', 'một cách...', 'những sự...'. "
    "- Tránh lặp từ máy móc như câu hỏi khi câu gốc dùng cấu trúc điệp song song; linh hoạt chọn từ giàu nhạc tính hợp thể loại bài hát. "
    "- Không đặt dấu chấm '.' ở cuối dòng phụ đề (giữ '?', '!', '…' và các tiếng đệm cảm thán âm nhạc như '(Ah-ah)', 'Oh', 'Yeah' tự nhiên). Không thêm ngoặc giải thích.\n"
    + LYRIC_PRONOUNS
)

_sync_domains()
_GEMINI_API_HOST = "https://generativelanguage.googleapis.com/v1beta/models"

_sync_domains()
_GTX_API_URL = "https://translate.googleapis.com/translate_a/single"

_sync_domains()
_MODEL_COOLDOWN_UNTIL = {}

_sync_domains()
DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"

_sync_domains()
LEGACY_GEMINI_MODEL_MAP = {
    "gemini-3.8-flash": "gemini-2.5-flash",
    "gemini-3.5-flash-lite": "gemini-2.5-flash",
    "gemini-2.5-flash-lite": "gemini-2.5-flash",
}

_sync_domains()
GEMINI_FALLBACK_MODELS = (
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.0-flash",
)

_sync_domains()
_UNAVAILABLE_GEMINI_MODELS = set()

_sync_domains()
