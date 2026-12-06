from pathlib import Path

ROOT = Path(__file__).resolve().parent


def safe_rename(src: Path, dst: Path):
    if src.exists() and not dst.exists():
        src.rename(dst)
        print(f"  [doi ten] {src.relative_to(ROOT)} -> {dst.relative_to(ROOT)}")
    elif dst.exists():
        print(f"  [bo qua] {dst.relative_to(ROOT)} da ton tai")


def replace_all(path: Path, pairs):
    if not path.is_file():
        return
    text = path.read_text(encoding="utf-8")
    updated = text
    for old, new in pairs:
        updated = updated.replace(old, new)
    if updated != text:
        path.write_text(updated, encoding="utf-8")
        print(f"  [cap nhat] {path.relative_to(ROOT)}")


def main():
    print("[1/3] Dang doi ten thu muc va file...")
    safe_rename(ROOT / "VHS Glass App", ROOT / "Tiktok Music App")
    safe_rename(ROOT / "VHS Studio files", ROOT / "Tiktok Studio files")
    safe_rename(ROOT / "Video VHS", ROOT / "Video Tiktok")
    safe_rename(ROOT / "Chay QA VHS Windows.bat", ROOT / "Chay QA Tiktok Windows.bat")
    safe_rename(ROOT / "Huong dan VHS Studio.md", ROOT / "Huong dan Tiktok Studio.md")

    APP = ROOT / "Tiktok Music App"
    ENGINE = ROOT / "Tiktok Studio files"
    safe_rename(APP / "VhsPoster.png", APP / "TiktokPoster.png")
    safe_rename(ENGINE / "render_vhs.py", ENGINE / "render_tiktok.py")
    safe_rename(ENGINE / "vhs_ai.py", ENGINE / "tiktok_ai.py")

    print("[2/3] Dang cap nhat tham chieu trong code...")
    replace_all(ROOT / "Mo Tiktok Music.bat", [
        ("VHS Glass App", "Tiktok Music App"),
    ])
    replace_all(ROOT / ".gitignore", [
        ("Video VHS/", "Video Tiktok/"),
        ("VHS Glass App/renderer.js", "Tiktok Music App/renderer.js"),
    ])
    replace_all(ROOT / "QA-Windows.ps1", [
        ("VHS Glass App", "Tiktok Music App"),
        ("VHS Studio files", "Tiktok Studio files"),
        ("Video VHS", "Video Tiktok"),
        ("VHS Windows QA", "Tiktok Windows QA"),
        ("vhs_ai.py", "tiktok_ai.py"),
        ("render_vhs.py", "render_tiktok.py"),
        ("vhs_ast_check.py", "tiktok_ast_check.py"),
    ])
    replace_all(APP / "package.json", [
        ('"name": "vhs-glass"', '"name": "tiktok-music"'),
    ])
    replace_all(APP / "preload.cjs", [
        ("exposeInMainWorld('vhs',", "exposeInMainWorld('tiktok',"),
    ])
    replace_all(APP / "main.cjs", [
        ("const engine = path.join(project, 'VHS Studio files');", "const engine = path.join(project, 'Tiktok Studio files');"),
        ("const output = path.join(project, 'Video VHS');", "const output = path.join(project, 'Video Tiktok');"),
        ("from render_vhs import backdrop", "from render_tiktok import backdrop"),
        ("from vhs_ai import ffmpeg, probe_audio", "from tiktok_ai import ffmpeg, probe_audio"),
        ("path.join(engine, 'vhs_ai.py')", "path.join(engine, 'tiktok_ai.py')"),
        ("'vhs-glass-queue-'", "'tiktok-music-queue-'"),
        ("'vhs-glass-'", "'tiktok-music-'"),
        ("/^vhs-glass(?:-queue)?-/i", "/^(?:vhs-glass|tiktok-music)(?:-queue)?-/i"),
    ])
    replace_all(APP / "renderer.jsx", [
        ("const api = window.vhs;", "const api = window.tiktok;"),
        ("'vhs_glass_defaults_v1'", "'tiktok_music_defaults_v1'"),
        ("'vhs_recent_queries'", "'tiktok_recent_queries'"),
        ("VhsPoster.png", "TiktokPoster.png"),
        ("(?: - (?:VHS|Tiktok Music))?", "(?: - (?:VHS|Tiktok Music|Tiktok))?"),
    ])
    replace_all(ENGINE / "render_tiktok.py", [
        ('os.environ.get("VHS_FFMPEG", "")', 'os.environ.get("TIKTOK_FFMPEG", "") or os.environ.get("VHS_FFMPEG", "")'),
        ("the VHS clip", "the Tiktok clip"),
        ("the VHS template", "the Tiktok template"),
    ])
    replace_all(ENGINE / "tiktok_ai.py", [
        ("from render_vhs import", "from render_tiktok import"),
        ('ROOT.parent / "Video VHS"', 'ROOT.parent / "Video Tiktok"'),
        ('f"{name} - VHS.mp4"', 'f"{name} - Tiktok.mp4"'),
        ('or "VHS"', 'or "Tiktok"'),
        ("video TikTok VHS song ngữ", "video TikTok song ngữ"),
        ("VHS Studio lyrics lookup", "Tiktok Studio lyrics lookup"),
        ("trong VHS Studio.", "trong Tiktok Studio."),
        ('"VHS Studio"', '"Tiktok Studio"'),
    ])
    replace_all(ROOT / "Huong dan Tiktok Studio.md", [
        ("VHS Studio files", "Tiktok Studio files"),
        ("VHS Glass App", "Tiktok Music App"),
        ("Video VHS", "Video Tiktok"),
        ("VHS Studio", "Tiktok Studio"),
    ])
    replace_all(ROOT / "Huong dan QA Windows.md", [
        ("VHS Glass App", "Tiktok Music App"),
        ("VHS Studio files", "Tiktok Studio files"),
        ("Video VHS", "Video Tiktok"),
        ("Chay QA VHS Windows.bat", "Chay QA Tiktok Windows.bat"),
        ("VHS Windows QA", "Tiktok Windows QA"),
    ])

    print("[3/3] Xong! Hay mo 'Mo Tiktok Music.bat' de tu dong build lai renderer.js va chay app.")


if __name__ == "__main__":
    main()