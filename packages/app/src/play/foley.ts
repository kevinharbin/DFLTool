// Mechanical sounds made from filtered noise and short metal rings, so they need no sound files: a
// magazine coming out and going in, a slide racking, a grenade pin pulled and its spoon flying off.

/** Shared white noise, made once per audio context. */
const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ac: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(ac);
  if (!b) {
    const n = ac.sampleRate;
    b = ac.createBuffer(1, n, ac.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ac, b);
  }
  return b;
}

/** A burst of band-passed noise: a click when short, a scrape or slide when longer (f0 to f1 sweeps it). */
function burst(ac: BaseAudioContext, out: AudioNode, t: number, dur: number, f0: number, f1: number, q: number, vol: number, attack = 0.002) {
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac);
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = q;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

/** A struck piece of metal: a few inharmonic partials ringing down. */
function ring(ac: BaseAudioContext, out: AudioNode, t: number, f: number, dur: number, vol: number, partials = [1, 2.76, 5.4]) {
  partials.forEach((m, i) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.value = f * m;
    const v = vol / (1 + i * 1.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur / (1 + i * 0.7));
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  });
}

/** A low, dull knock: polymer and steel seating against each other. */
function thump(ac: BaseAudioContext, out: AudioNode, t: number, f: number, dur: number, vol: number) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(f * 1.6, t);
  o.frequency.exponentialRampToValueAtTime(f, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** A sharp mechanical click with a little metal in it. */
function click(ac: BaseAudioContext, out: AudioNode, t: number, vol: number, f = 3200) {
  burst(ac, out, t, 0.018, f, f * 0.8, 6, vol, 0.001);
  ring(ac, out, t, f * 0.9, 0.05, vol * 0.25);
}

/**
 * A magazine change from the start of a reload, fitted to its length: the release clicks and the empty
 * magazine slides out, then the full one slides in and seats with a clack just before the reload ends.
 */
export function reloadStart(ac: BaseAudioContext, out: AudioNode, length: number) {
  const t = ac.currentTime + 0.005;
  click(ac, out, t, 0.5, 2600);
  burst(ac, out, t + 0.02, 0.11, 1800, 900, 2.5, 0.22, 0.01);
  // The new one in: a short slide, then the seat.
  const seat = t + Math.max(0.2, length - 0.08);
  burst(ac, out, seat - 0.09, 0.09, 900, 1600, 2.5, 0.2, 0.02);
  thump(ac, out, seat, 140, 0.07, 0.55);
  click(ac, out, seat, 0.55, 2300);
}

/** Ready again: the slide racked back and slammed home. */
export function reloadDone(ac: BaseAudioContext, out: AudioNode) {
  const t = ac.currentTime + 0.005;
  burst(ac, out, t, 0.06, 2200, 3400, 3, 0.18, 0.005);
  click(ac, out, t + 0.06, 0.45, 3600);
  burst(ac, out, t + 0.1, 0.04, 3400, 2000, 3, 0.16, 0.003);
  thump(ac, out, t + 0.14, 220, 0.05, 0.4);
  click(ac, out, t + 0.14, 0.6, 3000);
}

/** A grenade's pin pulled: a short metal scrape as it slides out, and the ring pinging free. */
export function pinPull(ac: BaseAudioContext, out: AudioNode) {
  const t = ac.currentTime + 0.005;
  burst(ac, out, t, 0.09, 2500, 6000, 5, 0.28, 0.01);
  click(ac, out, t + 0.085, 0.5, 4200);
  ring(ac, out, t + 0.09, 2950, 0.45, 0.26, [1, 1.51, 2.93]);
}

/** Putting the pin back: a softer reverse scrape and a click. */
export function pinBack(ac: BaseAudioContext, out: AudioNode) {
  const t = ac.currentTime + 0.005;
  burst(ac, out, t, 0.08, 5000, 2600, 5, 0.12, 0.01);
  click(ac, out, t + 0.08, 0.25, 3800);
}

/** The throw: the spoon flicks off with a ping, and the grenade swishes away. */
export function toss(ac: BaseAudioContext, out: AudioNode) {
  const t = ac.currentTime + 0.005;
  click(ac, out, t, 0.5, 4600);
  ring(ac, out, t + 0.005, 3900, 0.25, 0.18, [1, 1.7]);
  burst(ac, out, t + 0.03, 0.3, 500, 1400, 1.2, 0.22, 0.06);
}
