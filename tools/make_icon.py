#!/usr/bin/env python3
"""App icon: four lines, one per way to travel, meeting in one station."""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
INK = "#0e151f"
LINES = [("#6ea8fe", 150), ("#6bd6b6", 220), ("#f6b84b", 290), ("#f27d96", 360)]
W = 40


def svg():
    s = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="{INK}"/>',
         '<clipPath id="c"><rect width="512" height="512" rx="96"/></clipPath><g clip-path="url(#c)">']
    s += [f'<rect x="0" y="{y - W // 2}" width="512" height="{W}" fill="{c}"/>' for c, y in LINES]
    s.append('</g><rect x="196" y="100" width="120" height="310" rx="60" fill="#fff"/><rect x="224" y="128" width="64" height="254" rx="32" fill="' + INK + '"/></svg>')
    (OUT / "icon.svg").write_text("".join(s))


def png(size):
    k = 4 * size / 512
    im = Image.new("RGB", (4 * size, 4 * size), INK)
    d = ImageDraw.Draw(im)
    r = lambda *v: [x * k for x in v]
    for c, y in LINES:
        d.rectangle(r(0, y - W / 2, 512, y + W / 2), fill=c)
    d.rounded_rectangle(r(196, 100, 316, 410), 60 * k, fill="#fff")
    d.rounded_rectangle(r(224, 128, 288, 382), 32 * k, fill=INK)
    im.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")


OUT.mkdir(parents=True, exist_ok=True)
svg()
png(192)
png(512)
