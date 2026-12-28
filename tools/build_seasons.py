"""Builds src/sim/season-data.ts: school holidays per country and monthly passengers per airport.

  python3 -I tools/build_seasons.py <folder with downloads>

The folder holds, per country, `t<CC>.json` (2025) and `s<CC>.json` (2026-2027) from
https://openholidaysapi.org/SchoolHolidays (ODbL), and `air24.json` / `air19.json` from Eurostat avia_paoa (CC BY 4.0).
The United Kingdom is not in OpenHolidays; its usual school calendar is written out below.
"""
import json
import sys
from datetime import date, timedelta
from pathlib import Path

SRC = Path(sys.argv[1])
ROOT = Path(__file__).resolve().parent.parent
FIRST, LAST = date(2025, 1, 1), date(2027, 12, 31)

# how many people live in each region with its own dates, in millions
W = {
    "BE": {"NL": 0.58, "FR": 0.41, "DE": 0.01},
    "DE": dict(NW=18, BY=13.4, BW=11.3, NI=8.1, HE=6.4, SN=4.1, RP=4.2, BE=3.7, SH=3, BB=2.6, ST=2.2, TH=2.1, HH=1.9, MV=1.6, SL=1, HB=0.7),
    "ES": dict(AN=8.6, CT=7.9, MD=6.9, VC=5.2, GA=2.7, CL=2.4, PV=2.2, CN=2.2, CM=2.1, MC=1.55, AR=1.34, IB=1.2, EX=1.05, AS=1, NC=0.67, CB=0.59, RI=0.32),
    "FR": dict(ZA=18, ZB=23, ZC=24),
    "AT": {"WI": 2, "NÖ": 1.72, "OÖ": 1.53, "SM": 1.27, "TI": 0.77, "KÄ": 0.57, "SB": 0.57, "VA": 0.41, "BL": 0.3},
    "CH": dict(ZH=1.58, BE=1.05, VD=0.83, AG=0.71, SG=0.52, GE=0.51, LU=0.42, TI=0.35, VS=0.36, FR=0.33, BL=0.29, TG=0.29, SO=0.28, GR=0.2, BS=0.2, NE=0.18, SZ=0.16, ZG=0.13, SH=0.08, JU=0.07, AR=0.06, NW=0.04, GL=0.04, OW=0.04, UR=0.04, AI=0.02),
    "NL": dict(N=0.39, M=0.33, Z=0.28),
}
D = date.fromisoformat


def regions(cc, row):
    """Which of our regions a row of the download is about; everybody when it names none."""
    codes = [x["code"] for x in row.get("subdivisions", []) + row.get("groups", [])]
    if cc not in W:
        return {""}
    if not codes:
        return set(W[cc])
    if cc == "NL":
        # rows list municipalities, and some belong to another zone than their province: only the outer zones are clear
        name = row["name"][0]["text"]
        if name.startswith(("Christmas", "May")):
            return {"N", "M", "Z"}
        zone = "N" if any(c.startswith("NL-GR") for c in codes) else "Z" if "NL-LI" in codes else "M"
        if name.startswith("Summer"):
            return {zone}
        # in spring and autumn the middle joins the north or the south
        with_south = row["startDate"][:4] != "2027"
        return {"N": {"N"} if with_south else {"N", "M"}, "Z": {"Z"}, "M": {"M", "Z"}}[zone]
    return {c.split("-")[1] for c in codes} & set(W[cc])


def easter(y):
    a, b, c = y % 19, y // 100, y % 100
    h = (19 * a + b - b // 4 - (b - (b + 8) // 25 + 1) // 3 + 15) % 30
    k = (32 + 2 * (b % 4) + 2 * (c // 4) - h - c % 4) % 7
    m = (a + 11 * h + 22 * k) // 451
    return date(y, (h + k - 7 * m + 114) // 31, (h + k - 7 * m + 114) % 31 + 1)


def same_day(d, year):
    """The matching day in another year: from February to mid June relative to Easter, otherwise the same weekday nearby."""
    if date(d.year, 2, 1) <= d <= date(d.year, 6, 10):
        x = easter(year) + (d - easter(d.year))
        if x.year == year and x >= date(year, 2, 1):
            return x
    x = date(year, d.month, min(d.day, 28) if d.month == 2 else d.day)
    return x + timedelta(days=(d.weekday() - x.weekday() + 3) % 7 - 3)


def britain():
    out = []
    for a, b, w in [("2025-12-20", "2026-01-04", 1), ("2026-02-14", "2026-02-22", 0.9), ("2026-03-28", "2026-04-12", 1), ("2026-05-23", "2026-05-31", 0.9),
                    ("2026-07-22", "2026-08-31", 0.9), ("2026-06-27", "2026-08-16", 0.1), ("2026-10-24", "2026-11-01", 0.9), ("2026-12-19", "2027-01-03", 1),
                    ("2027-02-13", "2027-02-21", 0.9), ("2027-03-25", "2027-04-11", 1), ("2027-05-29", "2027-06-06", 0.9), ("2027-07-22", "2027-08-31", 0.9),
                    ("2027-06-26", "2027-08-15", 0.1), ("2027-10-23", "2027-10-31", 0.9), ("2027-12-18", "2027-12-31", 1)]:
        out.append((D(a), D(b), w))
    return out


def country(cc):
    """Share of pupils on holiday for every day, None where nothing is published yet."""
    days = {FIRST + timedelta(days=i): 0.0 for i in range((LAST - FIRST).days + 1)}
    if cc == "GB":
        for a, b, w in britain():
            for i in range((b - a).days + 1):
                if a + timedelta(days=i) in days:
                    days[a + timedelta(days=i)] += w
        return days
    rows = []
    for f in ("t", "s"):
        p = SRC / f"{f}{cc}.json"
        if p.exists():
            rows += json.loads(p.read_text())
    w = W.get(cc, {"": 1})
    off = {c: set() for c in w}
    known = {c: FIRST for c in w}
    for r in rows:
        if r["type"] != "School":
            continue
        a, b = D(r["startDate"]), D(r["endDate"])
        if cc == "NL" and r["name"][0]["text"].startswith("Spring"):
            b = min(b, a + timedelta(days=8))  # one row ends a month too late; it is always one week
        for c in regions(cc, r):
            known[c] = max(known[c], b)
            off[c] |= {a + timedelta(days=i) for i in range((b - a).days + 1)}
    # what a region has not published yet follows its year before
    for c in w:
        for d in sorted(days):
            if d > known[c] and same_day(d, d.year - 1) in off[c]:
                off[c].add(d)
    if cc == "BE":  # all communities share the Christmas holidays; only one has published those of 2027
        for c in ("FR", "DE"):
            off[c] = {d for d in off[c] if d < date(2027, 12, 1)} | {d for d in off["NL"] if d >= date(2027, 12, 1)}
    total = sum(w.values())
    for d in days:
        days[d] = sum(w[c] for c in w if d in off[c]) / total
    return days


def pack(cc):
    """One digit per day (0-9: tenths of the pupils, 9 = all) as letter+length runs."""
    days = country(cc)
    s = [min(9, round(days[d] * 9)) for d in sorted(days) if d.year >= 2026]
    out, i = "", 0
    while i < len(s):
        j = i
        while j < len(s) and s[j] == s[i]:
            j += 1
        out += "abcdefghij"[s[i]] + str(j - i)
        i = j
    print(cc, "".join(str(s[k]) for k in range(0, 730, 7)), round(sum(s) / 9 / 2), "days a year")
    return out


def airports():
    have = {a["icao"]: a["id"] for a in json.loads((ROOT / "public/data/airports.json").read_text())}
    out = {}
    for f in ("air19.json", "air24.json"):  # the United Kingdom only reported up to 2019
        d = json.loads((SRC / f).read_text())
        n = d["size"]
        codes = d["dimension"]["rep_airp"]["category"]["index"]
        sch = d["dimension"]["schedule"]["category"]["index"]["TOTAL"]
        for code, i in codes.items():
            iata = have.get(code.split("_")[-1])
            v = [d["value"].get(str((i * n[4] + sch) * n[5] * n[6] + m)) for m in range(12)]
            if not iata or any(x is None for x in v) or sum(v) < 60_000:
                continue
            per_day = [x / k for x, k in zip(v, [31, 28.5, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])]
            avg = sum(per_day) / 12
            out[iata] = [round(x / avg * 100) for x in per_day]
    print(len(out), "airports of", len(have), {k: out.get(k) for k in ("BRU", "PMI", "INN", "GVA", "MAD", "LHR")})
    return out


hol = {cc: pack(cc) for cc in ("BE", "NL", "LU", "DE", "FR", "ES", "PT", "AT", "CH", "GB")}
air = airports()
text = "// Generated by tools/build_seasons.py. School holidays: OpenHolidays API (ODbL). Airports: Eurostat avia_paoa (CC BY 4.0).\n"
text += "/** Share of pupils on holiday per day from 1 January 2026 to 31 December 2027: letter a-j for 0-9 ninths, then the number of days. */\n"
text += "export const SCHOOL: Record<string, string> = {\n" + "".join(f"  {k}: '{v}',\n" for k, v in hol.items()) + "};\n"
text += "/** Passengers per day in each month, 100 = average over the year. */\n"
text += "export const AIR: Record<string, number[]> = {\n" + "".join(f"  {k}: {json.dumps(v)},\n" for k, v in sorted(air.items())) + "};\n"
(ROOT / "src/sim/season-data.ts").write_text(text)
