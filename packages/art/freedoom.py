#!/usr/bin/env python3
"""
Converts Freedoom's sprites, status bar faces, a switch, wall and floor textures and sound effects for
packs/relay-station.

Usage:
  git clone --depth 1 https://github.com/freedoom/freedoom.git /some/where/freedoom
  python3 packages/art/freedoom.py /some/where/freedoom

Freedoom is under a BSD-style license (its COPYING.adoc, copied into the pack as LICENSE-freedoom.txt).
Only Freedoom's own files are used. Each sheet's frames are placed by the sprite's own offsets (the grAb
chunk: where its feet are), scaled up with no smoothing so the pixels stay square. The laser detector looks
for strong red and green, so red (blood, crests, the brute's skin) turns to a dark slate "coolant", green
lights and armor turn cyan, the thrower's fireballs are cyan and the barrel's blast amber. Gib frames are
left out.

Then run packages/art/core.py to move the new or changed art into the core library (packs/core).
"""
import colorsys, json, os, shutil, struct, subprocess, sys

import numpy as np
from PIL import Image

from loudness import OGG, level, target_for

FD = sys.argv[1] if len(sys.argv) > 1 else sys.exit(__doc__)
PACK = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../packs/relay-station')
SPR, GFX, PAT, SND, FLA = (os.path.join(FD, d) for d in ('sprites', 'graphics', 'patches', 'sounds', 'flats'))
SCALE = 4
FREEDOOM = dict(license='BSD-3-Clause', author='Contributors to the Freedoom project', source='https://github.com/freedoom/freedoom', origin='human')
assets = []


def write_json(rel, obj):
    p = os.path.join(PACK, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w') as f:
        json.dump(obj, f, indent=2)
        f.write('\n')


# ---------- Reading ----------

def grab(path):
    """An image and its offsets: the point (x, y) in it that stands on the ground."""
    raw = open(path, 'rb').read()
    ox = oy = None
    i = 8
    while i < len(raw):
        n, t = struct.unpack('>I4s', raw[i:i + 8])
        if t == b'grAb':
            ox, oy = struct.unpack('>ii', raw[i + 8:i + 16])
        i += 12 + n
    im = Image.open(path).convert('RGBA')
    if ox is None:
        ox, oy = im.width // 2, im.height
    return im, ox, oy


def frame(prefix, letter, angle=1):
    """A sprite frame seen from an angle (1 front, 3 its left side, 5 back, 7 its right side), mirrored when Freedoom draws it from the other side."""
    names = os.listdir(SPR)
    letter = letter.lower()
    for a in (str(angle), '0'):
        if f'{prefix}{letter}{a}.png' in names:
            return grab(os.path.join(SPR, f'{prefix}{letter}{a}.png'))
    for n in names:
        if n.startswith(prefix) and len(n) == 12:
            pairs = (n[4:6], n[6:8])
            if pairs[0] == f'{letter}{angle}':
                return grab(os.path.join(SPR, n))
            if pairs[1] == f'{letter}{angle}':
                im, ox, oy = grab(os.path.join(SPR, n))
                return im.transpose(Image.FLIP_LEFT_RIGHT), im.width - ox, oy
    raise FileNotFoundError(f'{prefix}{letter}{angle}')


# ---------- Color ----------

def recolor(im, extra=None):
    """Strong red to dark slate, strong green to cyan; extra(h, s, v) may change any other pixel."""
    a = np.asarray(im).astype(np.float32) / 255
    out = a.copy()
    rgb = a[..., :3]
    mx, mn = rgb.max(-1), rgb.min(-1)
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # Hue in degrees.
    d = np.maximum(mx - mn, 1e-6)
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    red = ((h < 20) | (h > 330)) & (s > 0.35) & (mx > 0.2)
    green = (h > 75) & (h < 160) & (s > 0.35) & (mx > 0.35)
    def hsv(mask, hue, sat, val):
        idx = np.argwhere(mask)
        for y, x in idx:
            rr, gg, bb = colorsys.hsv_to_rgb(hue(h[y, x]) / 360, sat(s[y, x]), val(mx[y, x]))
            out[y, x, :3] = (rr, gg, bb)
    hsv(red, lambda _: 205, lambda sv: sv * 0.45, lambda v: v * 0.55)
    hsv(green, lambda _: 188, lambda sv: sv, lambda v: v)
    # Orange that still reads as red to the detector (fire, muzzle flashes): to amber.
    orange = ~red & (r * 255 > 150) & (r > 1.6 * np.maximum(g, b))
    hsv(orange, lambda _: 42, lambda sv: sv, lambda v: v)
    if extra:
        rest = ~red & ~green & (a[..., 3] > 0)
        for y, x in np.argwhere(rest):
            c = extra(h[y, x], s[y, x], mx[y, x])
            if c:
                out[y, x, :3] = colorsys.hsv_to_rgb(c[0] / 360, c[1], c[2])
    img = Image.fromarray((out * 255).round().astype(np.uint8), 'RGBA')
    check(img)
    return img


def check(img):
    """No pixel the detector could take for a laser dot (the pack check's laserTint rule)."""
    a = np.asarray(img).astype(int)
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    bad = (al > 0) & (((r > 150) & (r > 1.6 * np.maximum(g, b))) | ((g > 150) & (g > 1.6 * np.maximum(r, b))))
    assert not bad.any(), f'{bad.sum()} strong red or green pixels left'


cyan_fire = lambda h, s, v: (190, min(1, s * 1.1), v) if s > 0.2 else None
amber_fire = lambda h, s, v: (38, s, v) if s > 0.2 else None


# ---------- Sheets ----------

def sheet(name, anims, fps, loops=(), scale=SCALE, extra=None, size=None):
    """Writes assets/sheets/<name>.png and <name>-sheet.json. anims: name -> list of (image, ox, oy). Returns the anchor and cell size."""
    seen, cells = {}, []
    order = {}
    for an, frames in anims.items():
        order[an] = []
        for im, ox, oy in frames:
            key = (im.tobytes(), ox, oy)
            if key not in seen:
                seen[key] = len(cells)
                cells.append((recolor(im, extra), ox, oy))
            order[an].append(seen[key])
    left = max(ox for _, ox, _ in cells)
    right = max(im.width - ox for im, ox, _ in cells)
    up = max(oy for _, _, oy in cells)
    down = max(max(0, im.height - oy) for im, _, oy in cells)
    cw, ch = (left + right + 2, up + down + 2) if size is None else size
    cols = min(8, len(cells))
    rows = (len(cells) + cols - 1) // cols
    out = Image.new('RGBA', (cw * cols * scale, ch * rows * scale))
    ax, ay = (left + 1) if size is None else cw // 2, (up + 1) if size is None else ch - 1
    for k, (im, ox, oy) in enumerate(cells):
        cell = Image.new('RGBA', (cw, ch))
        cell.alpha_composite(im, (ax - ox, ay - oy))
        out.alpha_composite(cell.resize((cw * scale, ch * scale), Image.NEAREST), ((k % cols) * cw * scale, (k // cols) * ch * scale))
    out.save(os.path.join(PACK, f'assets/sheets/{name}.png'), optimize=True)
    write_json(f'assets/sheets/{name}-sheet.json', {
        'schema': 1, 'id': f'{name}-sheet', 'image': f'assets/sheets/{name}.png',
        'grid': {'cols': cols, 'rows': rows, 'frame_w': cw * scale, 'frame_h': ch * scale},
        'animations': {an: {'frames': fr, 'fps': fps.get(an, 8), 'loop': an in loops} for an, fr in order.items()},
    })
    return {'anchor': [round(ax / cw, 4), round(ay / ch, 4)], 'cw': cw, 'ch': ch, 'ax': ax, 'ay': ay}


def bbox(im, ox, oy, info):
    """A frame's opaque box in shares of its cell: [left, top, right, bottom]."""
    x0, y0, x1, y1 = im.getbbox()
    dx, dy = info['ax'] - ox, info['ay'] - oy
    return [(x0 + dx) / info['cw'], (y0 + dy) / info['ch'], (x1 + dx) / info['cw'], (y1 + dy) / info['ch']]


def walker(prefix, walk='ABCD', attack='EF', pain='G', die='HIJKL'):
    """A walking enemy's animations from its frame letters."""
    f = lambda letters, a=1: [frame(prefix, c, a) for c in letters]
    return {
        'idle': f(walk[0]),
        'attack': f(attack) + f(attack[0]),
        'hit': f(pain),
        'die': f(die, 0),
        'move_toward': f(walk, 1),
        'move_away': f(walk, 5),
        'move_left': f(walk, 3),
        'move_right': f(walk, 7),
    }


WALK_FPS = {'idle': 1, 'attack': 6, 'hit': 6, 'die': 8, 'move_toward': 6, 'move_away': 6, 'move_left': 6, 'move_right': 6}
MOVES = ('move_toward', 'move_away', 'move_left', 'move_right')
PICTURE_M = 2 * 10 * 0.5206  # meters the picture is tall at depth 0.5 (10 m, 55 degree field of view)


def enemy(id, name, prefix, sheet_name, meters, letters, files, weak=None, hide=None, **more):
    """An enemy from a walker's frames. weak: its weak spot's (x, y, w, h) in shares of its opaque box (else the head,
    at the top); hide: what its body takes of a hit's damage (else all of it)."""
    anims = walker(prefix, **letters)
    info = sheet(sheet_name, anims, WALK_FPS, loops=MOVES)
    im, ox, oy = anims['idle'][0]
    l, t, r, b = bbox(im, ox, oy, info)
    fh, fw, cx = b - t, r - l, (l + r) / 2
    height = round(meters / PICTURE_M / fh, 4)
    assets.extend({'file': f'assets/sheets/{sheet_name}.png', 'attribution': f'Freedoom sprites {files}, recolored', **FREEDOOM} for _ in [0])
    return {
        'schema': 1, 'id': id, 'kind': 'enemy', 'name': name,
        'sprite': {'sheet': f'{sheet_name}-sheet', 'height': height, 'anchor': info['anchor']},
        'animations': {k: k for k in anims},
        'zones': [
            {'name': 'head', 'shape': 'ellipse', 'box': [round(cx, 3), round(t + fh * 0.1, 3), round(fw * 0.4, 3), round(fh * 0.2, 3)], 'damage_mult': 2, 'score_mult': 2, 'weak': True}
            if weak is None else
            {'name': 'mouth', 'shape': 'ellipse', 'box': [round(l + fw * weak[0], 3), round(t + fh * weak[1], 3), round(fw * weak[2], 3), round(fh * weak[3], 3)], 'damage_mult': 2, 'score_mult': 2, 'weak': True},
            {'name': 'body', 'shape': 'rect', 'box': [round(cx, 3), round(t + fh * 0.6, 3), round(fw * (0.6 if weak is None else 0.85), 3), round(fh * 0.8, 3)],
             **({'damage_mult': hide} if hide is not None else {})},
        ],
        'effects': {'hit': 'spark', 'die': 'burst'},
        **more,
    }


def main():
    os.makedirs(os.path.join(PACK, 'assets/sheets'), exist_ok=True)
    actors = {}
    actors['trooper'] = enemy('trooper', 'Husk trooper', 'poss', 'trooper', 1.8, {}, 'POSS A-H, I-L',
        health=2, points=100,
        attack={'type': 'telegraph', 'delay': 1.6, 'damage': 8, 'telegraph_sfx': 'trooper-aim', 'accuracy': 0.8, 'moving_accuracy': 0.5},
        sounds={'spawn': 'trooper-sight', 'hit': 'trooper-pain', 'die': 'trooper-die'},
        drops=[{'pickup': 'grenade', 'chance': 0.15}])
    actors['gunner'] = enemy('gunner', 'Husk gunner', 'spos', 'gunner', 1.8, {}, 'SPOS A-L',
        health=3, points=150,
        attack={'type': 'telegraph', 'delay': 0.9, 'damage': 18, 'telegraph_sfx': 'gunner-aim', 'accuracy': 0.85, 'moving_accuracy': 0.5, 'repeat': 2.6},
        sounds={'spawn': 'trooper-sight', 'hit': 'trooper-pain', 'die': 'trooper-die'},
        drops=[{'pickup': 'shotgun', 'chance': 0.3}])
    actors['wisp'] = enemy('wisp', 'Wisp', 'troo', 'wisp', 1.9, {'attack': 'EFG', 'pain': 'H', 'die': 'IJKLM'}, 'TROO A-M',
        health=3, points=150, movement={'type': 'walk'},
        attack={'type': 'projectile', 'delay': 2.0, 'damage': 10, 'repeat': 3, 'projectile': {'actor': 'ember', 'speed': 0.45}, 'accuracy': 0.7, 'moving_accuracy': 0.5, 'telegraph_sfx': 'wisp-throw'},
        sounds={'spawn': 'wisp-sight', 'hit': 'trooper-pain', 'die': 'wisp-die'})
    actors['brute'] = enemy('brute', 'Brute', 'sarg', 'brute', 1.7, {'attack': 'EFG', 'pain': 'H', 'die': 'IJKLMN'}, 'SARG A-N',
        health=8, points=300,
        attack={'type': 'telegraph', 'delay': 1.4, 'damage': 25, 'telegraph_sfx': 'brute-bite', 'accuracy': 0.9, 'moving_accuracy': 0.5, 'repeat': 3},
        sounds={'spawn': 'brute-sight', 'hit': 'brute-pain', 'die': 'brute-die'},
        drops=[{'pickup': 'medkit', 'chance': 0.25}])
    # The brute's weak spot is its mouth, at the top.
    # The shaft crawler: Outflow's boss, a walking launcher. Its bar shows at the top of the picture.
    actors['crawler'] = enemy('crawler', 'Shaft crawler', 'cybr', 'crawler', 3.4, {'pain': 'G', 'die': 'HIJKLMNOP'}, 'CYBR A-P',
        kind='boss', health=40, points=2000, movement={'type': 'walk'},
        attack={'type': 'projectile', 'delay': 1.6, 'damage': 15, 'repeat': 2.2, 'projectile': {'actor': 'ember', 'speed': 0.5}, 'accuracy': 0.75, 'moving_accuracy': 0.5, 'telegraph_sfx': 'crawler-fire'},
        sounds={'spawn': 'crawler-sight', 'hit': 'brute-pain', 'die': 'crawler-die'})
    # The sump hulk: the secret boss in Outflow's sump, a bloated thing with launcher arms. Its hide takes a
    # quarter of a bullet's damage, so its open mouth (weak spot) or the Breacher's bursts are the way to fell it.
    actors['hulk'] = enemy('hulk', 'Sump hulk', 'fatt', 'hulk', 2.8, {'walk': 'ABCDEF', 'attack': 'GHI', 'pain': 'J', 'die': 'KLMNOPQRST'}, 'FATT A-T',
        weak=(0.5, 0.62, 0.36, 0.34), hide=0.25,
        kind='boss', health=30, points=2500, movement={'type': 'walk'},
        attack={'type': 'projectile', 'delay': 1.4, 'damage': 12, 'repeat': 2.0, 'projectile': {'actor': 'glob', 'speed': 0.42}, 'accuracy': 0.75, 'moving_accuracy': 0.5, 'telegraph_sfx': 'hulk-fire'},
        sounds={'spawn': 'hulk-sight', 'hit': 'hulk-pain', 'die': 'hulk-die'})

    # Ember: the wisp's fireball, cyan.
    ball = {'idle': [frame('bal1', c, 0) for c in 'AB'], 'die': [frame('bal1', c, 0) for c in 'CDE']}
    info = sheet('ember', ball, {'idle': 8, 'die': 12}, loops=('idle',), extra=cyan_fire)
    assets.append({'file': 'assets/sheets/ember.png', 'attribution': 'Freedoom sprites BAL1 A-E, recolored cyan', **FREEDOOM})
    l, t, r, b = bbox(*ball['idle'][0], info)
    actors['ember'] = {'schema': 1, 'id': 'ember', 'kind': 'projectile', 'name': 'Ember', 'sprite': {'sheet': 'ember-sheet', 'height': 0.12, 'anchor': [0.5, 0.5]},
        'animations': {'idle': 'idle', 'die': 'die'}, 'health': 1, 'points': 50,
        'zones': [{'name': 'core', 'shape': 'ellipse', 'box': [round((l + r) / 2, 3), round((t + b) / 2, 3), round((r - l) * 1.2, 3), round((b - t) * 1.2, 3)]}],
        'sounds': {'die': 'ember-burst'}, 'effects': {'die': 'spark'}}

    # Glob: the hulk's shot, a ball of sludge in cyan, bursting like a rocket.
    glob = {'idle': [frame('manf', c, 1) for c in 'AB'], 'die': [frame('misl', c, 0) for c in 'BCD']}
    info = sheet('glob', glob, {'idle': 8, 'die': 12}, loops=('idle',), extra=cyan_fire)
    assets.append({'file': 'assets/sheets/glob.png', 'attribution': 'Freedoom sprites MANF A-B, MISL B-D, recolored cyan', **FREEDOOM})
    l, t, r, b = bbox(*glob['idle'][0], info)
    actors['glob'] = {'schema': 1, 'id': 'glob', 'kind': 'projectile', 'name': 'Sludge glob', 'sprite': {'sheet': 'glob-sheet', 'height': 0.16, 'anchor': [0.5, 0.5]},
        'animations': {'idle': 'idle', 'die': 'die'}, 'health': 1, 'points': 50,
        'zones': [{'name': 'core', 'shape': 'ellipse', 'box': [round((l + r) / 2, 3), round((t + b) / 2, 3), round((r - l) * 1.2, 3), round((b - t) * 1.2, 3)]}],
        'sounds': {'die': 'ember-burst'}, 'effects': {'die': 'spark'}}

    # Barrel: standing, then its blast in amber.
    bar = {'idle': [frame('bar1', c, 0) for c in 'AB'], 'hit': [frame('bar1', 'A', 0)], 'die': [frame('bexp', c, 0) for c in 'ABCDE']}
    info = sheet('barrel', bar, {'idle': 3, 'hit': 8, 'die': 10}, loops=('idle',), extra=amber_fire)
    assets.append({'file': 'assets/sheets/barrel.png', 'attribution': 'Freedoom sprites BAR1 A-B, BEXP A-E, recolored', **FREEDOOM})
    l, t, r, b = bbox(*bar['idle'][0], info)
    actors['barrel'] = {'schema': 1, 'id': 'barrel', 'kind': 'object', 'name': 'Explosive barrel',
        'sprite': {'sheet': 'barrel-sheet', 'height': round(1.05 / PICTURE_M / (b - t), 4), 'anchor': info['anchor']},
        'animations': {'idle': 'idle', 'hit': 'hit', 'die': 'die'}, 'health': 1, 'points': 25,
        'zones': [{'name': 'barrel', 'shape': 'rect', 'box': [round((l + r) / 2, 3), round((t + b) / 2, 3), round(r - l, 3), round(b - t, 3)]}],
        'sounds': {'die': 'explosion'}, 'effects': {'die': 'burst'}, 'explode': {'radius': 1.3, 'damage': 4}}
    for a in actors.values():
        write_json(f'actors/{a["id"]}.json', a)

    # Pickups, one sheet: medkit, armor, shotgun, grenade (a rocket shell), and the Breacher (the launcher),
    # then light armor (the shield, BON2) and heavy armor (the suit, ARM2), added last so the first cells keep their numbers.
    items = {'medkit': [frame('medi', 'A', 0)], 'armor': [frame('arm1', c, 0) for c in 'AB'], 'shotgun': [frame('shot', 'A', 0)], 'grenade': [frame('rock', 'A', 0)],
             'breacher': [frame('laun', 'A', 0)], 'armor-light': [frame('bon2', c, 0) for c in 'ABCDCB'], 'armor-heavy': [frame('arm2', c, 0) for c in 'AB']}
    sheet('items', items, {'armor': 3, 'armor-light': 6, 'armor-heavy': 3}, loops=('armor', 'armor-light', 'armor-heavy'))
    assets.append({'file': 'assets/sheets/items.png', 'attribution': 'Freedoom sprites MEDI, ARM1, SHOT, ROCK, LAUN, BON2, ARM2, recolored', **FREEDOOM})

    # The exit switch: a wall panel, its lamp blinking.
    sw = [grab(os.path.join(PAT, f'sw1s{i}.png')) for i in (0, 1)]
    sw = [(im, im.width // 2, im.height) for im, _, _ in sw]
    sheet('switch', {'idle': sw}, {'idle': 2}, loops=('idle',))
    assets.append({'file': 'assets/sheets/switch.png', 'attribution': 'Freedoom patches SW1S0, SW1S1, recolored', **FREEDOOM})

    # The status bar face.
    face = lambda n: (lambda im: (im, im.width // 2, im.height))(Image.open(os.path.join(GFX, f'{n}.png')).convert('RGBA'))
    look = lambda lvl: [face(f'stfst{lvl}0'), face(f'stfst{lvl}1'), face(f'stfst{lvl}0'), face(f'stfst{lvl}2')]
    sheet('face', {'healthy': look(0), 'hurt': look(2), 'low': look(4), 'pain': [face('stfouch2')], 'grin': [face('stfevl0')], 'dead': [face('stfdead0')]},
          {'healthy': 1.5, 'hurt': 1.5, 'low': 1.5}, loops=('healthy', 'hurt', 'low'), scale=1)
    assets.append({'file': 'assets/sheets/face.png', 'attribution': 'Freedoom status bar faces STFST, STFOUCH, STFEVL, STFDEAD, recolored', **FREEDOOM})

    # Textures for the base kit (world.textures), at their own size: 32 pixels a meter. The sludge turns teal.
    textures = {
        'wall': ('patches', 'base2', None), 'floor': ('flats', 'floor4_8', None), 'carpet': ('flats', 'flat14', None),
        'sludge': ('flats', 'nukage1', lambda h, s, v: (184, max(s, 0.55), v)), 'catwalk': ('flats', 'fcgrate1', None), 'ceiling': ('flats', 'ceil5_1', None),
    }
    os.makedirs(os.path.join(PACK, 'assets/images'), exist_ok=True)
    for k, (d, n, extra) in textures.items():
        im = recolor(Image.open(os.path.join(FD, d, f'{n}.png')).convert('RGBA'), extra)
        im.save(os.path.join(PACK, f'assets/images/tex-{k}.png'), optimize=True)
        assets.append({'file': f'assets/images/tex-{k}.png', 'attribution': f"Freedoom {'patch' if d == 'patches' else 'flat'} {n.upper()}" + (', recolored' if extra else ''), **FREEDOOM})

    # Sounds, as ogg, leveled to the same loudness as every other pack's (loudness.py).
    sounds = {
        'trooper-sight': 'dsposit1', 'trooper-aim': 'dsposact', 'trooper-pain': 'dspopain', 'trooper-die': 'dspodth1',
        'gunner-aim': 'dssgcock', 'wisp-sight': 'dsbgsit1', 'wisp-throw': 'dsfirsht', 'wisp-die': 'dsbgdth1', 'ember-burst': 'dsfirxpl',
        'brute-sight': 'dssgtsit', 'brute-bite': 'dssgtatk', 'brute-pain': 'dsdmpain', 'brute-die': 'dssgtdth',
        'crawler-sight': 'dscybsit', 'crawler-fire': 'dsrlaunc', 'crawler-die': 'dscybdth',
        'hulk-sight': 'dsmansit', 'hulk-fire': 'dsmanatk', 'hulk-pain': 'dsmnpain', 'hulk-die': 'dsmandth',
        'breacher-fire': 'dsrlaunc', 'breacher-explosion': 'dsrxplod',
        'explosion': 'dsbarexp', 'pickup': 'dsitemup', 'weapon-up': 'dswpnup', 'switch': 'dsswtchn',
    }
    os.makedirs(os.path.join(PACK, 'assets/audio'), exist_ok=True)
    for sid, src in sounds.items():
        out = os.path.join(PACK, f'assets/audio/{sid}.ogg')
        level(os.path.join(SND, f'{src}.wav'), out, target_for(sid), OGG)
        assets.append({'file': f'assets/audio/{sid}.ogg', 'attribution': f'Freedoom sound {src.upper()}', **FREEDOOM})
    # Music: two of Freedoom's own songs as they come (MIDI, played by the game's synth), under names of
    # our own, with their composers credited. Volumes even out their loudness, about 10 dB under the sounds.
    music = {
        'steel-and-brass': ('Steel and Brass', 'J.Astartes and Mr795', 'd_e1m1', 0.3, 0),
        # Starts at 12 s, where the band comes in, past a quiet pad intro.
        'flood-the-city': ('Flood the City', 'Kevin "Velvetic" Martins and Jonathan "julnen" Martins', 'd_e1m4', 0.9, 12),
    }
    os.makedirs(os.path.join(PACK, 'assets/music'), exist_ok=True)
    for mid, (title, by, src, _, _) in music.items():
        shutil.copy(os.path.join(FD, 'musics', f'{src}.mid'), os.path.join(PACK, f'assets/music/{mid}.mid'))
        assets.append({'file': f'assets/music/{mid}.mid', 'attribution': f'Freedoom music "{title}" by {by}', **FREEDOOM})
    write_json('assets/audio.json', {'schema': 1, 'id': 'audio', 'sfx': {sid: {'file': f'assets/audio/{sid}.ogg'} for sid in sounds},
                                     'music': {mid: {'file': f'assets/music/{mid}.mid', 'volume': vol, **({'start': start} if start else {}), 'title': title, 'author': by}
                                               for mid, (title, by, _, vol, start) in music.items()}})

    shutil.copy(os.path.join(FD, 'COPYING.adoc'), os.path.join(PACK, 'LICENSE-freedoom.txt'))
    # The manifest: these entries in place of any for the same files, and none for files no longer in the pack.
    mp = os.path.join(PACK, 'manifest.json')
    m = json.load(open(mp))
    mine = {a['file'] for a in assets}
    m['assets'] = [a for a in m['assets'] if a['file'] not in mine and os.path.exists(os.path.join(PACK, a['file']))] + assets
    write_json('manifest.json', m)
    print(f'wrote {len(assets)} assets to {os.path.normpath(PACK)}')


main()
