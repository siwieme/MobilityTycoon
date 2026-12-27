#!/usr/bin/env python3
"""Vehicle data and images for the game.

  public/data/vehicles.json   catalogue from vehicles.py
  public/data/sprites.json    size of every train drawing (MLGTraffic)
  public/data/credits.json    author and licence of every photo
  public/img/trains/*.gif     drawings, unchanged
  public/img/photos/<id>.jpg  photos picked in photo_picks.json, resized and cropped to 16:9

photo_picks.json maps a vehicle id to the number of the candidate found by photo_search.py.
"""
import io
import json
import re
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mlg_fetch  # noqa: E402
import photo_search  # noqa: E402
import vehicles  # noqa: E402
from geo import CACHE, ROOT  # noqa: E402

OUT = ROOT / "public"
FULL = CACHE / "photos" / "full"


def photo(vid, c, y=0.5):
    """Download once in 1280 px and write a 960×540 crop; y moves the crop up (0) or down (1)."""
    FULL.mkdir(parents=True, exist_ok=True)
    src = FULL / f"{vid}.jpg"
    mark = FULL / f"{vid}.txt"
    if not src.exists() or not mark.exists() or mark.read_text() != c["title"]:
        b = photo_search.get(re.sub(r"/\d+px-", "/1280px-", c["thumb"].split("?")[0]), True)
        if not b:
            print("photo failed:", vid)
            return False
        src.write_bytes(b)
        mark.write_text(c["title"])
    im = Image.open(io.BytesIO(src.read_bytes())).convert("RGB")
    w, h = im.size
    want = w * 9 / 16
    if h > want:
        top = (h - want) * y
        im = im.crop((0, round(top), w, round(top + want)))
    else:
        cw = h * 16 / 9
        im = im.crop((round((w - cw) / 2), 0, round((w + cw) / 2), h))
    dest = OUT / "img" / "photos" / f"{vid}.jpg"
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.resize((960, 540), Image.LANCZOS).save(dest, quality=80, optimize=True, progressive=True)
    return True


def main():
    trains = OUT / "img" / "trains"
    found = mlg_fetch.fetch([p for v in vehicles.ALL for p in v["mlg"]], trains)
    sprites = {}
    for slug in sorted(set(found.values())):
        sides = [s for s in ("left", "right") if (trains / f"{slug}_{s}.gif").exists()]
        w, h = Image.open(trains / f"{slug}_{sides[0]}.gif").size
        sprites[slug] = {"w": w, "h": h, "sides": sides}
    cand = json.loads((CACHE / "photos" / "cand.json").read_text())
    f = Path(__file__).with_name("photo_picks.json")
    picks = json.loads(f.read_text()) if f.exists() else {}
    out, credits = [], []
    for v in vehicles.ALL:
        r = {k: x for k, x in v.items() if k not in ("q", "mlg")}
        if v["mlg"] and all(p in found for p in v["mlg"]):
            r["imgs"] = [found[p] for p in v["mlg"]]
        p = picks.get(v["id"])
        if p is not None:
            k, y = p if isinstance(p, list) else (p, 0.5)
            c = cand[v["id"]][k]
            if photo(v["id"], c, y):
                r["photo"] = True
                credits.append({"id": v["id"], "name": v["name"], "by": c["by"], "lic": c["lic"], "licUrl": c["licUrl"], "page": c["page"]})
        out.append(r)
    data = OUT / "data"
    data.mkdir(parents=True, exist_ok=True)
    for name, x in (("vehicles", out), ("sprites", sprites), ("credits", credits)):
        (data / f"{name}.json").write_text(json.dumps(x, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(out)} vehicles, {sum('imgs' in v for v in out)} with drawings, {len(credits)} with photos")


if __name__ == "__main__":
    main()
