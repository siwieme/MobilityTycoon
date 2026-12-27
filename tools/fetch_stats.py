#!/usr/bin/env python3
"""Fetch the statistics that tools/build_data.py needs into tools/.cache. Existing files are kept.

The NMBS counts are published as a PDF: save it yourself as tools/.cache/nmbs2025.pdf (needs `pdftotext`).
"""
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from geo import CACHE, UA  # noqa: E402

EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/avia_par_{}?format=JSON&time=2024&freq=A&unit=PAS&tra_meas=PAS_CRD"
FILES = {
    "sncf_frequentation.csv": "https://ressources.data.sncf.com/api/explore/v2.1/catalog/datasets/frequentation-gares/exports/csv?delimiter=%3B",
    "sbb.csv": "https://data.sbb.ch/api/explore/v2.1/catalog/datasets/passagierfrequenz/exports/csv?delimiter=%3B",
    "orr1410.ods": "https://dataportal.orr.gov.uk/media/1907/table-1410-passenger-entries-and-exits-and-interchanges-by-station.ods",
    "airports.csv": "https://davidmegginson.github.io/ourairports-data/airports.csv",
    "runways.csv": "https://davidmegginson.github.io/ourairports-data/runways.csv",
    "ne_10m_admin_0_countries.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson",
    **{f"avia_{c}.json": EUROSTAT.format(c) for c in ("be", "nl", "lu", "de", "fr", "es", "pt", "at", "ch", "uk")},
    **{f"gn_{c}.zip": f"https://download.geonames.org/export/dump/{c}.zip" for c in ("BE", "NL", "LU", "DE", "FR", "ES", "PT", "AT", "CH", "GB")},
}


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, url in FILES.items():
        p = CACHE / name
        if p.exists():
            continue
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=120) as r:
            p.write_bytes(r.read())
        print(f"{name}: {p.stat().st_size // 1024} KB")
    if not (CACHE / "nmbs2025.pdf").exists():
        print("still needed: tools/.cache/nmbs2025.pdf")


if __name__ == "__main__":
    main()
