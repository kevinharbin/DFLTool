// The grunt's frames, in the sheet's order (grunt-sheet.json): spawn 0-3, idle 4-7, attack 8-11,
// hit 12-13, die 14-18, die-back 20-24, die-forward 25-29, die-crumple 30-34, then the walk cycles
// of 8 frames each: walk-left 35-42, walk-right 43-50, walk-toward 51-58, walk-away 59-66, and crouch (down behind
// cover, breathing) 67-68. Cells
// that no animation uses stay empty. Falls go mostly toward or away from the camera, so the body stays
// inside its cell when it lands.

/** Deep merge of pose objects; later ones win. */
export function merge(...ps) {
  const out = {};
  for (const p of ps)
    for (const [k, v] of Object.entries(p ?? {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? merge(out[k], v) : v;
  return out;
}

/** Blend two poses: numbers and number arrays move by t; anything else comes from b once t >= 0.5. */
export function mix(a, b, t) {
  const out = {};
  for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    const x = a?.[k], y = b?.[k];
    if (typeof x === 'number' || typeof y === 'number') out[k] = (x ?? 0) + ((y ?? 0) - (x ?? 0)) * t;
    else if (Array.isArray(x) && Array.isArray(y)) out[k] = x.map((v, i) => v + (y[i] - v) * t);
    else if (x && y && typeof x === 'object' && typeof y === 'object') out[k] = mix(x, y, t);
    else out[k] = t < 0.5 ? (x ?? y) : (y ?? x);
  }
  return out;
}

const ready = {
  root: { ry: -18 },
  spine: { rx: 5 },
  chest: { rx: 2, ry: 10 },
  head: { rx: -3, ry: 10 },
  legs: { L: { rx: -9, rz: 4, knee: 10 }, R: { rx: 9, rz: -5, knee: 7 } },
  // Low ready, right-handed: right hand on the pistol grip at the belly, stock up by the right shoulder,
  // muzzle down and across toward the left hip, left hand on the handguard.
  rifle: { pos: [0, 0.02, 0.24], rx: 37, ry: 72, rz: -6 },
};

const aim = merge(ready, {
  spine: { rx: 3 },
  chest: { rx: 0, ry: 16 },
  head: { rx: 8, ry: 4, rz: -6 },
  legs: { L: { rx: -12, knee: 14 }, R: { rx: 12, knee: 10 } },
  rifle: { pos: [-0.13, 0.17, 0.2], rx: 0, ry: 2 },
});

const crouch = merge(ready, {
  spine: { rx: 22 },
  chest: { rx: 8 },
  head: { rx: -18 },
  legs: { L: { rx: -80, rz: 6, knee: 112 }, R: { rx: -10, rz: -6, knee: 128 } },
  rifle: { pos: [0, -0.02, 0.24], rx: 44, ry: 66, rz: -6 },
});

const flinch = merge(ready, { spine: { rx: -8 }, chest: { rx: -14, ry: 22 }, head: { rx: -20, ry: 25 }, rifle: { rx: 24, ry: 52 }, tint: 0.65 });

// Arms let go of the rifle in the falls.
const limp = { L: { rx: -20, rz: 25, elbow: 25 }, R: { rx: -10, rz: 20, elbow: 35 } };
const flail = { L: { rx: -130, rz: 40, elbow: 40 }, R: { rx: -110, rz: 50, elbow: 30 } };
const onFloor = (x, z, ry) => ({ dropped: true, pos: [x, 0.035, z], rx: 0, ry, rz: 90 });

const breathe = (k) => merge(ready, { chest: { rx: 2 + k * 2 }, spine: { rx: 5 - k }, head: { rx: -3 + k * 1.5 }, rifle: { rx: 37 - k * 2, pos: [0, 0.02 + k * 0.008, 0.24] } });

export const gruntFrames = {
  0: merge(crouch, { tint: 0.0 }),
  1: mix(crouch, ready, 0.4),
  2: mix(crouch, ready, 0.78),
  3: ready,
  4: breathe(0),
  5: breathe(0.5),
  6: breathe(1),
  7: breathe(0.5),
  8: mix(ready, aim, 0.5),
  9: aim,
  10: merge(aim, { flash: true, chest: { rx: -4 }, head: { rx: 5 }, rifle: { pos: [-0.13, 0.18, 0.17], rx: -4 } }),
  11: merge(aim, { chest: { rx: -1.5 }, rifle: { pos: [-0.13, 0.175, 0.19], rx: -2 } }),
  12: flinch,
  13: merge(mix(flinch, ready, 0.55), { tint: 0.25 }),

  // die: shot, spins and falls onto its side, away from the camera.
  14: merge(flinch, { chest: { ry: 35 }, head: { ry: 35 }, tint: 0.5 }),
  15: merge(ready, { root: { ry: -50 }, spine: { rx: 12 }, chest: { ry: 30, rx: 10 }, head: { rx: 20, ry: 20 }, legs: { L: { rx: -20, knee: 40 }, R: { rx: 10, knee: 30 } }, arms: limp, rifle: { dropped: true, pos: [0.25, 0.75, 0.25], rx: 60, ry: 30 } }),
  16: merge(ready, { root: { ry: -72, rz: -28 }, spine: { rx: 18 }, chest: { rx: 14, ry: 20 }, head: { rx: 25 }, legs: { L: { rx: -25, knee: 55 }, R: { rx: 5, knee: 45 } }, arms: limp, rifle: { dropped: true, pos: [0.3, 0.35, 0.3], rx: 80, ry: 50 } }),
  17: merge(ready, { root: { ry: -80, rz: -60, y: 0.05 }, spine: { rx: 15 }, chest: { rx: 10 }, head: { rx: 20, rz: 15 }, legs: { L: { rx: -30, knee: 50 }, R: { rx: -5, knee: 40 } }, arms: flail, rifle: onFloor(0.32, 0.3, 40) }),
  18: merge(ready, { root: { ry: -84, rz: -86, y: 0.13 }, spine: { rx: 10 }, chest: { rx: 5 }, head: { rx: 10, rz: 25 }, legs: { L: { rx: -35, knee: 45 }, R: { rx: -10, knee: 30 } }, arms: { L: { rx: -80, rz: 60, elbow: 30 }, R: { rx: -40, rz: 30, elbow: 60 } }, rifle: onFloor(0.32, 0.3, 40) }),

  // die-back: thrown backward, away from the camera.
  20: merge(ready, { spine: { rx: -12 }, chest: { rx: -22 }, head: { rx: -30 }, arms: flail, rifle: { dropped: true, pos: [0.1, 1.3, 0.35], rx: -40, ry: 20 }, tint: 0.55 }),
  21: merge(ready, { root: { rx: -22 }, spine: { rx: -10 }, chest: { rx: -15 }, head: { rx: -25 }, legs: { L: { rx: -25, knee: 30 }, R: { rx: -5, knee: 25 } }, arms: flail, rifle: { dropped: true, pos: [0.15, 0.9, 0.45], rx: -90, ry: 30 } }),
  22: merge(ready, { root: { rx: -52, y: 0.02 }, spine: { rx: -6 }, chest: { rx: -10 }, head: { rx: -20 }, legs: { L: { rx: -35, knee: 40 }, R: { rx: -15, knee: 30 } }, arms: flail, rifle: { dropped: true, pos: [0.2, 0.4, 0.5], rx: -120, ry: 40 } }),
  23: merge(ready, { root: { rx: -76, y: 0.06 }, spine: { rx: -4 }, head: { rx: -10 }, legs: { L: { rx: -40, knee: 45 }, R: { rx: -20, knee: 25 } }, arms: { L: { rx: -150, rz: 50, elbow: 20 }, R: { rx: -140, rz: 60, elbow: 30 } }, rifle: onFloor(0.25, 0.5, 20) }),
  24: merge(ready, { root: { rx: -88, y: 0.12 }, head: { rx: 5, ry: 30 }, legs: { L: { rx: -30, knee: 35 }, R: { rx: -12, knee: 15 } }, arms: { L: { rx: -160, rz: 70, elbow: 10 }, R: { rx: -150, rz: 75, elbow: 25 } }, rifle: onFloor(0.25, 0.5, 20) }),

  // die-forward: folds and falls on its face, toward the camera.
  25: merge(ready, { spine: { rx: 18 }, chest: { rx: 25 }, head: { rx: 30 }, arms: limp, rifle: { dropped: true, pos: [-0.05, 0.75, 0.4], rx: 70, ry: -30 }, tint: 0.55 }),
  26: merge(ready, { spine: { rx: 25 }, chest: { rx: 25 }, head: { rx: 25 }, legs: { L: { rx: -45, knee: 85 }, R: { rx: -30, knee: 80 } }, arms: limp, rifle: { dropped: true, pos: [-0.05, 0.25, 0.5], rx: 85, ry: -30 } }),
  27: merge(ready, { spine: { rx: 30 }, chest: { rx: 35 }, head: { rx: 30 }, legs: { L: { rx: -2, knee: 92 }, R: { rx: 5, knee: 92 } }, arms: { L: { rx: 10, rz: 10, elbow: 20 }, R: { rx: 5, rz: 10, elbow: 25 } }, rifle: onFloor(-0.05, 0.55, -30) }),
  28: merge(ready, { root: { rx: 40, y: -0.05, z: -0.15 }, spine: { rx: 25 }, chest: { rx: 25 }, head: { rx: 20 }, legs: { L: { rx: 0, knee: 92 }, R: { rx: 5, knee: 92 } }, hipsAt: [0, 0.55, -0.1], arms: { L: { rx: -60, rz: 20, elbow: 30 }, R: { rx: -55, rz: 20, elbow: 30 } }, rifle: onFloor(-0.05, 0.55, -30) }),
  29: merge(ready, { root: { rx: 84, y: 0.14, z: -0.3 }, spine: { rx: 5 }, chest: { rx: 5 }, head: { rx: -10, ry: 35 }, legs: { L: { rx: 5, knee: 20 }, R: { rx: 10, knee: 10 } }, hipsAt: [0, 0.95, 0], arms: { L: { rx: -150, rz: 30, elbow: 40 }, R: { rx: -20, rz: 30, elbow: 10 } }, rifle: onFloor(-0.05, 0.55, -30) }),

  // die-crumple: legs give way, drops to the knees, slumps over.
  30: merge(ready, { spine: { rx: 12 }, chest: { rx: 14 }, head: { rx: 20 }, legs: { L: { rx: -20, knee: 35 }, R: { rx: -10, knee: 30 } }, tint: 0.5 }),
  31: merge(ready, { spine: { rx: 20 }, chest: { rx: 20 }, head: { rx: 28 }, legs: { L: { rx: -40, knee: 75 }, R: { rx: -30, knee: 70 } }, arms: limp, rifle: { dropped: true, pos: [-0.15, 0.45, 0.35], rx: 75, ry: -60 } }),
  32: merge(ready, { spine: { rx: 25 }, chest: { rx: 35 }, head: { rx: 40 }, legs: { L: { rx: -3, knee: 92 }, R: { rx: 3, knee: 92 } }, arms: { L: { rx: 5, rz: 5, elbow: 10 }, R: { rx: 0, rz: 5, elbow: 15 } }, rifle: onFloor(-0.25, 0.4, -60) }),
  33: merge(ready, { root: { rz: 18, ry: -40 }, spine: { rx: 30 }, chest: { rx: 45 }, head: { rx: 45 }, legs: { L: { rx: -3, knee: 92 }, R: { rx: 3, knee: 92 } }, arms: { L: { rx: 10, rz: 5, elbow: 10 }, R: { rx: 5, rz: 5, elbow: 15 } }, rifle: onFloor(-0.25, 0.4, -60) }),
  34: merge(ready, { root: { rz: 70, ry: -70, y: 0.08 }, spine: { rx: 25 }, chest: { rx: 30 }, head: { rx: 30, rz: -20 }, legs: { L: { rx: -40, knee: 95 }, R: { rx: -30, knee: 90 } }, hipsAt: [0, 0.5, 0], arms: { L: { rx: -30, rz: 10, elbow: 40 }, R: { rx: 20, rz: 30, elbow: 20 } }, rifle: onFloor(-0.25, 0.4, -60) }),
};

// Walking: the same low ready, rifle across the body, so it stays inside the cell when seen side on.
const carry = merge(ready, {
  root: { ry: 0 },
  spine: { rx: 6 },
  chest: { rx: 3, ry: 0 },
  head: { rx: -2, ry: 0 },
  rifle: { pos: [0, 0.03, 0.24], rx: 37, ry: 72, rz: -6 },
});

/** One frame of the walk cycle, phase k from 0 to 1, body turned ry degrees from facing the camera. */
function walk(ry, k) {
  const a = 2 * Math.PI * k, s = Math.sin(a), c = Math.cos(a);
  const swing = 24;
  // A leg bends most at the middle of its swing forward and stays nearly straight while it carries the body.
  return merge(carry, {
    root: { ry },
    spine: { rx: 6, ry: -4 * s },
    chest: { rx: 3, ry: 5 * s },
    head: { rx: -2, ry: -3 * s },
    legs: {
      L: { rx: -swing * s, rz: 2, knee: 6 + 48 * Math.max(0, c) ** 2 },
      R: { rx: swing * s, rz: -2, knee: 6 + 48 * Math.max(0, -c) ** 2 },
    },
    rifle: { pos: [0, 0.03 + 0.006 * Math.abs(s), 0.24], rx: 37 + 2 * s, ry: 72, rz: -6 },
  });
}

const WALKS = [
  [35, -90], // walk-left: turned to the screen's left
  [43, 90], // walk-right
  [51, 0], // walk-toward: facing the camera
  [59, 180], // walk-away: back to the camera
];
for (const [first, ry] of WALKS) for (let i = 0; i < 8; i++) gruntFrames[first + i] = walk(ry, i / 8);

// Crouched behind cover: low on one knee, rifle upright, head down.
const duck = (k) =>
  merge(crouch, {
    spine: { rx: 30 + k * 2 },
    chest: { rx: 12 + k * 2, ry: 6 },
    head: { rx: 6 + k * 2 },
    legs: { L: { rx: -85, rz: 6, knee: 118 }, R: { rx: -15, rz: -6, knee: 135 } },
    rifle: { pos: [-0.04, 0.0, 0.22], rx: 62 - k * 2, ry: 22 },
  });
gruntFrames[67] = duck(0);
gruntFrames[68] = duck(1);

// The rifleman's longer rifle: at low ready (and flinching) its muzzle dips more steeply, so it stays
// inside the cell, and the rifle sits a little higher so the left hand still reaches the handguard.
export const riflemanFrames = Object.fromEntries(
  Object.entries(gruntFrames).map(([k, p]) => {
    const rf = p.rifle;
    if (!rf || rf.dropped || (rf.ry ?? 0) < 40) return [k, p];
    const pos = rf.pos ?? [0, 0.02, 0.24];
    return [k, merge(p, { rifle: { rx: (rf.rx ?? 0) + 16, pos: [pos[0], pos[1] + 0.03, pos[2]] } })];
  }),
);
