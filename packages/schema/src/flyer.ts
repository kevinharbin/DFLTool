// Flyers on a path stop at each point long enough to shoot (README "Flyers"): an attacking flyer
// shoots only while stopped, its attack timer waiting while it flies, so each stop must last until its
// next shot, at the slowest difficulty. The first stop also waits out its spawn animation. A difficulty
// that speeds paths up shortens the stops with them, so it needs longer ones written.
import type { ResolvedRules } from './rules.ts';
import type { Actor, Sheet } from './schemas.ts';

/** Extra time on each stop, so the shot comes before it moves on. */
export const FLYER_STOP_MARGIN = 0.3;

/** Whether an actor is a flyer that shoots: its path needs a stop at each point and loop bounce. */
export function isShootingFlyer(actor: Actor | undefined): boolean {
  return !!actor && actor.movement?.type === 'fly' && !!actor.attack && (actor.kind === 'enemy' || actor.kind === 'boss');
}

/**
 * Seconds each stop of a shooting flyer's path needs: its first shot (spawn animation and attack
 * delay) or the next (repeat), whichever is longer, at the difficulty that slows attacks most, and a
 * little more; rounded up to a tenth. Null for an actor that is not a shooting flyer.
 */
export function flyerStop(actor: Actor | undefined, sheet: Sheet | undefined, rules: ResolvedRules): number | null {
  if (!isShootingFlyer(actor)) return null;
  const atk = actor!.attack!;
  const anim = actor!.animations?.spawn;
  const name = Array.isArray(anim) ? anim[0] : anim;
  const a = name ? sheet?.animations[name] : undefined;
  const spawn = a ? a.frames.length / a.fps : 0;
  let need = 0;
  for (const d of ['easy', 'normal', 'hard'] as const) {
    const ov = actor!.difficulty?.[d];
    const m = (ov?.delay_mult ?? 1) * rules.difficulty[d].timer_mult, speed = (ov?.speed_mult ?? 1) * rules.difficulty[d].speed_mult;
    need = Math.max(need, (spawn + atk.delay * m) * speed, (atk.repeat ?? atk.delay) * m * speed);
  }
  return Math.ceil((need + FLYER_STOP_MARGIN) * 10 - 1e-9) / 10;
}
