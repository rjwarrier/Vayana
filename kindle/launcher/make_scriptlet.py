"""Build Vayana.sh, the Kindle home-screen tile that opens KOReader on the Vayana library.

Run from the repository root:  python kindle/launcher/make_scriptlet.py
It draws the cover from the Vayana mark (vayana-icon.svg) and writes kindle/launcher/Vayana.sh.
"""
import base64
import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
OUT = HERE / "Vayana.sh"
# Same proportions as KOReader's own tile cover, scaled down.
WIDTH, HEIGHT, SCALE = 524, 800, 4

SCRIPT = """#!/bin/sh
# Name: Vayana
# Author: Vayana
# Icon: data:image/png;base64,{icon}
# DontUseFBInk

# Kindle home-screen tile for the Vayana companion: start KOReader and open the Vayana library.
# The plugin opens the library only when this flag is under two minutes old, then removes it.
mkdir -p /mnt/us/koreader/settings
date +%s > /mnt/us/koreader/settings/vayana-open-library
sync

if [ -x /var/local/kmc/bin/kpm ]; then
    /var/local/kmc/bin/kpm launch koreader --asap
else
    cd /mnt/us && UNPACK_DIR=/mnt/us sh koreader/koreader.sh --asap
fi
"""


def font(size):
    for name in ("georgiab.ttf", "georgia.ttf", "seguisb.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def mitred(points, half):
    """Outline of a two-segment stroke with butt ends and a mitre join, as the SVG draws it."""
    (ax, ay), (bx, by), (cx, cy) = points

    def normal(x1, y1, x2, y2):
        dx, dy = x2 - x1, y2 - y1
        length = (dx * dx + dy * dy) ** 0.5
        return -dy / length * half, dx / length * half

    def meet(p1, d1, p2, d2):
        # Intersection of the lines p1 + t*d1 and p2 + u*d2.
        cross = d1[0] * d2[1] - d1[1] * d2[0]
        t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / cross
        return p1[0] + t * d1[0], p1[1] + t * d1[1]

    n1, n2 = normal(ax, ay, bx, by), normal(bx, by, cx, cy)
    d1, d2 = (bx - ax, by - ay), (cx - bx, cy - by)
    side = []
    for sign in (1, -1):
        start = (ax + sign * n1[0], ay + sign * n1[1])
        end = (cx + sign * n2[0], cy + sign * n2[1])
        join = meet(start, d1, end, d2)
        side.append([start, join, end])
    return side[0] + side[1][::-1]


def cover():
    w, h = WIDTH * SCALE, HEIGHT * SCALE
    image = Image.new("L", (w, h), 255)
    draw = ImageDraw.Draw(image)
    # The mark's 80-unit viewBox (14..94), drawn 300 px wide and centred above the name.
    unit = 300 * SCALE / 80
    left, top = (w - 80 * unit) / 2, 130 * SCALE

    def point(x, y):
        return (left + (x - 14) * unit, top + (y - 14) * unit)

    cx, cy = point(54, 31.05)
    r = 12.9859 * unit
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=0)
    chevron = [point(24.93, 46.2225), point(54, 81.4125), point(83.07, 46.2225)]
    draw.polygon(mitred(chevron, 11.475 * unit / 2), fill=0)
    inner = [point(30.4125, 51.195), point(54, 79.6275), point(77.5875, 51.195)]
    draw.line(inner, fill=255, width=max(1, round(1.4025 * unit)))

    title, subtitle = "Vayana", "library"
    big, small = font(96 * SCALE), font(40 * SCALE)
    for text, face, y in ((title, big, 480), (subtitle, small, 600)):
        box = draw.textbbox((0, 0), text, font=face)
        draw.text(((w - (box[2] - box[0])) / 2 - box[0], y * SCALE), text, font=face, fill=0)
    image = image.resize((WIDTH, HEIGHT), Image.LANCZOS)
    data = io.BytesIO()
    image.save(data, "PNG", optimize=True)
    return data.getvalue()


def main():
    png = cover()
    (HERE / "vayana-tile.png").write_bytes(png)
    OUT.write_bytes(SCRIPT.format(icon=base64.b64encode(png).decode("ascii")).encode("ascii"))
    print(f"Wrote {OUT} ({OUT.stat().st_size} bytes, cover {len(png)} bytes)")


if __name__ == "__main__":
    main()
