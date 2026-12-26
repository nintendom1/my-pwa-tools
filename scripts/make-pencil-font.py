"""Draws the handwriting of "Fill in the blank" in pencil: three copies of Gaegu Bold whose outlines
stray a little, each in its own way, and a tile of paper grain. The tool shows the copies in turn.
An SVG filter can do the same live, but blocked iOS Safari for about 330 ms per drawing.

Run: pip install fonttools brotli, then
python3 scripts/make-pencil-font.py gaegu-latin-700-normal.woff2   (from @fontsource/gaegu)
"""

import math
import random
import struct
import sys
import zlib
from pathlib import Path

from fontTools.misc.bezierTools import quadraticPointAtT
from fontTools.pens.basePen import decomposeQuadraticSegment
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

OUT = Path(__file__).parent.parent / "src/tools/fill-in-the-blank"
DRAWINGS = 3
PAPER = bytes.fromhex("fbf7ec")  # as in fill-in-the-blank.css
SPACING = 0.035  # between outline points, in em
# How far an outline strays and over what distance, in em: the wobble, then the rough edge.
WAVES = [(0.016, 0.62), (0.008, 0.27), (0.0045, 0.075)]


def stray(rng):
    """A smooth random shift for any point of one glyph."""
    waves = []
    for size, length in WAVES:
        for _ in range(3):
            angle = rng.uniform(0, math.tau)
            k = math.tau / (length * rng.uniform(0.75, 1.3))
            waves.append((size / 3, k * math.cos(angle), k * math.sin(angle), *(rng.uniform(0, math.tau) for _ in "xy")))

    def shift(x, y):
        dx = sum(s * math.sin(kx * x + ky * y + a) for s, kx, ky, a, _ in waves)
        dy = sum(s * math.sin(kx * x + ky * y + b) for s, kx, ky, _, b in waves)
        return x + dx * 1.7, y + dy * 1.7

    return shift


def contours(glyph_set, name, em):
    """The glyph's outlines as evenly spaced points."""
    pen = DecomposingRecordingPen(glyph_set)
    glyph_set[name].draw(pen)
    points, here = [], None

    def line(a, b, at):
        steps = max(1, round(math.dist(a, b) / (SPACING * em)))
        points.extend(at(i / steps) for i in range(1, steps + 1))

    def straight(a, b):
        line(a, b, lambda t: (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))

    for op, args in pen.value:
        if op == "moveTo":
            points, here = [], args[0]
        elif op == "lineTo":
            straight(here, args[0])
            here = args[0]
        elif op == "qCurveTo":
            if args[-1] is None:  # only curve points: start halfway between two of them
                (ax, ay), (bx, by) = args[-2], args[0]
                here = ((ax + bx) / 2, (ay + by) / 2)
                args = (*args[:-1], here)
            for control, end in decomposeQuadraticSegment(args):
                line(here, end, lambda t, a=here, c=control, b=end: quadraticPointAtT(a, c, b, t))
                here = end
        elif op == "closePath":
            if points and math.dist(here, points[0]) > SPACING * em:
                straight(here, points[0])
            if len(points) > 2:
                yield points


def draw(source, number):
    font = TTFont(source)
    em = font["head"].unitsPerEm
    glyph_set = font.getGlyphSet()
    drawn = {}
    for name in font.getGlyphOrder():
        shift = stray(random.Random(f"{number} {name}"))
        pen = TTGlyphPen(None)
        for points in contours(glyph_set, name, em):
            moved = [shift(x / em, y / em) for x, y in points]
            # Curve points only, which rounds the outline as a pencil does.
            pen.qCurveTo(*((round(x * em), round(y * em)) for x, y in moved), None)
            pen.closePath()
        drawn[name] = pen.glyph()
    for name, glyph in drawn.items():
        font["glyf"][name] = glyph
    for table in ("fpgm", "prep", "cvt ", "gasp"):  # hints for the old outlines
        if table in font:
            del font[table]
    for record in font["name"].names:
        if record.nameID in (1, 3, 4, 6, 16):
            record.string = f"Gaegu{'' if record.nameID == 6 else ' '}Pencil{number}"
    font.flavor = "woff2"
    font.save(OUT / f"gaegu-pencil-{number}.woff2")


def grain(path, size=128):
    """A repeating tile of specks in the color of the paper, to lay over the ink. Two bits per pixel."""
    rng = random.Random(9)
    noise = [[rng.random() for _ in range(size)] for _ in range(size)]
    alphas = [0, 50, 105, 160]
    rows = b""
    for y in range(size):
        row = bytearray(size // 4)
        for x in range(size):
            near = noise[y][x - 1] + noise[y - 1][x] + noise[y][(x + 1) % size] + noise[(y + 1) % size][x]
            value = noise[y][x] * 0.5 + near * 0.125
            level = 0 if value < 0.55 else 1 if value < 0.64 else 2 if value < 0.75 else 3
            row[x // 4] |= level << (6 - 2 * (x % 4))
        rows += b"\0" + bytes(row)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", size, size, 2, 3, 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"PLTE", PAPER * 4)
        + chunk(b"tRNS", bytes(alphas))
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b"")
    )


for n in range(1, DRAWINGS + 1):
    draw(sys.argv[1], n)
grain(OUT / "grain.png")
