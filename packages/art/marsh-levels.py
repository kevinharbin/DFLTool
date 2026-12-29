#!/usr/bin/env python3
"""Writes packs/marsh-flight: actors, sheets, rules, levels and the campaign string. Usage: python3 packages/art/marsh-levels.py

Then run packages/art/core.py to move the new or changed art into the core library (packs/core), and
`pnpm balance-layout packs/marsh-flight --write` to balance the levels' layouts again (README "Balance score").
"""
import json, os, random, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../packs/marsh-flight')


def w(rel, obj):
    p = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w') as f:
        json.dump(obj, f, indent=2)
        f.write('\n')


ASSET = dict(license='CC0-1.0', author='DFLTool', origin='ai', attribution='Rendered from code in packages/art')
images = ['preview', 'marsh-dawn', 'marsh-dawn-near', 'cornfield', 'cornfield-near', 'lake-dusk', 'lake-dusk-near',
          'toon-marsh', 'toon-marsh-near', 'toon-corn', 'toon-corn-near', 'toon-lake', 'toon-lake-near']
BIRD_SHEETS = ['bird-slate', 'bird-brown', 'bird-gold', 'toon-bird-sky', 'toon-bird-violet', 'toon-bird-sunny']
sheets = BIRD_SHEETS + ['clay']

# ---------- Sheets ----------
r6 = lambda a: list(range(a, a + 6))
for s in BIRD_SHEETS:
    w(f'assets/sheets/{s}-sheet.json', {
        'schema': 1, 'id': f'{s}-sheet', 'image': f'assets/sheets/{s}.png',
        'grid': {'cols': 8, 'rows': 5, 'frame_w': 256, 'frame_h': 256},
        'animations': {
            'fly_right': {'frames': r6(0), 'fps': 12, 'loop': True},
            'fly_left': {'frames': r6(6), 'fps': 12, 'loop': True},
            'climb_right': {'frames': r6(12), 'fps': 12, 'loop': True},
            'climb_left': {'frames': r6(18), 'fps': 12, 'loop': True},
            'flee': {'frames': r6(24), 'fps': 14, 'loop': True},
            'hit': {'frames': [30], 'fps': 4},
            # Hangs startled where it was hit, then tumbles down.
            'die': {'frames': [30, 30, 30, 30] + [32, 33, 34, 35] * 3, 'fps': 10},
        },
    })
w('assets/sheets/clay-sheet.json', {
    'schema': 1, 'id': 'clay-sheet', 'image': 'assets/sheets/clay.png',
    'grid': {'cols': 8, 'rows': 2, 'frame_w': 128, 'frame_h': 128},
    'animations': {'spin': {'frames': r6(0), 'fps': 18, 'loop': True}, 'break': {'frames': [6, 7, 8, 9], 'fps': 12}},
})

# ---------- Actors ----------
# The cartoon style has its own birds: same roles and points, sky blue for slate, violet for brown, sunny for gold.
BIRDS = {
    'bird-slate': ('Slate reedwing', 500),
    'bird-brown': ('Russet reedwing', 750),
    'bird-gold': ('Golden reedwing', 1500),
    'toon-bird-sky': ('Sky puffwing', 500),
    'toon-bird-violet': ('Violet puffwing', 750),
    'toon-bird-sunny': ('Sunny puffwing', 1500),
}
for k, (name, pts) in BIRDS.items():
    w(f'actors/{k}.json', {
        'schema': 1, 'id': k, 'kind': 'target', 'name': name,
        'sprite': {'sheet': f'{k}-sheet', 'anchor': [0.5, 0.5], 'height': 0.2, 'depth_scale': 0},
        'animations': {'idle': 'climb_right', 'move_right': 'climb_right', 'move_left': 'climb_left', 'move_away': 'flee', 'move_toward': 'fly_right', 'flee': 'flee', 'hit': 'hit', 'die': 'die'},
        'health': 1, 'points': pts,
        'zones': [{'name': 'bird', 'shape': 'ellipse', 'box': [0.5, 0.5, 0.56, 0.42]}],
        'die_fall': {'pause': 0.4, 'speed': 1.4},
        'movement': {'type': 'fly'},
    })
w('actors/clay.json', {
    'schema': 1, 'id': 'clay', 'kind': 'target', 'name': 'Clay disc',
    'sprite': {'sheet': 'clay-sheet', 'anchor': [0.5, 0.5], 'height': 0.09, 'depth_scale': 0},
    'animations': {'idle': 'spin', 'die': 'break'},
    'health': 1, 'points': 300,
    'zones': [{'name': 'clay', 'shape': 'ellipse', 'box': [0.5, 0.5, 0.8, 0.6]}],
    'movement': {'type': 'fly'},
})

# ---------- Rules ----------
w('rules.json', {
    'schema': 1, 'id': 'rules',
    'player': {'health': 100, 'magazine': 3, 'reload_time': 0.8},
    'score': {'friendly_penalty': 0, 'accuracy_bonus': 3000, 'flawless_bonus': 0, 'health_bonus_per_point': 0, 'friendlies_saved': 0, 'clear_time_bonus': 0, 'speed_bonus_factor': 0},
    'combo_steps': [{'at': 0, 'mult': 1}, {'at': 5, 'mult': 1.5}, {'at': 10, 'mult': 2}],
})

# ---------- Levels ----------
PLACES = {
    'marsh': ('Marsh at dawn', 'marsh-dawn', 'toon-marsh'),
    'corn': ('Cornfield', 'cornfield', 'toon-corn'),
    'lake': ('Lakeside at dusk', 'lake-dusk', 'toon-lake'),
}
# Per style: the bird actor for each role, the end of a level id, and the background image.
STYLES = {
    'real': {'birds': {'slate': 'bird-slate', 'brown': 'bird-brown', 'gold': 'bird-gold'}, 'suffix': '', 'img': 1},
    'cartoon': {'birds': {'slate': 'toon-bird-sky', 'brown': 'toon-bird-violet', 'gold': 'toon-bird-sunny'}, 'suffix': '-toon', 'img': 2},
}
style = STYLES['real']


def bg(place):
    img = PLACES[place][style['img']]
    return [{'image': f'assets/images/{img}.png', 'depth': 1}, {'image': f'assets/images/{img}-near.png', 'depth': 0.4}]


CAM = [{'t': 0, 'x': 0.5, 'y': 0.5}]


def zigzag(rnd, x0, seg, n=10):
    """Up out of the reeds, then back and forth across the sky; it keeps going until it is shot or escapes."""
    pts = [{'t': 0, 'x': x0, 'y': 0.9}]
    x, y, t = x0, 0.9, 0
    side = 1 if x0 < 0.5 else -1
    for i in range(n):
        t += seg * (1.15 if i == 0 else rnd.uniform(0.85, 1.15))
        x = min(0.9, max(0.1, x + side * rnd.uniform(0.25, 0.45)))
        y = 0.55 - rnd.uniform(0, 0.12) if i == 0 else rnd.uniform(0.12, 0.55)
        side = -side
        pts.append({'t': round(t, 2), 'x': round(x, 3), 'y': round(y, 3)})
    return pts


def intro(n, place, birds, quota):
    return {
        'id': 'ready', 'name': 'Ready', 'background': bg(place), 'camera': CAM, 'enter': {'type': 'fade', 'time': 0.8},
        'events': [
            {'t': 0, 'type': 'message', 'text': f'ROUND {n}', 'position': 'center', 'duration': 2.4, 'size': 12, 'color': '#ffe7a0', 'outline': '#20242c'},
            {'t': 0.3, 'type': 'message', 'text': f'Hit {quota} of {birds}', 'at': [0.5, 0.62], 'duration': 2.1, 'size': 6, 'color': '#ffffff', 'outline': '#20242c'},
            {'t': 2.6, 'type': 'end_scene', 'goto': 'next'},
        ],
    }


def round_level(n, place, waves, per_wave, quota, seg, escape, seed):
    rnd = random.Random(seed)
    scenes = [intro(n, place, waves * per_wave, quota)]
    gold_wave = rnd.randrange(waves // 2, waves)
    for k in range(waves):
        ev = []
        for b in range(per_wave):
            kind = 'gold' if (k == gold_wave and b == 0) else ('brown' if rnd.random() < 0.25 + 0.08 * n else 'slate')
            speed = {'slate': 1, 'brown': 0.85, 'gold': 0.75}[kind]
            x0 = round(rnd.uniform(0.15, 0.85), 3)
            t = round(0.5 + b * 0.5, 2)
            ev.append({'t': t, 'type': 'spawn', 'actor': style['birds'][kind], 'at': [x0, 0.9], 'depth': 0.5, 'path': zigzag(rnd, x0, seg * speed), 'escape': escape, 'tag': f'b{b + 1}'})
        last = ev[-1]['t']
        ev.append({'t': round(last + 0.05, 2), 'type': 'hold', 'until': 'clear', 'max_hold': 20})
        ev.append({'t': round(last + 0.6, 2), 'type': 'end_scene', 'goto': 'next'})
        scenes.append({'id': f'wave-{k + 1}', 'name': f'Wave {k + 1}', 'background': bg(place), 'camera': CAM, 'shots': 3, 'events': ev})
    w(f'levels/round-{n}{style["suffix"]}.json', {'schema': 1, 'id': f'round-{n}{style["suffix"]}', 'name': f'Round {n}: {PLACES[place][0]}', 'quota': quota, 'scenes': scenes})



def rounds():
    #                n  place    waves per quota seg   escape seed
    round_level(1, 'marsh', 10, 1, 6, 0.95, 6.5, 101)
    round_level(2, 'corn', 10, 1, 7, 0.8, 5.5, 102)
    round_level(3, 'lake', 10, 2, 12, 0.85, 6.0, 103)
    round_level(4, 'marsh', 10, 2, 14, 0.7, 5.0, 104)
    round_level(5, 'lake', 10, 2, 16, 0.6, 4.5, 105)


def clay_level():
    rnd = random.Random(7)
    scenes = [{
        'id': 'ready', 'name': 'Ready', 'background': bg('corn'), 'camera': CAM, 'enter': {'type': 'fade', 'time': 0.8},
        'events': [
            {'t': 0, 'type': 'message', 'text': 'CLAY BONUS', 'position': 'center', 'duration': 2.4, 'size': 11, 'color': '#ffe7a0', 'outline': '#20242c'},
            {'t': 0.3, 'type': 'message', 'text': 'Pairs of clays, two shots a pair', 'at': [0.5, 0.62], 'duration': 2.1, 'size': 5, 'color': '#ffffff', 'outline': '#20242c'},
            {'t': 2.6, 'type': 'end_scene', 'goto': 'next'},
        ],
    }]
    for k in range(8):
        ev = []
        for b in range(2):
            frm = rnd.choice([-1, 1])
            x0, x1 = (-0.06, 1.06) if frm < 0 else (1.06, -0.06)
            y0, top = rnd.uniform(0.55, 0.75), rnd.uniform(0.15, 0.35)
            dur = rnd.uniform(2.0, 2.8) * (1 - 0.04 * k)
            t = round(0.5 + b * rnd.uniform(0.2, 0.6), 2)
            path = [{'t': 0, 'x': x0, 'y': round(y0, 3)},
                    {'t': round(dur * 0.45, 2), 'x': round(0.5 + frm * -0.05 + rnd.uniform(-0.15, 0.15), 3), 'y': round(top, 3), 'easing': 'ease-out'},
                    {'t': round(dur, 2), 'x': x1, 'y': round(y0 + 0.15, 3), 'easing': 'ease-in'}]
            ev.append({'t': t, 'type': 'spawn', 'actor': 'clay', 'at': [x0, round(y0, 3)], 'depth': 0.5, 'path': path, 'escape': round(dur + 0.1, 2), 'tag': f'c{b + 1}'})
        last = max(e['t'] for e in ev)
        ev.sort(key=lambda e: e['t'])
        ev.append({'t': round(last + 0.05, 2), 'type': 'hold', 'until': 'clear', 'max_hold': 10})
        ev.append({'t': round(last + 0.4, 2), 'type': 'end_scene', 'goto': 'next'})
        scenes.append({'id': f'pair-{k + 1}', 'name': f'Pair {k + 1}', 'background': bg('corn'), 'camera': CAM, 'shots': 2, 'events': ev})
    sfx = style['suffix']
    w(f'levels/clay-bonus{sfx}.json', {'schema': 1, 'id': f'clay-bonus{sfx}', 'name': 'Clay bonus', 'scenes': scenes})


# ---------- Campaigns: one per style, the same rounds ----------
def campaign(sid, name):
    sfx = style['suffix']
    order = [f'{lv}{sfx}' for lv in ['round-1', 'round-2', 'round-3', 'clay-bonus', 'round-4', 'round-5']]
    nodes = []
    for i, lv in enumerate(order):
        n = {'id': f'n{i + 1}', 'level': lv}
        if i + 1 < len(order):
            n['next'] = [{'to': f'n{i + 2}'}]
        else:
            n['end'] = True
        nodes.append(n)
    w(f'strings/{sid}.json', {'schema': 1, 'id': sid, 'name': name, 'start': 'n1', 'nodes': nodes})


for key, sid, name in [('real', 'marsh-campaign', 'Marsh Flight'), ('cartoon', 'marsh-cartoon', 'Marsh Flight: Cartoon')]:
    style = STYLES[key]
    rounds()
    clay_level()
    campaign(sid, name)

# ---------- Manifest ----------
w('manifest.json', {
    'schema': 1, 'id': 'marsh-flight', 'name': 'Marsh Flight', 'version': '0.2.0', 'author': 'DFLTool',
    'description': 'Birds burst up out of the reeds and zig-zag across the sky: three shots a wave before they get away. Hit enough each round to go on. Five rounds over a marsh at dawn, a cornfield and a lake at dusk, with a clay-disc bonus round. Pick Cartoon for the same rounds with bright, big-eyed birds in a sunny picture-book marsh.',
    'tags': ['birds', 'arcade', 'demo'], 'engine_min': '0.1.0', 'modes': ['one', 'color', 'split'],
    'strings': ['marsh-campaign', 'marsh-cartoon'], 'preview': 'assets/images/preview.png',
    'assets': [dict(file=f'assets/images/{n}.png', **ASSET) for n in images] + [dict(file=f'assets/sheets/{n}.png', **ASSET) for n in sheets],
})
print('ok')
