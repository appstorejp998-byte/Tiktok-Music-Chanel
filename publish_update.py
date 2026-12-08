# -*- coding: utf-8 -*-
"""Fast Incremental SHA-256 Cached OTA Publisher v25 (~0.2s per update, supports nested domain folders!)"""
import argparse, base64, gzip, hashlib, json, os, py_compile, shutil, subprocess, sys
from datetime import datetime
from pathlib import Path

def bump_ver(v: str) -> str:
    p = [int(x) if x.isdigit() else 0 for x in str(v or "1.0.0").split(".")]; p = (p + [0, 0, 0])[:3]; p[2] += 1
    return f"{p[0]}.{p[1]}.{p[2]}"

def write_fsync(p: Path, b: bytes) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open("wb") as f:
        f.write(b); f.flush()
        try: os.fsync(f.fileno())
        except OSError: pass

def build_ota_bundle(root: Path, notes: str = "", bump: bool = True, explicit_ver: str = "", check_cloud: bool = False):
    app_dir, studio_dir = root / "Tiktok Music App", root / "Tiktok Studio files"
    pkg_p = app_dir / "package.json"; pkg = json.loads(pkg_p.read_text("utf-8-sig"))
    cur = pkg.get("version") or "1.0.0"
    ver = explicit_ver.strip() if explicit_ver else (bump_ver(cur) if bump else cur)
    if ver != cur: pkg["version"] = ver; pkg_p.write_text(json.dumps(pkg, indent=2, ensure_ascii=False) + "\n", "utf-8")

    esb = next((p for p in (app_dir / "node_modules/.bin/esbuild.cmd", root / "node_modules/.bin/esbuild.cmd", app_dir / "node_modules/@esbuild/win32-x64/esbuild.exe") if p.is_file()), None)
    if esb: subprocess.run([str(esb), str(app_dir / "renderer.jsx"), "--bundle", "--minify", "--legal-comments=eof", f"--outfile={app_dir / 'renderer.js'}"], cwd=str(app_dir), check=True)

    cache_p = root / ".ota_gzip_cache.json"
    gz_cache = json.loads(cache_p.read_text("utf-8")) if cache_p.is_file() else {}
    new_cache, files_map, reused = {}, {}, 0

    def add(src: Path, key: str):
        nonlocal reused
        if not src.is_file(): return
        raw = src.read_bytes(); sha = hashlib.sha256(raw).hexdigest()
        if gz_cache.get(key, {}).get("sha256") == sha:
            b64 = gz_cache[key]["gzBase64"]; reused += 1
        else:
            py_compile.compile(str(src), doraise=True) if src.suffix == ".py" else None
            b64 = base64.b64encode(gzip.compress(raw, compresslevel=6)).decode("ascii")
        entry = {"sha256": sha, "size": len(raw), "gzBase64": b64}
        files_map[key] = new_cache[key] = entry

    for n in ("package.json", "index.html", "style.css", "main.cjs", "preload.cjs", "renderer.js", "update-config.json", "icon.ico", "icon.png"): add(app_dir / n, f"app/{n}")
    for sub in ("lib", "styles", "assets"):
        if (app_dir / sub).is_dir():
            for f in sorted((app_dir / sub).rglob("*")):
                if f.is_file() and f.suffix.lower() in (".cjs", ".js", ".css", ".mp3", ".wav"): add(f, "app/" + f.relative_to(app_dir).as_posix())
    for f in sorted(studio_dir.rglob("*.py")): add(f, f"studio/{f.name}")
    if (studio_dir / "domains").is_dir():
        for f in sorted((studio_dir / "domains").rglob("*.py")): add(f, "studio/" + f.relative_to(studio_dir).as_posix())

    cache_p.write_text(json.dumps(new_cache), "utf-8")
    raw_out = json.dumps({"magic": "TIKTOK_MUSIC_OTA_V1", "version": ver, "notes": notes or f"Bản cập nhật v{ver}", "publishedAt": datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "files": files_map}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    write_fsync(root / "Updates" / "tiktok-music-ota.json", raw_out)
    for dr in (Path(r"H:\My Drive"), Path(r"G:\My Drive"), Path.home() / "Google Drive" / "My Drive"):
        if dr.is_dir(): write_fsync(dr / "Tiktok Music - Cap nhat" / "tiktok-music-ota.json", raw_out); break
    print(f"  [OK] OTA v{ver} ({len(raw_out)//1024} KB | tai su dung cache {reused}/{len(files_map)} tep)")
    return ver, raw_out

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("notes", nargs="*"); ap.add_argument("--keep-version", action="store_true"); ap.add_argument("--version", default="")
    a = ap.parse_args(); build_ota_bundle(Path(__file__).resolve().parent, " ".join(a.notes).strip(), not a.keep_version, a.version)
