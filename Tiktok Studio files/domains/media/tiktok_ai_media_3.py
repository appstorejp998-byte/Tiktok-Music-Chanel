from __future__ import annotations
import argparse
from array import array
from base64 import b64encode
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from ctypes import create_unicode_buffer, windll
from difflib import SequenceMatcher
from http.client import HTTPException
from io import BytesIO
import json
import math
import os
import ipaddress
import socket
from pathlib import Path
import re
import shutil
import subprocess
import sys
from time import monotonic
import unicodedata
import wave
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from PIL import Image, ImageDraw
from render_tiktok import FFMPEG, ROOT, backdrop, render, write_text
from tiktok_media import (
    clean_recording_title,
    deezer_metadata_hint,
    download_soundcloud_recording as _download_soundcloud_recording,
    download_youtube_recording as _download_youtube_recording,
    fast_youtube_innertube_search,
    fast_ytdlp_search,
    ipv4_urlopen,
    recording_matches,
    spotify_oembed_track,
)
from tiktok_common import (NUMBER, TEXT, _REUP_TAG_RE, _fast_lookup, _strip_noise_tags, lookup, normalized, schema, similarity, simplified_lyrics, stamp, title_matches)
from tiktok_search import (SOUNDCLOUD_FORMAT, _QUERY_NOISE_WORDS, _catalog_canonical_hints, _extract_youtube_title_artist, _spotify_access_token, fetch_lrclib_lines, fetch_plain_lrclib_lyrics, fetch_youtube_description_lyrics, find_tracks, localized_track, music_search, parse_song_query, released_audio_query, relevant_music_tracks, run_youtube, search_results, search_variant, soundcloud_recording_url, soundcloud_results, spotify_link_candidates, spotify_recording_matches, spotify_soundcloud_candidates, spotify_tracks, spotify_youtube_candidates, tracks_from_romanized_query, youtube_recording_id, youtube_results, youtube_song_credit, youtube_track)
from tiktok_translate import (DEFAULT_GEMINI_MODEL, GEMINI_FALLBACK_MODELS, LEGACY_GEMINI_MODEL_MAP, LYRIC_PRONOUNS, LYRIC_TRANSLATION_GUIDE, RESULT_SCHEMA, _GEMINI_API_HOST, _GTX_API_URL, _MODEL_COOLDOWN_UNTIL, _UNAVAILABLE_GEMINI_MODELS, _call_gemini_http_bounded, _extract_gemini_parsed_json, _extract_keyed_batch, _gemini_translate_batch, _gtx_translate_single_py, _is_pure_vocal_or_symbol, _prepare_gemini_body, clean_vietnamese_lyric, codex_data, gemini_json, gemini_translations, lyric_translation_context, nearby_lyrics, prompt, swap_segment_pronouns, translate_cues, translation_payload, valid_pronoun_swap)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, help="Render structured song data already prepared by Codex.")
    parser.add_argument("--gui", action="store_true", help="Read song name from stdin and emit JSON events.")
    parser.add_argument("--search-only", action="store_true", help="Search tracks and emit JSON results.")
    parser.add_argument("--youtube-search", action="store_true")
    parser.add_argument("--music-search", action="store_true")
    parser.add_argument("--stdin", action="store_true", help="Read search input from stdin.")
    parser.add_argument("--preview-segment", action="store_true")
    parser.add_argument("--preview-audio", action="store_true")
    parser.add_argument("--resolve-recording", action="store_true")
    parser.add_argument("--preview-export", action="store_true")
    parser.add_argument("--preview-translate", action="store_true")
    parser.add_argument("--probe-audio", action="store_true")
    parser.add_argument("--export-cover", action="store_true")
    parser.add_argument("--stream-url", action="store_true")
    parser.add_argument("--align-captions", action="store_true")
    parser.add_argument("--preview-captions", choices=("auto", "timed", "youtube", "lrclib", "whisper", "audio", "video"))
    parser.add_argument("--audio", type=Path, help="Full recording, before trimming.")
    args = parser.parse_args()
    if args.preview_captions:
        request = json.load(sys.stdin)
        if args.preview_captions == "timed":
            try:
                captions = load_auto_captions(request, timed_only=True)
            except NoCaptionsError:
                captions = None
        elif args.preview_captions == "auto":
            captions = load_auto_captions(request)
        else:
            captions = load_caption_segment(request, args.preview_captions)
        print(json.dumps(captions))
        return
    actions = {
        "preview_segment": preview_segment, "preview_audio": preview_audio,
        "resolve_recording": resolve_recording,
        "preview_export": export_segment, "preview_translate": translate_segment,
        "probe_audio": probe_audio, "export_cover": export_cover, "stream_url": stream_url_action, "align_captions": align_captions_action,
    }
    for flag, action in actions.items():
        if not getattr(args, flag):
            continue
        request = json.load(sys.stdin)
        print(json.dumps(action(request)))
        return
    if args.youtube_search:
        print(json.dumps(search_results(sys.stdin.read().strip(), youtube_only=True), ensure_ascii=False))
        return
    if args.music_search:
        raw = sys.stdin.read().strip()
        request = json.loads(raw) if raw.startswith("{") else {"query": raw}
        query = request.get("query")
        def progress(rows):
            print("SEARCH_PROGRESS " + json.dumps(rows), flush=True)
        print(json.dumps(music_search(query, on_progress=progress if request.get("progressive") else None)))
        return
    if args.search_only:
        query = sys.stdin.read().strip()
        print(json.dumps(search_results(query), ensure_ascii=False))
        return
    with TemporaryDirectory() as temp:
        folder = Path(temp)
        track = None
        if args.data:
            data = json.loads(args.data.read_text(encoding="utf-8"))
        else:
            song = (sys.stdin.readline() if args.gui else input("Nhập tên bài hát (thêm nghệ sĩ nếu biết): ")).strip()
            if not song:
                raise ValueError("Bạn chưa nhập tên bài hát.")
            if args.gui:
                print(json.dumps({"stage": "search"}), flush=True)
            tracks = find_tracks(song)
            if len(tracks) > 1:
                choices = "\n".join(f"{t['trackName']} - {t['artistName']}" for t in tracks)
                if args.gui:
                    print(json.dumps({"choices": choices}), flush=True)
                    return
                raise ValueError("Có nhiều bài trùng tên. Chọn một bản:\n" + choices)
            track = tracks[0] if tracks else None
            if track:
                song = f"{track['trackName']} - {track['artistName']}"
            data = codex_data(song, folder, track)
            if track and not data["error"]:
                if (normalized(data["artist"]) != normalized(track["artistName"])
                        or not (title_matches(data["title"], track["trackName"])
                                or title_matches(track["trackName"], data["title"]))):
                    raise ValueError(f"Kết quả trả về khác bài đã chọn: {song}. Hãy bấm Tạo video để thử lại.")
                data.update(title=track["trackName"], artist=track["artistName"],
                            source=f"https://lrclib.net/api/get/{track['id']}")
            if args.gui and not data["error"]:
                print(json.dumps({"preview": json.dumps({
                    "title": data["title"], "artist": data["artist"],
                    "start": data["start"], "duration": data["duration"],
                    "cues": data["cues"]}, ensure_ascii=False)}), flush=True)
                if sys.stdin.readline().strip().lower() != "yes":
                    return
        if args.gui and not data["error"]:
            print(json.dumps({"stage": "render"}), flush=True)
        audio_url = os.environ.get("VHS_AUDIO_URL", "")
        output, notes, with_audio, audio_error = create_video(
            data, folder, args.audio, audio_url, args.gui, auto_audio=not args.data, track=track,
        )
        if args.gui:
            print(json.dumps({"video": str(output), "notes": str(notes),
                              "with_audio": str(with_audio) if with_audio else None,
                              "audio_error": audio_error}), flush=True)
        else:
            print(f"Video: {output}\nMốc ghép nhạc: {notes}")
            if with_audio:
                print(f"Video có nhạc: {with_audio}")
            if audio_error:
                print(audio_error, file=sys.stderr)
