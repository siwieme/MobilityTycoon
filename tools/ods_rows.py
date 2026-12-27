"""Minimal .ods reader (stdlib only): yields rows of strings for one sheet."""
import sys
import zipfile
import xml.etree.ElementTree as ET

T = "{urn:oasis:names:tc:opendocument:xmlns:table:1.0}"
X = "{urn:oasis:names:tc:opendocument:xmlns:text:1.0}"
O = "{urn:oasis:names:tc:opendocument:xmlns:office:1.0}"


def sheets(path):
    root = ET.fromstring(zipfile.ZipFile(path).read("content.xml"))
    return {t.get(T + "name"): t for t in root.iter(T + "table")}


def rows(table, max_cols=60):
    for r in table.iter(T + "table-row"):
        out = []
        for c in r:
            if c.tag not in (T + "table-cell", T + "covered-table-cell"):
                continue
            n = min(int(c.get(T + "number-columns-repeated", "1")), max_cols)
            v = c.get(O + "value")
            if v is None:
                v = " ".join("".join(p.itertext()) for p in c.iter(X + "p"))
            out.extend([v] * n)
            if len(out) >= max_cols:
                break
        if any(out):
            yield out[:max_cols]


if __name__ == "__main__":
    for name, t in sheets(sys.argv[1]).items():
        print("##", name)
        for i, r in enumerate(rows(t)):
            if i > 8:
                break
            print(i, [c[:40] for c in r[:30]])
