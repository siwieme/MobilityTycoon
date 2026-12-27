#!/usr/bin/env python3
"""Take the railway lines out of a Geofabrik country extract, in the same format as osm_fetch.py.

Needs `pip install osmium`. Usage: osm_extract.py <file.osm.pbf> <name>
"""
import json
import sys
from pathlib import Path

import osmium

sys.path.insert(0, str(Path(__file__).resolve().parent))
from osm_fetch import KEEP_WAY_TAGS, OSM  # noqa: E402

SKIP_USAGE = {"industrial", "military", "tourism", "test", "scientific"}
NARROW = {"1000", "600", "750", "760", "785", "900", "914", "950", "1009", "1062", "597", "610", "686", "762", "381", "800"}


def main(src, name):
    ways, ids = [], set()
    fp = osmium.FileProcessor(src, osmium.osm.WAY).with_filter(osmium.filter.KeyFilter("railway"))
    for w in fp:
        t = dict(w.tags)
        if t.get("railway") != "rail" or "service" in t or t.get("usage") in SKIP_USAGE or t.get("railway:traffic_mode") == "freight":
            continue
        if t.get("gauge") in NARROW:
            continue
        nds = [n.ref for n in w.nodes]
        ways.append([w.id, {k: v for k, v in t.items() if k in KEEP_WAY_TAGS}, nds])
        ids.update(nds)
    nodes = {}
    fp = osmium.FileProcessor(src, osmium.osm.NODE).with_filter(osmium.filter.IdFilter(ids))
    for n in fp:
        nodes[n.id] = [round(n.location.lon, 6), round(n.location.lat, 6)]
    (OSM / f"trk_pbf_{name}.json").write_text(json.dumps({"ways": ways, "nodes": nodes}, separators=(",", ":")))
    print(name, len(ways), "ways", len(nodes), "nodes", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
