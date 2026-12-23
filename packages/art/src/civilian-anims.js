// The civilians' frames, in the grunt's sheet order so the sheet JSON reads the same (civilian-sheet):
// spawn 0-3 (up from a crouch, hands going up), idle 4-7 (hands up, breathing), hit 12-13 (a flinch),
// die 14-18 (flinches, drops to the knees and covers the head: no fall, no blood), then the walk
// cycles of 8 frames with the hands up: walk-left 35-42, walk-right 43-50, walk-toward 51-58,
// walk-away 59-66, and crouch (cowering behind cover, hands over the head) 67-68.
import { merge, mix } from './grunt-anims.js';

/** Hands up, open, by the head: the shape that says "don't shoot" from far off. */
const handsUp = { L: { reach: [0.3, 0.6, 0.08] }, R: { reach: [0.3, 0.6, 0.08] } };
/** Hands clasped over the head, elbows forward. */
const cover = { L: { reach: [0.06, 0.55, 0.1], pole: [0.6, 0, 1], cover: true }, R: { reach: [0.06, 0.55, 0.1], pole: [0.6, 0, 1], cover: true } };

const stand = {
  spine: { rx: 2 },
  chest: { rx: -2 },
  head: { rx: -2 },
  legs: { L: { rx: -4, rz: 4, knee: 6 }, R: { rx: 4, rz: -4, knee: 5 } },
  arms: handsUp,
};
const breathe = (k) => merge(stand, { chest: { rx: -2 + k * 2 }, spine: { rx: 2 - k }, head: { rx: -2 + k * 2, ry: (k - 0.5) * 10 }, arms: { L: { reach: [0.3, 0.6 + k * 0.015, 0.08] }, R: { reach: [0.3, 0.6 + k * 0.015, 0.08] } } });

const cower = (k = 0) =>
  merge(stand, {
    spine: { rx: 30 + k * 2 },
    chest: { rx: 14 + k * 2 },
    head: { rx: 20 },
    legs: { L: { rx: -82, rz: 6, knee: 120 }, R: { rx: -12, rz: -6, knee: 132 } },
    arms: cover,
  });
const kneel = (k = 0) =>
  merge(stand, {
    spine: { rx: 32 + k * 2 },
    chest: { rx: 16 },
    head: { rx: 25 },
    legs: { L: { rx: 2, knee: 94 }, R: { rx: 4, knee: 94 } },
    arms: cover,
    tint: k ? 0 : 0.4,
  });
const flinch = merge(stand, { spine: { rx: -6 }, chest: { rx: -12, ry: 18 }, head: { rx: -16, ry: 22 }, arms: { L: { reach: [0.34, 0.5, 0.18] }, R: { reach: [0.26, 0.64, 0.02] } }, tint: 0.6 });

export const civilianFrames = {
  0: cower(0),
  1: mix(cower(0), stand, 0.4),
  2: mix(cower(0), stand, 0.78),
  3: stand,
  4: breathe(0),
  5: breathe(0.5),
  6: breathe(1),
  7: breathe(0.5),
  12: flinch,
  13: merge(mix(flinch, stand, 0.55), { tint: 0.25 }),
  14: flinch,
  15: merge(mix(flinch, kneel(), 0.35), { arms: cover }),
  16: merge(mix(stand, kneel(), 0.7), { arms: cover, tint: 0.3 }),
  17: kneel(0),
  18: kneel(1),
  67: cower(0),
  68: cower(1),
};

/** One frame of the walk, phase k from 0 to 1, turned ry degrees from facing the camera: hands kept up. */
function walk(ry, k) {
  const a = 2 * Math.PI * k, s = Math.sin(a), c = Math.cos(a);
  const swing = 26;
  return merge(stand, {
    root: { ry },
    spine: { rx: 8, ry: -4 * s },
    chest: { rx: 2, ry: 4 * s },
    head: { rx: -4, ry: -3 * s },
    legs: {
      L: { rx: -swing * s, rz: 2, knee: 6 + 50 * Math.max(0, c) ** 2 },
      R: { rx: swing * s, rz: -2, knee: 6 + 50 * Math.max(0, -c) ** 2 },
    },
    arms: { L: { reach: [0.28, 0.58 + 0.015 * s, 0.1] }, R: { reach: [0.28, 0.58 - 0.015 * s, 0.1] } },
  });
}
for (const [first, ry] of [[35, -90], [43, 90], [51, 0], [59, 180]]) for (let i = 0; i < 8; i++) civilianFrames[first + i] = walk(ry, i / 8);
