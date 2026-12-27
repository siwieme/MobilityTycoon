"""Small geo helpers shared by the data build scripts (no third-party deps)."""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools" / ".cache"
UA = "transit-game-databuild/0.2 (hobby game data build)"

COUNTRIES = ("BE", "NL", "LU", "DE", "FR", "ES", "PT", "AT", "CH", "GB")


def hav(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(min(1.0, a)))


def _ring_contains(ring, x, y):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


class Borders:
    """Point-in-country lookup from Natural Earth 1:10m admin-0 (European parts only)."""

    def __init__(self):
        d = json.loads((CACHE / "ne_10m_admin_0_countries.geojson").read_text())
        self.polys = {}  # cc -> list of (bbox, rings)
        for f in d["features"]:
            cc = f["properties"].get("ISO_A2_EH")
            if cc not in COUNTRIES:
                continue
            g = f["geometry"]
            polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            for p in polys:
                xs = [c[0] for c in p[0]]
                ys = [c[1] for c in p[0]]
                bb = (min(xs), min(ys), max(xs), max(ys))
                if bb[2] < -11 or bb[0] > 18 or bb[3] < 35.9 or bb[1] > 61:
                    continue  # overseas territories
                self.polys.setdefault(cc, []).append((bb, p))

    def country(self, lon, lat):
        for cc, plist in self.polys.items():
            for bb, rings in plist:
                if not (bb[0] <= lon <= bb[2] and bb[1] <= lat <= bb[3]):
                    continue
                if _ring_contains(rings[0], lon, lat) and not any(_ring_contains(h, lon, lat) for h in rings[1:]):
                    return cc
        return None

    def bbox_touches(self, w, s, e, n, ccs=COUNTRIES):
        """True if the box overlaps any polygon bbox of the given countries (coarse)."""
        for cc in ccs:
            for bb, _ in self.polys.get(cc, []):
                if bb[0] <= e and bb[2] >= w and bb[1] <= n and bb[3] >= s:
                    # finer: sample a grid of points inside the tile
                    for i in range(7):
                        for j in range(7):
                            x = w + (e - w) * (i + 0.5) / 7
                            y = s + (n - s) * (j + 0.5) / 7
                            if self.country(x, y) in ccs:
                                return True
        return False


def simplify(pts, tol_km):
    """Douglas–Peucker on [lon, lat] points with an equirectangular approximation."""
    if len(pts) < 3:
        return pts
    lat0 = math.radians(sum(p[1] for p in pts) / len(pts))
    kx, ky = 111.32 * math.cos(lat0), 110.57
    xy = [(p[0] * kx, p[1] * ky) for p in pts]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = xy[a]
        bx, by = xy[b]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            if L2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
                d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if d > best:
                best, bi = d, i
        if best > tol_km:
            keep[bi] = True
            stack.append((a, bi))
            stack.append((bi, b))
    return [p for p, k in zip(pts, keep) if k]
