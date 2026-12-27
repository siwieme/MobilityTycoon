#!/usr/bin/env python3
"""Fetch side-view train drawings from MLGTraffic (http://www.mlgtraffic.net/).

Drawings by MLGTraffic, licensed CC BY-NC-SA: the game must stay non-commercial,
credit MLGTraffic, and the drawings stay under the same licence.

Only the drawings named in vehicles.py (`mlg`) are downloaded, each
once, and cached in tools/.cache/mlg/. The site's HTTPS is broken, so plain HTTP is used.
Each drawing has `<path>_L.gif` (cab/nose on the left) and usually `<path>_R.gif`;
symmetric middle cars often only have `_L`.
"""
import shutil
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from geo import CACHE, UA  # noqa: E402

BASE = "http://www.mlgtraffic.net/images/"
MLG = CACHE / "mlg"


def _get(url: str, dest: Path) -> bool:
    """Download url to dest if it is a GIF. Caches misses as an empty .miss file."""
    if dest.exists():
        return True
    miss = dest.with_suffix(".miss")
    if miss.exists():
        return False
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read()
            ok = r.status == 200 and body[:4] == b"GIF8"
    except urllib.error.HTTPError:
        ok = False
    except urllib.error.URLError as e:
        raise RuntimeError(f"MLGTraffic unreachable: {e}") from e
    time.sleep(0.3)
    if not ok:
        miss.write_text("")
        return False
    dest.write_bytes(body)
    return True


def slug_of(path: str) -> str:
    return "mlg_" + path.rsplit("/", 1)[-1]


def fetch(paths, out_dir: Path) -> dict:
    """Fetch drawings for the given MLGTraffic paths into out_dir as <slug>_{left,right}.gif.
    Returns {path: slug} for drawings that exist (at least one side)."""
    MLG.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)
    found = {}
    for p in sorted(set(paths)):
        name = p.rsplit("/", 1)[-1]
        sides = {}
        for side, suf in (("left", "_L"), ("right", "_R")):
            c = MLG / f"{name}{suf}.gif"
            if _get(BASE + p + suf + ".gif", c):
                sides[side] = c
        if not sides:
            c = MLG / f"{name}.gif"
            if _get(BASE + p + ".gif", c):
                sides["left"] = c
        if not sides:
            print(f"warn: MLGTraffic drawing not found: {p}")
            continue
        for side, c in sides.items():
            shutil.copy2(c, out_dir / f"{slug_of(p)}_{side}.gif")
        found[p] = slug_of(p)
    return found

