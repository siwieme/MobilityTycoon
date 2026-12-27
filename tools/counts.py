"""Real passenger counts per station.

All figures are converted to journeys that START at the station on an average weekday.
 - Belgium: NMBS/SNCB "2025 Reizigersaantallen" (weekday / Saturday / Sunday; journey starts and boardings)
 - France: SNCF frequentation-gares, Switzerland: SBB passagierfrequenz, Great Britain: ORR table 1410
 - national: yearly rail passengers (Eurostat rail_pa_total) used to scale estimates elsewhere
"""
import csv
import re
import subprocess

import ods_rows
from geo import CACHE, hav

NMBS_ROW = re.compile(r"^\s*(\S.*?)\s{2,}" + r"\s+".join([r"([\d.]+)"] * 6) + r"\s*$")


def norm(n):
    n = n.lower()
    for a, b in (("é", "e"), ("è", "e"), ("ê", "e"), ("ë", "e"), ("ü", "u"), ("ö", "o"), ("ä", "a"), ("î", "i"), ("ô", "o"),
                 ("â", "a"), ("ç", "c"), ("sint", "st"), ("saint", "st"), ("centraal", "c"), ("central", "c")):
        n = n.replace(a, b)
    return re.sub(r"[^a-z0-9]", "", n)


# NMBS name -> OSM name, where spelling differs too much to match automatically
ALIAS = {"Beveren(Waas)": "Beveren", "Sint-Gillis(Dendermonde)": "Sint-Gillis", "Ville-Pommeroeul": "Ville-Pommerœul",
         "Brussels Airport - Zaventem": "Brussels Airport-Zaventem"}


class Counts:
    def __init__(self, national):
        self.national = national
        self.nmbs = self._nmbs()
        self.sncf = {}
        with (CACHE / "sncf_frequentation.csv").open(encoding="utf-8-sig") as f:
            for r in csv.DictReader(f, delimiter=";"):
                uic = (r["code_uic_complet"] or "").strip()
                if uic:
                    self.sncf[uic[:7]] = float(r["total_voyageurs_2025"] or 0) / 730
        self.sbb = {}
        with (CACHE / "sbb.csv").open(encoding="utf-8-sig") as f:
            rows = sorted(csv.DictReader(f, delimiter=";"), key=lambda r: r["jahr_annee_anno"])
        for r in rows:  # later years overwrite earlier ones; figures count people getting on and off
            wd, we = float(r["dwv_tmjo_tfm"] or 0), float(r["dnwv_tmjno_tmgnl"] or 0)
            if wd:
                self.sbb[str(int(float(r["uic"])))[:7]] = (wd / 2, round(we / wd, 2))
        self.orr, self.crs = {}, {}
        sheet = ods_rows.sheets(CACHE / "orr1410.ods")["1410_Entries_Exits_Interchanges"]
        for r in ods_rows.rows(sheet, 20):
            if len(r) > 14 and re.fullmatch(r"[A-Z]{3}", r[14]) and r[4].isdigit():
                self.orr[r[14]] = float(r[4]) / 2 / 325
                self.crs[norm(re.sub(r"\(.*?\)", "", r[0]))] = r[14]
                self.crs[norm(r[0])] = r[14]

    def crs_of(self, name):
        """British station code by name, for map stations that carry no code."""
        for n in (name, re.sub(r"\(.*?\)", "", name), "London " + name, re.sub(r"^London ", "", name),
                  name.replace("&", "and"), name.replace(" and ", " & "), re.sub(r" (Railway )?Station$", "", name)):
            if norm(n) in self.crs:
                return self.crs[norm(n)]
        return ""

    @staticmethod
    def _nmbs():
        txt = CACHE / "nmbs2025.txt"
        if not txt.exists():
            subprocess.run(["pdftotext", "-layout", str(CACHE / "nmbs2025.pdf"), str(txt)], check=True)
        out = {}
        for line in txt.read_text().splitlines():
            m = NMBS_ROW.match(line)
            if m:
                name = re.sub(r"\s*\*", "", m.group(1)).strip()
                out[name] = [int(x.replace(".", "")) for x in m.groups()[1:]]
        return out

    def match_belgium(self, stations):
        be = [s for s in stations.values() if s["cc"] == "BE"]
        index = {}
        for s in be:
            for n in s["names"]:
                for part in [n, *n.split(" - ")]:
                    index.setdefault(norm(part), []).append(s)
        missing = []
        for name, v in self.nmbs.items():
            cands = []
            for part in [ALIAS.get(name, name), *name.split(" / "), *name.split(" - ")]:
                cands = cands or index.get(norm(part), [])
            cands = [s for s in cands if s["src"] is None]
            if not cands:
                missing.append(name)
                continue
            s = min(cands, key=lambda s: s["halt"])
            s.update(pax=v[0], src="nmbs", brd=v[3], sat=round(v[1] / max(1, v[0]), 2), sun=round(v[2] / max(1, v[0]), 2))
        got = sum(s["pax"] for s in be if s["src"] == "nmbs")
        print(f"NMBS: {len(self.nmbs)} stations, {sum(v[0] for v in self.nmbs.values()):,} weekday starts; "
              f"matched {got:,}; missing {missing}")
