#!/usr/bin/env python3
"""Recolours the health pack's cross from red to cyan, in both packs that have it.

    python3 packages/art/health-pack.py

The laser detector looks for red, so a red cross on screen could be taken for shots. Each pixel of
assets/sheets/health-pack.png is a blend of the case's white and the cross's colour (soft edges included):
this keeps the blend and changes the colour to CROSS, the cyan the other pickups' rings use. Pixels that
are already not red are left as they are, so running it twice changes nothing. The 3D model's cross
(src/props3d.js) is the same colour.
"""
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
FILES = [os.path.join(HERE, f'../../packs/{p}/assets/sheets/health-pack.png') for p in ('hangar-demo', 'basic-training')]
WHITE = (244, 244, 244)
RED = (214, 40, 40)
CROSS = (32, 168, 200)


def recolour(path: str):
    im = Image.open(path).convert('RGBA')
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a == 0 or r - g < 30:
                continue
            # How far from the white toward the red this pixel is.
            t = max(0.0, min(1.0, (WHITE[1] - g) / (WHITE[1] - RED[1])))
            px[x, y] = tuple(round(WHITE[i] + (CROSS[i] - WHITE[i]) * t) for i in range(3)) + (a,)
    im.save(path, optimize=True)


if __name__ == '__main__':
    for f in FILES:
        recolour(f)
        print('recoloured', os.path.relpath(f, os.path.join(HERE, '../..')))
