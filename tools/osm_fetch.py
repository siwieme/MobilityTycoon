#!/usr/bin/env python3
"""Fetch OpenStreetMap railway data for the ten launch countries from Overpass.

Results are cached per tile in tools/.cache/osm/, so re-runs only fetch what is missing.
Only two Overpass servers are used: overpass-api.de and overpass.private.coffee.

Usage: python3 tools/osm_fetch.py
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from geo import CACHE, COUNTRIES, UA, Borders  # noqa: E402

OSM = CACHE / "osm"
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
BOX = (-11.0, 36.0, 17.0, 60.0)  # w, s, e, n; aligned with the first 2-degree grid
# station/place points: the first box, then the areas added around it
POINT_BOXES = {"all": (-5.0, 42.0, 15.2, 55.2), "west": (-11.0, 36.0, -5.0, 60.0), "south": (-5.0, 35.9, 15.2, 42.0),
               "north": (-5.0, 55.2, 3.0, 60.0), "east": (15.2, 45.5, 17.5, 49.5)}
STEP = 2.0
MIN_STEP = 0.5

TRACKS = """[out:json][timeout:240];
way["railway"="rail"][!"service"]["usage"!~"industrial|military|tourism|test|scientific"]
   ["railway:traffic_mode"!="freight"]["gauge"!~"^(1000|600|750|760|785|900)$"]({s},{w},{n},{e});
out body qt;>;out skel qt;"""

STATIONS = """[out:json][timeout:900];node["railway"~"^(station|halt)$"]({s},{w},{n},{e});out qt;"""
PLACES = """[out:json][timeout:900];node["place"~"^(city|town)$"]["population"]({s},{w},{n},{e});out qt;"""

KEEP_WAY_TAGS = ("usage", "voltage", "frequency", "electrified", "maxspeed", "tracks", "ref", "highspeed", "name", "gauge")
KEEP_NODE_TAGS = ("name", "uic_ref", "railway", "railway:station_category", "public_transport", "station",
                  "place", "population", "train", "name:fr", "name:nl", "name:de", "railway:ref", "ref:crs", "operator")


def query(q: str, server: int = 0) -> dict:
    last = None
    for attempt in range(6):
        url = SERVERS[(server + attempt) % len(SERVERS)]
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=300) as r:
                body = r.read()
            d = json.loads(body)
            if d.get("remark") and "error" in d["remark"].lower():
                raise RuntimeError(d["remark"][:200])
            return d
        except Exception as e:  # noqa: BLE001
            last = e
            wait = 10 * (attempt + 1)
            print(f"    ! {url.split('/')[2]}: {str(e)[:120]} — retry in {wait}s", flush=True)
            time.sleep(wait)
    raise RuntimeError(f"Overpass failed: {last}")


def fetch_tracks(w, s, e, n, server=0):
    d = query(TRACKS.format(w=w, s=s, e=e, n=n), server)
    ways, nodes = [], {}
    for el in d["elements"]:
        if el["type"] == "way":
            tags = {k: v for k, v in el.get("tags", {}).items() if k in KEEP_WAY_TAGS}
            ways.append([el["id"], tags, el["nodes"]])
        elif el["type"] == "node":
            nodes[el["id"]] = [round(el["lon"], 6), round(el["lat"], 6)]
    return {"ways": ways, "nodes": nodes}


def fetch_points(q, w, s, e, n):
    d = query(q.format(w=w, s=s, e=e, n=n))
    out = []
    for el in d["elements"]:
        tags = {k: v for k, v in el.get("tags", {}).items() if k in KEEP_NODE_TAGS}
        out.append([el["id"], round(el["lon"], 6), round(el["lat"], 6), tags])
    return out


def tile(kind, w, s, e, n, borders, step, server=0):
    # the first grid cut its last column (15 E) and row (54 N) short: those tiles are fetched again in full
    full = "_full" if w >= 15 or s >= 54 else ""
    name = f"{kind}_{w:+.2f}_{s:+.2f}_{step:.2f}{full}.json"
    p = OSM / name
    if p.exists():
        return
    if not borders.bbox_touches(w, s, e, n, COUNTRIES):
        return
    print(f"  {kind} [{w:.1f},{s:.1f}]–[{e:.1f},{n:.1f}]", flush=True)
    try:
        data = fetch_tracks(w, s, e, n, server)
    except RuntimeError:
        if step / 2 < MIN_STEP:
            raise
        h = step / 2
        print(f"    splitting into {h}° tiles", flush=True)
        for i in range(2):
            for j in range(2):
                tile(kind, w + i * h, s + j * h, w + (i + 1) * h, s + (j + 1) * h, borders, h, server)
        (OSM / name).write_text(json.dumps({"split": True}))
        return
    p.write_text(json.dumps(data, separators=(",", ":")))
    time.sleep(2)


def main():
    from concurrent.futures import ThreadPoolExecutor
    OSM.mkdir(parents=True, exist_ok=True)
    borders = Borders()
    w0, s0, e0, n0 = BOX
    for area, box in POINT_BOXES.items():
        for kind, q in (("sta", STATIONS), ("place", PLACES)):
            name = f"{kind}_{area}.json"
            if not (OSM / name).exists():
                print("  ", name, flush=True)
                (OSM / name).write_text(json.dumps(fetch_points(q, *box), separators=(",", ":")))
    tiles = []
    y = s0
    while y < n0:
        x = w0
        while x < e0:
            tiles.append((round(x, 2), round(y, 2), round(min(x + STEP, e0), 2), round(min(y + STEP, n0), 2)))
            x += STEP
        y += STEP
    # one worker per server, so each server only ever sees one request from us at a time
    def worker(k):
        for t in tiles[k::len(SERVERS)]:
            tile("trk", *t, borders, STEP, k)
    with ThreadPoolExecutor(len(SERVERS)) as ex:
        list(ex.map(worker, range(len(SERVERS))))
    print("done", flush=True)


if __name__ == "__main__":
    main()
