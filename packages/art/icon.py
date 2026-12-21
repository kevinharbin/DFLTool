"""Draws the app icon (a gun-sight ring on dark ground) for the web app manifest.

Usage: python3 packages/art/icon.py
Writes packages/app/public/icons/icon-192.png and icon-512.png. The sight stays inside the
middle 60% so the same image works as a maskable icon (Android crops to a circle or squircle).
Amber, not red or green, so the icon passes the laser colour rule.
"""
from pathlib import Path
from PIL import Image, ImageDraw

BG = (11, 13, 16)
AMBER = (232, 176, 74)
OUT = Path(__file__).resolve().parents[1] / 'app' / 'public' / 'icons'


def draw(size: int) -> Image.Image:
    s = 4  # draw large, then shrink for smooth edges
    n = size * s
    im = Image.new('RGB', (n, n), BG)
    d = ImageDraw.Draw(im)
    c = n / 2
    r = n * 0.26
    w = round(n * 0.045)
    d.ellipse((c - r, c - r, c + r, c + r), outline=AMBER, width=w)
    gap, end = r * 0.45, r * 1.15
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        x0, y0, x1, y1 = c + dx * gap, c + dy * gap, c + dx * end, c + dy * end
        d.line((min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)), fill=AMBER, width=w)
    dot = n * 0.035
    d.ellipse((c - dot, c - dot, c + dot, c + dot), fill=AMBER)
    return im.resize((size, size), Image.LANCZOS)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        draw(size).save(OUT / f'icon-{size}.png', optimize=True)
        print(OUT / f'icon-{size}.png')
