#!/usr/bin/env python3
"""Draws the Hangar Demo's way signs: the choice targets that pick a way (ahead, left, right).

    python3 packages/art/signs.py

Writes packs/hangar-demo/assets/sheets/signs.png and signs-sheet.json. A dark board with an amber rim and
a white arrow: no strong red or green, which the laser detector would see.
"""
import json
import os

from PIL import Image, ImageDraw

PACK = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../packs/hangar-demo')
F = 256
SS = 4  # drawn this much larger, then scaled down for smooth edges
NAMES = ['ahead', 'left', 'right']


def sign(direction: str) -> Image.Image:
    s = F * SS
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    m = 10 * SS
    d.rounded_rectangle([m, m, s - m, s - m], radius=28 * SS, fill=(236, 178, 64, 255))
    i = m + 14 * SS
    d.rounded_rectangle([i, i, s - i, s - i], radius=18 * SS, fill=(34, 38, 46, 255))
    c, u = s / 2, s / 256
    # An arrow pointing up, turned for left and right.
    pts = [(-22, 70), (22, 70), (22, -10), (58, -10), (0, -72), (-58, -10), (-22, -10)]
    turn = {'ahead': lambda x, y: (x, y), 'left': lambda x, y: (y, -x), 'right': lambda x, y: (-y, x)}[direction]
    d.polygon([(c + turn(x, y)[0] * u, c + turn(x, y)[1] * u) for x, y in pts], fill=(244, 244, 240, 255))
    return im.resize((F, F), Image.LANCZOS)


def main():
    sheet = Image.new('RGBA', (F * len(NAMES), F), (0, 0, 0, 0))
    for i, n in enumerate(NAMES):
        sheet.paste(sign(n), (i * F, 0))
    sheet.save(os.path.join(PACK, 'assets/sheets/signs.png'), optimize=True)
    meta = {'schema': 1, 'id': 'signs-sheet', 'image': 'assets/sheets/signs.png',
            'grid': {'cols': len(NAMES), 'rows': 1, 'frame_w': F, 'frame_h': F},
            'animations': {n: {'frames': [i], 'fps': 1} for i, n in enumerate(NAMES)}}
    with open(os.path.join(PACK, 'assets/sheets/signs-sheet.json'), 'w') as f:
        json.dump(meta, f, indent=2)
        f.write('\n')


if __name__ == '__main__':
    main()
