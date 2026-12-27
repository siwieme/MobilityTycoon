"""Turn cached OSM railway tiles (tools/.cache/osm, from osm_fetch.py) into a station-to-station
graph for the ten launch countries.

Pipeline:
 1. load ways + nodes, drop third-rail S-Bahn tracks, snap dangling way ends together
 2. contract to a topological graph (way ends / shared nodes) with polyline segments
 3. pick key stations (ridership-based) and give each one a capture radius; segments passing
    through a capture zone are split there, so parallel tracks can't bypass a station
 4. bounded Dijkstra from every station that stops at other stations, once per track gauge ->
    one edge per real connection, with real geometry, voltage, gauge, speed and track count
"""
import csv
import heapq
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

import foreign_network
from geo import CACHE, Borders, hav, simplify

OSM = CACHE / "osm"
UIC_CC = {"80": "DE", "84": "NL", "82": "LU", "87": "FR", "88": "BE", "71": "ES", "94": "PT", "81": "AT", "85": "CH", "70": "GB"}
FOREIGN = ("BE", "NL", "LU", "DE", "FR", "ES", "PT", "AT", "CH", "GB")
DEFAULT_VOLT = {"DE": 15, "NL": 1.5, "LU": 25, "FR": 25, "BE": 3, "ES": 3, "PT": 25, "AT": 15, "CH": 15, "GB": 25}
# where a missing "electrified" tag usually means there are no wires
UNTAGGED_DIESEL = ("ES", "PT", "GB")
DEFAULT_VMAX = {"DE": 120, "NL": 130, "LU": 120, "FR": 140, "BE": 120, "ES": 140, "PT": 120, "AT": 120, "CH": 110, "GB": 140}
WIDE = {"ES": 1668, "PT": 1668}

DE_CAT_PAX = {"1": 120000, "2": 35000, "3": 12000, "4": 3500, "5": 900, "6": 250, "7": 60}
PAX_CAP = 400000
CAPTURE_KM = 0.25
VIENNA = [[16.377939, 48.184988], [16.3799, 48.1862], [16.381892, 48.188026], [16.386026, 48.195472], [16.3863, 48.2006], [16.384247, 48.205632], [16.3866, 48.2121], [16.392144, 48.21901]]
MAX_EDGE_KM = 150


def num(v, default=None):
    if v is None:
        return default
    m = re.match(r"\s*(\d+(?:\.\d+)?)", str(v))
    return float(m.group(1)) if m else default


def volt_of(tags, cc):
    el = tags.get("electrified")
    if el == "no":
        return 0
    v = num((tags.get("voltage") or "").split(";")[0])
    if cc == "GB" and (el == "rail" or (v is not None and 500 <= v < 1300)):
        return 0.75
    if v is None and el is None and cc in UNTAGGED_DIESEL:
        return 0
    if v is None:
        return DEFAULT_VOLT.get(cc, 15) if el in (None, "contact_line", "yes") else 0
    if v >= 20000:
        return 25
    if v >= 10000:
        return 15
    if v >= 2500:
        return 3
    if v >= 1300:
        return 1.5
    return 0


def plain(name):
    return re.sub(r"[^\w]", "", name.lower())


BIG = {(cc, plain(n)): v for (cc, n), v in foreign_network.BIG.items()}


def is_third_rail(tags):
    v = num((tags.get("voltage") or "").split(";")[0])
    return tags.get("electrified") == "rail" or (v is not None and 500 <= v < 1300)


def in_gb(lon, lat):
    """Rough box: Great Britain without Calais. Third rail is main line there, S-Bahn elsewhere."""
    return lat > 49.9 and lon < 1.6


def gauges_of(tags, cc):
    """Track gauges usable on a way: {1435}, {1668}, both (dual gauge), or {1600} (Northern Ireland)."""
    found = {int(x) for x in re.findall(r"\d{4}", tags.get("gauge") or "") if x in ("1435", "1600", "1668")}
    if found:
        return found
    if cc in WIDE and tags.get("highspeed") != "yes":
        return {WIDE[cc]}
    return {1435}


# --------------------------------------------------------------------------- loading

def load_tiles():
    ways, nodes = {}, {}
    for p in sorted(OSM.glob("trk_*.json")):
        d = json.loads(p.read_text())
        if d.get("split"):
            continue
        for wid, tags, nds in d["ways"]:
            ways[wid] = (tags, nds)
        for k, v in d["nodes"].items():
            nodes[int(k)] = v
    # Vienna's main line is being rebuilt until 2027 and is missing from the map as active track
    ids = []
    for i, pt in enumerate(VIENNA):
        nodes[-1 - i] = pt
        ids.append(-1 - i)
    ways[-1] = ({"electrified": "contact_line", "voltage": "15000", "gauge": "1435", "maxspeed": "80", "tracks": "2", "usage": "main"}, ids)
    places, stations = {}, {}
    for p in sorted(OSM.glob("place_*.json")):
        for nid, lon, lat, tags in json.loads(p.read_text()):
            places[nid] = (lon, lat, tags)
    points = [x for p in sorted(OSM.glob("sta_*.json")) for x in json.loads(p.read_text())]
    for nid, lon, lat, tags in points:
        if tags.get("station") in ("subway", "light_rail", "monorail", "miniature", "funicular", "tram"):
            continue
        if tags.get("train") == "no" or tags.get("railway") not in ("station", "halt"):
            continue
        stations[nid] = (lon, lat, tags)
    return ways, nodes, stations, places


class Grid:
    def __init__(self, cell=0.01):
        self.cell = cell
        self.g = defaultdict(list)

    def key(self, lon, lat):
        return (int(math.floor(lon / self.cell)), int(math.floor(lat / self.cell)))

    def add(self, lon, lat, item):
        self.g[self.key(lon, lat)].append(item)

    def near(self, lon, lat, r=1):
        kx, ky = self.key(lon, lat)
        for dx in range(-r, r + 1):
            for dy in range(-r, r + 1):
                yield from self.g.get((kx + dx, ky + dy), ())


# --------------------------------------------------------------------------- stations / ridership

def display_name(tags, cc):
    """(name, other-language name). Bilingual Belgian names are shown in Dutch, French as the alternative."""
    name = tags["name"]
    if cc == "BE":
        nl, fr = tags.get("name:nl"), tags.get("name:fr")
        if " - " in name and nl:
            return nl, fr
        other = next((x for x in (nl, fr) if x and x != name), None)
        return name, other
    return re.sub(r"\s*\((tief|oben|Fernbahn|S-Bahn|Gl\.[^)]*)\)", "", name), None


def ridership(stations, places, borders, counts):
    """{osm_id: station dict} for the ten countries. `counts` holds real figures (see counts.py)."""
    out = {}
    for nid, (lon, lat, tags) in stations.items():
        if not tags.get("name"):
            continue
        uic = re.sub(r"\D", "", tags.get("uic_ref", ""))
        geo_cc = borders.country(lon, lat)
        cc = UIC_CC.get(uic[:2]) if len(uic) >= 7 else None
        cc = cc if cc and geo_cc in (None, cc) else geo_cc
        if uic.startswith("88") and "NMBS" in tags.get("operator", ""):
            cc = "BE"  # Hamont lies within the simplified Dutch border
        if cc not in FOREIGN:
            continue
        name, alt = display_name(tags, cc)
        name = NAME_FIX.get(uic[:7]) or CITY_NAME.get((cc, name), name)
        out[nid] = {"osm": nid, "name": name, "alt": alt, "lon": lon, "lat": lat, "cc": cc, "uic": uic[:7] if uic else "",
                    "crs": tags.get("ref:crs") or (counts.crs_of(tags["name"]) if cc == "GB" else ""), "names": [tags[k] for k in ("name", "name:nl", "name:fr", "name:de") if tags.get(k)],
                    "halt": tags.get("railway") == "halt", "cat": tags.get("railway:station_category"),
                    "pax": None, "src": None}
    # main station of each town: the station nearest to the place centre (within 3 km)
    main_of = {}
    sgrid = Grid(0.05)
    for s in out.values():
        sgrid.add(s["lon"], s["lat"], s)
    for lon, lat, tags in places.values():
        pop = num(tags.get("population"), 0)
        if not pop:
            continue
        best, bd = None, 3.0
        for s in sgrid.near(lon, lat):
            d = hav(lat, lon, s["lat"], s["lon"])
            if d < bd:
                best, bd = s, d
        if best is not None:
            main_of[best["osm"]] = max(main_of.get(best["osm"], 0), pop)

    counts.match_belgium(out)
    for s in out.values():
        cc = s["cc"]
        if s["src"] == "nmbs":
            pass
        elif cc == "FR" and s["uic"] in counts.sncf:
            s["pax"], s["src"] = counts.sncf[s["uic"]], "sncf"
        elif cc == "CH" and s["uic"] in counts.sbb:
            s["pax"], s["we"] = counts.sbb[s["uic"]]
            s["src"] = "sbb"
        elif cc == "GB" and s["crs"] in counts.orr:
            s["pax"], s["src"] = counts.orr[s["crs"]], "orr"
        elif cc == "DE" and s["cat"] in DE_CAT_PAX:
            s["pax"], s["src"] = DE_CAT_PAX[s["cat"]], "cat"
        elif (cc, plain(s["name"])) in BIG:
            s["pax"], s["src"] = BIG[(cc, plain(s["name"]))], "est"
        else:
            pop = min(main_of.get(s["osm"], 0), 400_000)
            base = {"NL": 0.12, "LU": 0.10, "DE": 0.05, "AT": 0.08, "CH": 0.05, "ES": 0.03, "PT": 0.04}.get(cc, 0.03)
            s["pax"] = (250 if s["halt"] else 600) + base * pop
            s["src"] = "pop"
        # complete lists: a station that is missing from them is a tiny halt or not served
        if s["src"] == "pop" and cc in ("BE", "FR", "GB"):
            s["pax"] = min(s["pax"], 40 if cc != "FR" else 300)
    for s in out.values():
        s["pax"] = int(min(PAX_CAP, max(5, s["pax"])))
    return out


def scale_to_national(st, totals):
    """Scale population-based estimates so each country adds up to its yearly rail passengers."""
    for cc, per_day in totals.items():
        known = sum(s["pax"] for s in st.values() if s["cc"] == cc and s["src"] != "pop")
        est = [s for s in st.values() if s["cc"] == cc and s["src"] == "pop"]
        tot = sum(s["pax"] for s in est)
        if not tot:
            continue
        k = min(4.0, max(0.25, (per_day - known) / tot))
        for s in est:
            s["pax"] = int(max(20, s["pax"] * k))
        print(f"  {cc}: known {known:,}, estimates scaled x{k:.2f} to {per_day:,.0f} per weekday")


def merge_duplicates(st):
    """OSM sometimes has several station nodes for one station (e.g. 'Köln Hbf' + 'Köln Hbf (S)')."""
    grid = Grid(0.01)
    order = sorted(st.values(), key=lambda s: -s["pax"])
    keep = {}
    for s in order:
        base = re.sub(r"\s*\(.*?\)\s*", "", s["name"]).strip().lower()
        dup = None
        for o in grid.near(s["lon"], s["lat"]):
            if hav(s["lat"], s["lon"], o["lat"], o["lon"]) < 0.6 and (o["base"] == base or o["uic"] and o["uic"] == s["uic"]):
                dup = o
                break
        if dup:
            dup["pax"] = min(PAX_CAP, dup["pax"] + (s["pax"] if s["src"] != dup["src"] else 0))
            continue
        s["base"] = base
        keep[s["osm"]] = s
        grid.add(s["lon"], s["lat"], s)
    return keep


def merge_close(st, km=0.4):
    """Stations closer than `km` (e.g. Montparnasse + Vaugirard) become one: busiest name wins."""
    grid = Grid(0.01)
    keep = {}
    for s in sorted(st.values(), key=lambda s: -s["pax"]):
        host = next((o for o in grid.near(s["lon"], s["lat"]) if hav(s["lat"], s["lon"], o["lat"], o["lon"]) < km), None)
        if host:
            host["pax"] = min(PAX_CAP, host["pax"] + s["pax"])
            host["alias"] = host.get("alias", []) + s.get("alias", [])
            continue
        keep[s["osm"]] = s
        grid.add(s["lon"], s["lat"], s)
    return keep


NAME_FIX = {"8768600": "Paris Gare de Lyon", "8739100": "Paris Montparnasse", "8711300": "Paris Est",
            "8727100": "Paris Nord", "8738400": "Paris Saint-Lazare"}


# names that only make sense when you already are in the city
CITY_NAME = {("ES", "Atocha-Cercanías"): "Madrid-Puerta de Atocha", ("ES", "Nuevos Ministerios"): "Madrid-Nuevos Ministerios",
             ("ES", "Méndez Álvaro"): "Madrid-Méndez Álvaro", ("ES", "Madrid-Chamartín-Clara Campoamor"): "Madrid-Chamartín",
             ("ES", "Recoletos"): "Madrid-Recoletos", ("GB", "Liverpool Street"): "London Liverpool Street",
             ("GB", "London King's Cross"): "London King's Cross St Pancras", ("GB", "St Pancras International"): "London King's Cross St Pancras", ("GB", "London St. Pancras International"): "London King's Cross St Pancras", ("GB", "Clapham Junction"): "London Clapham Junction",
             ("GB", "Stratford"): "London Stratford"}


MIN_PAX = {"FR": 340, "GB": 230, "ES": 300, "PT": 250, "AT": 300, "CH": 300}


def key_stations(st):
    """All BE/NL/LU stations; DE cat <= 5 or big; busier ones elsewhere; plus fill-ins on sparse lines."""
    keep = {}
    for s in st.values():
        cc = s["cc"]
        if cc in ("NL", "LU") or s["src"] in ("curated", "nmbs"):
            ok = True
        elif cc == "DE":
            ok = (s["src"] == "cat" and s["cat"] in ("1", "2", "3", "4", "5")) or s["pax"] >= 1500
        else:
            ok = s["pax"] >= MIN_PAX.get(cc, 100)
        if ok:
            keep[s["osm"]] = s
    grid = Grid(0.1)
    for s in keep.values():
        grid.add(s["lon"], s["lat"], s)
    for s in sorted(st.values(), key=lambda s: -s["pax"]):
        if s["osm"] in keep:
            continue
        if all(hav(s["lat"], s["lon"], o["lat"], o["lon"]) > 15 for o in grid.near(s["lon"], s["lat"], 2)):
            keep[s["osm"]] = s
            grid.add(s["lon"], s["lat"], s)
    return keep


# --------------------------------------------------------------------------- graph

def build(old_stations, counts, borders=None):
    borders = borders or Borders()
    ways, nodes, stations, places = load_tiles()
    print(f"osm: {len(ways)} ways, {len(nodes)} nodes, {len(stations)} station nodes, {len(places)} places")

    # 1. ways -> filtered list
    wl = []
    for wid, (tags, nds) in ways.items():
        nds = [n for n in nds if n in nodes]
        if len(nds) < 2 or (is_third_rail(tags) and not in_gb(*nodes[nds[0]])):
            continue
        if len(nds) >= 2:
            wl.append((wid, tags, nds))

    # topological nodes: way ends + nodes used by more than one way
    use = Counter()
    for _, _, nds in wl:
        for n in nds:
            use[n] += 1
        use[nds[0]] += 1
        use[nds[-1]] += 1
    topo = {n for n, c in use.items() if c >= 2}

    # snap dangling ends (gap fixing): end node used once by its way and not shared
    ends = [nds[0] for _, _, nds in wl] + [nds[-1] for _, _, nds in wl]
    dangling = [n for n in ends if use[n] == 2]  # only counted as an end
    vgrid = Grid(0.002)
    for n in topo:
        lon, lat = nodes[n]
        vgrid.add(lon, lat, n)
    links = []
    for n in dangling:
        lon, lat = nodes[n]
        best, bd = None, 0.04
        for m in vgrid.near(lon, lat):
            if m == n:
                continue
            d = hav(lat, lon, nodes[m][1], nodes[m][0])
            if d < bd:
                best, bd = m, d
        if best is not None:
            links.append((n, best, bd))

    # 2. segments between topo nodes
    segs = []  # (u, v, coords[[lon,lat]...], km, tags)
    for wid, tags, nds in wl:
        start = 0
        for i in range(1, len(nds)):
            if nds[i] in topo or i == len(nds) - 1:
                part = nds[start:i + 1]
                coords = [nodes[n] for n in part]
                km = sum(hav(a[1], a[0], b[1], b[0]) for a, b in zip(coords, coords[1:]))
                segs.append([part[0], part[-1], coords, km, tags])
                start = i
    for a, b, d in links:
        segs.append([a, b, [nodes[a], nodes[b]], d, {}])
    print(f"graph: {len(topo)} topo nodes, {len(segs)} segments, {len(links)} gap links")

    # 3. stations
    st = ridership(stations, places, borders, counts)
    st = merge_duplicates(st)
    apply_curated(st, old_stations)
    scale_to_national(st, counts.national)
    st = key_stations(st)
    st = merge_close(st)
    print("key stations:", Counter(s["cc"] for s in st.values()))

    targets = {}
    for s in st.values():
        sid = f"{s['cc']}_{s['uic'] or s['crs'] or 'o' + str(s['osm'])}"
        if sid in targets:
            sid = f"{s['cc']}_o{s['osm']}"
        s["id"] = sid
        targets[sid] = (s["lon"], s["lat"], CAPTURE_KM + (0.1 if s["pax"] > 20000 else 0))
    tgrid = Grid(0.01)
    for tid, (lon, lat, r) in targets.items():
        tgrid.add(lon, lat, tid)

    # split segments at capture zones
    adj = defaultdict(list)  # node -> [(other, seg_index)]
    final = []

    def add_seg(u, v, coords, km, tags):
        final.append((u, v, coords, km, tags))
        i = len(final) - 1
        adj[u].append((v, i))
        adj[v].append((u, i))

    for u, v, coords, km, tags in segs:
        # find closest coord index per target hit
        hits = {}
        for idx, (lon, lat) in enumerate(coords):
            for tid in tgrid.near(lon, lat):
                tl, tt, r = targets[tid]
                d = hav(lat, lon, tt, tl)
                if d <= r and (tid not in hits or d < hits[tid][1]):
                    hits[tid] = (idx, d)
        if not hits:
            add_seg(u, v, coords, km, tags)
            continue
        cuts = sorted((idx, tid) for tid, (idx, _) in hits.items())
        prev_node, prev_idx, prev_pt = u, 0, None
        for idx, tid in cuts:
            tpt = list(targets[tid][:2])
            part = ([prev_pt] if prev_pt else []) + coords[prev_idx:idx + 1] + [tpt]
            add_seg(prev_node, tid, part, poly_km(part), tags)
            prev_node, prev_idx, prev_pt = tid, idx, tpt
        part = [prev_pt] + coords[prev_idx:]
        add_seg(prev_node, v, part, poly_km(part), tags)

    # 4. Dijkstra from every station, stopping at other targets; one pass per gauge found around it
    seg_g = []
    for u, v, coords, km, tags in final:
        lon, lat = coords[0]
        # country only matters for untagged gauge: a rough Iberia box is enough and fast
        cc = "ES" if lon < 3.4 and lat < 43.45 and not (lon > -1.6 and lat > 43.0) else ""
        # gap links and way-less pieces fit whatever they connect
        seg_g.append(gauges_of(tags, cc) if tags else {1435, 1600, 1668})
    edges = {}
    for s in st.values():
        src = s["id"]
        if src not in adj:
            continue
        around = {g for _, si in adj[src] if final[si][4] for g in seg_g[si]}
        for gauge in around:
            dist = {src: 0.0}
            prev = {}
            pq = [(0.0, src)]
            found = []
            while pq:
                d, x = heapq.heappop(pq)
                if d > dist.get(x, 1e18) or d > MAX_EDGE_KM:
                    continue
                if x != src and x in targets:
                    found.append(x)
                    continue
                for y, si in adj[x]:
                    if gauge not in seg_g[si]:
                        continue
                    nd = d + final[si][3]
                    if nd < dist.get(y, 1e18):
                        dist[y] = nd
                        prev[y] = (x, si)
                        heapq.heappush(pq, (nd, y))
            for t in found:
                key = tuple(sorted((src, t))) + (gauge,)
                if key in edges and edges[key]["km"] <= dist[t]:
                    continue
                path = []
                x = t
                while x != src:
                    px, si = prev[x]
                    path.append(si)
                    x = px
                path.reverse()
                edges[key] = {"a": src, "b": t, "km": dist[t], "segs": path, "gg": {gauge}}
    # the same track found for both gauges is dual-gauge track
    for (a, b, g) in [k for k in edges if k[2] == 1668]:
        o = edges.get((a, b, 1435))
        if o and abs(o["km"] - edges[(a, b, g)]["km"]) < 0.15 * o["km"] + 0.2 and all({1435, 1668} <= seg_g[si] for si in o["segs"]):
            o["gg"] = {1435, 1668}
            del edges[(a, b, g)]

    # 5. edge attributes + geometry
    out_edges = []
    for e in edges.values():
        coords = []
        x = e["a"]
        vt, sp, tr, refs = Counter(), Counter(), Counter(), Counter()
        cc = cc_of(e["a"])
        for si in e["segs"]:
            u, v, c, km, tags = final[si]
            c = c if u == x else list(reversed(c))
            x = v if u == x else u
            coords.extend(c if not coords else c[1:])
            vt[volt_of(tags, cc)] += km
            usage = tags.get("usage", "main")
            sp[min(320, num(tags.get("maxspeed"), DEFAULT_VMAX[cc] if usage == "main" else 80))] += km
            tr[int(num(tags.get("tracks"), 2 if usage == "main" else 1))] += km
            if tags.get("ref"):
                refs[tags["ref"]] += km
        if e["km"] < 0.3:
            continue
        v = vt.most_common(1)[0][0] if vt else DEFAULT_VOLT[cc]
        # a short non-electrified piece doesn't make a whole electric line diesel-only
        vmax = int(round(sum(k * w for k, w in sp.items()) / max(1e-9, sum(sp.values())) / 10) * 10) or 80
        g = [[round(p[0], 5), round(p[1], 5)] for p in simplify(coords, 0.07)]
        out_edges.append({"a": e["a"], "b": e["b"], "km": round(e["km"], 2),
                          "tr": max(1, min(4, tr.most_common(1)[0][0] if tr else 2)), "v": v, "vmax": max(40, vmax),
                          "line": refs.most_common(1)[0][0][:12] if refs else "", "g": g,
                          "gg": sorted(e["gg"])})

    out_edges = [e for g in (1435, 1668, 1600) for e in sparsify([x for x in out_edges if x["gg"][0] == g])]

    out_nodes = {}
    for s in st.values():
        s["pax"] = int(min(PAX_CAP, s["pax"]))
        out_nodes[s["id"]] = {"id": s["id"], "name": s["name"], "alt": s["alt"], "lat": round(s["lat"], 5),
                              "lon": round(s["lon"], 5), "cc": s["cc"], "st": True, "pax": s["pax"], "src": s["src"],
                              **{k: s[k] for k in ("sat", "sun", "brd", "we") if k in s}}
    return out_nodes, out_edges, st


def cc_of(node_id):
    return node_id[:2]


def poly_km(c):
    return sum(hav(a[1], a[0], b[1], b[0]) for a, b in zip(c, c[1:]))


def norm(n):
    n = n.lower()
    for a, b in (("hauptbahnhof", "hbf"), ("centraal", "c"), ("ß", "ss"), ("é", "e"), ("è", "e"), ("ü", "u"), ("ö", "o"), ("ä", "a")):
        n = n.replace(a, b)
    return re.sub(r"[^a-z0-9]", "", n)


def apply_curated(st, old_stations):
    """Use pax from the old hand-curated network for matched stations; remember the alias."""
    grid = Grid(0.02)
    for s in st.values():
        grid.add(s["lon"], s["lat"], s)
    for oid, name, cc, lat, lon, pax in old_stations:
        best, bs = None, -1e9
        for s in grid.near(lon, lat, 2):
            d = hav(lat, lon, s["lat"], s["lon"])
            if d > 2.5:
                continue
            score = -d + (3 if norm(s["name"]).startswith(norm(name)[:6]) else 0) + (0.5 if not s["halt"] else 0) + math.log10(s["pax"] + 1) * 0.2
            if score > bs:
                best, bs = s, score
        if best is None:
            print("warn: no OSM match for", oid, name)
            continue
        best["pax"] = max(best["pax"], pax) if best["src"] != "sncf" else best["pax"]
        best["src"] = best["src"] if best["src"] == "sncf" else "curated"
        best["alias"] = best.get("alias", []) + [oid]


def sparsify(edges, ratio=1.15, fixed=()):
    """Drop 'bypass' edges: A-C when A-B-C (or any other path) is at most `ratio` x as long.
    Parallel tracks and avoiding lines otherwise create many near-duplicate long edges."""
    n0 = len(edges)
    edges = edges + list(fixed)  # fixed (Belgian) edges help prove redundancy but are never removed
    adj = defaultdict(dict)
    for i, e in enumerate(edges):
        adj[e["a"]][i] = e["b"]
        adj[e["b"]][i] = e["a"]
    removed = set()
    for i in sorted(range(n0), key=lambda i: -edges[i]["km"]):
        e = edges[i]
        lim = e["km"] * ratio
        dist = {e["a"]: 0.0}
        pq = [(0.0, e["a"])]
        ok = False
        while pq:
            d, x = heapq.heappop(pq)
            if x == e["b"]:
                ok = True
                break
            if d > dist[x]:
                continue
            for j, y in adj[x].items():
                if j == i or j in removed:
                    continue
                nd = d + edges[j]["km"]
                if nd <= lim and nd < dist.get(y, 1e18):
                    dist[y] = nd
                    heapq.heappush(pq, (nd, y))
        if ok:
            removed.add(i)
    print(f"sparsify: removed {len(removed)} bypass edges")
    return [e for i, e in enumerate(edges[:n0]) if i not in removed]
