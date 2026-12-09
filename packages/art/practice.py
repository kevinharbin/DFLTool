#!/usr/bin/env python3
"""Draws the Basic Training pack's targets: a steel practice plate on a post, and a don't-shoot board.

    python3 packages/art/practice.py

Writes packs/basic-training/assets/sheets/practice.png and practice-sheet.json. Each 256 x 256 cell is 2 m
across and 2 m tall, standing on its bottom edge. The plate (amber, with a white centre) is 0.6 m across
at 1.35 m; it rocks when hit and falls back off its post. The board is white with a slate-blue rim and
"DON'T SHOOT" on it, 0.6 by 0.9 m at 1.2 m, and falls back when shot. No strong red or green, which the
laser detector would see.

The actors' hit zones (packs/basic-training/actors/plate.json, no-shoot.json) come from these sizes:
plate centre (0.5, 0.325), radius 0.15 of the cell; its white centre radius 0.06; the board's middle
(0.5, 0.4), 0.3 wide and 0.45 tall.
"""
import json
import os

from PIL import Image, ImageDraw, ImageFont

PACK = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../packs/basic-training')
F = 256
SS = 4  # drawn this much larger, then scaled down for smooth edges
S = F * SS
M = S / 2.0  # pixels per meter (2 m per cell)

AMBER = (236, 178, 64, 255)
AMBER_DARK = (150, 104, 30, 255)
WHITE = (244, 244, 240, 255)
INK = (28, 31, 36, 255)
STEEL = (78, 84, 92, 255)
STEEL_DARK = (48, 52, 58, 255)
SLATE = (70, 92, 140, 255)


def px(m: float) -> float:
    return m * M


def stand(d: ImageDraw.ImageDraw, top: float):
    """A post from the ground up to height top (m), on a flat foot."""
    c = S / 2
    d.rectangle([c - px(0.03), S - px(top), c + px(0.03), S - px(0.04)], fill=STEEL)
    d.rectangle([c - px(0.32), S - px(0.05), c + px(0.32), S - 1], fill=STEEL_DARK)
    d.polygon([(c - px(0.18), S - px(0.05)), (c, S - px(0.22)), (c + px(0.18), S - px(0.05))], fill=STEEL)


def plate(squash: float = 1.0, lean: float = 0.0) -> Image.Image:
    """The plate seen face on (squash 1) to edge on (near 0), falling back about its bottom edge; lean shifts it sideways (m)."""
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    stand(d, 1.05)
    r = 0.3
    # Falling back about its bottom edge at 1.05 m: its face is seen shorter, its middle drops toward it.
    cy = 1.05 + r * squash
    rx, ry = px(r), max(px(0.012), px(r * squash))
    cx, y = S / 2 + px(lean), S - px(cy)
    d.ellipse([cx - rx, y - ry, cx + rx, y + ry], fill=AMBER_DARK)
    d.ellipse([cx - rx * 0.94, y - ry * 0.94, cx + rx * 0.94, y + ry * 0.94], fill=AMBER)
    d.ellipse([cx - rx * 0.5, y - ry * 0.5, cx + rx * 0.5, y + ry * 0.5], fill=INK)
    d.ellipse([cx - rx * 0.4, y - ry * 0.4, cx + rx * 0.4, y + ry * 0.4], fill=WHITE)
    return im.resize((F, F), Image.LANCZOS)


def board(squash: float = 1.0) -> Image.Image:
    """The don't-shoot board, face on (squash 1) to edge on, falling back about its bottom edge."""
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    stand(d, 0.75)
    w, h = 0.6, 0.9
    hh = max(0.02, h * squash)
    x0, x1 = S / 2 - px(w / 2), S / 2 + px(w / 2)
    y1 = S - px(0.75)
    y0 = y1 - px(hh)
    d.rectangle([x0, y0, x1, y1], fill=SLATE)
    b = px(0.05)
    if hh > 0.15:
        d.rectangle([x0 + b, y0 + b * squash, x1 - b, y1 - b * squash], fill=WHITE)
        # The words, squashed with the board.
        font = ImageFont.load_default(size=int(px(0.115)))
        words = Image.new('RGBA', (int(px(w)), int(px(h))), (0, 0, 0, 0))
        wd = ImageDraw.Draw(words)
        for i, line in enumerate(["DON'T", 'SHOOT']):
            wd.text((px(w) / 2, px(h) * (0.38 + 0.26 * i)), line, font=font, fill=INK, anchor='mm', stroke_width=int(px(0.006)), stroke_fill=INK)
        words = words.resize((int(px(w)), max(1, int(px(hh)))), Image.LANCZOS)
        im.alpha_composite(words, (int(x0), int(y0)))
    return im.resize((F, F), Image.LANCZOS)


# Frames: the plate standing, rocking (hit), falling back (die); the board standing and falling back.
FRAMES = [
    lambda: plate(),
    lambda: plate(0.96, 0.03),
    lambda: plate(0.96, -0.03),
    lambda: plate(0.75),
    lambda: plate(0.45),
    lambda: plate(0.18),
    lambda: plate(0.04),
    lambda: board(),
    lambda: board(0.7),
    lambda: board(0.4),
    lambda: board(0.15),
    lambda: board(0.03),
]
ANIMS = {
    'plate': {'frames': [0], 'fps': 1},
    'plate-hit': {'frames': [1, 2, 0], 'fps': 14},
    'plate-fall': {'frames': [3, 4, 5, 6], 'fps': 14},
    'board': {'frames': [7], 'fps': 1},
    'board-fall': {'frames': [8, 9, 10, 11], 'fps': 14},
}
COLS = 6


def main():
    rows = (len(FRAMES) + COLS - 1) // COLS
    sheet = Image.new('RGBA', (F * COLS, F * rows), (0, 0, 0, 0))
    for i, f in enumerate(FRAMES):
        sheet.paste(f(), ((i % COLS) * F, (i // COLS) * F))
    # Edges scaled down from transparent leave near-invisible pixels of any colour: clear them.
    a = sheet.getchannel('A').point(lambda v: 0 if v < 24 else v)
    sheet.putalpha(a)
    sheet = Image.composite(sheet, Image.new('RGBA', sheet.size, (0, 0, 0, 0)), a)
    sheet.save(os.path.join(PACK, 'assets/sheets/practice.png'), optimize=True)
    meta = {'schema': 1, 'id': 'practice-sheet', 'image': 'assets/sheets/practice.png',
            'grid': {'cols': COLS, 'rows': rows, 'frame_w': F, 'frame_h': F},
            'animations': ANIMS}
    with open(os.path.join(PACK, 'assets/sheets/practice-sheet.json'), 'w') as f:
        json.dump(meta, f, indent=2)
        f.write('\n')


if __name__ == '__main__':
    main()
