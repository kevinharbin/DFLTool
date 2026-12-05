#!/usr/bin/env python3
"""Measures and levels pack sounds, so every sound in every pack plays at about the same loudness.

    python3 packages/art/loudness.py packs/*            # report
    python3 packages/art/loudness.py --fix packs/*      # re-encode the files that are off

Loudness is the highest momentary loudness (EBU R128, a 400 ms window) in LUFS, which suits short
effects better than integrated loudness. A sound's level in the game also takes its `volume` in
assets/audio.json; the report shows both. The target is TARGET, explosions LOUD; no file is raised past
PEAK dBTP, so a very spiky sound (a click) may end up a little under the target. Needs ffmpeg.
"""
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile

TARGET = -20.0  # LUFS, momentary max
LOUD = -17.0  # explosions
PEAK = -1.0  # dBTP ceiling
TOLERANCE = 1.0  # dB either way before --fix touches a file


def target_for(sfx_id: str) -> float:
    return LOUD if 'explosion' in sfx_id else TARGET


def measure(path: str) -> tuple[float, float]:
    """(momentary max LUFS, true peak dBTP) of a sound file."""
    out = subprocess.run(
        ['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'apad=pad_dur=0.5,ebur128=peak=true:metadata=1,ametadata=print:key=lavfi.r128.M', '-f', 'null', '-'],
        capture_output=True, text=True, check=True).stderr
    ms = [float(v) for v in re.findall(r'lavfi\.r128\.M=(-?[0-9.]+)', out)]
    tp = re.search(r'True peak:\s+Peak:\s+(-?[0-9.inf]+)', out)
    return (max(ms) if ms else -70.0), (float(tp.group(1)) if tp and tp.group(1) != '-inf' else -70.0)


def gain_for(m: float, tp: float, target: float) -> float:
    """dB to apply to reach target, kept under the peak ceiling."""
    return min(target - m, PEAK - tp)


def level(src: str, out: str, target: float, encode: list[str]) -> float:
    """Writes src levelled to target as out (encoded with the given ffmpeg options); returns the gain in dB."""
    g = 0.0
    # Measured again after encoding: resampling and the codec can move the level by a few dB.
    for _ in range(3):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-af', f'volume={g:.2f}dB', *encode, out], check=True)
        m, tp = measure(out)
        step = gain_for(m, tp, target)
        if abs(step) < 0.3:
            break
        g += step
    return g


OGG = ['-ar', '22050', '-c:a', 'libvorbis', '-q:a', '4']


def main(args: list[str]) -> int:
    fix = '--fix' in args
    packs = [a for a in args if not a.startswith('--')]
    off = 0
    for pack in packs:
        path = os.path.join(pack, 'assets/audio.json')
        if not os.path.exists(path):
            continue
        sfx = json.load(open(path))['sfx']
        print(f'{pack}:')
        for sid, s in sfx.items():
            for f in [s['file'], *s.get('variations', [])]:
                full = os.path.join(pack, f)
                m, tp = measure(full)
                target = target_for(sid)
                g = gain_for(m, tp, target)
                vol = s.get('volume', 1)
                heard = m + (20 * math.log10(vol) if vol > 0 else -70)
                flag = abs(g) > TOLERANCE
                off += flag
                print(f'  {sid:16} {m:6.1f} LUFS  peak {tp:5.1f}  in game {heard:6.1f}  {"needs %+.1f dB" % g if flag else "ok"}')
                if fix and flag:
                    with tempfile.TemporaryDirectory() as d:
                        tmp = os.path.join(d, os.path.basename(full))
                        shutil.move(full, tmp)
                        ext = os.path.splitext(full)[1]
                        level(tmp, full, target, OGG if ext == '.ogg' else [])
                    print(f'  {"":16} -> {measure(full)[0]:6.1f} LUFS  peak {measure(full)[1]:5.1f}')
    if off and not fix:
        print(f'{off} sound(s) off the target of {TARGET} LUFS (explosions {LOUD}); run with --fix to level them.')
    return 1 if off and not fix else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
