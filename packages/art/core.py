#!/usr/bin/env python3
"""Moves packs' assets into the core library (packs/core), so each is kept once and every pack can use it.

    python3 packages/art/core.py [pack ...]            # default: every pack under packs/
    python3 packages/art/core.py --update midway       # also replace core's copy where the pack's differs

A pack's actors, sprite sheets, images, sounds, songs, models, pickups, weapons, sound effects and
particle effects go to core, with their credit from the pack's manifest. Its levels, strings, rules,
manifest and preview picture stay. For each item:

- not in core yet: moved there;
- the same in core: taken out of the pack (the pack uses core's);
- different from core's: kept in the pack, which wins over core for that pack only (relay-station's
  Freedoom barrel, say). With --update, core's copy is replaced by the pack's instead.

Run it after a script that writes art into a pack folder (midway-levels.py, marsh-levels.py,
freedoom.py, signs.py's or practice.py's own outputs go straight to core). Running it twice changes nothing.
"""
import json
import os
import shutil
import sys

PACKS = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../packs'))
CORE = os.path.join(PACKS, 'core')
# The order packs are pooled in: where two differ, the first one's item is core's.
ORDER = ['hangar-demo', 'basic-training', 'range-day', 'marsh-flight', 'midway', 'relay-station']
REGISTRIES = {
    'pickups.json': [('pickups', True)],
    'weapons.json': [('weapons', True)],
    'assets/audio.json': [('sfx', False), ('music', False)],
    'assets/particles.json': [('presets', False)],
}
CORE_MANIFEST = {
    'schema': 1, 'id': 'core', 'name': 'Core library', 'version': '1.0.0', 'author': 'DFLTool',
    'description': "The game's own sprites, models, actors, pickups, weapons, sounds, songs and effects, usable by every pack without copying them in. Not played on its own.",
    'engine_min': '0.1.0', 'modes': ['one', 'color', 'split'], 'strings': ['library'], 'assets': [],
}


def load(p):
    with open(p) as f:
        return json.load(f)


def save(p, j):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w') as f:
        json.dump(j, f, indent=2)
        f.write('\n')


def same(a, b):
    with open(a, 'rb') as x, open(b, 'rb') as y:
        return x.read() == y.read()


def files(root):
    for d, _, fs in os.walk(root):
        for f in fs:
            yield os.path.relpath(os.path.join(d, f), root).replace(os.sep, '/')


def json_id(p):
    try:
        return load(p).get('id')
    except (OSError, ValueError, AttributeError):
        return None


def kind(rel):
    if rel.startswith('actors/') and rel.endswith('.json'):
        return 'actor'
    if rel.startswith('assets/sheets/') and rel.endswith('.json'):
        return 'sheet'
    return None


def pool(pack, update):
    root = os.path.join(PACKS, pack)
    man_p = os.path.join(root, 'manifest.json')
    man = load(man_p)
    core_man_p = os.path.join(CORE, 'manifest.json')
    core_man = load(core_man_p) if os.path.exists(core_man_p) else dict(CORE_MANIFEST)
    credit = {a['file']: a for a in man.get('assets', [])}
    core_credit = {a['file']: a for a in core_man['assets']}
    keep = {'manifest.json', 'rules.json', man.get('preview')} | set(REGISTRIES)
    core_ids = {}
    for rel in files(CORE):
        if kind(rel):
            core_ids[(kind(rel), json_id(os.path.join(CORE, rel)))] = rel
    moved = dropped = kept = 0
    gone = set()
    licences = []
    for rel in sorted(files(root)):
        if rel in keep or rel.startswith(('levels/', 'strings/')):
            continue
        if rel.split('/')[0].upper().startswith(('LICENSE', 'LICENCE', 'COPYING', 'NOTICE')):
            licences.append(rel)
            continue
        src, dst = os.path.join(root, rel), os.path.join(CORE, rel)
        k = kind(rel)
        other = core_ids.get((k, json_id(src))) if k else None
        if other and other != rel:
            print(f'  {pack}/{rel}: core has {k} "{json_id(src)}" in {other}; kept in the pack')
            kept += 1
            continue
        if not os.path.exists(dst) or (update and not same(src, dst)):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.move(src, dst)
            if rel in credit:
                core_credit[rel] = credit[rel]
            moved += 1
        elif same(src, dst):
            os.remove(src)
            core_credit.setdefault(rel, credit.get(rel))
            dropped += 1
        else:
            print(f'  {pack}/{rel}: differs from core; kept in the pack')
            kept += 1
            continue
        gone.add(rel)
    # Registries: entry by entry.
    for f, parts in REGISTRIES.items():
        pp, cp = os.path.join(root, f), os.path.join(CORE, f)
        if not os.path.exists(pp):
            continue
        pj = load(pp)
        cj = load(cp) if os.path.exists(cp) else {k: v for k, v in pj.items() if k not in {key for key, _ in parts}}
        for key, is_list in parts:
            if key not in pj:
                continue
            entries = pj[key] if is_list else list(pj[key].items())
            stay = []
            for e in entries:
                eid, val = (e['id'], e) if is_list else e
                core_val = next((x for x in cj.get(key, []) if x['id'] == eid), None) if is_list else cj.get(key, {}).get(eid)
                if core_val is None or (update and core_val != val):
                    if is_list:
                        cj[key] = [x for x in cj.get(key, []) if x['id'] != eid] + [val]
                    else:
                        cj.setdefault(key, {})[eid] = val
                    moved += 1
                elif core_val == val:
                    dropped += 1
                else:
                    print(f'  {pack}/{f}: {key} "{eid}" differs from core; kept in the pack')
                    stay.append(e)
                    kept += 1
            if is_list:
                pj[key] = stay
            else:
                pj[key] = dict(stay)
        save(cp, cj)
        if all(not pj.get(key) for key, _ in parts):
            os.remove(pp)
        else:
            for key, is_list in parts:
                if key in pj and not pj[key] and not is_list:
                    del pj[key]
            save(pp, pj)
    # Licence texts travel with the files they cover: core gets a copy, the pack keeps its own if it still has any of them.
    for rel in licences:
        dst = os.path.join(CORE, rel)
        if not os.path.exists(dst):
            shutil.copy(os.path.join(root, rel), dst)
    # Credits for files the pack no longer has itself: core keeps them (a script that wrote the manifest may list core's files).
    man['assets'] = [a for a in man.get('assets', []) if a['file'] not in gone and (os.path.exists(os.path.join(root, a['file'])) or not os.path.exists(os.path.join(CORE, a['file'])))]
    left = {a['file'] for a in man['assets']}
    if licences and not any(r.startswith('assets/') for r in left):
        for rel in licences:
            os.remove(os.path.join(root, rel))
    save(man_p, man)
    core_man['assets'] = sorted((a for a in core_credit.values() if a and os.path.exists(os.path.join(CORE, a['file']))), key=lambda a: a['file'])
    save(core_man_p, core_man)
    # Empty folders left behind.
    for d, _, _ in sorted(os.walk(root), key=lambda x: -len(x[0])):
        if d != root and not os.listdir(d):
            os.rmdir(d)
    print(f'{pack}: {moved} moved to core, {dropped} already there (taken out), {kept} kept in the pack')


if __name__ == '__main__':
    args = sys.argv[1:]
    update = '--update' in args
    names = [a for a in args if not a.startswith('--')] or [p for p in ORDER if os.path.isdir(os.path.join(PACKS, p))]
    os.makedirs(CORE, exist_ok=True)
    for p in names:
        pool(p, update)
