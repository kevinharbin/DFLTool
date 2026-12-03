/**
 * Play test page: loads a hosted pack, validates it, and plays its campaign with the engine, drawn in
 * Canvas 2D. Laser strikes come from the camera (laser-ui.ts); clicks and taps also shoot.
 */
import { formatMessages, validatePack, type Campaign, type Pack, type Sheet } from '@dfl/schema';
import { ASPECT, ease, Game, layerTransform, nextNode, parallax, RELOAD_SPOT, spriteBox, type Difficulty, type Outgoing, type Sprite, type Transition, type View } from '@dfl/engine';

import { decodeImages, fetchIndex, fetchPack, isAudio, loadPlaytest, type IndexEntry, type PackFiles, type Playtest } from '../packio.ts';
import { drawScreen, gun, initLaser, laser, mask, masked, screen, zeroShot } from './laser-ui.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv');
const ctx = cv.getContext('2d')!;

let index: IndexEntry[] = [];
/** Set when the editor opened this page to play-test a level from a scene (play.html?playtest). */
let playtest: Playtest | null = null;
let pack: Pack | null = null;
const images = new Map<string, ImageBitmap>();
const audioBytes = new Map<string, ArrayBuffer>();
const sounds = new Map<string, AudioBuffer>();
let audio: AudioContext | null = null;

let game: Game | null = null;
let campaign: Campaign | null = null;
let nodeId = '';
let paused = false;
let showZones = false;

// ---------- Loading ----------

async function loadIndex() {
  if (new URLSearchParams(location.search).has('playtest')) {
    playtest = await loadPlaytest();
    if (!playtest) throw new Error('No play-test found: open it from the level editor.');
    $<HTMLSelectElement>('pack').closest('label')!.hidden = true;
    await loadFiles(new Map(playtest.files), playtest.label);
    return;
  }
  index = await fetchIndex();
  const sel = $<HTMLSelectElement>('pack');
  sel.innerHTML = index.map((p) => `<option value="${p.id}">${p.id}</option>`).join('');
  sel.onchange = () => loadPack(sel.value).catch((e) => ($('pname').textContent = `Could not load ${sel.value}: ${e}`));
  if (index[0]) await loadPack(index[0].id);
}

async function loadPack(id: string) {
  const entry = index.find((p) => p.id === id)!;
  $('pname').textContent = `Loading ${id}…`;
  $<HTMLButtonElement>('go').disabled = true;
  await loadFiles(await fetchPack(entry), id);
}

async function loadFiles(files: PackFiles, id: string) {
  $<HTMLButtonElement>('go').disabled = true;
  const r = validatePack(files);
  const msgs = $('msgs');
  msgs.hidden = !r.messages.length;
  msgs.textContent = r.messages.length ? `Pack check: ${r.ok ? 'loads' : 'does not load'}\n${formatMessages(r.messages)}` : '';
  if (!r.pack) {
    $('pname').textContent = `${id} has errors`;
    return;
  }
  pack = r.pack;
  images.clear();
  audioBytes.clear();
  sounds.clear();
  // Images that fail to decode are drawn as nothing rather than stopping the whole pack.
  const dec = await decodeImages(files);
  for (const [f, b] of dec.images) images.set(f, b);
  const broken = dec.broken;
  for (const [f, b] of files) if (isAudio(f)) audioBytes.set(f, b.slice().buffer);
  if (broken.length) {
    msgs.hidden = false;
    msgs.textContent += `${msgs.textContent ? '\n' : ''}This browser could not decode: ${broken.join(', ')}`;
  }
  const m = pack.manifest;
  $('pname').textContent = playtest ? 'Play-test' : m.name;
  $('pdesc').textContent = playtest ? `${id}. Changes in the editor need a new play-test from there.` : `${m.description ?? ''} Version ${m.version} by ${m.author}.`;
  const img = $<HTMLImageElement>('pimg');
  if (m.preview && files.has(m.preview)) {
    // From the bytes already fetched and checked, not a second request.
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(new Blob([files.get(m.preview)! as BlobPart]));
    img.hidden = false;
  } else img.hidden = true;
  $<HTMLButtonElement>('go').disabled = false;
}

async function startAudio() {
  if (audio) return;
  audio = new AudioContext();
  await Promise.all(
    [...audioBytes].map(async ([f, b]) => {
      try {
        sounds.set(f, await audio!.decodeAudioData(b.slice(0)));
      } catch {
        /* a browser without this codec plays the game silently */
      }
    }),
  );
}

// ---------- Flow ----------

function startCampaign() {
  if (!pack) return;
  if (playtest) return startLevel();
  campaign = pack.strings.get(pack.manifest.strings[0]!)!;
  nodeId = campaign.start;
  startLevel();
}

function startLevel() {
  const level = playtest ? playtest.level : campaign!.nodes.find((n) => n.id === nodeId)!.level;
  game = new Game(pack!, level, { difficulty: $<HTMLSelectElement>('diff').value as Difficulty, gunMagazine: gun().magazine, startScene: playtest?.scene });
  particles = [];
  floaters = [];
  markers = [];
  hurtFlash = 0;
  for (const id of ['start', 'down', 'done', 'paused']) $(id).hidden = true;
  paused = false;
  laser.resetBackground();
  mask.clear();
}

function toMenu() {
  game = null;
  for (const id of ['down', 'done', 'paused']) $(id).hidden = true;
  $('start').hidden = false;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

$('go').onclick = async () => {
  showZones = $<HTMLInputElement>('zones').checked;
  if ($<HTMLInputElement>('fs').checked) await document.documentElement.requestFullscreen?.().catch(() => {});
  await startAudio();
  startCampaign();
};
$('resume').onclick = () => setPaused(false);
$('cont').onclick = () => {
  game?.restart();
  $('down').hidden = true;
};
for (const id of ['quit', 'quit2', 'quit3']) $(id).onclick = toMenu;
$('next').onclick = () => {
  if (playtest) return startLevel();
  const g = game!;
  const n = nextNode(campaign!, nodeId, { score: g.summary!.total, healthPct: (100 * g.health) / g.rules.player.health, flags: g.flags, choices: g.choices });
  if (n) nodeId = n.id;
  else nodeId = campaign!.start;
  startLevel();
};

function setPaused(p: boolean) {
  if (!game || game.phase !== 'playing') return;
  paused = p;
  $('paused').hidden = !p;
}

addEventListener('keydown', (e) => {
  if (!game) return;
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') setPaused(!paused);
  else if (e.key === 'h' || e.key === 'H') showZones = !showZones;
  else if ((e.key === 'r' || e.key === 'R') && !paused) shoot(RELOAD_SPOT.left + RELOAD_SPOT.w / 2, RELOAD_SPOT.top + RELOAD_SPOT.h / 2);
});

// ---------- Input: a click or tap is a strike ----------

/** The 16:9 picture inside the canvas, in CSS pixels. */
function picture() {
  const W = innerWidth, H = innerHeight;
  const w = Math.min(W, H * ASPECT), h = w / ASPECT;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

cv.addEventListener('pointerdown', (e) => {
  if (screen === 'zero') {
    const p = picture();
    return zeroShot((e.clientX - p.x) / p.w, (e.clientY - p.y) / p.h);
  }
  if (!game || paused || game.phase !== 'playing') return;
  e.preventDefault();
  const p = picture();
  const x = (e.clientX - p.x) / p.w, y = (e.clientY - p.y) / p.h;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  shoot(x, y);
});

function shoot(x: number, y: number) {
  game?.strike(x, y);
}

// ---------- Sound ----------

function play(file: string, volume = 1) {
  const b = sounds.get(file);
  if (!audio || !b) return;
  const src = audio.createBufferSource();
  const g = audio.createGain();
  g.gain.value = volume;
  src.buffer = b;
  src.connect(g).connect(audio.destination);
  src.start();
}

function tone(name: string) {
  if (!audio) return;
  const t = audio.currentTime;
  const o = audio.createOscillator(), g = audio.createGain();
  o.connect(g).connect(audio.destination);
  const set = (type: OscillatorType, f0: number, f1: number, dur: number, vol: number) => {
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.start(t);
    o.stop(t + dur);
  };
  if (name === 'shot') set('square', 300, 80, 0.08, 0.12);
  else if (name === 'empty') set('square', 1400, 1300, 0.03, 0.15);
  else if (name === 'reload') set('triangle', 500, 250, 0.12, 0.2);
  else if (name === 'reloaded') set('triangle', 400, 900, 0.1, 0.2);
  else if (name === 'hurt') set('sawtooth', 160, 60, 0.3, 0.25);
  else if (name === 'collect') set('sine', 700, 1400, 0.15, 0.2);
}

// ---------- Effects ----------

interface Particle { x: number; y: number; vx: number; vy: number; born: number; life: number; img: ImageBitmap | undefined; s0: number; s1: number; fade: boolean; additive: boolean; gravity: number }
let particles: Particle[] = [];
let floaters: { x: number; y: number; text: string; born: number; good: boolean }[] = [];
let markers: { x: number; y: number; born: number; hit: boolean }[] = [];
let hurtFlash = 0;
let clock = 0;

function handle(o: Outgoing) {
  switch (o.type) {
    case 'sound': {
      const s = pack!.audio?.sfx[o.sfx];
      if (s) {
        const vars = s.variations?.length ? [s.file, ...s.variations] : [s.file];
        play(vars[Math.floor(Math.random() * vars.length)]!, (o.volume ?? 1) * s.volume);
      }
      break;
    }
    case 'tone':
      tone(o.name);
      break;
    case 'effect': {
      const p = pack!.particles?.presets[o.particle];
      if (!p) break;
      const img = p.image ? images.get(p.image) : undefined;
      for (let i = 0; i < p.count; i++) {
        const a = ((p.angle[0] + Math.random() * (p.angle[1] - p.angle[0])) * Math.PI) / 180;
        const sp = p.speed[0] + Math.random() * (p.speed[1] - p.speed[0]);
        particles.push({ x: o.x, y: o.y, vx: (Math.cos(a) * sp) / ASPECT, vy: -Math.sin(a) * sp, born: clock, life: p.lifetime, img, s0: p.scale[0], s1: p.scale[1], fade: p.fade, additive: p.additive, gravity: p.gravity });
      }
      break;
    }
    case 'points':
      floaters.push({ x: o.x, y: o.y, text: `${o.points > 0 ? '+' : ''}${o.points}${o.label ? ' ' + o.label : ''}`, born: clock, good: o.points >= 0 });
      break;
    case 'marker':
      if (o.result !== 'reload' && o.result !== 'ignored') markers.push({ x: o.x, y: o.y, born: clock, hit: o.result !== 'miss' && o.result !== 'cover' && o.result !== 'empty' });
      break;
    case 'damage':
      hurtFlash = 1;
      break;
  }
}

// ---------- Drawing ----------

function frameRect(sheet: Sheet, n: number) {
  if (sheet.grid) {
    const g = sheet.grid;
    return { x: (n % g.cols) * g.frame_w, y: Math.floor(n / g.cols) * g.frame_h, w: g.frame_w, h: g.frame_h };
  }
  return sheet.frames![n]!;
}

function frameOf(sheet: Sheet, animation: string, time: number) {
  const a = sheet.animations[animation] ?? Object.values(sheet.animations)[0]!;
  let i = Math.floor(Math.max(0, time) * a.fps);
  i = a.loop ? i % a.frames.length : Math.min(i, a.frames.length - 1);
  return frameRect(sheet, a.frames[i]!);
}

function draw() {
  const dpr = devicePixelRatio || 1;
  if (cv.width !== Math.round(innerWidth * dpr) || cv.height !== Math.round(innerHeight * dpr)) {
    cv.width = Math.round(innerWidth * dpr);
    cv.height = Math.round(innerHeight * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  if (drawScreen(ctx, picture())) return;
  const g = game;
  if (!g || !pack) return;
  const P = picture();
  const X = (x: number) => P.x + x * P.w, Y = (y: number) => P.y + y * P.h;
  ctx.save();
  ctx.beginPath();
  ctx.rect(P.x, P.y, P.w, P.h);
  ctx.clip();

  // On the rails between scenes: the backgrounds of both, moving (the new scene has nothing in it yet).
  const tr = g.transition();
  if (tr && tr.kind !== 'move') {
    drawTransition(g, tr, X, Y, P);
    drawHud(g, X, Y, P);
    ctx.restore();
    return;
  }

  // Background layers and sprites together, far to near, so a near layer (cover) hides sprites behind it.
  const view = g.view();
  type Item = { depth: number; draw: () => void };
  const items: Item[] = g.scene.background.map((l) => ({
    depth: l.depth,
    draw: () => {
      const img = images.get(l.image);
      if (!img) return;
      const t = layerTransform(view, l.scroll ?? parallax(l.depth));
      ctx.drawImage(img, X(0.5 - 0.5 * t.s + t.dx), Y(0.5 - 0.5 * t.s + t.dy), P.w * t.s, P.h * t.s);
    },
  }));
  // A layer is drawn before (behind) a sprite at the same depth; projectiles flying out are always in front.
  for (const s of g.sprites()) items.push({ depth: s.depth - 1e-6, draw: () => drawSprite(s, X, Y, P.w, P.h) });
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();

  // Particles.
  particles = particles.filter((p) => clock - p.born < p.life);
  for (const p of particles) {
    const age = clock - p.born, f = age / p.life;
    const x = p.x + p.vx * age, y = p.y + p.vy * age + 0.5 * p.gravity * age * age;
    const size = 0.04 * (p.s0 + (p.s1 - p.s0) * f) * P.h;
    ctx.globalAlpha = p.fade ? 1 - f : 1;
    ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
    if (p.img) ctx.drawImage(p.img, X(x) - size / 2, Y(y) - size / 2, size, size);
    else {
      ctx.fillStyle = '#ffd27a';
      ctx.fillRect(X(x) - size / 4, Y(y) - size / 4, size / 2, size / 2);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Strike markers and points.
  markers = markers.filter((m) => clock - m.born < 0.6);
  // Not red: these appear where the laser just was, and the detector would take a red one for the laser.
  for (const m of markers) {
    const f = (clock - m.born) / 0.6;
    ctx.globalAlpha = 1 - f;
    ctx.strokeStyle = m.hit ? '#fff' : '#a9c1d9';
    ctx.lineWidth = 2;
    const r = P.h * (0.012 + 0.02 * f);
    ctx.beginPath();
    if (m.hit) ctx.arc(X(m.x), Y(m.y), r, 0, 7);
    else {
      ctx.moveTo(X(m.x) - r, Y(m.y) - r);
      ctx.lineTo(X(m.x) + r, Y(m.y) + r);
      ctx.moveTo(X(m.x) + r, Y(m.y) - r);
      ctx.lineTo(X(m.x) - r, Y(m.y) + r);
    }
    ctx.stroke();
  }
  floaters = floaters.filter((f) => clock - f.born < 1);
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(P.h * 0.032)}px system-ui, sans-serif`;
  for (const f of floaters) {
    const a = clock - f.born;
    ctx.globalAlpha = 1 - a;
    ctx.fillStyle = f.good ? '#ffe38a' : '#a9c1d9';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(f.text, X(f.x), Y(f.y - 0.04 - a * 0.06));
    ctx.fillText(f.text, X(f.x), Y(f.y - 0.04 - a * 0.06));
  }
  ctx.globalAlpha = 1;

  if (hurtFlash > 0) {
    const grd = ctx.createRadialGradient(X(0.5), Y(0.5), P.h * 0.3, X(0.5), Y(0.5), P.w * 0.7);
    grd.addColorStop(0, 'rgba(255,0,0,0)');
    grd.addColorStop(1, `rgba(255,0,0,${0.55 * hurtFlash})`);
    ctx.fillStyle = grd;
    ctx.fillRect(P.x, P.y, P.w, P.h);
  }
  drawHud(g, X, Y, P);
  ctx.restore();
}

/** A scene's background layers for a view, shifted across by ox (share of the picture width). */
function drawLayers(scene: Game['scene'], view: View, X: (x: number) => number, Y: (y: number) => number, P: { w: number; h: number }, ox = 0) {
  // Background layers and barriers (the scene's fixed parts), far to near.
  const parts: { depth: number; draw: () => void }[] = scene.background.map((l) => ({
    depth: l.depth,
    draw: () => {
      const img = images.get(l.image);
      if (!img) return;
      const t = layerTransform(view, l.scroll ?? parallax(l.depth));
      ctx.drawImage(img, X(0.5 - 0.5 * t.s + t.dx + ox), Y(0.5 - 0.5 * t.s + t.dy), P.w * t.s, P.h * t.s);
    },
  }));
  for (const b of scene.barriers) {
    const sheet = pack!.sheets.get(b.sprite.sheet);
    const img = sheet && images.get(sheet.image);
    if (!sheet || !img) continue;
    parts.push({
      depth: b.depth - 1e-6,
      draw: () => {
        const box = spriteBox(view, sheet, b.at[0], b.at[1], b.depth, b.height, [0.5, 1], 1);
        const fr = frameOf(sheet, b.sprite.animation, 0);
        ctx.drawImage(img, fr.x, fr.y, fr.w, fr.h, X(box.left + ox), Y(box.top), box.w * P.w, box.h * P.h);
      },
    });
  }
  for (const it of parts.sort((a, b) => b.depth - a.depth)) it.draw();
}

function drawTransition(g: Game, tr: Transition, X: (x: number) => number, Y: (y: number) => number, P: { x: number; y: number; w: number; h: number }) {
  const f = ease('ease-in-out', tr.progress);
  const view = g.view();
  if (tr.kind === 'fade') {
    if (f < 0.5) drawLayers(tr.from, tr.fromView, X, Y, P);
    else drawLayers(g.scene, view, X, Y, P);
    ctx.fillStyle = `rgba(0,0,0,${f < 0.5 ? f * 2 : (1 - f) * 2})`;
    ctx.fillRect(P.x, P.y, P.w, P.h);
  } else if (tr.kind === 'dolly') {
    // Rushing forward: the old view grows past the camera and fades as the new one comes up to size.
    drawLayers(g.scene, { ...view, zoom: view.zoom * (0.7 + 0.3 * f) }, X, Y, P);
    ctx.globalAlpha = 1 - f;
    drawLayers(tr.from, { ...tr.fromView, zoom: tr.fromView.zoom * (1 + 1.5 * f) }, X, Y, P);
    ctx.globalAlpha = 1;
  } else {
    // Turning: the old view slides out one side as the new one comes in from the other.
    const d = tr.kind === 'turn_left' ? 1 : -1;
    drawLayers(tr.from, tr.fromView, X, Y, P, d * f);
    drawLayers(g.scene, view, X, Y, P, -d * (1 - f));
  }
}

function drawSprite(s: Sprite, X: (x: number) => number, Y: (y: number) => number, W: number, H: number) {
  const sheet = pack!.sheets.get(s.sheet)!;
  const img = images.get(sheet.image);
  const fr = frameOf(sheet, s.animation, s.time);
  const bx = X(s.box.left), by = Y(s.box.top), bw = s.box.w * W, bh = s.box.h * H;
  ctx.globalAlpha = s.alpha;
  if (s.flash) ctx.filter = 'brightness(2.5)';
  if (img) ctx.drawImage(img, fr.x, fr.y, fr.w, fr.h, bx, by, bw, bh);
  ctx.filter = 'none';
  ctx.globalAlpha = 1;

  if (s.threat !== null) {
    // A ring closing in on the actor as its attack comes; red and blinking at the end.
    const cx = bx + bw / 2, cy = by + bh * 0.35;
    const r = Math.max(bw, bh * 0.5) * (0.4 + 0.45 * (1 - s.threat));
    const late = s.threat > 0.7;
    if (!late || Math.floor(clock * 10) % 2 === 0) {
      ctx.strokeStyle = late ? '#ff3030' : `rgba(255,${Math.round(220 - 180 * s.threat)},60,0.9)`;
      ctx.lineWidth = Math.max(2, H * 0.005);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 7);
      ctx.stroke();
    }
  }
  if (s.kind === 'projectile') {
    ctx.strokeStyle = '#ff9a3c';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(bx + bw / 2, by + bh / 2, Math.max(bw, bh) * 0.75, 0, 7);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (showZones) {
    ctx.strokeStyle = '#30ff9a';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    const def = s.kind === 'barrier' ? undefined : pack!.actors.get(s.id);
    for (const z of (s.crouched ? (def?.crouch_zones ?? def?.zones) : def?.zones) ?? []) {
      ctx.beginPath();
      if (z.shape === 'polygon') z.points!.forEach(([u, v], i) => (i ? ctx.lineTo(bx + u * bw, by + v * bh) : ctx.moveTo(bx + u * bw, by + v * bh)));
      else if (z.shape === 'rect') ctx.rect(bx + (z.box![0] - z.box![2] / 2) * bw, by + (z.box![1] - z.box![3] / 2) * bh, z.box![2] * bw, z.box![3] * bh);
      else ctx.ellipse(bx + z.box![0] * bw, by + z.box![1] * bh, (z.box![2] / 2) * bw, (z.box![3] / 2) * bh, 0, 0, 7);
      ctx.closePath();
      ctx.strokeStyle = z.weak ? '#ffd23f' : '#30ff9a';
      ctx.stroke();
    }
  }
}

function drawHud(g: Game, X: (x: number) => number, Y: (y: number) => number, P: { x: number; y: number; w: number; h: number }) {
  const h = g.hud();
  const u = P.h / 100; // 1% of picture height
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Health and armor, top left.
  const hw = 26 * u;
  ctx.fillStyle = '#000a';
  ctx.fillRect(X(0.015), Y(0.025), hw + 0.8 * u, 3.6 * u);
  ctx.fillStyle = h.health / h.healthMax > 0.3 ? '#3fd16b' : '#ff4d4d';
  ctx.fillRect(X(0.015) + 0.4 * u, Y(0.025) + 0.4 * u, (hw * h.health) / h.healthMax, 2.8 * u);
  if (h.armor > 0) {
    ctx.fillStyle = '#5ab0ff';
    ctx.fillRect(X(0.015) + 0.4 * u, Y(0.025) + 4 * u, (hw * h.armor) / g.rules.player.armor_max, 1.2 * u);
  }
  ctx.font = `600 ${2.4 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.fillText(`${Math.round(h.health)}`, X(0.015) + hw + 2 * u, Y(0.025) + 0.5 * u);

  // Score and combo, top right.
  ctx.textAlign = 'right';
  ctx.font = `800 ${5 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#000';
  ctx.fillText(h.score.toLocaleString(), X(0.985) + 2, Y(0.02) + 2);
  ctx.fillStyle = '#fff';
  ctx.fillText(h.score.toLocaleString(), X(0.985), Y(0.02));
  if (h.timeLeft !== null) {
    // Scene timer, top centre. Not red: the laser detector looks for red.
    const low = h.timeLeft < 5;
    ctx.textAlign = 'center';
    ctx.font = `800 ${4.4 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#000';
    ctx.fillText(h.timeLeft.toFixed(1), X(0.5) + 2, Y(0.02) + 2);
    ctx.fillStyle = low && Math.floor(clock * 4) % 2 ? '#ffe38a' : '#fff';
    ctx.fillText(h.timeLeft.toFixed(1), X(0.5), Y(0.02));
    ctx.textAlign = 'right';
  }
  if (h.combo > 0) {
    ctx.font = `700 ${2.6 * u}px system-ui, sans-serif`;
    ctx.fillStyle = h.comboMult > 1 ? '#ffd23f' : '#cfd6df';
    ctx.fillText(`combo ${h.combo}${h.comboMult > 1 ? `  x${h.comboMult}` : ''}`, X(0.985), Y(0.02) + 6 * u);
  }

  // Rounds, bottom left.
  const rw = 1.4 * u, rh = 4.2 * u, gap = 0.6 * u;
  for (let i = 0; i < h.magazine; i++) {
    ctx.fillStyle = i < h.ammo ? '#e8b04a' : '#ffffff22';
    ctx.fillRect(X(0.015) + i * (rw + gap), Y(0.95) - rh, rw, rh);
  }

  // Reload spot, bottom right (spec 6.4).
  const R = RELOAD_SPOT;
  const pulse = h.low || h.ammo === 0 ? 0.5 + 0.5 * Math.sin(clock * 10) : 0;
  ctx.fillStyle = `rgba(20,24,30,${0.55 + 0.25 * pulse})`;
  ctx.fillRect(X(R.left), Y(R.top), R.w * P.w, R.h * P.h);
  if (h.reloading) {
    ctx.fillStyle = '#e8b04a55';
    ctx.fillRect(X(R.left), Y(R.top), R.w * P.w * h.reloadProgress, R.h * P.h);
  }
  ctx.strokeStyle = h.ammo === 0 ? `rgba(255,80,80,${0.6 + 0.4 * pulse})` : h.low ? '#e8b04a' : '#ffffff66';
  ctx.lineWidth = Math.max(2, 0.5 * u);
  ctx.strokeRect(X(R.left), Y(R.top), R.w * P.w, R.h * P.h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${3.6 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.fillText(h.reloading ? 'RELOADING' : 'RELOAD', X(R.left + R.w / 2), Y(R.top + R.h / 2));

  if (h.empty || (h.ammo === 0 && !h.reloading)) {
    ctx.font = `900 ${7 * u}px system-ui, sans-serif`;
    ctx.fillStyle = h.empty ? '#ff4d4d' : '#ff4d4d99';
    ctx.fillText('EMPTY', X(0.5), Y(0.82));
  }

  // Messages.
  for (const m of g.messages) {
    const y = m.position === 'top' ? 0.14 : m.position === 'bottom' ? 0.75 : 0.45;
    ctx.font = `800 ${5.5 * u}px system-ui, sans-serif`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#000';
    ctx.strokeText(m.text, X(0.5), Y(y));
    ctx.fillStyle = '#fff';
    ctx.fillText(m.text, X(0.5), Y(y));
  }
  ctx.textBaseline = 'alphabetic';
}

// ---------- Loop ----------

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  clock += dt;
  hurtFlash = Math.max(0, hurtFlash - dt * 2.5);
  const g = game;
  if (g && !paused) {
    g.update(dt);
    for (const o of g.drain()) handle(o);
    if (g.phase === 'down' && $('down').hidden) $('down').hidden = false;
    if (g.phase === 'complete' && $('done').hidden) showSummary(g);
  }
  draw();
  if (laser.running && game && !paused) mask.record(cv);
  requestAnimationFrame(frame);
}

function showSummary(g: Game) {
  const s = g.summary!;
  const more = !playtest && nextNode(campaign!, nodeId, { score: s.total, healthPct: (100 * g.health) / g.rules.player.health, flags: g.flags, choices: g.choices });
  $('dtitle').textContent = `${g.level.name} complete`;
  $('rank').textContent = s.rank;
  const rows: [string, string][] = [
    ['Kills', `${s.kills}`],
    ['Shots and hits', `${s.shots} / ${s.hits}`],
    ['Average time to kill', s.reaction !== null ? `${s.reaction.toFixed(2)} s` : '-'],
    ['Score', s.score.toLocaleString()],
    ...s.bonuses.map((b) => [b.name, `+${b.points.toLocaleString()}`] as [string, string]),
    ['Total', s.total.toLocaleString()],
  ];
  $('sum').innerHTML = rows.map(([a, b], i) => `<tr${i === rows.length - 1 ? ' style="font-weight:700"' : ''}><td>${a}</td><td>${b}</td></tr>`).join('');
  $('par').textContent = `Par ${s.par.toLocaleString()}${s.parEstimated ? ' (estimated; the level sets none)' : ''}.${s.restarts ? ` ${s.restarts} restart${s.restarts > 1 ? 's' : ''}: bonuses cut.` : ''}`;
  $('next').textContent = more ? 'Next level' : 'Play again';
  $('done').hidden = false;
}

// For automated checks.
(window as unknown as { dfl: unknown }).dfl = { get game() { return game; }, shoot, laser, masked };

initLaser({
  picture,
  onShot: shoot,
  playing: () => !!game && !paused && game.phase === 'playing',
  menu: () => ($('start').hidden = false),
});
requestAnimationFrame(frame);
loadIndex().catch((e) => {
  $('pname').textContent = 'Could not load packs';
  $('pdesc').textContent = String(e);
});
