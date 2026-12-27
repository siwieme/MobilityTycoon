#!/usr/bin/env python3
"""Find photo candidates on Wikimedia Commons for every vehicle in vehicles.py.

Writes tools/.cache/photos/cand.json and small previews; the chosen file per vehicle is then
recorded by hand in tools/photo_picks.json (every photo is looked at before it is used).
Only free licences are kept. Resumable; Commons is asked slowly, one request at a time.
"""
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import vehicles  # noqa: E402
from geo import CACHE, UA  # noqa: E402

DIR = CACHE / "photos"
API = "https://commons.wikimedia.org/w/api.php?"
FREE = re.compile(r"^(cc0|cc[ -]by([ -]sa)?([ -]\d\.\d)?.*|public domain|pd.*|attribution|fal|gfdl.*)$", re.I)


def get(url, binary=False):
    for i in range(12):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=40) as r:
                b = r.read()
            if binary:
                return b
            d = json.loads(b)
            if "error" not in d:
                return d
        except Exception as e:  # noqa: BLE001
            print("   retry", str(e)[:80], flush=True)
        time.sleep(min(30, 3 + 3 * i))
    return None


def search(q, n=6):
    d = get(API + urllib.parse.urlencode({
        "action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrlimit": 14, "gsrsearch": q + " filetype:bitmap",
        "prop": "imageinfo", "iiprop": "url|extmetadata|size", "iiurlwidth": 480, "iiextmetadatafilter": "LicenseShortName|Artist|LicenseUrl"}))
    out = []
    for p in sorted((d or {}).get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 99)):
        i = p["imageinfo"][0]
        m = i["extmetadata"]
        lic = m.get("LicenseShortName", {}).get("value", "")
        ratio = i["width"] / max(1, i["height"])
        if not FREE.match(lic) or i["width"] < 1000 or not 1.2 <= ratio <= 2.6:
            continue
        artist = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", m.get("Artist", {}).get("value", ""))).strip()[:80]
        out.append({"title": p["title"], "thumb": i["thumburl"], "page": i["descriptionurl"], "lic": lic,
                    "licUrl": m.get("LicenseUrl", {}).get("value", ""), "by": artist or "Unknown"})
    return out[:n]


def main():
    DIR.mkdir(parents=True, exist_ok=True)
    f = DIR / "cand.json"
    cand = json.loads(f.read_text()) if f.exists() else {}
    only = set(sys.argv[1:])
    for v in vehicles.ALL:
        if (only and v["id"] not in only) or (not only and cand.get(v["id"])):
            continue
        c = search(v["q"])
        for k, x in enumerate(c):
            b = get(x["thumb"], True)
            if b:
                (DIR / f"{v['id']}_{k}.jpg").write_bytes(b)
            time.sleep(0.5)
        cand[v["id"]] = c
        f.write_text(json.dumps(cand, ensure_ascii=False, indent=1))
        print(v["id"], len(c), flush=True)
        time.sleep(1.5)


if __name__ == "__main__":
    main()
