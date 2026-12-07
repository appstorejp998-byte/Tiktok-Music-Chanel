from ctypes import create_unicode_buffer, windll
from difflib import SequenceMatcher
import json
import re
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


def schema(fields):
    return {"type": "object", "properties": fields, "required": list(fields),
            "additionalProperties": False}


TEXT = {"type": "string"}


NUMBER = {"type": "number"}


def lookup(url, query):
    request = Request(url + "?" + urlencode(query),
                      headers={"User-Agent": "Tiktok Studio lyrics lookup"})
    try:
        with urlopen(request, timeout=8) as response:
            return json.load(response)
    except (URLError, TimeoutError, ValueError):
        return None


def normalized(text):
    text = unicodedata.normalize("NFKD", text.casefold().replace("đ", "d"))
    return " ".join(re.sub(r"[^\w]+", " ", "".join(
        char for char in text if not unicodedata.combining(char)
    )).split())


def title_matches(candidate, requested):
    return normalized(candidate) == normalized(requested) or (
        "(" not in requested
        and normalized(candidate.split("(")[0]) == normalized(requested)
    )


def similarity(candidate, requested):
    """Return a forgiving 0..1 score for titles and artist names."""
    left, right = normalized(candidate), normalized(requested)
    if not left or not right:
        return 0.0
    if left == right:
        return 1.0
    if left in right or right in left:
        return 0.92
    return SequenceMatcher(None, left, right).ratio()


def stamp(seconds):
    hours, rest = divmod(round(seconds * 1000), 3_600_000)
    minutes, rest = divmod(rest, 60_000)
    seconds, milliseconds = divmod(rest, 1000)
    return f"{hours:02}:{minutes:02}:{seconds:02},{milliseconds:03}"


_REUP_TAG_RE = re.compile(
    r"\s*(?:[\[(][^\])]*(?:lyrics?|vietsub|viet\s*sub|sub|pinyin|karaoke|engsub|kanji|romaji|audio|official|mv|music\s*video|visualizer|hd|4k|hq|remastered|slowed|sped\s*up|tiktok)[^\])]*[\])]"
    r"|(?:\s+[|–—-]\s+)(?:official\s+)?(?:lyrics?(?:\s*(?:&|\+|and)\s*vietsub)?|vietsub(?:\s*(?:&|\+|and)\s*lyrics?)?|audio|visualizer|music\s*video|mv|video|hd|4k))\s*$",
    re.I,
)


def _strip_noise_tags(text):
    cleaned = str(text or "").strip()
    while True:
        nxt = _REUP_TAG_RE.sub("", cleaned).strip(" -–—|")
        if nxt == cleaned or not nxt:
            break
        cleaned = nxt
    return cleaned


def simplified_lyrics(text):
    if not re.search(r"[\u3400-\u9fff]", text):
        return text
    map_string = windll.kernel32.LCMapStringW
    chinese_prc = 0x0804
    simplified_chinese = 0x02000000
    size = map_string(chinese_prc, simplified_chinese, text, -1, None, 0)
    if size:
        buffer = create_unicode_buffer(size)
        if map_string(chinese_prc, simplified_chinese, text, -1, buffer, size):
            return buffer.value
    return text


def _fast_lookup(url, query, timeout=4.5):
    request = Request(url + "?" + urlencode(query),
                      headers={"User-Agent": "Tiktok Studio lyrics lookup"})
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except (URLError, TimeoutError, ValueError, OSError):
        return None
