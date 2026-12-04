/**
 * The play page's laser setup: camera, corners (found automatically or dragged), detector settings,
 * gun profiles and the 5-shot zero. Laser strikes go to the game through onShot, corrected by the
 * current gun's zero and mapped into the game picture.
 */
import { applyZero, computeZero, ZERO_SHOTS, type Quad, type Zero } from '@dfl/detector';
import { LaserInput } from '../laser/input.ts';
import { ContentMask } from '../laser/mask.ts';
import { addGun, currentGun, loadGuns, saveGuns } from '../laser/guns.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Picture { x: number; y: number; w: number; h: number }

export const laser = new LaserInput($<HTMLVideoElement>('cam'));
const guns = loadGuns();
/** Where the game's own red changed lately; strikes there must be stronger (spec 8, step 6). */
export const mask = new ContentMask();
/** In masked places, a strike's rise must be this many times the detector threshold. */
const MASK_FACTOR = 4;
/** Strikes dropped by the mask, for automated checks. */
export const masked: { x: number; y: number; peak: number }[] = [];

/** What the play canvas shows instead of the game, while setting up. */
export let screen: 'none' | 'dark' | 'light' | 'zero' = 'none';
/** Zero shots so far, in game picture shares. */
export let zeroShots: [number, number][] = [];
let zeroResult: ReturnType<typeof computeZero> | null = null;

let hooks: {
  picture: () => Picture;
  /** How far down strikes count, in picture shares: 1, or more with a status bar under the picture. */
  bottom: () => number;
  onShot: (x: number, y: number) => void;
  playing: () => boolean;
  menu: () => void;
  /** A strike while a menu or card shows, in CSS pixels on the page: it presses what it lands on. */
  menuShot: (x: number, y: number) => void;
};

export function gun() {
  return currentGun(guns);
}

/** A point in display shares (what the camera mapping gives) as game picture shares. */
function toPicture(u: number, v: number): [number, number] {
  const P = hooks.picture();
  return [(u * innerWidth - P.x) / P.w, (v * innerHeight - P.y) / P.h];
}

/** A laser strike or click while zeroing, in picture shares. */
export function zeroShot(x: number, y: number) {
  if (screen !== 'zero' || zeroShots.length >= ZERO_SHOTS) return;
  zeroShots.push([x, y]);
  if (zeroShots.length === ZERO_SHOTS) setTimeout(showZeroResult, 400);
}

export function initLaser(h: typeof hooks) {
  hooks = h;
  laser.onStrike = (u, v, s) => {
    const [x, y] = toPicture(u, v);
    // Zeroing takes its shots; once they are in, its result card is shot like any menu.
    if (screen === 'zero' && zeroShots.length < ZERO_SHOTS) return zeroShot(x, y);
    if (!hooks.playing()) {
      // Menus, but not while setting up: the camera preview and the corner flashes are not for shooting.
      if (!$('setup').hidden || screen === 'dark' || screen === 'light') return;
      const [zx, zy] = applyZero(gun().zero, x, y);
      const P = hooks.picture();
      return hooks.menuShot(P.x + zx * P.w, P.y + zy * P.h);
    }
    if (s.peak < MASK_FACTOR * laser.settings.threshold && mask.busyAt(u, v)) {
      masked.push({ x: u, y: v, peak: s.peak });
      if (masked.length > 50) masked.shift();
      return;
    }
    const [zx, zy] = applyZero(gun().zero, x, y);
    if (zx >= 0 && zx <= 1 && zy >= 0 && zy <= hooks.bottom()) hooks.onShot(zx, zy);
  };
  laser.onFrame = (spot) => (lastSpot = spot ? { ...spot, at: performance.now() } : lastSpot);

  const s = laser.settings;
  $<HTMLSelectElement>('lmode').value = s.mode;
  $<HTMLSelectElement>('lsig').value = s.signal;
  $<HTMLInputElement>('lthr').value = String(s.threshold);
  $('lthv').textContent = String(s.threshold);
  $('lsetup').onclick = openSetup;
  $('ldone').onclick = closeSetup;
  $('lstart').onclick = () => startCamera();
  $('lstop').onclick = () => {
    laser.stop();
    refresh();
  };
  $<HTMLSelectElement>('lcam').onchange = () => {
    laser.settings.deviceId = $<HTMLSelectElement>('lcam').value;
    laser.save();
    if (laser.running) startCamera();
  };
  $<HTMLSelectElement>('lmode').onchange = () => {
    laser.settings.mode = $<HTMLSelectElement>('lmode').value;
    laser.save();
    if (laser.running) startCamera();
  };
  $<HTMLSelectElement>('lsig').onchange = () => {
    laser.settings.signal = $<HTMLSelectElement>('lsig').value as typeof s.signal;
    laser.save();
  };
  $<HTMLInputElement>('lthr').oninput = () => {
    laser.settings.threshold = +$<HTMLInputElement>('lthr').value;
    $('lthv').textContent = String(laser.settings.threshold);
    laser.save();
  };
  $('lcorners').onclick = findCorners;
  $('lnew').onclick = () => {
    const name = prompt('Name for this gun (for example: Glock 19 with Blackbeard)');
    if (name === null) return;
    addGun(guns, name);
    refresh();
  };
  $<HTMLSelectElement>('lguns').onchange = () => {
    guns.current = $<HTMLSelectElement>('lguns').value;
    saveGuns(guns);
    refresh();
  };
  $<HTMLInputElement>('lmag').onchange = () => {
    const v = Math.round(+$<HTMLInputElement>('lmag').value);
    const g = gun();
    if (v >= 1 && v <= 30) g.magazine = v;
    else delete g.magazine;
    saveGuns(guns);
  };
  $('lzero').onclick = startZero;
  $('zok').onclick = () => {
    if (zeroResult?.zero) {
      gun().zero = zeroResult.zero;
      saveGuns(guns);
    }
    endZero();
  };
  $('zagain').onclick = () => {
    $('zres').hidden = true;
    zeroShots = [];
  };
  $('zcancel').onclick = endZero;
  setupPreview();
  setInterval(refresh, 500);
  refresh();
}

function refresh() {
  const st = laser.status();
  $('lstat').textContent = st.text;
  $('lstate').textContent = laser.running ? 'on' : 'off';
  const g = gun();
  $('lgun').textContent = laser.running ? `${g.name}${g.zero ? ', zeroed' : ', not zeroed'}` : '';
  $('lnote').textContent = !laser.running
    ? 'Without the laser, click or tap to shoot.'
    : !g.zero
      ? 'Zero this gun in Laser setup before playing.'
      : document.fullscreenElement || $<HTMLInputElement>('fs').checked
        ? 'Laser strikes and clicks both count.'
        : 'Turn on Full screen: the corners were found on the whole display.';
  $('lnote').className = 'status' + (laser.running && (!g.zero || !$<HTMLInputElement>('fs').checked) ? ' warn' : '');
  const sel = $<HTMLSelectElement>('lguns');
  const opts = guns.guns.map((x) => `<option value="${x.id}">${escape(x.name)}</option>`).join('');
  if (sel.innerHTML !== opts) sel.innerHTML = opts;
  sel.value = g.id;
  const mag = $<HTMLInputElement>('lmag');
  if (document.activeElement !== mag) mag.value = g.magazine ? String(g.magazine) : '';
  $('lzst').textContent = g.zero ? `Zeroed ${new Date(g.zero.at).toLocaleDateString()}: ${describeZero(g.zero)}` : 'Not zeroed yet.';
  $<HTMLButtonElement>('lcorners').disabled = !laser.running;
  $<HTMLButtonElement>('lzero').disabled = !laser.running;
}

const escape = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function describeZero(z: Zero) {
  const pct = (v: number) => `${Math.abs(v * 100).toFixed(1)}%`;
  const across = Math.abs(z.dx) < 0.0005 ? 'centred across' : `${pct(z.dx)} ${z.dx > 0 ? 'right' : 'left'}`;
  const down = Math.abs(z.dy) < 0.0005 ? 'centred up and down' : `${pct(z.dy)} ${z.dy > 0 ? 'low' : 'high'}`;
  return `hits ${across}, ${down}; group ${(z.spread * 100).toFixed(1)}% of the picture height`;
}

async function openSetup() {
  $('start').hidden = true;
  $('setup').hidden = false;
  try {
    const cams = await laser.cameras();
    const sel = $<HTMLSelectElement>('lcam');
    sel.innerHTML = '<option value="">Rear camera</option>' + cams.map((c, i) => `<option value="${c.deviceId}">${escape(c.label || `Camera ${i + 1}`)}</option>`).join('');
    sel.value = laser.settings.deviceId;
    if (sel.value !== laser.settings.deviceId) sel.value = '';
  } catch {
    /* listed after the camera starts */
  }
  refresh();
}

function closeSetup() {
  $('setup').hidden = true;
  hooks.menu();
}

async function startCamera() {
  $('lstat').textContent = 'Starting camera…';
  try {
    await laser.start();
    laser.save();
    const v = laser.video;
    $('lstage').style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`;
    await openSetup();
  } catch (e) {
    $('lstat').textContent = (e as Error).message;
  }
  refresh();
}

async function fullscreen() {
  if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.().catch(() => {});
}

async function findCorners() {
  $('lcst').textContent = 'Finding corners: keep the camera still.';
  $('setup').hidden = true;
  await fullscreen();
  try {
    const r = await laser.findCorners((phase) => (screen = phase));
    $('lcst').textContent = r.ok
      ? `Corners found: the picture covers ${Math.round(r.coverage! * 100)}% of the camera view. ${r.warning ?? 'Check the outline below.'}`
      : `Corners not found: ${r.reason} The corners were not changed.`;
  } catch (e) {
    $('lcst').textContent = `Corners not found: ${(e as Error).message}`;
  } finally {
    screen = 'none';
    $('setup').hidden = false;
  }
}

async function startZero() {
  $('setup').hidden = true;
  await fullscreen();
  zeroShots = [];
  screen = 'zero';
  laser.resetBackground();
}

function showZeroResult() {
  zeroResult = computeZero(zeroShots);
  const ok = zeroResult.ok && zeroResult.zero;
  $('zrt').textContent = ok ? 'Zero found' : 'No zero';
  $('zrx').textContent = ok
    ? `Your shots ${describeZero(zeroResult.zero!)}.${zeroResult.used.length < zeroShots.length ? ` ${zeroShots.length - zeroResult.used.length} shot far from the rest was left out.` : ''} From now on the game moves every strike by this much.`
    : (zeroResult.reason ?? 'Try again.');
  $<HTMLButtonElement>('zok').hidden = !ok;
  $('zres').hidden = false;
}

function endZero() {
  $('zres').hidden = true;
  screen = 'none';
  zeroShots = [];
  zeroResult = null;
  $('setup').hidden = false;
  refresh();
}

/** Draws the setup screens over the whole display. Returns false when the game should draw. */
export function drawScreen(ctx: CanvasRenderingContext2D, P: Picture): boolean {
  if (screen === 'none') return false;
  if (screen === 'dark' || screen === 'light') {
    ctx.fillStyle = screen === 'dark' ? '#000' : '#c0c0c0';
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    return true;
  }
  // Zero target: rings in the middle of the picture on a dark gray field like the game's.
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.fillStyle = '#3a4048';
  ctx.fillRect(P.x, P.y, P.w, P.h);
  const cx = P.x + P.w / 2, cy = P.y + P.h / 2, u = P.h / 100;
  for (const [r, c] of [[12, '#f4f4f4'], [8, '#3a4048'], [5, '#f4f4f4'], [2, '#d62828']] as const) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(cx, cy, r * u, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = `700 ${4 * u}px system-ui, sans-serif`;
  ctx.fillText(`Aim at the red centre and fire ${ZERO_SHOTS} shots, slowly.`, cx, P.y + 12 * u);
  ctx.font = `600 ${3 * u}px system-ui, sans-serif`;
  ctx.fillText(`Shot ${Math.min(zeroShots.length + 1, ZERO_SHOTS)} of ${ZERO_SHOTS}`, cx, P.y + P.h - 8 * u);
  // Shot marks in cyan: the detector looks for red, and a red or yellow mark would read as a lit laser.
  for (const [x, y] of zeroShots) {
    ctx.strokeStyle = '#4fd6e8';
    ctx.lineWidth = Math.max(2, 0.5 * u);
    ctx.beginPath();
    ctx.arc(P.x + x * P.w, P.y + y * P.h, 1.4 * u, 0, 7);
    ctx.stroke();
  }
  return true;
}

// ---------- Setup preview: the camera image with the corner outline; drag a corner to move it. ----------

let lastSpot: { x: number; y: number; at: number } | null = null;

function setupPreview() {
  const c = $<HTMLCanvasElement>('lprev');
  const x = c.getContext('2d')!;
  let drag = -1;
  let q = laser.quad.map((p) => [...p] as [number, number]);
  const pos = (e: PointerEvent) => {
    const r = c.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r] as const;
  };
  c.addEventListener('pointerdown', (e) => {
    const [px, py, r] = pos(e);
    q = laser.quad.map((p) => [...p] as [number, number]);
    let bd = 34;
    q.forEach(([qx, qy], i) => {
      const d = Math.hypot((qx - px) * r.width, (qy - py) * r.height);
      if (d < bd) {
        bd = d;
        drag = i;
      }
    });
    if (drag >= 0) c.setPointerCapture(e.pointerId);
  });
  c.addEventListener('pointermove', (e) => {
    if (drag < 0) return;
    const [px, py] = pos(e);
    q[drag] = [Math.min(1, Math.max(0, px)), Math.min(1, Math.max(0, py))];
    laser.setQuad(q.map((p) => [...p]) as unknown as Quad);
  });
  c.addEventListener('pointerup', () => (drag = -1));
  const frame = () => {
    requestAnimationFrame(frame);
    if ($('setup').hidden) return;
    const r = c.getBoundingClientRect();
    if (c.width !== Math.round(r.width) || c.height !== Math.round(r.height)) {
      c.width = Math.round(r.width);
      c.height = Math.round(r.height);
    }
    const W = c.width, H = c.height;
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    if (laser.running && laser.video.videoWidth) x.drawImage(laser.video, 0, 0, W, H);
    else {
      x.fillStyle = '#9aa4b1';
      x.textAlign = 'center';
      x.font = '15px system-ui, sans-serif';
      x.fillText('Start the camera to see what it sees.', W / 2, H / 2);
      return;
    }
    const qq = laser.quad;
    x.strokeStyle = '#7fc4cf';
    x.lineWidth = 2;
    x.beginPath();
    qq.forEach(([a, b], i) => (i ? x.lineTo(a * W, b * H) : x.moveTo(a * W, b * H)));
    x.closePath();
    x.stroke();
    qq.forEach(([a, b], i) => {
      x.fillStyle = i === drag ? '#7fc4cf' : 'rgba(18,22,26,.85)';
      x.beginPath();
      x.arc(a * W, b * H, 12, 0, 7);
      x.fill();
      x.stroke();
      x.fillStyle = '#dfe4e8';
      x.font = '12px system-ui, sans-serif';
      x.textAlign = 'center';
      x.fillText(String(i + 1), a * W, b * H + 4);
    });
    if (lastSpot && performance.now() - lastSpot.at < 500) {
      x.strokeStyle = '#ffd23f';
      x.beginPath();
      x.arc(lastSpot.x * W, lastSpot.y * H, 14, 0, 7);
      x.stroke();
    }
  };
  requestAnimationFrame(frame);
}
