#!/usr/bin/env python3
"""Writes packs/midway (Midway Nights): manifest, sheets, actors, rules, levels and the campaign string.

    python3 packages/art/midway-levels.py
    pnpm balance-layout packs/midway --write    (balances the levels' layouts again: README "Balance score")

A night carnival's shooting galleries, each a level with a quota of hits to win the prize:
  Duck Row         tin ducks along three rails, gold ducks for more, rabbits not to hit
  Milk Bottles     rows of bottles on three shelves against the clock, rabbits among them
  Pop-up Alley     bandit cards to shoot and pal cards to leave, rising from behind a counter
  Balloon Release  balloons drifting up into the night, silver ones for more
  Grand Midway     a turn at each, faster
The pictures come from packages/art (pnpm --filter @dfl/art render duck ... midway-sky). Random
choices are seeded, so the levels come out the same each time this runs.

Then run packages/art/core.py to move the new or changed art into the core library (packs/core).
"""
import json, os, random, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../packs/midway')
# Where the painted rails and shelves are (share of the picture height): src/midway.js RAILS and SHELVES.
RAILS = [0.4, 0.56, 0.72]
SHELVES = [0.42, 0.6, 0.78]


def w(rel, obj):
    p = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w') as f:
        json.dump(obj, f, indent=2)
        f.write('\n')


r3 = lambda v: round(v, 3)
CAM = [{'t': 0, 'x': 0.5, 'y': 0.5}]
ASSET = dict(license='CC0-1.0', author='DFLTool', origin='ai', attribution='Rendered from code in packages/art')
SHEETS = ['duck', 'duck-gold', 'rabbit', 'bottle', 'bandit', 'pal', 'balloon-blue', 'balloon-yellow', 'balloon-violet', 'balloon-silver', 'counter']
IMAGES = ['midway-ducks', 'midway-shelves', 'midway-alley', 'midway-sky']

# ---------- Sheets ----------
for s in ['duck', 'duck-gold', 'rabbit']:
    w(f'assets/sheets/{s}-sheet.json', {
        'schema': 1, 'id': f'{s}-sheet', 'image': f'assets/sheets/{s}.png',
        'grid': {'cols': 8, 'rows': 3, 'frame_w': 256, 'frame_h': 256},
        'animations': {
            'bob': {'frames': [0, 1, 2, 3], 'fps': 6, 'loop': True}, 'down': {'frames': [8, 9, 10, 11, 12, 13], 'fps': 18},
            'bob-left': {'frames': [4, 5, 6, 7], 'fps': 6, 'loop': True}, 'down-left': {'frames': [16, 17, 18, 19, 20, 21], 'fps': 18},
        },
    })
w('assets/sheets/bottle-sheet.json', {
    'schema': 1, 'id': 'bottle-sheet', 'image': 'assets/sheets/bottle.png',
    'grid': {'cols': 8, 'rows': 1, 'frame_w': 128, 'frame_h': 340},
    'animations': {'stand': {'frames': [0], 'fps': 1, 'loop': True}, 'topple': {'frames': [1, 2, 3, 4, 5, 6], 'fps': 16}},
})
for s in ['bandit', 'pal']:
    w(f'assets/sheets/{s}-sheet.json', {
        'schema': 1, 'id': f'{s}-sheet', 'image': f'assets/sheets/{s}.png',
        'grid': {'cols': 8, 'rows': 1, 'frame_w': 256, 'frame_h': 320},
        'animations': {'wobble': {'frames': [0, 1], 'fps': 3, 'loop': True}, 'down': {'frames': [2, 3, 4, 5, 6], 'fps': 16}},
    })
for s in ['balloon-blue', 'balloon-yellow', 'balloon-violet', 'balloon-silver']:
    w(f'assets/sheets/{s}-sheet.json', {
        'schema': 1, 'id': f'{s}-sheet', 'image': f'assets/sheets/{s}.png',
        'grid': {'cols': 8, 'rows': 1, 'frame_w': 192, 'frame_h': 288},
        'animations': {'sway': {'frames': [0, 1, 2, 3], 'fps': 3, 'loop': True}, 'pop': {'frames': [4, 5, 6, 7], 'fps': 16}},
    })
w('assets/sheets/counter-sheet.json', {
    'schema': 1, 'id': 'counter-sheet', 'image': 'assets/sheets/counter.png',
    'grid': {'cols': 1, 'rows': 1, 'frame_w': 1024, 'frame_h': 256},
    'animations': {'counter': {'frames': [0], 'fps': 1, 'loop': True}},
})

# ---------- Actors ----------
# Sizes are shares of the picture height for the whole cell; depth_scale 0 keeps every row the same size.
TIN_ZONE = [{'name': 'tin', 'shape': 'ellipse', 'box': [0.5, 0.55, 0.7, 0.52]}]


def actor(aid, kind, name, sheet, anchor, height, zones, anims, points=0, **more):
    w(f'actors/{aid}.json', {
        'schema': 1, 'id': aid, 'kind': kind, 'name': name,
        'sprite': {'sheet': f'{sheet}-sheet', 'anchor': anchor, 'height': height, 'depth_scale': 0},
        'animations': anims, 'health': 1, 'points': points, 'zones': zones, **more,
    })


# Each tin target comes facing right (for the rows that run right) and facing left (-left, for the others).
for side in ['', '-left']:
    anims = {'idle': f'bob{side}', 'move_left': f'bob{side}', 'move_right': f'bob{side}', 'die': f'down{side}'}
    actor(f'duck{side}', 'target', 'Tin duck', 'duck', [0.5, 0.967], 0.18, TIN_ZONE, anims, 100)
    actor(f'duck-gold{side}', 'target', 'Gold duck', 'duck-gold', [0.5, 0.967], 0.18, TIN_ZONE, anims, 400)
    actor(f'rabbit{side}', 'friendly', 'Tin rabbit', 'rabbit', [0.5, 0.967], 0.18, [{'name': 'rabbit', 'shape': 'rect', 'box': [0.5, 0.5, 0.5, 0.76]}], anims)
actor('bottle', 'target', 'Milk bottle', 'bottle', [0.5, 0.469], 0.23, [{'name': 'bottle', 'shape': 'rect', 'box': [0.5, 0.26, 0.42, 0.44]}], {'idle': 'stand', 'die': 'topple'}, 150)
CARD_ZONES = [
    {'name': 'head', 'shape': 'ellipse', 'box': [0.5, 0.29, 0.28, 0.24], 'score_mult': 2, 'weak': True},
    {'name': 'card', 'shape': 'rect', 'box': [0.5, 0.34, 0.62, 0.68]},
]
CARD_ANIMS = {'idle': 'wobble', 'move_toward': 'wobble', 'move_away': 'wobble', 'move_left': 'wobble', 'move_right': 'wobble', 'flee': 'wobble', 'die': 'down'}
actor('bandit', 'target', 'Bandit card', 'bandit', [0.5, 0.98], 0.36, CARD_ZONES, CARD_ANIMS, 200)
actor('pal', 'friendly', 'Pal card', 'pal', [0.5, 0.98], 0.36, CARD_ZONES[1:], CARD_ANIMS)
BALLOONS = {'blue': ('Blue balloon', 100), 'yellow': ('Yellow balloon', 100), 'violet': ('Violet balloon', 150), 'silver': ('Silver balloon', 500)}
for k, (name, pts) in BALLOONS.items():
    actor(f'balloon-{k}', 'target', name, f'balloon-{k}', [0.5, 0.333], 0.2, [{'name': 'balloon', 'shape': 'ellipse', 'box': [0.5, 0.333, 0.75, 0.56]}],
          {'idle': 'sway', 'move_left': 'sway', 'move_right': 'sway', 'move_away': 'sway', 'move_toward': 'sway', 'flee': 'sway', 'die': 'pop'}, pts, movement={'type': 'fly'})

# ---------- Rules ----------
w('rules.json', {
    'schema': 1, 'id': 'rules',
    'player': {'health': 100, 'magazine': 8, 'reload_time': 0.7},
    'score': {'friendly_penalty': 300, 'accuracy_bonus': 4000, 'flawless_bonus': 1000, 'health_bonus_per_point': 0, 'friendlies_saved': 50, 'clear_time_bonus': 1500},
    'combo_steps': [{'at': 0, 'mult': 1}, {'at': 5, 'mult': 1.5}, {'at': 10, 'mult': 2}, {'at': 20, 'mult': 3}],
})


# ---------- Levels ----------
def msg(t, text, big=False, at=None, dur=2.4):
    e = {'t': t, 'type': 'message', 'text': text, 'duration': dur, 'color': '#ffe7a0' if big else '#ffffff', 'outline': '#141824', 'size': 11 if big else 5}
    if at is None:
        e['position'] = 'center'
    else:
        e['at'] = at
    return e


def intro(bg, title, line):
    return {'id': 'ready', 'name': 'Ready', 'background': bg, 'camera': CAM, 'enter': {'type': 'fade', 'time': 0.8},
            'events': [msg(0, title, True), msg(0.3, line, at=[0.5, 0.62], dur=2.4), {'t': 2.8, 'type': 'end_scene', 'goto': 'next'}]}


def bg(img):
    return [{'image': f'assets/images/{img}.png', 'depth': 1}]


def duck_run(rnd, sid, name, secs, speeds, gap, rabbit=0.12, gold=0.05):
    """Ducks (and now and then a rabbit or a gold duck) along the three rails, alternating direction by
    row, for secs seconds: speeds are screen widths per second per row, gap the seconds between them."""
    ev = []
    for row, y in enumerate(RAILS):
        right = row % 2 == 0
        cross = 1.12 / speeds[row]
        t = rnd.uniform(0, gap[row])
        while t < secs - 1:
            roll = rnd.random()
            who = 'rabbit' if roll < rabbit else 'duck-gold' if roll < rabbit + gold else 'duck'
            x0, x1 = (-0.06, 1.06) if right else (1.06, -0.06)
            ev.append({'t': r3(t), 'type': 'spawn', 'actor': who if right else f'{who}-left', 'at': [x0, y], 'depth': r3(0.6 - row * 0.05),
                       'path': [{'t': 0, 'x': x0, 'y': y}, {'t': r3(cross), 'x': x1, 'y': y}], 'escape': r3(cross)})
            t += gap[row] * rnd.uniform(0.75, 1.3)
    ev.sort(key=lambda e: e['t'])
    return {'id': sid, 'name': name, 'background': bg('midway-ducks'), 'camera': CAM, 'timer': {'time': secs}, 'events': ev}


def count(scenes, aid):
    return sum(1 for s in scenes for e in s['events'] if e['type'] == 'spawn' and e['actor'] == aid)


def targets(scenes):
    return sum(count(scenes, a) for a in ['duck', 'duck-gold', 'duck-left', 'duck-gold-left', 'bottle', 'bandit'] + [f'balloon-{k}' for k in BALLOONS])


def level(lid, name, about, scenes, quota_share, par_time=None):
    q = round(targets(scenes) * quota_share)
    scenes[0]['events'][1]['text'] = scenes[0]['events'][1]['text'].replace('{quota}', str(q))
    lv = {'schema': 1, 'id': lid, 'name': name, 'about': {'author': 'DFLTool', 'description': about}, 'modes': ['one', 'color', 'split'], 'quota': q, 'scenes': scenes}
    if par_time:
        lv['par_time'] = par_time
    w(f'levels/{lid}.json', lv)


def duck_row():
    rnd = random.Random(1)
    scenes = [intro(bg('midway-ducks'), 'DUCK ROW', 'Hit {quota} ducks. Gold ones score more. Leave the rabbits')]
    scenes.append(duck_run(rnd, 'run-1', 'First run', 18, [0.16, 0.2, 0.24], [2.2, 1.9, 1.7]))
    scenes.append(duck_run(rnd, 'run-2', 'Second run', 18, [0.2, 0.25, 0.3], [1.8, 1.6, 1.4]))
    scenes.append(duck_run(rnd, 'run-3', 'Last run', 18, [0.25, 0.31, 0.37], [1.5, 1.3, 1.2], rabbit=0.18))
    level('duck-row', 'Duck Row', 'Tin ducks slide along three rails, each row its own way and faster each run. Gold ducks score four times as much; leave the rabbits.', scenes, 0.55)


def shelf_set(rnd, sid, name, per_shelf, rabbits, secs):
    """Bottles standing along the shelves, a rabbit or two among them, cleared against the clock."""
    ev = []
    for i, y in enumerate(SHELVES):
        inset = (150 - i * 40) / 1280 + 0.04
        n = per_shelf[i]
        xs = [inset + (1 - 2 * inset) * (k + 0.5) / n for k in range(n)]
        for x in xs:
            ev.append({'t': r3(0.2 + i * 0.15 + rnd.uniform(0, 0.1)), 'type': 'spawn', 'actor': 'bottle', 'at': [r3(x), y], 'depth': r3(0.6 - i * 0.05)})
    spots = rnd.sample([e for e in ev], rabbits)
    for e in spots:
        e['actor'] = 'rabbit'
        e['at'] = [e['at'][0], e['at'][1]]
    ev.sort(key=lambda e: e['t'])
    ev.append({'t': 0.8, 'type': 'hold', 'until': 'clear', 'max_hold': secs})
    ev.append({'t': 1.4, 'type': 'end_scene', 'goto': 'next'})
    return {'id': sid, 'name': name, 'background': bg('midway-shelves'), 'camera': CAM, 'events': ev}


def milk_bottles():
    rnd = random.Random(2)
    scenes = [intro(bg('midway-shelves'), 'MILK BOTTLES', 'Knock down {quota} bottles. The faster, the better. Leave the rabbits')]
    scenes.append(shelf_set(rnd, 'set-1', 'First set', [3, 4, 5], 0, 14))
    scenes.append(shelf_set(rnd, 'set-2', 'Second set', [4, 5, 6], 1, 14))
    scenes.append(shelf_set(rnd, 'set-3', 'Third set', [5, 6, 6], 2, 14))
    scenes.append(shelf_set(rnd, 'set-4', 'Last set', [5, 6, 7], 3, 14))
    level('milk-bottles', 'Milk Bottles', 'Rows of milk bottles on three shelves, cleared against the clock: every set has fourteen seconds. Rabbits sit among the later ones; leave them.', scenes, 0.8, par_time=50)


# Pop-up cards: the counter barrier's top is at y 0.78; a card stands up with its stick's foot at UP and hides at DOWN.
UP, DOWN = 0.86, 1.17
COUNTER = [{'sprite': {'sheet': 'counter-sheet', 'animation': 'counter'}, 'at': [x, 1.0], 'depth': 0.5, 'height': 0.241} for x in (0.235, 0.765)]


def popups(rnd, sid, name, n, stay, gap, pals):
    ev, t = [], 0.6
    slots = [0.12 + 0.76 * k / 6 for k in range(7)]
    last = None
    for i in range(n):
        x = rnd.choice([s for s in slots if s != last])
        last = x
        who = 'pal' if rnd.random() < pals else 'bandit'
        st = stay * rnd.uniform(0.85, 1.15)
        ev.append({'t': r3(t), 'type': 'spawn', 'actor': who, 'at': [r3(x), DOWN], 'depth': 0.55,
                   'path': [{'t': 0, 'x': r3(x), 'y': DOWN}, {'t': 0.25, 'x': r3(x), 'y': UP, 'easing': 'ease-out', 'dwell': r3(st)}, {'t': r3(0.5 + st), 'x': r3(x), 'y': DOWN, 'easing': 'ease-in'}],
                   'escape': r3(0.55 + st)})
        # Now and then two at once.
        if rnd.random() < 0.25 and i < n - 1:
            x2 = rnd.choice([s for s in slots if abs(s - x) > 0.2])
            who2 = 'bandit' if who == 'pal' else ('pal' if rnd.random() < pals else 'bandit')
            ev.append({'t': r3(t + 0.1), 'type': 'spawn', 'actor': who2, 'at': [r3(x2), DOWN], 'depth': 0.55,
                       'path': [{'t': 0, 'x': r3(x2), 'y': DOWN}, {'t': 0.25, 'x': r3(x2), 'y': UP, 'easing': 'ease-out', 'dwell': r3(st)}, {'t': r3(0.5 + st), 'x': r3(x2), 'y': DOWN, 'easing': 'ease-in'}],
                       'escape': r3(0.55 + st)})
        t += gap * rnd.uniform(0.8, 1.2)
    ev.append({'t': r3(t + 0.5), 'type': 'end_scene', 'goto': 'next'})
    return {'id': sid, 'name': name, 'background': bg('midway-alley'), 'camera': CAM, 'barriers': COUNTER, 'events': ev}


def popup_alley():
    rnd = random.Random(3)
    scenes = [intro(bg('midway-alley'), 'POP-UP ALLEY', 'Hit {quota} bandits. Leave the pals in the straw hats')]
    scenes[0]['barriers'] = COUNTER
    scenes.append(popups(rnd, 'alley-1', 'Slow', 12, 2.0, 1.7, 0.25))
    scenes.append(popups(rnd, 'alley-2', 'Quicker', 14, 1.5, 1.35, 0.3))
    scenes.append(popups(rnd, 'alley-3', 'Quick draw', 16, 1.1, 1.05, 0.35))
    level('popup-alley', 'Pop-up Alley', 'Cards spring up from behind the counter for a moment: a bandit with a mask and a pistol to shoot, or a pal in a straw hat to leave. A head hit scores double.', scenes, 0.65)


def balloon_wave(rnd, sid, name, secs, gap, rise):
    """Balloons let go from below the picture, drifting and swaying up and away."""
    ev, t = [], 0.3
    while t < secs - 2:
        roll = rnd.random()
        k = 'silver' if roll < 0.07 else 'violet' if roll < 0.3 else rnd.choice(['blue', 'yellow'])
        x = rnd.uniform(0.08, 0.92)
        dur = rise * rnd.uniform(0.85, 1.2) * (0.8 if k == 'silver' else 1)
        pts, n = [], 4
        for i in range(n + 1):
            f = i / n
            pts.append({'t': r3(dur * f), 'x': r3(min(0.96, max(0.04, x + (rnd.uniform(-0.08, 0.08) if i else 0)))), 'y': r3(1.12 - 1.3 * f), 'easing': 'ease-in-out'})
        ev.append({'t': r3(t), 'type': 'spawn', 'actor': f'balloon-{k}', 'at': [pts[0]['x'], 1.12], 'depth': r3(rnd.uniform(0.45, 0.6)), 'path': pts, 'escape': r3(dur)})
        t += gap * rnd.uniform(0.6, 1.4)
    return {'id': sid, 'name': name, 'background': bg('midway-sky'), 'camera': CAM, 'timer': {'time': secs}, 'events': ev}


def balloon_release():
    rnd = random.Random(4)
    scenes = [intro(bg('midway-sky'), 'BALLOON RELEASE', 'Pop {quota} balloons before they float away. Silver ones score most')]
    scenes.append(balloon_wave(rnd, 'release-1', 'First release', 20, 0.9, 6.5))
    scenes.append(balloon_wave(rnd, 'release-2', 'Second release', 20, 0.7, 5.5))
    scenes.append(balloon_wave(rnd, 'release-3', 'Last release', 20, 0.55, 4.5))
    level('balloon-release', 'Balloon Release', 'Balloons let go from below and drift up into the night sky, faster each release. Silver balloons score five times as much.', scenes, 0.5)


def grand_midway():
    rnd = random.Random(5)
    scenes = [intro(bg('midway-ducks'), 'GRAND MIDWAY', 'One turn at every stall, faster. Hit {quota}')]
    scenes.append(duck_run(rnd, 'ducks', 'Duck Row', 16, [0.27, 0.33, 0.4], [1.4, 1.2, 1.1], rabbit=0.18, gold=0.08))
    scenes.append(shelf_set(rnd, 'bottles', 'Milk Bottles', [5, 6, 7], 3, 11))
    scenes.append(popups(rnd, 'alley', 'Pop-up Alley', 16, 1.0, 0.95, 0.35))
    scenes.append(balloon_wave(rnd, 'balloons', 'Balloon Release', 18, 0.5, 4.2))
    level('grand-midway', 'Grand Midway', 'A turn at every stall in one go, each at its quickest: ducks, bottles, pop-up cards and balloons.', scenes, 0.6)


duck_row()
milk_bottles()
popup_alley()
balloon_release()
grand_midway()

# ---------- Campaign ----------
order = ['duck-row', 'milk-bottles', 'popup-alley', 'balloon-release', 'grand-midway']
nodes = []
for i, lv in enumerate(order):
    n = {'id': f'n{i + 1}', 'level': lv}
    if i + 1 < len(order):
        n['next'] = [{'to': f'n{i + 2}'}]
    else:
        n['end'] = True
    nodes.append(n)
w('strings/midway-campaign.json', {'schema': 1, 'id': 'midway-campaign', 'name': 'The midway', 'start': 'n1', 'nodes': nodes})

# ---------- Manifest ----------
assets = [{'file': 'assets/images/preview.png', **ASSET, 'attribution': 'Screenshot of the pack\'s Duck Row'}] if os.path.exists(os.path.join(ROOT, 'assets/images/preview.png')) else []
assets += [{'file': f'assets/images/{i}.png', **ASSET} for i in IMAGES] + [{'file': f'assets/sheets/{s}.png', **ASSET} for s in SHEETS]
man = {
    'schema': 1, 'id': 'midway', 'name': 'Midway Nights', 'version': '0.1.0', 'author': 'DFLTool',
    'description': "A night carnival's shooting galleries: tin ducks on rails, milk bottles on shelves, bandit cards popping up from behind the counter, and balloons drifting into the sky. Hit enough at each stall to win; leave the rabbits and the pals alone.",
    'tags': ['carnival', 'arcade', 'gallery'], 'engine_min': '0.1.0', 'modes': ['one', 'color', 'split'], 'strings': ['midway-campaign'],
}
if assets and assets[0]['file'].endswith('preview.png'):
    man['preview'] = 'assets/images/preview.png'
man['assets'] = assets
w('manifest.json', man)
print('Wrote', ROOT)
