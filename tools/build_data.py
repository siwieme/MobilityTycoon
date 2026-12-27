#!/usr/bin/env python3
"""Build the game data into public/data/ from the cached open data in tools/.cache.

  rail.json          stations and track topology for all launch countries (no geometry)
  geom/<CC>.json     encoded track geometry per country, loaded after the first paint
  airports.json      airports, runways, yearly passengers, linked station
  airpairs.json      yearly passengers per airport pair (Eurostat 2024)
  cities.json        every town and city with 1,000+ inhabitants (GeoNames)

Fetch the inputs first: tools/osm_fetch.py (map) and tools/fetch_stats.py (statistics).
"""
import csv
import io
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import airports_ref as ref  # noqa: E402
import foreign_network  # noqa: E402
import osm_rail  # noqa: E402
from counts import Counts  # noqa: E402
from geo import CACHE, COUNTRIES, ROOT, hav  # noqa: E402

OUT = ROOT / "public" / "data"
# Eurostat rail_pa_total 2025, passengers per year; a weekday carries about 1/310 of a year
NATIONAL_YEAR = {"NL": 388.0e6, "LU": 31.4e6, "ES": 695.4e6, "PT": 240.8e6, "AT": 344.2e6}


def encode(coords):
    """Google polyline encoding (1e5), lat first."""
    out, pl, pn = [], 0, 0
    for lon, lat in coords:
        a, o = round(lat * 1e5), round(lon * 1e5)
        for v in (a - pl, o - pn):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1F)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        pl, pn = a, o
    return "".join(out)


def largest_parts(nodes, edges, min_size=12):
    """Drop stray islands (museum lines, mapping gaps) smaller than min_size stations."""
    adj = defaultdict(set)
    for e in edges:
        adj[e["a"]].add(e["b"])
        adj[e["b"]].add(e["a"])
    keep, seen, comps = set(), set(), []
    for n in adj:
        if n in seen:
            continue
        stack, comp = [n], []
        seen.add(n)
        while stack:
            x = stack.pop()
            comp.append(x)
            for y in adj[x] - seen:
                seen.add(y)
                stack.append(y)
        comps.append(len(comp))
        if len(comp) >= min_size:
            keep.update(comp)
    print("connected parts (stations):", sorted(comps, reverse=True)[:12])
    return keep


def build_rail():
    counts = Counts({cc: y / 310 for cc, y in NATIONAL_YEAR.items()})
    nodes, edges, st = osm_rail.build(foreign_network.STATIONS, counts)
    keep = largest_parts(nodes, edges)
    lost = sorted((n for n in nodes.values() if n["id"] not in keep), key=lambda n: -n["pax"])
    print("not on the network:", len(lost), [(n["name"], n["cc"], n["pax"]) for n in lost[:12]])
    order = sorted(keep, key=lambda i: -nodes[i]["pax"])
    ix = {i: k for k, i in enumerate(order)}
    out_nodes = []
    for i in order:
        n = nodes[i]
        r = {k: n[k] for k in ("id", "name", "lat", "lon", "cc", "pax")}
        for k in ("alt", "sat", "sun", "brd", "we"):
            if n.get(k):
                r[k] = n[k]
        if n["src"] in ("nmbs", "sncf", "sbb", "orr"):
            r["real"] = 1
        out_nodes.append(r)
    out_edges, geoms = [], defaultdict(list)
    for e in edges:
        if e["a"] not in ix or e["b"] not in ix:
            continue
        gg = 0 if len(e["gg"]) > 1 else e["gg"][0]
        # [a, b, km, tracks, voltage, vmax, gauge (0 = dual), line]
        out_edges.append([ix[e["a"]], ix[e["b"]], e["km"], e["tr"], e["v"], e["vmax"], gg, e["line"]])
        geoms[nodes[e["a"]]["cc"]].append([len(out_edges) - 1, encode(e["g"])])
    return {"nodes": out_nodes, "edges": out_edges}, geoms


def eurostat_pairs():
    """{(icao, icao): passengers per year}; both countries may report a pair, the higher figure wins."""
    pairs = {}
    for f in sorted(CACHE.glob("avia_??.json")):
        d = json.loads(f.read_text())
        if "value" not in d:
            continue
        for code, i in d["dimension"]["airp_pr"]["category"]["index"].items():
            v = d["value"].get(str(i))
            p = code.split("_")
            if v and len(p) == 4 and p[1] != p[3]:
                k = tuple(sorted((p[1], p[3])))
                pairs[k] = max(pairs.get(k, 0), v)
    return pairs


def build_airports(rail):
    runways = defaultdict(float)
    with (CACHE / "runways.csv").open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["length_ft"] and r.get("closed") != "1":
                runways[r["airport_ident"]] = max(runways[r["airport_ident"]], float(r["length_ft"]))
    pairs = eurostat_pairs()
    total = Counter()
    for (a, b), v in pairs.items():
        total[a] += v
        total[b] += v
    rows = {}
    with (CACHE / "airports.csv").open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["iata_code"].strip() and r["scheduled_service"] == "yes":
                rows[r["ident"]] = r
    grid = defaultdict(list)
    for i, n in enumerate(rail["nodes"]):
        grid[(int(n["lon"] * 5), int(n["lat"] * 5))].append(i)
    out = []
    foreign = [i for i, _ in total.most_common() if i in rows and rows[i]["iso_country"] not in COUNTRIES][:90]
    for ident, r in rows.items():
        iata = r["iata_code"].strip()
        core = r["iso_country"] in COUNTRIES
        if not core and ident not in foreign:
            continue
        lat, lon = float(r["latitude_deg"]), float(r["longitude_deg"])
        if core and (lat < 27 or lon < -32 or lon > 20):
            continue  # overseas territories
        rw = round(runways[ident] * 0.3048)
        reported = total[ident] / 1e6
        pax = max(ref.PAX_M.get(iata, 0), reported if core and r["iso_country"] != "GB" else 0)
        if not core:
            pax = max(ref.PAX_M.get(iata, 0), reported)
        if rw < 1200 or pax < 0.05:
            continue
        link = None
        if core:
            best = 6.0
            kx, ky = int(lon * 5), int(lat * 5)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for i in grid[(kx + dx, ky + dy)]:
                        n = rail["nodes"][i]
                        d = hav(lat, lon, n["lat"], n["lon"])
                        # a station named after the airport beats a slightly closer one
                        if any(w in n["name"].lower() for w in ("airport", "aéroport", "flughafen", "aeropuerto", "aeroport", "schiphol")):
                            d -= 3
                        if d < best:
                            best, link = d, n["id"]
        out.append({"id": iata, "icao": ident, "name": r["name"], "city": r["municipality"] or r["name"], "cc": r["iso_country"],
                    "lat": round(lat, 4), "lon": round(lon, 4), "runway": rw, "paxM": round(pax, 2), "core": core, "rail": link})
    out.sort(key=lambda a: -a["paxM"])
    ids = {a["icao"]: a["id"] for a in out}
    ap = sorted(([ids[a], ids[b], round(v)] for (a, b), v in pairs.items() if a in ids and b in ids and v >= 3000), key=lambda p: -p[2])
    return out, ap


def build_cities():
    out = []
    for cc in COUNTRIES:
        z = zipfile.ZipFile(CACHE / f"gn_{cc}.zip")
        for line in io.TextIOWrapper(z.open(f"{cc}.txt"), encoding="utf-8"):
            c = line.rstrip("\n").split("\t")
            if re.match(r"(Paris|Lyon|Marseille) \d", c[1]):
                continue  # districts
            if c[6] != "P" or c[7] in ("PPLX", "PPLH", "PPLQ", "PPLW"):
                continue
            pop = int(c[14] or 0)
            if pop >= 1000 and -11 < float(c[5]) < 18 and float(c[4]) > 27:
                out.append([ref.CITY_NAMES.get((cc, c[1]), c[1]), cc, round(float(c[4]), 4), round(float(c[5]), 4), pop])
    out.sort(key=lambda c: -c[4])
    return out


def add_hubs(rail, cities):
    """People (thousands) who would take a long-distance train from each station: city population spread over nearby stations."""
    grid = defaultdict(list)
    for n in rail["nodes"]:
        grid[int(n["lat"] / 0.3), int(n["lon"] / 0.5)].append(n)
    hub = Counter()
    for _, cc, lat, lon, pop in cities:
        y, x = int(lat / 0.3), int(lon / 0.5)
        w = {}
        for n in (n for i in (-1, 0, 1) for j in (-1, 0, 1) for n in grid.get((y + i, x + j), ())):
            d = hav(lat, lon, n["lat"], n["lon"])
            if d < 30 and n["cc"] == cc:
                w[n["id"]] = n["pax"] ** 1.3 / (1 + (d / 7) ** 2)
        t = sum(w.values())
        for k, v in w.items():
            hub[k] += pop * v / t / 1000
    for n in rail["nodes"]:
        n["hub"] = round(hub[n["id"]], 1)


def dump(name, obj):
    p = OUT / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    print(f"  {name}: {p.stat().st_size // 1024} KB")


def main():
    rail, geoms = build_rail()
    stats = Counter(n["cc"] for n in rail["nodes"])
    km = Counter()
    for e in rail["edges"]:
        km[rail["nodes"][e[0]]["cc"]] += e[2]
    for cc in COUNTRIES:
        pax = sum(n["pax"] for n in rail["nodes"] if n["cc"] == cc)
        print(f"  {cc}: {stats[cc]} stations, {km[cc]:,.0f} km, {pax:,} weekday starts")
        if stats[cc] < (20 if cc == "LU" else 150):
            raise SystemExit(f"sanity check failed: too few stations in {cc}")
    airports, pairs = build_airports(rail)
    cities = build_cities()
    add_hubs(rail, cities)
    dump("rail.json", rail)
    for cc, g in geoms.items():
        dump(f"geom/{cc}.json", g)
    dump("airports.json", airports)
    dump("airpairs.json", pairs)
    dump("cities.json", cities)
    print(f"{len(airports)} airports, {len(pairs)} air routes, {len(cities)} cities")


if __name__ == "__main__":
    main()
