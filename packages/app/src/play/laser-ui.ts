/**
 * The play page's laser setup: camera, corners (found automatically or dragged), detector settings,
 * gun profiles, the 5-shot zero and zero check mode. Laser strikes go to the game through onShot, corrected by the
 * current gun's zero and mapped into the game picture.
 */
import { applyZero, checkZero, computeZero, LARGE_ZERO_OFFSET, zeroStrikeCounts, CHECK_MIN_SHOTS, NOISE_CAP, NOISY, ZERO_SHOTS, type DarkenResult, type NoiseResult, type Quad, type Zero } from '@dfl/detector';
import { aboveFloor, LAG_MAX_MS, lagSeconds, LaserInput } from '../laser/input.ts';
import { EchoGuard } from '../laser/echo.ts';
import { describeZoom } from '../laser/zoom.ts';
import { ContentMask } from '../laser/mask.ts';
import { addGun, currentGun, loadGuns, playerGun, saveGuns } from '../laser/guns.ts';
import { drawShotMarks, drawZeroRings, ZERO_FIELD } from '../laser/zero-target.ts';
import { download, PlayLog, type LogEntry, type StrikeUse } from '../laser/playlog.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Picture { x: number; y: number; w: number; h: number }

export const laser = new LaserInput($<HTMLVideoElement>('cam'));
const guns = loadGuns();
/** Where the game's own red changed lately; strikes there must be stronger (spec 8, step 6). */
export const mask = new ContentMask();
/**
 * In masked places, a strike's rise must be this many times the detector threshold, up to MASK_MAX. Was 4: in
 * 3D levels the enemies themselves are busy (a drone always, a soldier while firing), so a shot on them needed a
 * rise of 72 at threshold 18, and laser shots on Canyon Run did no damage while mouse clicks did (2026-12-30).
 * Real shots in that day's play log rose 35 to 204 (a fifth under 72); the false strikes left rose 19 to 22.
 */
const MASK_FACTOR = 2.5;
/** The most a masked place asks for: with a high automatic threshold, a strong hit (200 and up) still counts. */
const MASK_MAX = 200;
/** Strikes in play that are the game's own hit effect seen by the camera (laser/echo.ts). */
const echoes = new EchoGuard();
/** Strikes dropped by the mask, for automated checks. */
export const masked: { x: number; y: number; peak: number }[] = [];

/** What the play canvas shows instead of the game, while setting up. */
export let screen: 'none' | 'dark' | 'light' | 'white' | 'quiet' | 'zero' | 'check' = 'none';
/** Zero shots so far, in game picture shares. */
export let zeroShots: [number, number][] = [];
let zeroResult: ReturnType<typeof computeZero> | null = null;
/** Set while zeroing before the session's first play: called when the zero is used or skipped, instead of reopening setup. */
let zeroThen: (() => void) | null = null;
/** Whose gun is being zeroed (0 for player 1), and where its target is: the middle, or the player's own half in two-player play (spec 7.4.1). */
let zeroPlayer = 0;
let zeroTarget: [number, number] = [0.5, 0.5];

/**
 * Set when the phone may have moved since its camera found the screen's corners: a jolt, a quick turn, or a
 * turn to portrait (and back). The next game starts by finding the corners again (cornersBeforePlay).
 */
let moved = false;
/** A jolt: acceleration past this, gravity left out (m/s²). A tap on the screen stays well under it. */
const JOLT = 2.5;
/** A quick turn: rotation past this (°/s). */
const SPIN = 90;

function watchMotion() {
  addEventListener('devicemotion', (e) => {
    const a = e.acceleration, r = e.rotationRate;
    const am = a ? Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) : 0;
    const rm = r ? Math.hypot(r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0) : 0;
    if (am > JOLT || rm > SPIN) moved = true;
  });
  const portrait = matchMedia('(orientation: portrait)');
  portrait.addEventListener('change', () => {
    if (portrait.matches) moved = true;
  });
}

/**
 * Before a game: when the phone moved since the corners were found, and the laser is on, finds them again.
 * Resolves once they are found, or the player plays on with the old ones.
 */
export async function cornersBeforePlay(): Promise<void> {
  if (!moved || !laser.running) return;
  $('start').hidden = true;
  await fullscreen();
  for (;;) {
    $('cmove').hidden = false;
    $('cmt').textContent = 'The phone moved';
    $('cmx').textContent = "Finding the screen's corners again: keep the camera still.";
    $('cmrow').hidden = true;
    await sleep(1500);
    $('cmove').hidden = true;
    let why = '';
    try {
      const r = await laser.findCorners((phase) => (screen = phase));
      if (!r.ok) why = r.reason ?? '';
    } catch (e) {
      why = (e as Error).message;
    } finally {
      screen = 'none';
    }
    if (!why) {
      moved = false;
      return;
    }
    $('cmove').hidden = false;
    $('cmt').textContent = 'Corners not found';
    $('cmx').textContent = `${why} Point the camera at the whole screen and try again, or play with the corners found before.`;
    $('cmrow').hidden = false;
    const again = await new Promise<boolean>((res) => {
      $('cmAgain').onclick = () => res(true);
      $('cmPlay').onclick = () => res(false);
    });
    $('cmove').hidden = true;
    if (!again) {
      moved = false;
      return;
    }
  }
}
/** The build, as the menu shows it (Version …), so a photo of the zero screen says which build ran. */
const VERSION = document.getElementById('ver')?.textContent ?? '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Zero check shots, corrected by the gun's zero, in game picture shares; they stay until cleared. */
export let checkShots: [number, number][] = [];
/** Where Back goes from the zero check, and when it opened (strikes just after are ones carried over). */
let checkFrom: 'menu' | 'setup' = 'setup';
let checkOpened = 0;
/** When the zero screen opened, and when its last laser shot counted (performance.now ms). */
let zeroOpened = 0, zeroLast = 0;
/** Laser strikes the zero screen did not count, in picture shares: shown faintly, so a wrong outline or phantoms are plain to see. */
let zeroIgnored: [number, number][] = [];
const CHECK_GUARD = 600;

let hooks: {
  picture: () => Picture;
  /** How far down strikes count, in picture shares: 1, or more with a status bar under the picture. */
  bottom: () => number;
  /** A strike in play, corrected by its player's zero (player 0 is player 1), judged `ago` seconds back. */
  onShot: (x: number, y: number, player: number, ago: number) => string | undefined;
  /** What a shot there would land on, judged `ago` seconds back, without shooting. */
  peek: (x: number, y: number, ago: number) => string | undefined;
  /** Whether a point (picture shares) is on a health bar, where nothing is shot. */
  onHealthBar: (x: number, y: number) => boolean;
  /** The level and scene being played, for the laser log. */
  where: () => { level?: string; scene?: string };
  /** Whose strike it is, from where it landed before any zero (picture shares across): 0 with one player. */
  ownerOf: (x: number) => number;
  /** The half of the picture a player's strikes stay in after their zero (split screen), or null where they reach the whole picture. */
  half: (player: number) => [number, number] | null;
  playing: () => boolean;
  menu: () => void;
  /** A strike while a menu or card shows, in CSS pixels on the page: it presses what it lands on. */
  menuShot: (x: number, y: number) => void;
  /** The start menu's Full screen option: play goes full screen, where the corners were found. */
  fullScreen: () => boolean;
};

/** Every strike while the game runs (laser log, saved from the laser setup or the pause card). */
export const playLog = new PlayLog();

export function gun() {
  return currentGun(guns);
}

/** A player's gun profile (0 for player 1). */
export function gunOf(player: number) {
  return playerGun(guns, player);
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

/**
 * At the session's first play: turns the camera back on if it was set up before (a camera was picked and
 * started on this device). True when the laser is on.
 */
export async function resumeCamera(): Promise<boolean> {
  if (laser.running) return true;
  if (!laser.settings.deviceId) return false;
  try {
    await laser.start();
    laser.save();
    return true;
  } catch {
    return false;
  } finally {
    refresh();
  }
}

/**
 * The zero screen before the session's first play (spec 7.2): resolves once the new zero is used, or the
 * player skips and keeps the one they have.
 */
export function zeroBeforePlay(players: 1 | 2 = 1): Promise<void> {
  return new Promise((res) => {
    const one = (player: number, target: [number, number], then: () => void) => {
      zeroThen = then;
      $('start').hidden = true;
      const who = players === 2 ? `player ${player + 1}'s` : 'the current';
      $('zskipB').textContent = gunOf(player).zero ? `Skip: keep ${who} zero` : `Skip: ${players === 2 ? `player ${player + 1} plays` : 'play'} without a zero`;
      $('zskip').hidden = false;
      void startZero(player, target);
    };
    // Two players zero one after the other, each at a target in their own half (spec 7.4.1).
    if (players === 1) one(0, [0.5, 0.5], res);
    else one(0, [0.25, 0.5], () => one(1, [0.75, 0.5], res));
  });
}

/** A shot at the zero check target, in picture shares (already corrected by the zero). */
export function checkShot(x: number, y: number) {
  if (screen !== 'check' || performance.now() - checkOpened < CHECK_GUARD) return;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  checkShots.push([x, y]);
  if (checkShots.length > 100) checkShots.shift();
}

/** Zero check mode: the zero target, where shots stay until cleared, with the group's center and spread. */
export async function startCheck(from: 'menu' | 'setup') {
  checkFrom = from;
  $('setup').hidden = true;
  $('start').hidden = true;
  await fullscreen();
  checkShots = [];
  screen = 'check';
  checkOpened = performance.now();
  $('zcheck').hidden = false;
  laser.resetBackground();
}

function endCheck(to: 'menu' | 'setup' | 'zero') {
  $('zcheck').hidden = true;
  checkShots = [];
  screen = 'none';
  if (to === 'zero') return void startZero();
  if (to === 'setup') {
    $('setup').hidden = false;
    refresh();
  } else hooks.menu();
}

export function initLaser(h: typeof hooks) {
  hooks = h;
  watchMotion();
  laser.onStrike = (u, v, s) => {
    const [x, y] = toPicture(u, v);
    const log = (use: StrikeUse, more: Partial<LogEntry> = {}) => playLog.add(s, [x, y], use, more);
    if (screen === 'check') {
      if (!aboveFloor(s.peak, laser.settings.threshold)) return void log('faint');
      // A strike on the button row presses it; anywhere else on the picture is a shot at the target.
      const [zx, zy] = applyZero(gun().zero, x, y);
      const P = hooks.picture();
      const px = P.x + zx * P.w, py = P.y + zy * P.h;
      if (document.elementFromPoint(px, py)?.closest('#zcheck button')) {
        log('menu', { aimed: [zx, zy] });
        return hooks.menuShot(px, py);
      }
      log('check', { aimed: [zx, zy] });
      return checkShot(zx, zy);
    }
    // Zeroing takes its shots; once they are in, its result card is shot like any menu.
    if (screen === 'zero' && zeroShots.length < ZERO_SHOTS) {
      // Faint strikes are neither zero shots nor presses on the Skip bar (2026-12-30: two pressed it).
      if (!aboveFloor(s.peak, laser.settings.threshold)) return void log('zero-ignored');
      // Before the first play, the Skip bar along the bottom is shot like a menu (through the current zero).
      if (zeroThen) {
        const [zx, zy] = applyZero(gunOf(zeroPlayer).zero, x, y);
        const P = hooks.picture();
        const px = P.x + zx * P.w, py = P.y + zy * P.h;
        if (document.elementFromPoint(px, py)?.closest('#zskip button')) {
          log('menu', { aimed: [zx, zy] });
          return hooks.menuShot(px, py);
        }
      }
      // Strikes in quick bursts or just after the screen opened are not shots (zeroStrikeCounts); anywhere else counts.
      const now = performance.now();
      if (now - zeroOpened < CHECK_GUARD) return void log('zero-ignored');
      if (!zeroStrikeCounts(now - zeroLast)) {
        log('zero-ignored');
        zeroIgnored.push([x, y]);
        if (zeroIgnored.length > 40) zeroIgnored.shift();
        return;
      }
      zeroLast = now;
      log('zero');
      return zeroShot(x, y);
    }
    if (!hooks.playing()) {
      // Menus, but not while setting up: the camera preview and the corner flashes are not for shooting.
      if (!$('setup').hidden || screen === 'dark' || screen === 'light' || screen === 'white' || screen === 'quiet') return void log('setup');
      // The zero's result card is shot through the zero just found, not the one it replaces: that one may be
      // far out (2026-12-29: a zero taken while shots were placed 120 camera rows low put hits on the card
      // that far above). No zero found: plain.
      if (!aboveFloor(s.peak, laser.settings.threshold)) return void log('menu-weak');
      if (screen === 'zero') {
        const [zx, zy] = applyZero(zeroResult?.ok ? zeroResult.zero : undefined, x, y);
        const P = hooks.picture();
        log('menu', { aimed: [zx, zy] });
        return hooks.menuShot(P.x + zx * P.w, P.y + zy * P.h);
      }
      // With two players, whoever shoots a menu does it through their own zero.
      const [zx, zy] = applyZero(gunOf(hooks.ownerOf(x)).zero, x, y);
      const P = hooks.picture();
      log('menu', { aimed: [zx, zy] });
      return hooks.menuShot(P.x + zx * P.w, P.y + zy * P.h);
    }
    if (!aboveFloor(s.peak, laser.settings.threshold)) return void log('faint', hooks.where());
    if (hooks.onHealthBar(x, y)) return void log('health-bar', hooks.where());
    if (echoes.isEcho(x, y, s.peak, s.ts)) return void log('echo', hooks.where());
    if (s.peak < Math.min(MASK_MAX, MASK_FACTOR * laser.settings.threshold) && mask.busyAt(u, v)) {
      masked.push({ x: u, y: v, peak: s.peak });
      if (masked.length > 50) masked.shift();
      return void log('masked', hooks.where());
    }
    // Split screen (spec 6.7.1): the half it lands in says whose it is, judged before any zero; that player's
    // zero then moves it, and it stays in their half.
    const player = hooks.ownerOf(x);
    const [cx, zy] = applyZero(gunOf(player).zero, x, y);
    const half = hooks.half(player);
    const zx = half ? Math.min(half[1] - 1e-6, Math.max(half[0], cx)) : cx;
    const at = hooks.where();
    if (zx >= 0 && zx <= 1 && zy >= 0 && zy <= hooks.bottom()) echoes.shot(x, y, s.peak, s.ts);
    if (zx >= 0 && zx <= 1 && zy >= 0 && zy <= hooks.bottom()) {
      // Lag compensation: judged against the picture the player saw. The log also keeps what it would have
      // landed on the other way (before the shot, which may change what is there), to weigh it up.
      const ago = laser.lagSeconds();
      // Off: as it would be with the measured delay (or the one set by hand, if none is measured).
      const alt = ago > 0 ? 0 : lagSeconds({ mode: 'manual', ms: laser.delay?.ms ?? laser.lag.ms }, null);
      const at2 = hooks.peek(zx, zy, alt);
      const result = hooks.onShot(zx, zy, player, ago) ?? 'none';
      log('shot', { aimed: [zx, zy], player, ...at, result, lag: Math.round(ago * 1000), ...(at2 !== undefined ? { other: { lag: Math.round(alt * 1000), at: at2 } } : {}) });
    }
    else log('off-picture', { aimed: [zx, zy], player, ...at });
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
  initPlayLog();
  $('lcorners').onclick = () => void withCamera(findCorners);
  $('ldelay').onclick = () => void withCamera(measureDelay);
  // Lag compensation: off, the measured delay, or ms set by hand.
  const lagSel = $<HTMLSelectElement>('llag'), lagMs = $<HTMLInputElement>('llagms');
  lagSel.onchange = () => {
    laser.lag.mode = lagSel.value as typeof laser.lag.mode;
    laser.saveLag();
    showLag();
  };
  lagMs.onchange = () => {
    // It shows the measured delay in the other modes: only a value set by hand is kept.
    if (laser.lag.mode !== 'manual') return showLag();
    const v = Number(lagMs.value);
    if (Number.isFinite(v)) laser.lag.ms = Math.max(0, Math.min(LAG_MAX_MS, Math.round(v)));
    laser.saveLag();
    showLag();
  };
  showLag();
  $('lnoise').onclick = () => void withCamera(measureNoise);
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
  $('lzero').onclick = () => void withCamera(() => startZero());
  $('lzero2').onclick = () => void withCamera(() => startZero(1, [0.75, 0.5]));
  $<HTMLSelectElement>('lguns2').onchange = () => {
    guns.second = $<HTMLSelectElement>('lguns2').value;
    saveGuns(guns);
    refresh();
  };
  $('zok').onclick = () => {
    if (zeroResult?.zero) {
      gunOf(zeroPlayer).zero = zeroResult.zero;
      saveGuns(guns);
    }
    endZero();
  };
  $('zagain').onclick = () => {
    $('zres').hidden = true;
    if (zeroThen) $('zskip').hidden = false;
    zeroShots = [];
    zeroOpened = performance.now();
    zeroLast = 0;
    zeroIgnored = [];
  };
  $('zcancel').onclick = endZero;
  $('zskipB').onclick = endZero;
  $('lcheck').onclick = () => void withCamera(() => startCheck('setup'));
  $('checkBtn').onclick = () => void startCheck('menu');
  $('zcClear').onclick = () => (checkShots = []);
  $('zcRezero').onclick = () => endCheck('zero');
  $('zcBack').onclick = () => endCheck(checkFrom);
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
      ? 'Not zeroed yet: the zero screen comes before the first play.'
      : document.fullscreenElement || hooks.fullScreen()
        ? 'Laser strikes and clicks both count.'
        : 'Turn on Full screen: the corners were found on the whole display.';
  $('lnote').className = 'status' + (laser.running && (!g.zero || !hooks.fullScreen()) ? ' warn' : '');
  const sel = $<HTMLSelectElement>('lguns');
  const opts = guns.guns.map((x) => `<option value="${x.id}">${escape(x.name)}</option>`).join('');
  if (sel.innerHTML !== opts) sel.innerHTML = opts;
  sel.value = g.id;
  const g2 = gunOf(1);
  const sel2 = $<HTMLSelectElement>('lguns2');
  const opts2 = guns.guns.filter((x) => x.id !== g.id).map((x) => `<option value="${x.id}">${escape(x.name)}</option>`).join('');
  if (sel2.innerHTML !== opts2) sel2.innerHTML = opts2;
  sel2.value = g2.id;
  $('lzst2').textContent = g2.zero ? `Zeroed ${new Date(g2.zero.at).toLocaleDateString()}` : 'Not zeroed yet.';
  $('lzst').textContent = g.zero ? `Zeroed ${new Date(g.zero.at).toLocaleDateString()}: ${describeZero(g.zero)}` : 'Not zeroed yet.';
  if (!$('ldst').textContent) $('ldst').textContent = delayText();
  $('lthv').textContent = String(laser.settings.threshold);
  if (document.activeElement !== $('lthr')) $<HTMLInputElement>('lthr').value = String(laser.settings.threshold);
  // On the first menu only with the laser on: without it there is nothing to check.
  $('checkBtn').hidden = !laser.running;
}

const escape = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function describeZero(z: Zero) {
  const pct = (v: number) => `${Math.abs(v * 100).toFixed(1)}%`;
  const across = Math.abs(z.dx) < 0.0005 ? 'centered across' : `${pct(z.dx)} ${z.dx > 0 ? 'right' : 'left'}`;
  const down = Math.abs(z.dy) < 0.0005 ? 'centered up and down' : `${pct(z.dy)} ${z.dy > 0 ? 'low' : 'high'}`;
  return `hits ${across}, ${down}; group ${(z.spread * 100).toFixed(1)}% of the picture height`;
}

async function openSetup() {
  // Setup is full screen, like play, so the corners are found on the picture the game will draw on.
  void fullscreen();
  $('start').hidden = true;
  $('setup').hidden = false;
  try {
    const cams = await laser.cameras();
    const sel = $<HTMLSelectElement>('lcam');
    sel.innerHTML = '<option value="">Rear camera</option>' + cams.map((c, i) => `<option value="${escape(c.deviceId)}">${escape(c.label || `Camera ${i + 1}`)}</option>`).join('');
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

/**
 * The laser log's controls: recording follows the checkbox while the camera runs, starting again on the new
 * stream when the camera restarts; Save downloads the log (and the clips) from the setup or the pause card.
 */
function initPlayLog() {
  const rec = $<HTMLInputElement>('lrec');
  const show = () => {
    const n = playLog.entries.length, m = Math.floor(playLog.recordedMs / 60_000), sec = Math.floor(playLog.recordedMs / 1000) % 60;
    const problem = rec.checked && !playLog.recording ? playLog.problems[playLog.problems.length - 1] : undefined;
    let t = `${n} strike${n === 1 ? '' : 's'} logged${playLog.recordedMs > 0 ? `, ${m}:${String(sec).padStart(2, '0')} of video${playLog.recording ? ' (recording)' : ''}` : ''}`;
    if (problem) t += `. ${problem}`;
    $('llst').textContent = t;
    $('plst').textContent = t;
  };
  setInterval(() => {
    const cam = laser.camera;
    if (rec.checked && !playLog.recording) {
      if (!cam || !cam.active) playLog.note('Record the camera is ticked, but the camera is off');
      else if (!playLog.record(cam) && playLog.recordedMs > 0) rec.checked = false;
    }
    if (!rec.checked && playLog.recording) void playLog.stopRecording();
    show();
  }, 1000);
  const save = async () => {
    const again = playLog.recording;
    await playLog.stopRecording();
    const s = laser.settings, g = gun();
    const meta = {
      build: VERSION,
      recordTicked: rec.checked,
      settings: s,
      // What the camera is running at now (exposure, ISO, size), as the browser reports it.
      camera: (laser.camera?.getVideoTracks()[0]?.getSettings() as Record<string, unknown> | undefined) ?? null,
      quad: laser.quad,
      picture: hooks.picture(),
      screen: { w: innerWidth, h: innerHeight },
      zero: g.zero ?? null,
      delay: laser.delay,
    };
    const stamp = Date.now();
    download(new Blob([JSON.stringify(playLog.toJSON(meta))], { type: 'application/json' }), `laser-play-log-${stamp}.json`);
    for (const c of playLog.clips) download(c.blob, c.name);
    playLog.clear();
    if (again && laser.camera) playLog.record(laser.camera);
    show();
  };
  $('llog').onclick = () => void save();
  $('plog').onclick = () => void save();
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

/**
 * Full screen, with the phone's own bars hidden too. Browsers allow it only straight after a tap, so callers
 * ask for it before anything they wait on; the installed app opens full screen anyway (its manifest).
 */
export async function fullscreen() {
  if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
}

/**
 * The corner, noise, zero and zero check buttons work with the camera off too: they start it first (the
 * one picked before, or the rear camera), then go on.
 */
async function withCamera(then: () => unknown) {
  if (!laser.running) {
    void fullscreen();
    await startCamera();
    if (!laser.running) return;
  }
  await then();
}

/** What darkening the camera did, for the setup screen. */
function describeExposure(e: DarkenResult) {
  if (!e.steps) return 'The camera is already dark enough for laser dots to stand out.';
  return e.ok
    ? 'The camera was darkened so laser dots stand out on light parts of the screen.'
    : 'The camera was darkened as far as it goes, but not as far as it should be: dots on light parts of the screen may be missed.';
}

/** What the automatic threshold found, for the setup screen. */
function describeNoise(n: NoiseResult) {
  const base = n.noise ? `Screen flicker up to ${n.noise}: threshold set to ${n.threshold}.` : `No flicker on the screen: threshold set to ${n.threshold}.`;
  if (n.threshold >= NOISE_CAP) return `${base} Strong flicker: only bright strikes count. Look for lights, reflections or a moving picture on the TV.`;
  if (n.noise >= NOISY) return `${base} Some flicker: dim strikes may be missed.`;
  return base;
}

/** The Measure button: the still target screen while the noise is measured, then back to setup. */
async function measureNoise() {
  $('lcst').textContent = 'Measuring the screen: hold fire.';
  $('setup').hidden = true;
  await fullscreen();
  try {
    screen = 'quiet';
    $('lcst').textContent = describeNoise(await laser.measureNoise());
  } catch (e) {
    $('lcst').textContent = (e as Error).message;
  } finally {
    screen = 'none';
    $('setup').hidden = false;
    refresh();
  }
}

async function findCorners() {
  $('lcst').textContent = 'Finding corners: keep the camera still.';
  $('setup').hidden = true;
  await fullscreen();
  try {
    const r = await laser.findCorners((phase) => (screen = phase));
    if (r.ok) moved = false;
    $('lcst').textContent = r.ok
      ? `Corners found: the picture covers ${Math.round(r.coverage! * 100)}% of the camera view. ${r.warning ?? 'Check the outline below.'}${r.zoom ? ` ${describeZoom(r.zoom)}` : ''}${r.exposure ? ` ${describeExposure(r.exposure)}` : ''}${r.noise ? ` ${describeNoise(r.noise)}` : ''}`
      : `Corners not found: ${r.reason} The corners were not changed.`;
  } catch (e) {
    $('lcst').textContent = `Corners not found: ${(e as Error).message}`;
  } finally {
    screen = 'none';
    $('setup').hidden = false;
    refresh();
  }
}

/**
 * Times how long a change on the screen takes to reach the game through the camera (the TV's lag, the
 * camera and the detector): the screen flashes black and white for about ten seconds.
 */
async function measureDelay() {
  $('ldst').textContent = 'Measuring: keep the camera still and hold fire.';
  $('setup').hidden = true;
  await fullscreen();
  try {
    const r = await laser.measureDelay((phase) => (screen = phase));
    $('ldst').textContent = r.ok ? delayText() + (r.seen < r.tried ? ` (${r.seen} of ${r.tried} flashes seen)` : '') : `Not measured: ${r.reason}`;
  } catch (e) {
    $('ldst').textContent = `Not measured: ${(e as Error).message}`;
  } finally {
    showLag();
    screen = 'none';
    $('setup').hidden = false;
    refresh();
  }
}

/** The lag compensation row as the setting and the measured delay now are. */
function showLag() {
  const sel = $<HTMLSelectElement>('llag'), ms = $<HTMLInputElement>('llagms');
  sel.value = laser.lag.mode;
  ms.value = String(laser.lag.mode === 'measured' ? Math.round(laser.delay?.ms ?? 0) : laser.lag.ms);
  ms.disabled = laser.lag.mode !== 'manual';
  $('llagst').textContent = lagText();
}

/** Lag compensation in words: what shots are judged against. */
export function lagText(): string {
  const ms = Math.round(laser.lagSeconds() * 1000);
  if (laser.lag.mode === 'off') return 'Off: shots land on the picture as it is now.';
  if (!ms) return 'On, but no delay measured yet: shots land on the picture as it is now until Measure delay has run.';
  return `On: shots land on the picture as it was ${ms} ms before they reached the game.`;
}

/** The measured screen-to-game delay in words, or how to measure it. */
export function delayText(): string {
  const d = laser.delay;
  if (!d) return 'Screen-to-game delay not measured yet: Laser setup, Measure delay.';
  return `Screen to game ${Math.round(d.ms)} ms (${Math.round(d.min)} to ${Math.round(d.max)}), measured ${new Date(d.at).toLocaleDateString()}.`;
}

async function startZero(player = 0, target: [number, number] = [0.5, 0.5]) {
  $('setup').hidden = true;
  await fullscreen();
  zeroPlayer = player;
  zeroTarget = target;
  zeroShots = [];
  screen = 'zero';
  laser.resetBackground();
  zeroOpened = performance.now();
  zeroLast = 0;
  zeroIgnored = [];
}

function showZeroResult() {
  zeroResult = computeZero(zeroShots, zeroTarget);
  const ok = zeroResult.ok && zeroResult.zero;
  const who = zeroTarget[0] !== 0.5 ? `Player ${zeroPlayer + 1}: ` : '';
  $('zrt').textContent = `${who}${ok ? 'Zero found' : 'No zero'}`;
  $('zrx').textContent = ok
    ? `Your shots ${describeZero(zeroResult.zero!).replace(/^hits/, 'hit')}.${zeroResult.used.length < zeroShots.length ? ` ${zeroShots.length - zeroResult.used.length} shot far from the rest was left out.` : ''} From now on the game moves every strike by this much.${Math.hypot((zeroResult.zero!.dx * 16) / 9, zeroResult.zero!.dy) > LARGE_ZERO_OFFSET ? ' That is a large offset: if the red dot itself was on the center dot, the corners are wrong, so find them again.' : ''}`
    : (zeroResult.reason ?? 'Try again.');
  $<HTMLButtonElement>('zok').hidden = !ok;
  $('zcancel').textContent = zeroThen ? 'Skip' : 'Cancel';
  $('zskip').hidden = true;
  $('zres').hidden = false;
}

function endZero() {
  $('zres').hidden = true;
  $('zskip').hidden = true;
  screen = 'none';
  zeroShots = [];
  zeroResult = null;
  const then = zeroThen;
  zeroThen = null;
  if (then) then();
  else $('setup').hidden = false;
  refresh();
}

/** Draws the setup screens over the whole display. Returns false when the game should draw. */
export function drawScreen(ctx: CanvasRenderingContext2D, P: Picture): boolean {
  if (screen === 'none') return false;
  if (screen === 'quiet') {
    drawTarget(ctx, P);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = `700 ${4 * (P.h / 100)}px system-ui, sans-serif`;
    ctx.fillText('Measuring the screen: hold fire.', P.x + P.w / 2, P.y + 12 * (P.h / 100));
    return true;
  }
  if (screen === 'dark' || screen === 'light' || screen === 'white') {
    ctx.fillStyle = screen === 'dark' ? '#000' : screen === 'white' ? '#fff' : '#c0c0c0';
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    return true;
  }
  drawTarget(ctx, P, screen === 'zero' ? zeroTarget : undefined);
  const cx = P.x + P.w / 2, u = P.h / 100;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  if (screen === 'check') {
    drawCheck(ctx, P);
    return true;
  }
  ctx.font = `700 ${4 * u}px system-ui, sans-serif`;
  if (zeroTarget[0] !== 0.5) {
    // Two players: each zeroes at a target in their own half, with only their own gun firing.
    ctx.fillText(`Player ${zeroPlayer + 1}: aim at the black dot on the ${zeroTarget[0] < 0.5 ? 'left' : 'right'} and fire ${ZERO_SHOTS} shots, slowly.`, cx, P.y + 12 * u);
    ctx.font = `600 ${2.6 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#9aa4b1';
    ctx.fillText(`Player ${2 - zeroPlayer} holds fire.`, cx, P.y + 17 * u);
    ctx.fillStyle = '#fff';
  } else ctx.fillText(`Aim at the black center dot and fire ${ZERO_SHOTS} shots, slowly.`, cx, P.y + 12 * u);
  ctx.font = `600 ${3 * u}px system-ui, sans-serif`;
  ctx.fillText(`Shot ${Math.min(zeroShots.length + 1, ZERO_SHOTS)} of ${ZERO_SHOTS}`, cx, P.y + P.h - 8 * u);
  if (zeroIgnored.length) {
    drawIgnored(ctx, P, zeroIgnored);
    ctx.font = `500 ${2.4 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#9aa4b1';
    ctx.fillText(`${zeroIgnored.length} strike${zeroIgnored.length === 1 ? '' : 's'} too soon after a shot ignored (gray crosses).`, cx, P.y + P.h - 4 * u);
  }
  if (moved && laser.running) {
    ctx.font = `700 ${3 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#e8b04a';
    ctx.fillText('The phone was bumped since the corners were found: shots may land in the wrong place. Find the corners again.', cx, P.y + 18 * u);
  }
  ctx.font = `500 ${2 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#6b7480';
  ctx.textAlign = 'right';
  ctx.fillText(VERSION, P.x + P.w - 2 * u, P.y + 4 * u);
  ctx.textAlign = 'center';
  drawMarks(ctx, P, zeroShots);
  return true;
}

/** The zero target (zero-target.ts) on its field, the rest of the screen black. */
function drawTarget(ctx: CanvasRenderingContext2D, P: Picture, at: [number, number] = [0.5, 0.5]) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.fillStyle = ZERO_FIELD;
  ctx.fillRect(P.x, P.y, P.w, P.h);
  drawZeroRings(ctx, P.x + P.w * at[0], P.y + P.h * at[1], P.h / 100);
}

/** Strikes the zero screen ignored: small gray crosses. */
function drawIgnored(ctx: CanvasRenderingContext2D, P: Picture, pts: [number, number][]) {
  const u = P.h / 100;
  ctx.strokeStyle = '#7d8794';
  ctx.lineWidth = Math.max(1.5, 0.3 * u);
  ctx.beginPath();
  for (const [x, y] of pts) {
    const px = P.x + x * P.w, py = P.y + y * P.h;
    ctx.moveTo(px - u, py - u);
    ctx.lineTo(px + u, py + u);
    ctx.moveTo(px + u, py - u);
    ctx.lineTo(px - u, py + u);
  }
  ctx.stroke();
}

function drawMarks(ctx: CanvasRenderingContext2D, P: Picture, shots: [number, number][]) {
  drawShotMarks(ctx, shots, ([x, y]) => [P.x + x * P.w, P.y + y * P.h], P.h / 100);
}

/** Zero check: the shots, the group's center, and its numbers and verdict at the top. */
function drawCheck(ctx: CanvasRenderingContext2D, P: Picture) {
  const u = P.h / 100, cx = P.x + P.w / 2;
  drawMarks(ctx, P, checkShots);
  const c = checkZero(checkShots, [0.5, 0.5], P.w / P.h);
  if (c.dx !== null && c.dy !== null) {
    // The group's center: a white cross. On zero means it is on the center dot (CHECK_TOLERANCE, the dot's radius).
    const gx = cx + c.dx * P.w, gy = P.y + P.h / 2 + c.dy * P.h, k = 2.2 * u;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(2, 0.45 * u);
    ctx.beginPath();
    ctx.moveTo(gx - k, gy);
    ctx.lineTo(gx + k, gy);
    ctx.moveTo(gx, gy - k);
    ctx.lineTo(gx, gy + k);
    ctx.stroke();
  }
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const g = gun();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${3.6 * u}px system-ui, sans-serif`;
  ctx.fillText(`Zero check: ${g.name}${g.zero ? '' : ' (not zeroed)'}`, cx, P.y + 7 * u);
  ctx.font = `600 ${2.8 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#c9d1da';
  const side = (v: number, pos: string, neg: string) => (Math.abs(v) < 0.0005 ? '' : `${pct(Math.abs(v))} ${v > 0 ? pos : neg}`);
  const off = c.dx === null || c.dy === null ? null : [side(c.dx * P.w / P.h, 'right', 'left'), side(c.dy, 'low', 'high')].filter(Boolean);
  const where = !off ? '' : off.length ? ` · center ${off.join(', ')}` : ' · center on the target';
  ctx.fillText(`${c.shots} shot${c.shots === 1 ? '' : 's'}${c.spread === null ? '' : ` · group ${pct(c.spread)}`}${where} (of the picture height)`, cx, P.y + 11.5 * u);
  const verdict = {
    few: [`Aim at the center and fire at least ${CHECK_MIN_SHOTS} shots, slowly.`, '#fff'],
    ok: ['On zero: the group is centered on the target.', '#4fd6e8'],
    off: [`Off zero by ${pct(c.offset ?? 0)}: re-zero this gun.`, '#f0a630'],
    loose: ['Too scattered to tell: rest the gun, clear the shots and try again.', '#f0a630'],
  }[c.status];
  ctx.font = `800 ${3.4 * u}px system-ui, sans-serif`;
  ctx.fillStyle = verdict[1];
  ctx.fillText(verdict[0], cx, P.y + 17 * u);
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
